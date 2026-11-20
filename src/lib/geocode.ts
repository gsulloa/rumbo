import { z } from "zod";
import type { Bbox, LatLng } from "./map-types.ts";

export const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
export const NOMINATIM_USER_AGENT = "Rumbo/0.1 (+https://github.com/gsulloa/rumbo)";
export const NOMINATIM_REFERER = "https://github.com/gsulloa/rumbo";
export const NOMINATIM_MIN_INTERVAL_MS = 1100;
/** Tras un 429, el botón de búsqueda queda deshabilitado este tiempo. */
export const GEOCODE_RATE_LIMIT_COOLDOWN_MS = 3000;
export const GEOCODE_RESULT_LIMIT = 5;
export const QUERY_MIN = 3;
export const QUERY_MAX = 100;

export type GeocodeResult = {
  name: string;
  displayName: string;
  country: string | null;
  center: LatLng;
  bbox: Bbox;
  osmType: "node" | "way" | "relation";
  osmId: number;
};
export type GeocodeResponse = { results: GeocodeResult[] };
export type GeocodeErrorCode = "invalid-query" | "rate-limited" | "unavailable";

export function normalizeQuery(q: string): string | null {
  const n = q.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
  return n.length >= QUERY_MIN && n.length <= QUERY_MAX ? n : null;
}

export function buildNominatimUrl(normalizedQ: string): string {
  const url = new URL(NOMINATIM_SEARCH_URL);
  url.searchParams.set("q", normalizedQ);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", String(GEOCODE_RESULT_LIMIT));
  url.searchParams.set("accept-language", "es");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("featuretype", "settlement");
  return url.toString();
}

const itemSchema = z.object({
  osm_type: z.enum(["node", "way", "relation"]),
  osm_id: z.number().int(),
  lat: z.string(),
  lon: z.string(),
  name: z.string().optional(),
  display_name: z.string(),
  boundingbox: z.tuple([z.string(), z.string(), z.string(), z.string()]),
  address: z.object({ country: z.string().optional() }).optional(),
});

export function parseNominatim(json: unknown): GeocodeResult[] {
  if (!Array.isArray(json)) return [];
  const out: GeocodeResult[] = [];
  for (const raw of json) {
    const p = itemSchema.safeParse(raw);
    if (!p.success) continue;
    const item = p.data;
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    // Nominatim: boundingbox = [minLat, maxLat, minLon, maxLon]
    const [minLat, maxLat, minLon, maxLon] = item.boundingbox.map(Number);
    const nums = [lat, lng, minLat, maxLat, minLon, maxLon];
    if (nums.some((x) => !Number.isFinite(x))) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (minLon > maxLon || minLat > maxLat) continue;
    const name = item.name?.trim() || item.display_name.split(",")[0].trim();
    if (!name) continue;
    out.push({
      name,
      displayName: item.display_name,
      country: item.address?.country ?? null,
      center: { lat, lng },
      bbox: [minLon, minLat, maxLon, maxLat],
      osmType: item.osm_type,
      osmId: item.osm_id,
    });
    if (out.length >= GEOCODE_RESULT_LIMIT) break;
  }
  return out;
}

export function geocodeErrorMessage(code: GeocodeErrorCode): string {
  switch (code) {
    case "invalid-query":
      return "Escribe entre 3 y 100 caracteres.";
    case "rate-limited":
      return "El buscador está ocupado. Intenta de nuevo en unos segundos.";
    case "unavailable":
      return "No se pudo buscar el destino ahora. Intenta más tarde o elige uno de la lista.";
  }
}
