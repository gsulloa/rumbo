import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { hasGuideExpr } from "@/server/place-flags";
import { routeNestingErrorMessage } from "@/db/route-nesting";
import { places, routeItems, routes, tripItems, trips, userPlaces } from "@/db/schema";
import { estimateRouteMinutes } from "@/lib/duration";
import { buildDraftGraph } from "@/lib/route-editor";
import {
  flattenRoute,
  validateRouteGraph,
  type RouteItemRef,
  type RouteNode,
} from "@/lib/route-tree";

// `userId` siempre viene de `requireUser()` en el llamador, nunca del cliente.
// Rutas visibles = propias (`user_id = userId`) + curadas del catálogo (`user_id IS NULL`, solo
// las escribe el importador). Solo las propias se editan, borran o anidan. `route_items` no tiene
// `user_id`: siempre se consulta con join a `routes` filtrado por `visibleRoutes`. Los lugares son
// catálogo común (sin filtro de usuario).

// Tope de rutas que se leen por pantalla (listRoutes, getRouteGraph, getRouteEditorData) y en
// validateWrite, ordenadas por updated_at desc. Para una app personal está lejos de alcanzarse.
// Si un usuario pasa de 300, las más antiguas desaparecen del listado y validateWrite responde
// "La ruta no existe." al editarlas, o "Una de las rutas no existe o no es tuya." al anidarlas.
// Si se alcanza, paginar el listado y validar solo las rutas referenciadas (no subir el tope).
const MAX_ROUTES = 300;
// Lugares que ofrecen los editores: biblioteca + usados por rutas visibles + catálogo con guía.
const MAX_EDITOR_PLACES = 1000;

export type RoutePlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  visitMinutes: number;
  hasGuide: boolean;
};
export type RouteGraphRoute = RouteNode & {
  description: string | null;
  walkingSpeedKmh: number;
  updatedAt: Date;
  usedInTrips: number;
  /** Ruta curada del catálogo (solo lectura). */
  curated: boolean;
};
export type RouteGraph = { routes: RouteGraphRoute[]; places: RoutePlace[] };
export type RouteSummary = {
  id: string;
  name: string;
  description: string | null;
  placeCount: number;
  hasChildren: boolean;
  totalMinutes: number;
  usedInRoutes: number;
  usedInTrips: number;
  curated: boolean;
};
export type RouteTreeItem =
  | { kind: "place"; place: RoutePlace }
  | {
      kind: "route";
      route: { id: string; name: string; totalMinutes: number; places: RoutePlace[] };
    };
export type RouteUsage = {
  routes: { id: string; name: string }[];
  trips: { id: string; name: string }[];
};
export type RouteTree = {
  id: string;
  name: string;
  description: string | null;
  walkingSpeedKmh: number;
  items: RouteTreeItem[];
  stops: RoutePlace[];
  walkMinutes: number;
  visitMinutes: number;
  totalMinutes: number;
  usage: RouteUsage;
  curated: boolean;
};
export type RouteEditorData = {
  places: RoutePlace[];
  routes: RouteNode[];
  current: {
    id: string;
    name: string;
    description: string | null;
    items: RouteItemRef[];
  } | null;
};
export type RouteWriteInput = {
  name: string;
  description: string | null;
  items: RouteItemRef[];
};
export type RouteWriteResult = { ok: true; id: string } | { ok: false; error: string };
export type RouteDeleteResult =
  | { ok: true }
  | { ok: false; error: string; usage?: RouteUsage };

type Db = ReturnType<typeof getDb>;

function isUuid(id: string): boolean {
  return z.uuid().safeParse(id).success;
}

/** Propias del usuario + curadas del catálogo. */
function visibleRoutes(userId: string) {
  return or(eq(routes.userId, userId), isNull(routes.userId));
}

function routesQuery(db: Db, userId: string) {
  // Subconsultas en campos del select: usar el query builder, no sql`` con columnas (ver #35).
  const tripsUsing = db
    .select({ n: count() })
    .from(tripItems)
    .innerJoin(trips, eq(trips.id, tripItems.tripId))
    .where(and(eq(tripItems.routeId, routes.id), eq(trips.userId, userId)));
  const usedInTrips = sql<number>`(${tripsUsing})`.mapWith(Number);
  return db
    .select({
      id: routes.id,
      userId: routes.userId,
      name: routes.name,
      description: routes.description,
      walkingSpeedKmh: routes.walkingSpeedKmh,
      updatedAt: routes.updatedAt,
      usedInTrips,
    })
    .from(routes)
    .where(visibleRoutes(userId))
    .orderBy(desc(routes.updatedAt), asc(routes.id))
    .limit(MAX_ROUTES);
}

function itemsQuery(db: Db, userId: string) {
  return db
    .select({
      routeId: routeItems.routeId,
      position: routeItems.position,
      placeId: routeItems.placeId,
      childRouteId: routeItems.childRouteId,
    })
    .from(routeItems)
    .innerJoin(routes, eq(routes.id, routeItems.routeId))
    .where(visibleRoutes(userId))
    .orderBy(asc(routeItems.routeId), asc(routeItems.position));
}

function placesQuery(db: Db, userId: string, scope: "referenced" | "all") {
  const hasGuide = hasGuideExpr(db);
  const base = db
    .select({
      id: places.id,
      name: places.name,
      lat: places.lat,
      lng: places.lng,
      estimatedVisitMinutes: places.estimatedVisitMinutes,
      hasGuide,
    })
    .from(places);
  // Subconsultas con el query builder: califica las columnas en joins (ver #35).
  const referencedIds = db
    .select({ id: routeItems.placeId })
    .from(routeItems)
    .innerJoin(routes, eq(routes.id, routeItems.routeId))
    .where(visibleRoutes(userId));
  if (scope === "all") {
    return base
      .where(
        or(
          inArray(
            places.id,
            db
              .select({ id: userPlaces.placeId })
              .from(userPlaces)
              .where(eq(userPlaces.userId, userId)),
          ),
          inArray(places.id, referencedIds),
          sql`${hasGuide}`,
        ),
      )
      .orderBy(asc(places.name), asc(places.id))
      .limit(MAX_EDITOR_PLACES);
  }
  return base
    .where(inArray(places.id, referencedIds))
    .orderBy(asc(places.name), asc(places.id));
}

function tripsUsingQuery(db: Db, userId: string, routeId: string) {
  return db
    .selectDistinct({ id: trips.id, name: trips.name })
    .from(tripItems)
    .innerJoin(trips, eq(trips.id, tripItems.tripId))
    .where(and(eq(tripItems.routeId, routeId), eq(trips.userId, userId)))
    .orderBy(asc(trips.name));
}

type RouteRow = Awaited<ReturnType<typeof routesQuery>>[number];
type ItemRow = Awaited<ReturnType<typeof itemsQuery>>[number];
type PlaceRow = Awaited<ReturnType<typeof placesQuery>>[number];

function assembleGraph(
  routeRows: RouteRow[],
  itemRows: ItemRow[],
  placeRows: PlaceRow[],
): RouteGraph {
  const itemsByRoute = new Map<string, RouteItemRef[]>();
  for (const row of itemRows) {
    let ref: RouteItemRef | null = null;
    if (row.placeId) ref = { kind: "place", placeId: row.placeId };
    else if (row.childRouteId) ref = { kind: "route", routeId: row.childRouteId };
    if (!ref) continue;
    const list = itemsByRoute.get(row.routeId) ?? [];
    list.push(ref);
    itemsByRoute.set(row.routeId, list);
  }
  return {
    routes: routeRows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      walkingSpeedKmh: r.walkingSpeedKmh,
      updatedAt: r.updatedAt,
      usedInTrips: r.usedInTrips,
      curated: r.userId === null,
      items: itemsByRoute.get(r.id) ?? [],
    })),
    places: placeRows.map((p) => ({
      id: p.id,
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      visitMinutes: p.estimatedVisitMinutes,
      hasGuide: p.hasGuide,
    })),
  };
}

async function loadGraph(userId: string, scope: "referenced" | "all"): Promise<RouteGraph> {
  const db = getDb();
  const [r, i, p] = await db.batch([
    routesQuery(db, userId),
    itemsQuery(db, userId),
    placesQuery(db, userId, scope),
  ]);
  return assembleGraph(r, i, p);
}

function durationOf(routeId: string, graph: RouteGraph) {
  const route = graph.routes.find((r) => r.id === routeId);
  return estimateRouteMinutes(
    routeId,
    graph.routes,
    graph.places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, visitMinutes: p.visitMinutes })),
    route ? { walkingSpeedKmh: route.walkingSpeedKmh } : {},
  );
}

function parentsOf(routeId: string, graph: RouteGraph): { id: string; name: string }[] {
  return graph.routes
    .filter((r) => r.items.some((i) => i.kind === "route" && i.routeId === routeId))
    .map((r) => ({ id: r.id, name: r.name }));
}

function stopsOf(routeId: string, graph: RouteGraph): RoutePlace[] {
  const byId = new Map(graph.places.map((p) => [p.id, p]));
  const out: RoutePlace[] = [];
  for (const s of flattenRoute(routeId, graph.routes).stops) {
    const p = byId.get(s.placeId);
    if (p) out.push(p);
  }
  return out;
}

function errorCode(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "string") return code;
    current = cause;
  }
  return null;
}

function writeErrorMessage(err: unknown): string {
  console.error(err);
  const nesting = routeNestingErrorMessage(err);
  if (nesting) return nesting;
  switch (errorCode(err)) {
    case "23505":
      return "La ruta repite un lugar o una ruta.";
    case "23503":
      return "Uno de los lugares o rutas ya no existe.";
    case "40P01":
      return "Otra edición de rutas se cruzó con esta. Intenta de nuevo.";
    default:
      return "No se pudo guardar la ruta. Intenta de nuevo.";
  }
}

// Carrera conocida: validateWrite (un db.batch de lectura) y la escritura de createRoute/updateRoute
// (otro db.batch) son transacciones distintas, porque neon-http no tiene transacciones interactivas.
// Entre ambas, otra pestaña puede cambiar el grafo. La integridad la garantiza la DB, no esta
// validación: FK restrict (23503), únicos (23505), check route_items_not_self, trigger de
// anidamiento RB001–RB003 (serializado por usuario con advisory lock) y triggers de propiedad
// RB004 (drizzle/0001 y 0002). writeErrorMessage traduce esos errores. En el peor caso, el usuario
// ve un error; nunca quedan datos inconsistentes. Dos pestañas editando la misma ruta: gana la
// última escritura. El advisory lock del trigger de anidamiento se retiene hasta el final de la
// transacción: en un caso raro (`updateRoute` que borra ítems y anida mientras otra transacción
// anida la misma ruta) Postgres aborta una con `40P01` (deadlock); se traduce a un mensaje de reintento.
/** Devuelve un mensaje de error o `null` si el borrador es válido para este usuario. */
async function validateWrite(
  userId: string,
  routeId: string | null,
  input: RouteWriteInput,
): Promise<string | null> {
  const db = getDb();
  const placeIds = [
    ...new Set(input.items.flatMap((i) => (i.kind === "place" ? [i.placeId] : []))),
  ];
  const existingPlaces = db
    .select({ id: places.id })
    .from(places)
    .where(placeIds.length > 0 ? inArray(places.id, placeIds) : sql`false`);
  const [r, i, existing] = await db.batch([
    routesQuery(db, userId),
    itemsQuery(db, userId),
    existingPlaces,
  ]);
  const graph = assembleGraph(r, i, []);
  // Solo las rutas propias se editan y anidan; las curadas son de solo lectura.
  const own = graph.routes.filter((x) => !x.curated);

  if (routeId && !own.some((x) => x.id === routeId)) return "La ruta no existe.";

  const existingIds = new Set(existing.map((p) => p.id));
  if (placeIds.some((id) => !existingIds.has(id))) return "Uno de los lugares no existe.";

  const ownIds = new Set(own.map((x) => x.id));
  for (const item of input.items) {
    if (item.kind === "route" && !ownIds.has(item.routeId)) {
      return "Una de las rutas no existe o no es tuya.";
    }
  }

  const { graph: simulated } = buildDraftGraph(
    own.map(({ id, name, items }) => ({ id, name, items })),
    routeId ?? crypto.randomUUID(),
    input.name,
    input.items,
  );
  const errors = validateRouteGraph(simulated, { maxDepth: 1 });
  return errors.length > 0 ? errors[0].message : null;
}

function itemValues(routeId: string, items: RouteItemRef[]) {
  return items.map((it, position) => ({
    routeId,
    position,
    placeId: it.kind === "place" ? it.placeId : null,
    childRouteId: it.kind === "route" ? it.routeId : null,
  }));
}

export async function listRoutes(userId: string): Promise<RouteSummary[]> {
  const graph = await loadGraph(userId, "referenced");
  return graph.routes.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    placeCount: flattenRoute(r.id, graph.routes).stops.length,
    hasChildren: r.items.some((i) => i.kind === "route"),
    totalMinutes: durationOf(r.id, graph).totalMinutes,
    usedInRoutes: parentsOf(r.id, graph).length,
    usedInTrips: r.usedInTrips,
    curated: r.curated,
  }));
}

/** Contrato para RB-13: rutas pedidas (propias o curadas) + sus hijas directas y los lugares que usan. */
export async function getRouteGraph(userId: string, ids: string[]): Promise<RouteGraph> {
  const wanted = new Set(ids.filter(isUuid));
  const graph = await loadGraph(userId, "referenced");
  const keep = new Set<string>();
  for (const r of graph.routes) {
    if (!wanted.has(r.id)) continue;
    keep.add(r.id);
    for (const item of r.items) if (item.kind === "route") keep.add(item.routeId);
  }
  const kept = graph.routes.filter((r) => keep.has(r.id));
  const placeIds = new Set(
    kept.flatMap((r) => r.items.flatMap((i) => (i.kind === "place" ? [i.placeId] : []))),
  );
  return { routes: kept, places: graph.places.filter((p) => placeIds.has(p.id)) };
}

export async function getRouteTree(userId: string, id: string): Promise<RouteTree | null> {
  if (!isUuid(id)) return null;
  const db = getDb();
  const [r, i, p, tripRows] = await db.batch([
    routesQuery(db, userId),
    itemsQuery(db, userId),
    placesQuery(db, userId, "referenced"),
    tripsUsingQuery(db, userId, id),
  ]);
  const graph = assembleGraph(r, i, p);
  const route = graph.routes.find((x) => x.id === id);
  if (!route) return null;

  const placesById = new Map(graph.places.map((x) => [x.id, x]));
  const items: RouteTreeItem[] = [];
  for (const item of route.items) {
    if (item.kind === "place") {
      const place = placesById.get(item.placeId);
      if (place) items.push({ kind: "place", place });
    } else {
      const child = graph.routes.find((x) => x.id === item.routeId);
      if (!child) continue;
      items.push({
        kind: "route",
        route: {
          id: child.id,
          name: child.name,
          totalMinutes: durationOf(child.id, graph).totalMinutes,
          places: stopsOf(child.id, graph),
        },
      });
    }
  }
  const duration = durationOf(id, graph);
  return {
    id: route.id,
    name: route.name,
    description: route.description,
    walkingSpeedKmh: route.walkingSpeedKmh,
    items,
    stops: stopsOf(id, graph),
    walkMinutes: duration.walkMinutes,
    visitMinutes: duration.visitMinutes,
    totalMinutes: duration.totalMinutes,
    usage: { routes: parentsOf(id, graph), trips: tripRows },
    curated: route.curated,
  };
}

// Nota: los lugares fuera del tope MAX_EDITOR_PLACES no se ven en el editor.
// Editar exige ruta propia (una curada responde null → 404). `includeCatalog` (solo viajes)
// incluye también las rutas curadas entre las seleccionables.
export async function getRouteEditorData(
  userId: string,
  routeId: string | null,
  opts: { includeCatalog?: boolean } = {},
): Promise<RouteEditorData | null> {
  if (routeId !== null && !isUuid(routeId)) return null;
  const graph = await loadGraph(userId, "all");
  let current: RouteEditorData["current"] = null;
  if (routeId !== null) {
    const found = graph.routes.find((r) => r.id === routeId);
    if (!found || found.curated) return null;
    current = {
      id: found.id,
      name: found.name,
      description: found.description,
      items: [...found.items],
    };
  }
  return {
    places: graph.places,
    routes: (opts.includeCatalog ? graph.routes : graph.routes.filter((r) => !r.curated)).map(
      ({ id, name, items }) => ({ id, name, items }),
    ),
    current,
  };
}

export async function createRoute(
  userId: string,
  input: RouteWriteInput,
): Promise<RouteWriteResult> {
  const invalid = await validateWrite(userId, null, input);
  if (invalid) return { ok: false, error: invalid };
  const id = crypto.randomUUID();
  const db = getDb();
  try {
    await db.batch([
      db.insert(routes).values({ id, userId, name: input.name, description: input.description }),
      db.insert(routeItems).values(itemValues(id, input.items)),
    ]);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: writeErrorMessage(err) };
  }
}

export async function updateRoute(
  userId: string,
  id: string,
  input: RouteWriteInput,
): Promise<RouteWriteResult> {
  if (!isUuid(id)) return { ok: false, error: "La ruta no existe." };
  const invalid = await validateWrite(userId, id, input);
  if (invalid) return { ok: false, error: invalid };
  const db = getDb();
  const owned = db
    .select({ id: routes.id })
    .from(routes)
    .where(and(eq(routes.id, id), eq(routes.userId, userId)));
  try {
    await db.batch([
      db
        .update(routes)
        .set({ name: input.name, description: input.description, updatedAt: new Date() })
        .where(and(eq(routes.id, id), eq(routes.userId, userId))),
      db
        .delete(routeItems)
        .where(and(eq(routeItems.routeId, id), inArray(routeItems.routeId, owned))),
      db.insert(routeItems).values(itemValues(id, input.items)),
    ]);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: writeErrorMessage(err) };
  }
}

function usageMessage(usage: RouteUsage): string {
  const quote = (names: string[]) => names.map((n) => `«${n}»`).join(", ");
  const parts: string[] = [];
  if (usage.routes.length > 0) parts.push(`las rutas ${quote(usage.routes.map((r) => r.name))}`);
  if (usage.trips.length > 0) parts.push(`los viajes ${quote(usage.trips.map((t) => t.name))}`);
  return `No se puede borrar: se usa en ${parts.join(" y ")}`;
}

export async function deleteRoute(userId: string, id: string): Promise<RouteDeleteResult> {
  if (!isUuid(id)) return { ok: false, error: "La ruta no existe." };
  const db = getDb();
  const [found, parents, tripRows] = await db.batch([
    db
      .select({ id: routes.id })
      .from(routes)
      .where(and(eq(routes.id, id), eq(routes.userId, userId))),
    db
      .select({ id: routes.id, name: routes.name })
      .from(routeItems)
      .innerJoin(routes, eq(routes.id, routeItems.routeId))
      .where(and(eq(routeItems.childRouteId, id), eq(routes.userId, userId))),
    tripsUsingQuery(db, userId, id),
  ]);
  if (found.length === 0) return { ok: false, error: "La ruta no existe." };
  if (parents.length > 0 || tripRows.length > 0) {
    const usage: RouteUsage = { routes: parents, trips: tripRows };
    return { ok: false, error: usageMessage(usage), usage };
  }
  try {
    await db.delete(routes).where(and(eq(routes.id, id), eq(routes.userId, userId)));
    return { ok: true };
  } catch (err) {
    console.error(err);
    if (errorCode(err) === "23503") {
      return { ok: false, error: "No se puede borrar: la ruta se usa en otra ruta o viaje." };
    }
    return { ok: false, error: "No se pudo borrar la ruta. Intenta de nuevo." };
  }
}
