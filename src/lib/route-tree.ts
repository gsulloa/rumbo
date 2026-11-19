export type RouteItemRef =
  | { kind: "place"; placeId: string }
  | { kind: "route"; routeId: string };
export type TripItemRef = RouteItemRef;
export type RouteNode = {
  id: string;
  name: string;
  items: readonly RouteItemRef[];
};

export type RouteGraphErrorCode =
  | "self-reference"
  | "cycle"
  | "too-deep"
  | "nested-parent"
  | "duplicate-item";
export type RouteGraphError = {
  code: RouteGraphErrorCode;
  /** Ruta "culpable". */
  routeId: string;
  /** Cadena de routeIds que explica el error. */
  path: string[];
  /** Sólo duplicate-item: placeId o routeId repetido. */
  itemId?: string;
  /** Mensaje en español para la UI. */
  message: string;
};
export type ValidateOptions = { maxDepth?: number };

/** path: routeIds de afuera hacia adentro; [] = lugar suelto del viaje. */
export type FlatStop = { placeId: string; path: string[] };
export type FlattenResult = {
  stops: FlatStop[];
  duplicates: FlatStop[];
  missingRouteIds: string[];
};

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function indexRoutes(routes: readonly RouteNode[]): Map<string, RouteNode> {
  const map = new Map<string, RouteNode>();
  for (const r of routes) map.set(r.id, r);
  return map;
}

function childRouteIds(route: RouteNode): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of route.items) {
    if (item.kind !== "route") continue;
    if (item.routeId === route.id) continue;
    if (seen.has(item.routeId)) continue;
    seen.add(item.routeId);
    out.push(item.routeId);
  }
  return out;
}

/** Valida el grafo de rutas y devuelve los errores encontrados ([] si es válido). */
export function validateRouteGraph(
  routes: readonly RouteNode[],
  opts: ValidateOptions = {},
): RouteGraphError[] {
  const maxDepth = opts.maxDepth ?? 1;
  const index = indexRoutes(routes);
  const sorted = [...routes].sort((a, b) => compareIds(a.id, b.id));
  const nameOf = (id: string) => index.get(id)?.name ?? id;
  const errors: RouteGraphError[] = [];

  // duplicate-item
  for (const route of sorted) {
    const seen = new Set<string>();
    for (const item of route.items) {
      const itemId = item.kind === "place" ? item.placeId : item.routeId;
      const key = `${item.kind}:${itemId}`;
      if (seen.has(key)) {
        errors.push({
          code: "duplicate-item",
          routeId: route.id,
          path: [route.id],
          itemId,
          message: `La ruta «${route.name}» repite un ítem.`,
        });
      } else {
        seen.add(key);
      }
    }
  }

  // self-reference
  for (const route of sorted) {
    if (route.items.some((i) => i.kind === "route" && i.routeId === route.id)) {
      errors.push({
        code: "self-reference",
        routeId: route.id,
        path: [route.id, route.id],
        message: `La ruta «${route.name}» no puede contenerse a sí misma.`,
      });
    }
  }

  // cycle (DFS con colores)
  const color = new Map<string, 1 | 2>(); // 1 = gris, 2 = negro
  const stack: string[] = [];
  const seenCycles = new Set<string>();
  const dfs = (id: string) => {
    color.set(id, 1);
    stack.push(id);
    const node = index.get(id);
    if (node) {
      for (const child of childRouteIds(node)) {
        if (!index.has(child)) continue;
        const c = color.get(child);
        if (c === 1) {
          const cycle = stack.slice(stack.indexOf(child));
          let minPos = 0;
          for (let i = 1; i < cycle.length; i++) {
            if (compareIds(cycle[i], cycle[minPos]) < 0) minPos = i;
          }
          const rotated = [...cycle.slice(minPos), ...cycle.slice(0, minPos)];
          const path = [...rotated, rotated[0]];
          const key = path.join(">");
          if (!seenCycles.has(key)) {
            seenCycles.add(key);
            errors.push({
              code: "cycle",
              routeId: rotated[0],
              path,
              message: `Las rutas forman un ciclo: ${path.map(nameOf).join(" → ")}.`,
            });
          }
        } else if (c === undefined) {
          dfs(child);
        }
      }
    }
    stack.pop();
    color.set(id, 2);
  };
  for (const route of sorted) {
    if (!color.has(route.id)) dfs(route.id);
  }

  // nested-parent
  if (maxDepth <= 1) {
    for (const parent of sorted) {
      for (const childId of childRouteIds(parent)) {
        const child = index.get(childId);
        if (child && childRouteIds(child).length > 0) {
          errors.push({
            code: "nested-parent",
            routeId: parent.id,
            path: [parent.id, childId],
            message: `«${child.name}» ya contiene rutas y no puede agregarse dentro de «${parent.name}».`,
          });
        }
      }
    }
  }

  // too-deep
  const memo = new Map<string, number | null>();
  const depth = (id: string, path: Set<string>): number | null => {
    if (memo.has(id)) return memo.get(id) ?? null;
    if (path.has(id)) return null;
    const node = index.get(id);
    const children = node ? childRouteIds(node).filter((c) => index.has(c)) : [];
    let result: number | null = 0;
    if (children.length > 0) {
      path.add(id);
      let max = 0;
      for (const c of children) {
        const d = depth(c, path);
        if (d === null) {
          result = null;
          break;
        }
        if (d > max) max = d;
      }
      path.delete(id);
      if (result !== null) result = 1 + max;
    }
    memo.set(id, result);
    return result;
  };
  const deepestChain = (id: string): string[] => {
    const chain = [id];
    let current = id;
    for (;;) {
      const node = index.get(current);
      if (!node) break;
      const children = childRouteIds(node).filter((c) => index.has(c));
      if (children.length === 0) break;
      const target = (memo.get(current) ?? 0) - 1;
      const next = children.find((c) => memo.get(c) === target);
      if (next === undefined) break;
      chain.push(next);
      current = next;
    }
    return chain;
  };
  for (const route of sorted) {
    const d = depth(route.id, new Set());
    if (d !== null && d > maxDepth) {
      errors.push({
        code: "too-deep",
        routeId: route.id,
        path: deepestChain(route.id),
        message: `La ruta «${route.name}» supera ${maxDepth} nivel(es) de anidamiento.`,
      });
    }
  }

  return errors;
}

/** Indica si `childId` puede agregarse como ítem de `parentId` sin invalidar el grafo. */
export function canNest(
  parentId: string,
  childId: string,
  routes: readonly RouteNode[],
  opts: ValidateOptions = {},
): boolean {
  if (parentId === childId) return false;
  const parent = routes.find((r) => r.id === parentId);
  const child = routes.find((r) => r.id === childId);
  if (!parent || !child) return false;
  if (parent.items.some((i) => i.kind === "route" && i.routeId === childId)) {
    return false;
  }
  const simulated = routes.map((r) =>
    r.id === parentId
      ? {
          ...parent,
          items: [
            ...parent.items,
            { kind: "route", routeId: childId } as RouteItemRef,
          ],
        }
      : r,
  );
  return validateRouteGraph(simulated, opts).every(
    (e) => !e.path.includes(parentId) && !e.path.includes(childId),
  );
}

type FlattenAcc = {
  stops: FlatStop[];
  duplicates: FlatStop[];
  missingRouteIds: string[];
  seen: Set<string>;
};

function newAcc(): FlattenAcc {
  return { stops: [], duplicates: [], missingRouteIds: [], seen: new Set() };
}

function emit(acc: FlattenAcc, stop: FlatStop) {
  if (acc.seen.has(stop.placeId)) {
    acc.duplicates.push(stop);
  } else {
    acc.seen.add(stop.placeId);
    acc.stops.push(stop);
  }
}

function visitRoute(
  routeId: string,
  parentPath: string[],
  stack: Set<string>,
  index: Map<string, RouteNode>,
  acc: FlattenAcc,
) {
  const route = index.get(routeId);
  if (!route) {
    if (!acc.missingRouteIds.includes(routeId)) acc.missingRouteIds.push(routeId);
    return;
  }
  if (stack.has(routeId)) return;
  const path = [...parentPath, routeId];
  const nextStack = new Set(stack).add(routeId);
  for (const item of route.items) {
    if (item.kind === "place") {
      emit(acc, { placeId: item.placeId, path: [...path] });
    } else {
      visitRoute(item.routeId, path, nextStack, index, acc);
    }
  }
}

function toResult(acc: FlattenAcc): FlattenResult {
  return {
    stops: acc.stops,
    duplicates: acc.duplicates,
    missingRouteIds: acc.missingRouteIds,
  };
}

/** Aplana una ruta (y sus rutas hijas) en paradas ordenadas, deduplicando lugares. */
export function flattenRoute(
  routeId: string,
  routes: readonly RouteNode[],
): FlattenResult {
  const acc = newAcc();
  visitRoute(routeId, [], new Set(), indexRoutes(routes), acc);
  return toResult(acc);
}

/** Aplana los ítems de un viaje (lugares y rutas) en paradas, deduplicando lugares. */
export function flattenTrip(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
): FlattenResult {
  const acc = newAcc();
  const index = indexRoutes(routes);
  for (const item of items) {
    if (item.kind === "place") {
      emit(acc, { placeId: item.placeId, path: [] });
    } else {
      visitRoute(item.routeId, [], new Set(), index, acc);
    }
  }
  return toResult(acc);
}
