import { flattenTrip, type RouteNode, type TripItemRef } from "./route-tree.ts";
import type { ItineraryPlace, PlacesById } from "./trip-itinerary.ts";

export type RunVisitStatus = "visited" | "skipped";
export type RunVisit = {
  id: string;
  placeId: string;
  status: RunVisitStatus;
  visitedAt: Date;
  notes: string | null;
};
export type StopStatus = "pending" | RunVisitStatus;
export type StopState = { placeId: string; status: StopStatus };
export type RunStop = {
  place: ItineraryPlace;
  /** 1..n en orden aplanado (sólo paradas incluidas). */
  number: number;
  /** `route:<path[0]>` o `place:<placeId>`. */
  groupKey: string;
  /** Nombres de la ruta unidos con " › "; null si es un lugar suelto. */
  routeLabel: string | null;
  status: StopStatus;
  /** Última visita de esa parada en el viaje. */
  visit: RunVisit | null;
};
export type RunGroup = {
  key: string;
  kind: "place" | "route";
  name: string;
  stops: RunStop[];
  visitedCount: number;
};
export type TripRun = {
  stops: RunStop[];
  groups: RunGroup[];
  currentPlaceId: string | null;
  visitedCount: number;
  doneCount: number;
  completed: boolean;
};

export function tripStopIds(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
): string[] {
  return flattenTrip(items, routes).stops.map((s) => s.placeId);
}

/** La última visita por lugar; en empate gana la posterior en el array. */
export function latestVisitByPlace(visits: readonly RunVisit[]): Map<string, RunVisit> {
  const map = new Map<string, RunVisit>();
  for (const v of visits) {
    const prev = map.get(v.placeId);
    if (!prev || v.visitedAt.getTime() >= prev.visitedAt.getTime()) map.set(v.placeId, v);
  }
  return map;
}

export function withStatuses(
  stopIds: readonly string[],
  visits: readonly RunVisit[],
): StopState[] {
  const latest = latestVisitByPlace(visits);
  return stopIds.map((placeId) => ({
    placeId,
    status: latest.get(placeId)?.status ?? "pending",
  }));
}

/** Primera pendiente después de `fromPlaceId`, dando la vuelta al inicio. */
export function nextPendingPlaceId(
  stops: readonly StopState[],
  fromPlaceId: string | null,
): string | null {
  const i = fromPlaceId === null ? -1 : stops.findIndex((s) => s.placeId === fromPlaceId);
  for (let k = i + 1; k < stops.length; k++) {
    if (stops[k].status === "pending") return stops[k].placeId;
  }
  for (let k = 0; k < i; k++) {
    if (stops[k].status === "pending") return stops[k].placeId;
  }
  return null;
}

export function resolveCurrentPlaceId(
  stops: readonly StopState[],
  saved: string | null,
): string | null {
  if (saved !== null && stops.some((s) => s.placeId === saved)) return saved;
  const pending = nextPendingPlaceId(stops, null);
  if (pending) return pending;
  return stops.length > 0 ? stops[stops.length - 1].placeId : null;
}

/** Paradas con guía anterior/siguiente respecto a la actual; sin vuelta. */
export function guidedNeighbors(
  stopIds: readonly string[],
  currentPlaceId: string | null,
  guided: ReadonlySet<string>,
): { previous: string | null; next: string | null } {
  const i = currentPlaceId === null ? -1 : stopIds.indexOf(currentPlaceId);
  let previous: string | null = null;
  for (let k = i - 1; k >= 0; k--) {
    if (guided.has(stopIds[k])) {
      previous = stopIds[k];
      break;
    }
  }
  let next: string | null = null;
  for (let k = i + 1; k < stopIds.length; k++) {
    if (guided.has(stopIds[k])) {
      next = stopIds[k];
      break;
    }
  }
  return { previous, next };
}

export function buildTripRun(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
  placesById: PlacesById,
  visits: readonly RunVisit[],
  savedCurrentPlaceId: string | null,
): TripRun {
  const flat = flattenTrip(items, routes).stops;
  const routeNames = new Map(routes.map((r) => [r.id, r.name]));
  const latest = latestVisitByPlace(visits);

  const stops: RunStop[] = [];
  for (const s of flat) {
    const place = placesById.get(s.placeId);
    if (!place) continue;
    const visit = latest.get(s.placeId) ?? null;
    stops.push({
      place,
      number: stops.length + 1,
      groupKey: s.path.length ? `route:${s.path[0]}` : `place:${s.placeId}`,
      routeLabel: s.path.length
        ? s.path.map((id) => routeNames.get(id) ?? "Ruta").join(" › ")
        : null,
      status: visit?.status ?? "pending",
      visit,
    });
  }

  const groups: RunGroup[] = [];
  for (const stop of stops) {
    const last = groups[groups.length - 1];
    if (last && last.key === stop.groupKey) {
      last.stops.push(stop);
      continue;
    }
    const isRoute = stop.groupKey.startsWith("route:");
    groups.push({
      key: stop.groupKey,
      kind: isRoute ? "route" : "place",
      name: isRoute
        ? (routeNames.get(stop.groupKey.slice("route:".length)) ?? "Ruta")
        : stop.place.name,
      stops: [stop],
      visitedCount: 0,
    });
  }
  for (const g of groups) g.visitedCount = g.stops.filter((s) => s.status === "visited").length;

  const currentPlaceId = resolveCurrentPlaceId(
    stops.map((s) => ({ placeId: s.place.id, status: s.status })),
    savedCurrentPlaceId,
  );
  const visitedCount = stops.filter((s) => s.status === "visited").length;
  const doneCount = stops.filter((s) => s.status !== "pending").length;
  return {
    stops,
    groups,
    currentPlaceId,
    visitedCount,
    doneCount,
    completed: stops.length > 0 && doneCount === stops.length,
  };
}
