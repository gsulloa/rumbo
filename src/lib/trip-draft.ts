import { z } from "zod";
import type { Bbox, LatLng } from "./map-types.ts";

export const TRIP_DRAFT_STORAGE_KEY = "rumbo:trip-draft:v1";
export const TRIP_DRAFT_MAX_ITEMS = 100;

export type TripDraftItemKind = "place" | "route";
export type TripDraftItem = { kind: TripDraftItemKind; id: string; name: string };
export type TripDraftDestination = { name: string; center: LatLng; bbox: Bbox };
export type TripDraft = {
  version: 1;
  destination: TripDraftDestination | null;
  items: TripDraftItem[];
};
export type TripDraftAction =
  | { type: "add"; item: TripDraftItem }
  | { type: "remove"; kind: TripDraftItemKind; id: string }
  | { type: "setDestination"; destination: TripDraftDestination | null }
  | { type: "clear" };

const itemSchema = z.object({
  kind: z.enum(["place", "route"]),
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
});
const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const bboxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const destinationSchema = z
  .object({
    name: z.string().min(1).max(200),
    center: latLngSchema,
    bbox: bboxSchema,
  })
  .nullable();
export const tripDraftSchema = z.object({
  version: z.literal(1),
  destination: destinationSchema,
  items: z.array(itemSchema).max(TRIP_DRAFT_MAX_ITEMS),
});

export function emptyTripDraft(): TripDraft {
  return { version: 1, destination: null, items: [] };
}

export function hasTripDraftItem(
  draft: TripDraft,
  kind: TripDraftItemKind,
  id: string,
): boolean {
  return draft.items.some((i) => i.kind === kind && i.id === id);
}

export function tripDraftReducer(state: TripDraft, action: TripDraftAction): TripDraft {
  switch (action.type) {
    case "add":
      if (
        hasTripDraftItem(state, action.item.kind, action.item.id) ||
        state.items.length >= TRIP_DRAFT_MAX_ITEMS
      ) {
        return state;
      }
      return { ...state, items: [...state.items, action.item] };
    case "remove":
      if (!hasTripDraftItem(state, action.kind, action.id)) return state;
      return {
        ...state,
        items: state.items.filter((i) => !(i.kind === action.kind && i.id === action.id)),
      };
    case "setDestination":
      return { ...state, destination: action.destination };
    case "clear":
      return emptyTripDraft();
  }
}

export function parseTripDraft(raw: unknown): TripDraft {
  const result = tripDraftSchema.safeParse(raw);
  if (!result.success) return emptyTripDraft();
  const seen = new Set<string>();
  const items = result.data.items.filter((i) => {
    const key = `${i.kind}:${i.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { version: 1, destination: result.data.destination, items };
}

export function countTripDraft(draft: TripDraft): { places: number; routes: number } {
  let places = 0;
  let routes = 0;
  for (const i of draft.items) {
    if (i.kind === "place") places++;
    else routes++;
  }
  return { places, routes };
}

export function formatTripDraftSummary(draft: TripDraft): string {
  const { places, routes } = countTripDraft(draft);
  const nf = new Intl.NumberFormat("es-CL");
  const parts: string[] = [];
  if (places > 0) parts.push(`${nf.format(places)} ${places === 1 ? "lugar" : "lugares"}`);
  if (routes > 0) parts.push(`${nf.format(routes)} ${routes === 1 ? "ruta" : "rutas"}`);
  return parts.join(" · ");
}
