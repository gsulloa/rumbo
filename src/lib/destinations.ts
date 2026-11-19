import { z } from "zod";
import type { Bbox, LatLng } from "./map-types.ts";
import type { TripDraftDestination } from "./trip-draft.ts";

export type CuratedDestination = {
  id: string;
  name: string;
  country: string;
  center: LatLng;
  bbox: Bbox;
};

export const DEFAULT_DESTINATION_ID = "valencia";

/** Destinos frecuentes sin red. `bbox` = [west, south, east, north]. Valencia primero. */
export const CURATED_DESTINATIONS: readonly CuratedDestination[] = [
  { id: "valencia", name: "Valencia", country: "España", center: { lat: 39.4699, lng: -0.3763 }, bbox: [-0.432, 39.43, -0.32, 39.505] },
  { id: "madrid-centro", name: "Madrid centro", country: "España", center: { lat: 40.4168, lng: -3.7038 }, bbox: [-3.725, 40.405, -3.685, 40.43] },
  { id: "toledo", name: "Toledo", country: "España", center: { lat: 39.8628, lng: -4.0273 }, bbox: [-4.05, 39.85, -4.005, 39.875] },
  { id: "sevilla", name: "Sevilla", country: "España", center: { lat: 37.3891, lng: -5.9845 }, bbox: [-6.01, 37.37, -5.96, 37.41] },
  { id: "barcelona", name: "Barcelona", country: "España", center: { lat: 41.3874, lng: 2.1686 }, bbox: [2.13, 41.365, 2.2, 41.41] },
  { id: "lisboa", name: "Lisboa", country: "Portugal", center: { lat: 38.7223, lng: -9.1393 }, bbox: [-9.2, 38.69, -9.09, 38.76] },
  { id: "roma", name: "Roma", country: "Italia", center: { lat: 41.8967, lng: 12.4822 }, bbox: [12.45, 41.88, 12.51, 41.915] },
  { id: "paris", name: "París", country: "Francia", center: { lat: 48.8566, lng: 2.3522 }, bbox: [2.224, 48.8156, 2.4697, 48.9022] },
  { id: "santiago-centro", name: "Santiago centro", country: "Chile", center: { lat: -33.4378, lng: -70.6505 }, bbox: [-70.68, -33.46, -70.61, -33.415] },
  { id: "valparaiso", name: "Valparaíso", country: "Chile", center: { lat: -33.0458, lng: -71.6197 }, bbox: [-71.66, -33.07, -71.58, -33.02] },
  { id: "buenos-aires", name: "Buenos Aires", country: "Argentina", center: { lat: -34.6037, lng: -58.3816 }, bbox: [-58.45, -34.64, -58.35, -34.56] },
];

export function toExploreDestination(d: {
  name: string;
  center: LatLng;
  bbox: Bbox;
}): TripDraftDestination {
  return {
    name: d.name,
    center: { lat: d.center.lat, lng: d.center.lng },
    bbox: [d.bbox[0], d.bbox[1], d.bbox[2], d.bbox[3]],
  };
}

export const RECENT_DESTINATIONS_KEY = "rumbo:recent-destinations:v1";
export const RECENT_DESTINATIONS_MAX = 5;

const recentSchema = z
  .array(
    z.object({
      name: z.string().min(1).max(200),
      center: z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }),
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    }),
  )
  .max(RECENT_DESTINATIONS_MAX);

export function parseRecentDestinations(raw: unknown): TripDraftDestination[] {
  const input = Array.isArray(raw) ? raw.slice(0, RECENT_DESTINATIONS_MAX) : raw;
  const parsed = recentSchema.safeParse(input);
  if (!parsed.success) return [];
  return parsed.data.map(toExploreDestination);
}

function destinationKey(d: TripDraftDestination): string {
  return `${d.name.trim().toLowerCase()}|${d.center.lat.toFixed(4)}|${d.center.lng.toFixed(4)}`;
}

export function pushRecentDestination(
  list: readonly TripDraftDestination[],
  d: TripDraftDestination,
): TripDraftDestination[] {
  const key = destinationKey(d);
  return [toExploreDestination(d), ...list.filter((x) => destinationKey(x) !== key)].slice(
    0,
    RECENT_DESTINATIONS_MAX,
  );
}
