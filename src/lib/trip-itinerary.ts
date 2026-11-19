import {
  DEFAULT_DETOUR_FACTOR,
  DEFAULT_WALKING_SPEED_KMH,
  bboxContains,
  haversineMeters,
  walkMinutes,
  type BBox,
  type LatLng,
} from "./geo.ts";
import type { Bbox } from "./map-types.ts";
import { flattenRoute, type RouteNode, type TripItemRef } from "./route-tree.ts";
import { planTrip, type PlanItem, type PlanStop } from "./trip-planner.ts";

export type ItineraryPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  visitMinutes: number;
  hasGuide: boolean;
};
export type PlacesById = ReadonlyMap<string, ItineraryPlace>;
export type ItineraryEntryStop = {
  place: ItineraryPlace;
  /** Número global 1..n; si `duplicate`, el número de su primera aparición. */
  number: number;
  duplicate: boolean;
  /** Caminata desde la parada contada anterior (o la partida). 0 si duplicate o si es la primera sin partida. */
  walkFromPrevMinutes: number;
  metersFromPrev: number;
};
export type ItineraryEntry = {
  key: string;
  item: TripItemRef;
  kind: "place" | "route";
  name: string;
  stops: ItineraryEntryStop[];
  /** walkFromPrevMinutes de su primera parada no duplicada (0 si no hay). */
  walkInMinutes: number;
  /** Σ visitMinutes de sus paradas no duplicadas + Σ walkFromPrev de esas paradas excepto la primera. */
  minutes: number;
};
export type Itinerary = {
  entries: ItineraryEntry[];
  stops: ItineraryPlace[];
  totalWalkMinutes: number;
  totalVisitMinutes: number;
  totalMinutes: number;
  duplicates: { placeId: string; name: string; number: number }[];
  missingCount: number;
};
export type ItineraryOptions = {
  start?: LatLng | null;
  walkingSpeedKmh?: number;
  detourFactor?: number;
};

export function itemKey(item: TripItemRef): string {
  return item.kind === "place" ? `place:${item.placeId}` : `route:${item.routeId}`;
}

export function toGeoBBox(bbox: Bbox): BBox {
  return { west: bbox[0], south: bbox[1], east: bbox[2], north: bbox[3] };
}

export function placesInBbox<T extends { lat: number; lng: number }>(
  places: readonly T[],
  bbox: Bbox | null,
): T[] {
  if (!bbox) return [...places];
  const box = toGeoBBox(bbox);
  return places.filter((p) => bboxContains(box, p));
}

export function routesInBbox(
  routes: readonly RouteNode[],
  placesById: PlacesById,
  bbox: Bbox | null,
): string[] {
  const box = bbox ? toGeoBBox(bbox) : null;
  return routes
    .filter((r) =>
      flattenRoute(r.id, routes).stops.some((s) => {
        const p = placesById.get(s.placeId);
        return p !== undefined && (box === null || bboxContains(box, p));
      }),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .map((r) => r.id);
}

export function toPlanItems(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
  placesById: PlacesById,
): { planItems: PlanItem[]; unknown: TripItemRef[]; empty: TripItemRef[] } {
  const planItems: PlanItem[] = [];
  const unknown: TripItemRef[] = [];
  const empty: TripItemRef[] = [];
  for (const item of items) {
    if (item.kind === "place") {
      const p = placesById.get(item.placeId);
      if (!p) unknown.push(item);
      else {
        planItems.push({
          kind: "place",
          id: itemKey(item),
          lat: p.lat,
          lng: p.lng,
          visitMinutes: p.visitMinutes,
        });
      }
      continue;
    }
    const stops: PlanStop[] = [];
    for (const s of flattenRoute(item.routeId, routes).stops) {
      const p = placesById.get(s.placeId);
      if (p) stops.push({ placeId: p.id, lat: p.lat, lng: p.lng, visitMinutes: p.visitMinutes });
    }
    if (stops.length === 0) empty.push(item);
    else planItems.push({ kind: "block", id: itemKey(item), stops });
  }
  return { planItems, unknown, empty };
}

export function optimizeTrip(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
  placesById: PlacesById,
  opts: { start?: LatLng | null; budgetMinutes?: number; walkingSpeedKmh?: number },
): { items: TripItemRef[]; excluded: TripItemRef[] } {
  const { planItems, unknown, empty } = toPlanItems(items, routes, placesById);
  const byKey = new Map(items.map((i) => [itemKey(i), i]));
  const plan = planTrip({
    items: planItems,
    start: opts.start ?? undefined,
    budgetMinutes: opts.budgetMinutes,
    walkingSpeedKmh: opts.walkingSpeedKmh,
  });
  const back = (ids: string[]) =>
    ids.flatMap((id) => {
      const ref = byKey.get(id);
      return ref ? [ref] : [];
    });
  return {
    items: [...back(plan.orderedItemIds), ...unknown, ...empty],
    excluded: back(plan.excludedItemIds),
  };
}

export function buildItinerary(
  items: readonly TripItemRef[],
  routes: readonly RouteNode[],
  placesById: PlacesById,
  opts: ItineraryOptions = {},
): Itinerary {
  const speed = opts.walkingSpeedKmh ?? DEFAULT_WALKING_SPEED_KMH;
  const detour = opts.detourFactor ?? DEFAULT_DETOUR_FACTOR;
  const routesById = new Map(routes.map((r) => [r.id, r]));
  const numbers = new Map<string, number>();
  let prev: LatLng | null = opts.start ?? null;
  let missingCount = 0;
  let totalWalk = 0;
  let totalVisit = 0;
  const stopsOut: ItineraryPlace[] = [];
  const duplicates: Itinerary["duplicates"] = [];
  const dupSeen = new Set<string>();
  const entries: ItineraryEntry[] = [];

  for (const item of items) {
    let placeIds: string[];
    let name: string;
    if (item.kind === "place") {
      placeIds = [item.placeId];
      name = placesById.get(item.placeId)?.name ?? "Lugar desconocido";
    } else {
      placeIds = flattenRoute(item.routeId, routes).stops.map((s) => s.placeId);
      name = routesById.get(item.routeId)?.name ?? "Ruta desconocida";
    }
    const entryStops: ItineraryEntryStop[] = [];
    for (const placeId of placeIds) {
      const place = placesById.get(placeId);
      if (!place) {
        missingCount++;
        continue;
      }
      const existing = numbers.get(placeId);
      if (existing !== undefined) {
        entryStops.push({
          place,
          number: existing,
          duplicate: true,
          walkFromPrevMinutes: 0,
          metersFromPrev: 0,
        });
        if (!dupSeen.has(placeId)) {
          dupSeen.add(placeId);
          duplicates.push({ placeId, name: place.name, number: existing });
        }
        continue;
      }
      const number = numbers.size + 1;
      numbers.set(placeId, number);
      const meters = prev ? haversineMeters(prev, place) : 0;
      const walk = walkMinutes(meters, speed, detour);
      prev = place;
      totalWalk += walk;
      totalVisit += place.visitMinutes;
      stopsOut.push(place);
      entryStops.push({
        place,
        number,
        duplicate: false,
        walkFromPrevMinutes: walk,
        metersFromPrev: meters,
      });
    }
    const counted = entryStops.filter((s) => !s.duplicate);
    const walkInMinutes = counted[0]?.walkFromPrevMinutes ?? 0;
    let minutes = 0;
    counted.forEach((s, i) => {
      minutes += s.place.visitMinutes + (i === 0 ? 0 : s.walkFromPrevMinutes);
    });
    entries.push({
      key: itemKey(item),
      item,
      kind: item.kind,
      name,
      stops: entryStops,
      walkInMinutes,
      minutes,
    });
  }

  return {
    entries,
    stops: stopsOut,
    totalWalkMinutes: totalWalk,
    totalVisitMinutes: totalVisit,
    totalMinutes: totalWalk + totalVisit,
    duplicates,
    missingCount,
  };
}

export function draftToTripItems(
  draft: readonly { kind: "place" | "route"; id: string }[],
  placeIds: ReadonlySet<string>,
  routeIds: ReadonlySet<string>,
): { items: TripItemRef[]; dropped: number } {
  const items: TripItemRef[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const d of draft) {
    const known = d.kind === "place" ? placeIds.has(d.id) : routeIds.has(d.id);
    const key = `${d.kind}:${d.id}`;
    if (!known || seen.has(key)) {
      dropped++;
      continue;
    }
    seen.add(key);
    items.push(d.kind === "place" ? { kind: "place", placeId: d.id } : { kind: "route", routeId: d.id });
  }
  return { items, dropped };
}
