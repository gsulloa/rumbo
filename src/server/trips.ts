import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { hasGuideExpr } from "@/server/place-flags";
import { places, tripItems, trips, visits, type Bbox } from "@/db/schema";
import { buildItinerary, type ItineraryPlace } from "@/lib/trip-itinerary";
import type { LatLng } from "@/lib/map-types";
import { flattenTrip, type RouteNode, type TripItemRef } from "@/lib/route-tree";
import { getRouteEditorData, getRouteGraph, type RouteGraphRoute } from "@/server/routes";

// `userId` siempre viene de `requireUser()`; `trip_items` no tiene `user_id`:
// siempre con join/subconsulta a `trips` filtrado por usuario. Los lugares son catálogo común (sin
// filtro de usuario); las rutas de un viaje son propias o curadas (vía `getRouteGraph`).

const MAX_TRIPS = 100;

export type TripDestination = { name: string; lat: number; lng: number; bbox: Bbox | null };
export type TripWriteInput = {
  name: string;
  destination: TripDestination;
  availableMinutes: number;
  start: LatLng | null;
  items: TripItemRef[];
};
export type TripWriteResult = { ok: true; id: string } | { ok: false; error: string };
export type TripDeleteResult = { ok: true } | { ok: false; error: string };
export type TripSummary = {
  id: string;
  name: string;
  destinationName: string;
  stopCount: number;
  visitedCount: number;
  plannedTotalMinutes: number | null;
  updatedAt: Date;
};
export type TripPlace = ItineraryPlace & { visited: boolean };
export type TripDetail = {
  id: string;
  name: string;
  destination: TripDestination;
  availableMinutes: number;
  start: LatLng | null;
  walkingSpeedKmh: number;
  plannedTotalMinutes: number | null;
  updatedAt: Date;
  items: TripItemRef[];
  routes: RouteNode[];
  places: TripPlace[];
};
export type TripEditorData = {
  places: ItineraryPlace[];
  routes: RouteNode[];
  trip: {
    id: string;
    name: string;
    destination: TripDestination;
    availableMinutes: number;
    start: LatLng | null;
    items: TripItemRef[];
  } | null;
};

type Db = ReturnType<typeof getDb>;

function isUuid(id: string): boolean {
  return z.uuid().safeParse(id).success;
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
  switch (errorCode(err)) {
    case "23505":
      return "El viaje repite un lugar o una ruta.";
    case "23503":
      return "Uno de los lugares o rutas ya no existe.";
    case "23514":
      return "Algún dato está fuera de rango.";
    default:
      return "No se pudo guardar el viaje. Intenta de nuevo.";
  }
}

function toRef(row: { placeId: string | null; routeId: string | null }): TripItemRef | null {
  if (row.placeId) return { kind: "place", placeId: row.placeId };
  if (row.routeId) return { kind: "route", routeId: row.routeId };
  return null;
}

function itemValues(tripId: string, items: TripItemRef[]) {
  return items.map((it, position) => ({
    tripId,
    position,
    placeId: it.kind === "place" ? it.placeId : null,
    routeId: it.kind === "route" ? it.routeId : null,
  }));
}

function toRouteNodes(routes: readonly RouteGraphRoute[]): RouteNode[] {
  return routes.map(({ id, name, items }) => ({ id, name, items }));
}

function routeIdsOf(items: readonly TripItemRef[]): string[] {
  return [...new Set(items.flatMap((i) => (i.kind === "route" ? [i.routeId] : [])))];
}

function placeColumns(db: Db) {
  const hasGuide = hasGuideExpr(db);
  return db
    .select({
      id: places.id,
      name: places.name,
      lat: places.lat,
      lng: places.lng,
      estimatedVisitMinutes: places.estimatedVisitMinutes,
      hasGuide,
    })
    .from(places);
}

type PlaceRow = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  estimatedVisitMinutes: number;
  hasGuide: boolean;
};

function toItineraryPlace(p: PlaceRow): ItineraryPlace {
  return {
    id: p.id,
    name: p.name,
    lat: p.lat,
    lng: p.lng,
    visitMinutes: p.estimatedVisitMinutes,
    hasGuide: p.hasGuide,
  };
}

async function validateWrite(
  userId: string,
  tripId: string | null,
  input: TripWriteInput,
): Promise<{ error: string } | { plannedTotalMinutes: number }> {
  const db = getDb();
  const placeIds = [
    ...new Set(input.items.flatMap((i) => (i.kind === "place" ? [i.placeId] : []))),
  ];
  const routeIds = routeIdsOf(input.items);
  const [graph, placeRows, tripRows] = await Promise.all([
    routeIds.length > 0 ? getRouteGraph(userId, routeIds) : { routes: [], places: [] },
    placeColumns(db).where(placeIds.length > 0 ? inArray(places.id, placeIds) : sql`false`),
    tripId
      ? db
          .select({ id: trips.id })
          .from(trips)
          .where(and(eq(trips.id, tripId), eq(trips.userId, userId)))
          .limit(1)
      : Promise.resolve([{ id: "" }]),
  ]);
  if (tripId && tripRows.length === 0) return { error: "El viaje no existe." };
  const ownedPlaces = new Set(placeRows.map((p) => p.id));
  if (placeIds.some((id) => !ownedPlaces.has(id))) {
    return { error: "Uno de los lugares no existe." };
  }
  const ownedRoutes = new Set(graph.routes.map((r) => r.id));
  if (routeIds.some((id) => !ownedRoutes.has(id))) {
    return { error: "Una de las rutas no existe o no es tuya." };
  }
  const placesById = new Map<string, ItineraryPlace>();
  for (const p of graph.places) placesById.set(p.id, p);
  for (const p of placeRows) placesById.set(p.id, toItineraryPlace(p));
  const plannedTotalMinutes = Math.round(
    buildItinerary(input.items, toRouteNodes(graph.routes), placesById, { start: input.start })
      .totalMinutes,
  );
  return { plannedTotalMinutes };
}

export async function listTrips(userId: string): Promise<TripSummary[]> {
  const db = getDb();
  // Mismas filas que `tripRows`: acota items y visitas a los viajes que se listan.
  const topTripIds = db
    .select({ id: trips.id })
    .from(trips)
    .where(eq(trips.userId, userId))
    .orderBy(desc(trips.updatedAt), asc(trips.id))
    .limit(MAX_TRIPS);
  const [tripRows, itemRows, visitRows] = await db.batch([
    db
      .select({
        id: trips.id,
        name: trips.name,
        destinationName: trips.destinationName,
        plannedTotalMinutes: trips.plannedTotalMinutes,
        updatedAt: trips.updatedAt,
      })
      .from(trips)
      .where(eq(trips.userId, userId))
      .orderBy(desc(trips.updatedAt), asc(trips.id))
      .limit(MAX_TRIPS),
    db
      .select({
        tripId: tripItems.tripId,
        position: tripItems.position,
        placeId: tripItems.placeId,
        routeId: tripItems.routeId,
      })
      .from(tripItems)
      .innerJoin(trips, eq(trips.id, tripItems.tripId))
      .where(and(eq(trips.userId, userId), inArray(tripItems.tripId, topTripIds)))
      .orderBy(asc(tripItems.tripId), asc(tripItems.position)),
    db
      .selectDistinct({ tripId: visits.tripId, placeId: visits.placeId })
      .from(visits)
      .where(
        and(
          eq(visits.userId, userId),
          eq(visits.status, "visited"),
          inArray(visits.tripId, topTripIds),
        ),
      ),
  ]);

  const refsByTrip = new Map<string, TripItemRef[]>();
  for (const row of itemRows) {
    const ref = toRef(row);
    if (!ref) continue;
    const list = refsByTrip.get(row.tripId) ?? [];
    list.push(ref);
    refsByTrip.set(row.tripId, list);
  }
  const visitedByTrip = new Map<string, Set<string>>();
  for (const v of visitRows) {
    if (!v.tripId) continue;
    const set = visitedByTrip.get(v.tripId) ?? new Set<string>();
    set.add(v.placeId);
    visitedByTrip.set(v.tripId, set);
  }
  const routeIds = routeIdsOf([...refsByTrip.values()].flat());
  const graph = routeIds.length > 0 ? await getRouteGraph(userId, routeIds) : { routes: [], places: [] };

  return tripRows.map((t) => {
    const stops = flattenTrip(refsByTrip.get(t.id) ?? [], graph.routes).stops;
    const visited = visitedByTrip.get(t.id);
    return {
      id: t.id,
      name: t.name,
      destinationName: t.destinationName,
      stopCount: stops.length,
      visitedCount: visited ? stops.filter((s) => visited.has(s.placeId)).length : 0,
      plannedTotalMinutes: t.plannedTotalMinutes,
      updatedAt: t.updatedAt,
    };
  });
}

export async function getTripDetail(userId: string, id: string): Promise<TripDetail | null> {
  if (!isUuid(id)) return null;
  const db = getDb();
  const [tripRows, itemRows, looseRows, visitedRows] = await db.batch([
    db
      .select()
      .from(trips)
      .where(and(eq(trips.id, id), eq(trips.userId, userId)))
      .limit(1),
    db
      .select({ placeId: tripItems.placeId, routeId: tripItems.routeId })
      .from(tripItems)
      .innerJoin(trips, eq(trips.id, tripItems.tripId))
      .where(and(eq(tripItems.tripId, id), eq(trips.userId, userId)))
      .orderBy(asc(tripItems.position)),
    placeColumns(db).where(
      inArray(
        places.id,
        db
          .select({ id: tripItems.placeId })
          .from(tripItems)
          .where(
            inArray(
              tripItems.tripId,
              db
                .select({ id: trips.id })
                .from(trips)
                .where(and(eq(trips.id, id), eq(trips.userId, userId))),
            ),
          ),
      ),
    ),
    db
      .selectDistinct({ placeId: visits.placeId })
      .from(visits)
      .where(and(eq(visits.userId, userId), eq(visits.tripId, id), eq(visits.status, "visited"))),
  ]);
  const trip = tripRows[0];
  if (!trip) return null;

  const items = itemRows.flatMap((r) => {
    const ref = toRef(r);
    return ref ? [ref] : [];
  });
  const routeIds = routeIdsOf(items);
  const graph = routeIds.length > 0 ? await getRouteGraph(userId, routeIds) : { routes: [], places: [] };
  const visited = new Set(visitedRows.map((v) => v.placeId));
  const byId = new Map<string, ItineraryPlace>();
  for (const p of looseRows) byId.set(p.id, toItineraryPlace(p));
  for (const p of graph.places) if (!byId.has(p.id)) byId.set(p.id, p);

  return {
    id: trip.id,
    name: trip.name,
    destination: {
      name: trip.destinationName,
      lat: trip.destinationLat,
      lng: trip.destinationLng,
      bbox: trip.destinationBbox ?? null,
    },
    availableMinutes: trip.availableMinutes,
    start:
      trip.startLat !== null && trip.startLng !== null
        ? { lat: trip.startLat, lng: trip.startLng }
        : null,
    walkingSpeedKmh: trip.walkingSpeedKmh,
    plannedTotalMinutes: trip.plannedTotalMinutes,
    updatedAt: trip.updatedAt,
    items,
    routes: toRouteNodes(graph.routes),
    places: [...byId.values()].map((p) => ({ ...p, visited: visited.has(p.id) })),
  };
}

export async function getTripEditorData(
  userId: string,
  tripId: string | null,
): Promise<TripEditorData | null> {
  const [editor, detail] = await Promise.all([
    getRouteEditorData(userId, null, { includeCatalog: true }),
    tripId ? getTripDetail(userId, tripId) : Promise.resolve(null),
  ]);
  if (!editor) return null;
  if (tripId && !detail) return null;
  const byId = new Map<string, ItineraryPlace>();
  for (const p of editor.places) byId.set(p.id, p);
  for (const p of detail?.places ?? []) {
    if (!byId.has(p.id)) {
      byId.set(p.id, {
        id: p.id,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        visitMinutes: p.visitMinutes,
        hasGuide: p.hasGuide,
      });
    }
  }
  return {
    places: [...byId.values()],
    routes: editor.routes,
    trip: detail
      ? {
          id: detail.id,
          name: detail.name,
          destination: detail.destination,
          availableMinutes: detail.availableMinutes,
          start: detail.start,
          items: detail.items,
        }
      : null,
  };
}

export async function createTrip(userId: string, input: TripWriteInput): Promise<TripWriteResult> {
  const checked = await validateWrite(userId, null, input);
  if ("error" in checked) return { ok: false, error: checked.error };
  const id = crypto.randomUUID();
  const d = input.destination;
  const db = getDb();
  try {
    await db.batch([
      db.insert(trips).values({
        id,
        userId,
        name: input.name,
        destinationName: d.name,
        destinationLat: d.lat,
        destinationLng: d.lng,
        destinationBbox: d.bbox,
        availableMinutes: input.availableMinutes,
        startLat: input.start?.lat ?? null,
        startLng: input.start?.lng ?? null,
        plannedTotalMinutes: checked.plannedTotalMinutes,
      }),
      db.insert(tripItems).values(itemValues(id, input.items)),
    ]);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: writeErrorMessage(err) };
  }
}

export async function updateTrip(
  userId: string,
  id: string,
  input: TripWriteInput,
): Promise<TripWriteResult> {
  if (!isUuid(id)) return { ok: false, error: "El viaje no existe." };
  const checked = await validateWrite(userId, id, input);
  if ("error" in checked) return { ok: false, error: checked.error };
  const d = input.destination;
  const db = getDb();
  const owned = db
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.id, id), eq(trips.userId, userId)));
  try {
    await db.batch([
      db
        .update(trips)
        .set({
          name: input.name,
          destinationName: d.name,
          destinationLat: d.lat,
          destinationLng: d.lng,
          destinationBbox: d.bbox,
          availableMinutes: input.availableMinutes,
          startLat: input.start?.lat ?? null,
          startLng: input.start?.lng ?? null,
          plannedTotalMinutes: checked.plannedTotalMinutes,
          updatedAt: new Date(),
        })
        .where(and(eq(trips.id, id), eq(trips.userId, userId))),
      db.delete(tripItems).where(and(eq(tripItems.tripId, id), inArray(tripItems.tripId, owned))),
      db.insert(tripItems).values(itemValues(id, input.items)),
    ]);
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: writeErrorMessage(err) };
  }
}

export async function deleteTrip(userId: string, id: string): Promise<TripDeleteResult> {
  if (!isUuid(id)) return { ok: false, error: "El viaje no existe." };
  const db = getDb();
  try {
    const rows = await db
      .delete(trips)
      .where(and(eq(trips.id, id), eq(trips.userId, userId)))
      .returning({ id: trips.id });
    if (rows.length === 0) return { ok: false, error: "El viaje no existe." };
    return { ok: true };
  } catch (err) {
    console.error(err);
    return { ok: false, error: "No se pudo borrar el viaje. Intenta de nuevo." };
  }
}
