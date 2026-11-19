import {
  DEFAULT_DETOUR_FACTOR,
  DEFAULT_WALKING_SPEED_KMH,
  haversineMeters,
  walkMinutes,
} from "./geo.ts";
import { flattenRoute } from "./route-tree.ts";
import type { RouteNode } from "./route-tree.ts";

export type DurationOptions = { walkingSpeedKmh?: number; detourFactor?: number };
export type DurationStop = { lat: number; lng: number; visitMinutes: number };
export type DurationLeg = {
  fromIndex: number;
  toIndex: number;
  meters: number;
  walkMinutes: number;
};
export type DurationEstimate = {
  walkMinutes: number;
  visitMinutes: number;
  totalMinutes: number;
  legs: DurationLeg[];
};
export type DurationPlace = {
  id: string;
  lat: number;
  lng: number;
  visitMinutes: number;
};
export type RouteDurationEstimate = DurationEstimate & {
  placeIds: string[];
  missingPlaceIds: string[];
  missingRouteIds: string[];
};

/** Duración (caminata + visitas) de una secuencia ordenada de paradas. */
export function estimateStopsMinutes(
  stops: readonly DurationStop[],
  opts: DurationOptions = {},
): DurationEstimate {
  const speed = opts.walkingSpeedKmh ?? DEFAULT_WALKING_SPEED_KMH;
  const detour = opts.detourFactor ?? DEFAULT_DETOUR_FACTOR;
  const legs: DurationLeg[] = [];
  let walk = 0;
  let visit = 0;
  for (let i = 0; i < stops.length; i++) {
    visit += stops[i].visitMinutes;
    if (i < stops.length - 1) {
      const meters = haversineMeters(stops[i], stops[i + 1]);
      const w = walkMinutes(meters, speed, detour);
      legs.push({ fromIndex: i, toIndex: i + 1, meters, walkMinutes: w });
      walk += w;
    }
  }
  return {
    walkMinutes: walk,
    visitMinutes: visit,
    totalMinutes: walk + visit,
    legs,
  };
}

/** Duración estimada de una ruta (aplanada, incluyendo rutas hijas). */
export function estimateRouteMinutes(
  routeId: string,
  routes: readonly RouteNode[],
  places: readonly DurationPlace[],
  opts: DurationOptions = {},
): RouteDurationEstimate {
  const flat = flattenRoute(routeId, routes);
  const byId = new Map(places.map((p) => [p.id, p]));
  const used: DurationPlace[] = [];
  const missingPlaceIds: string[] = [];
  for (const stop of flat.stops) {
    const p = byId.get(stop.placeId);
    if (p) {
      used.push(p);
    } else if (!missingPlaceIds.includes(stop.placeId)) {
      missingPlaceIds.push(stop.placeId);
    }
  }
  return {
    ...estimateStopsMinutes(used, opts),
    placeIds: used.map((p) => p.id),
    missingPlaceIds,
    missingRouteIds: flat.missingRouteIds,
  };
}
