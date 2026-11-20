import type { BasemapPoiSnapshot } from "./map-types.ts";
import {
  OSM_RESULT_LIMIT,
  categoryOf,
  osmPoiKey,
  pickOsmTags,
  type OsmElementType,
  type OsmPoi,
  type OsmPoiTags,
} from "./overpass.ts";

export const BASEMAP_POI_SOURCE = "openmaptiles";
export const BASEMAP_POI_SOURCE_LAYER = "poi";
export const BASEMAP_POI_CLASSES = [
  "museum",
  "place_of_worship",
  "castle",
  "monument",
  "attraction",
  "art_gallery",
  "park",
] as const;
/** Filtro de estilo MapLibre (JSON plano) para querySourceFeatures. */
export const BASEMAP_POI_FILTER = [
  "all",
  ["has", "name"],
  ["in", ["get", "class"], ["literal", [...BASEMAP_POI_CLASSES]]],
] as const;

/** El id de feature de OpenMapTiles/planetiler es `osmId * 10 + tipo` (1 node, 2 way, 3 relation). */
export function decodeOmtFeatureId(
  id: unknown,
): { osmType: OsmElementType; osmId: number } | null {
  let n: number;
  if (typeof id === "number") n = id;
  else if (typeof id === "string" && /^\d+$/.test(id)) n = Number(id);
  else return null;
  if (!Number.isSafeInteger(n) || n <= 10) return null;
  const digit = n % 10;
  const osmType: OsmElementType | null =
    digit === 1 ? "node" : digit === 2 ? "way" : digit === 3 ? "relation" : null;
  if (!osmType) return null;
  const osmId = Math.floor(n / 10);
  if (osmId < 1) return null;
  return { osmType, osmId };
}

/** Etiquetas OSM sintéticas a partir de class/subclass de la capa `poi`. */
export function omtTagsOf(cls: unknown, subclass: unknown): OsmPoiTags | null {
  const sub = typeof subclass === "string" ? subclass.trim() : "";
  switch (cls) {
    case "museum":
      return { tourism: "museum" };
    case "art_gallery":
      if (sub === "artwork") return { tourism: "artwork" };
      if (sub === "gallery") return { tourism: "gallery" };
      return null;
    case "attraction":
      return { tourism: sub === "viewpoint" ? "viewpoint" : "attraction" };
    case "castle":
      return { historic: sub || "castle" };
    case "monument":
      return { historic: sub || "monument" };
    case "place_of_worship":
      return {
        amenity: "place_of_worship",
        ...(sub && sub !== "place_of_worship" ? { religion: sub } : {}),
      };
    case "park":
      return sub === "park" || sub === "" ? { leisure: "park" } : null;
    default:
      return null;
  }
}

/** Recorta a `limit` priorizando cercanía al centro del viewport; desempate por `rank` de OpenMapTiles y nombre. */
export function parseBasemapPois(
  snapshot: BasemapPoiSnapshot,
  limit = OSM_RESULT_LIMIT,
): { pois: OsmPoi[]; truncated: boolean } {
  const [w, s, e, n] = snapshot.bbox;
  const cLng = (w + e) / 2;
  const cLat = (s + n) / 2;
  const kx = Math.cos((cLat * Math.PI) / 180);
  const seen = new Set<string>();
  const items: { poi: OsmPoi; rank: number; d2: number }[] = [];
  for (const f of snapshot.features) {
    const ref = decodeOmtFeatureId(f.id);
    if (!ref) continue;
    const props = f.properties;
    let name = String(props.name ?? "").trim().slice(0, 200);
    if (!name) name = String(props["name:latin"] ?? "").trim().slice(0, 200);
    if (!name) continue;
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) continue;
    if (Math.abs(f.lat) > 90 || Math.abs(f.lng) > 180) continue;
    if (f.lng < w || f.lng > e || f.lat < s || f.lat > n) continue;
    const base = omtTagsOf(props.class, props.subclass);
    if (!base) continue;
    const key = osmPoiKey(ref.osmType, ref.osmId);
    if (seen.has(key)) continue;
    seen.add(key);
    const tags = pickOsmTags({ ...base, name, "name:es": props["name:es"] });
    items.push({
      poi: {
        osmType: ref.osmType,
        osmId: ref.osmId,
        name,
        lat: f.lat,
        lng: f.lng,
        category: categoryOf(tags),
        tags,
      },
      rank: typeof props.rank === "number" ? props.rank : 999,
      d2: ((f.lng - cLng) * kx) ** 2 + (f.lat - cLat) ** 2,
    });
  }
  items.sort(
    (a, b) => a.d2 - b.d2 || a.rank - b.rank || a.poi.name.localeCompare(b.poi.name, "es"),
  );
  return { pois: items.slice(0, limit).map((i) => i.poi), truncated: items.length > limit };
}

export function mergeOsmPois(primary: OsmPoi[], extra: OsmPoi[]): OsmPoi[] {
  if (extra.length === 0) return primary;
  const extraByKey = new Map(extra.map((p) => [osmPoiKey(p.osmType, p.osmId), p]));
  const primaryKeys = new Set<string>();
  const out: OsmPoi[] = primary.map((p) => {
    const key = osmPoiKey(p.osmType, p.osmId);
    primaryKeys.add(key);
    const e = extraByKey.get(key);
    return e ? { ...p, tags: { ...p.tags, ...e.tags }, category: e.category ?? p.category } : p;
  });
  for (const [key, e] of extraByKey) if (!primaryKeys.has(key)) out.push(e);
  return out;
}
