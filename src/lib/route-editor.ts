import { canNest, flattenRoute, type RouteItemRef, type RouteNode } from "./route-tree.ts";
import { planTrip, type PlanItem, type PlanStop } from "./trip-planner.ts";

/** Id centinela de una ruta que todavía no existe (editor "Nueva ruta"). */
export const NEW_ROUTE_ID = "__new__";

export type EditorPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  visitMinutes: number;
};
export type EditorRoute = RouteNode;

/** Copia de `items` con el elemento `index` intercambiado con su vecino; fuera de rango no cambia. */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const copy = [...items];
  const target = index + delta;
  if (index < 0 || index >= copy.length || target < 0 || target >= copy.length) return copy;
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

/** Grafo con el nodo editado (o nuevo) reemplazado por el borrador actual. */
export function buildDraftGraph(
  routes: readonly EditorRoute[],
  routeId: string | null,
  name: string,
  items: readonly RouteItemRef[],
): { graph: EditorRoute[]; selfId: string } {
  const selfId = routeId ?? NEW_ROUTE_ID;
  const node: EditorRoute = { id: selfId, name, items };
  const exists = routes.some((r) => r.id === selfId);
  const graph = exists ? routes.map((r) => (r.id === selfId ? node : r)) : [...routes, node];
  return { graph, selfId };
}

/** Ids de rutas que pueden agregarse como ítem sin romper el límite de un nivel. */
export function nestableRouteIds(
  routes: readonly EditorRoute[],
  routeId: string | null,
  items: readonly RouteItemRef[],
): string[] {
  const { graph, selfId } = buildDraftGraph(routes, routeId, "", items);
  const present = new Set(items.flatMap((i) => (i.kind === "route" ? [i.routeId] : [])));
  return routes
    .filter((r) => r.id !== selfId && !present.has(r.id))
    .filter((r) => canNest(selfId, r.id, graph, { maxDepth: 1 }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .map((r) => r.id);
}

/** Paradas aplanadas de `selfId` como lugares conocidos (omite los que no están en el mapa). */
export function flatStopsOf(
  selfId: string,
  graph: readonly EditorRoute[],
  placesById: ReadonlyMap<string, EditorPlace>,
): EditorPlace[] {
  const out: EditorPlace[] = [];
  for (const stop of flattenRoute(selfId, graph).stops) {
    const p = placesById.get(stop.placeId);
    if (p) out.push(p);
  }
  return out;
}

/** Reordena ítems por cercanía con `planTrip`; conserva exactamente el mismo conjunto de ítems. */
export function orderByProximity(
  items: readonly RouteItemRef[],
  graph: readonly EditorRoute[],
  placesById: ReadonlyMap<string, EditorPlace>,
  walkingSpeedKmh?: number,
): RouteItemRef[] {
  const planItems: PlanItem[] = [];
  const byPlanId = new Map<string, RouteItemRef>();
  const unknown: RouteItemRef[] = [];

  for (const item of items) {
    if (item.kind === "place") {
      const p = placesById.get(item.placeId);
      if (!p) {
        unknown.push(item);
        continue;
      }
      const id = `place:${item.placeId}`;
      byPlanId.set(id, item);
      planItems.push({ kind: "place", id, lat: p.lat, lng: p.lng, visitMinutes: p.visitMinutes });
    } else {
      const id = `route:${item.routeId}`;
      const stops: PlanStop[] = [];
      for (const s of flattenRoute(item.routeId, graph).stops) {
        const p = placesById.get(s.placeId);
        if (p) stops.push({ placeId: p.id, lat: p.lat, lng: p.lng, visitMinutes: p.visitMinutes });
      }
      byPlanId.set(id, item);
      planItems.push({ kind: "block", id, stops });
    }
  }

  const plan = planTrip({ items: planItems, walkingSpeedKmh });
  const result: RouteItemRef[] = [];
  for (const id of [...plan.orderedItemIds, ...plan.excludedItemIds]) {
    const item = byPlanId.get(id);
    if (item) result.push(item);
  }
  return [...result, ...unknown];
}
