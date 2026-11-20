import { z } from "zod";
import { PLACE_CATEGORIES, type PlaceCategory } from "./content/place-content.ts";
import type { Bbox } from "./map-types.ts";

export const OVERPASS_DEFAULT_URL = "https://overpass-api.de/api/interpreter";
// Espejos alternativos, en orden. CORS no verificado desde el entorno de desarrollo (ver #31):
// kumi suele enviar `access-control-allow-origin: *`.
export const OVERPASS_FALLBACK_URLS = [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
] as const;

/**
 * Endpoints de Overpass en orden de preferencia. `raw` = NEXT_PUBLIC_OVERPASS_URL (una o varias
 * URLs separadas por comas). Solo URLs https válidas, sin duplicados. Vacío/inválido → default
 * más espejos. Si el usuario configura algo válido, manda su configuración.
 */
export function parseOverpassEndpoints(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const v = part.trim();
    if (!v) continue;
    try {
      if (new URL(v).protocol !== "https:") continue;
    } catch {
      continue;
    }
    if (!out.includes(v)) out.push(v);
  }
  return out.length > 0 ? out : [OVERPASS_DEFAULT_URL, ...OVERPASS_FALLBACK_URLS];
}

export const OSM_MIN_ZOOM = 15;
export const OSM_GRID_DEG = 0.01;
export const OSM_MAX_CELLS_PER_VIEW = 40;
export const OSM_RESULT_LIMIT = 300;
export const OSM_CACHE_MAX_CELLS = 64;
export const OSM_CACHE_TTL_MS = 15 * 60 * 1000;

export const OSM_TYPES = ["node", "way", "relation"] as const;
export type OsmElementType = (typeof OSM_TYPES)[number];

export const OSM_TAG_WHITELIST = [
  "name",
  "name:es",
  "wikipedia",
  "wikidata",
  "website",
  "opening_hours",
  "fee",
  "wheelchair",
  "tourism",
  "historic",
  "amenity",
  "religion",
  "denomination",
  "leisure",
  "heritage",
  "start_date",
  "addr:street",
  "addr:housenumber",
  "addr:city",
] as const;
export type OsmTagKey = (typeof OSM_TAG_WHITELIST)[number];
export type OsmPoiTags = Partial<Record<OsmTagKey, string>>;

export type OsmPoi = {
  osmType: OsmElementType;
  osmId: number;
  name: string;
  lat: number;
  lng: number;
  category: PlaceCategory | null;
  tags: OsmPoiTags;
  /** Nº de traducciones name:xx del tile (proxy de notoriedad vía Wikidata). */
  notability?: number;
};

export const OVERPASS_FILTERS = {
  tourism: '["tourism"~"^(attraction|museum|viewpoint|artwork|gallery)$"]',
  historic: '["historic"]',
  worship: '["amenity"="place_of_worship"]',
  park: '["leisure"="park"]',
} as const;
export type OverpassFilterKey = keyof typeof OVERPASS_FILTERS;
export const DEFAULT_OVERPASS_FILTERS: readonly OverpassFilterKey[] = [
  "tourism",
  "historic",
  "worship",
  "park",
];

export function osmPoiKey(osmType: OsmElementType, osmId: number): string {
  return `${osmType}/${osmId}`;
}

export function buildOverpassQuery(
  bbox: Bbox,
  categories: readonly OverpassFilterKey[] = DEFAULT_OVERPASS_FILTERS,
  limit = OSM_RESULT_LIMIT,
): string {
  const [w, s, e, n] = bbox;
  if (![w, s, e, n].every(Number.isFinite) || !(w < e) || !(s < n)) {
    throw new Error("bbox inválido");
  }
  const lines = [
    `[out:json][timeout:15][bbox:${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}];`,
    "(",
    ...categories.map((c) => `  nwr${OVERPASS_FILTERS[c]}["name"];`),
    ");",
    `out center tags ${limit};`,
  ];
  return lines.join("\n");
}

export function pickOsmTags(raw: Record<string, unknown>): OsmPoiTags {
  const out: OsmPoiTags = {};
  for (const key of OSM_TAG_WHITELIST) {
    const v = raw[key];
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (t) out[key] = t.slice(0, 255);
  }
  return out;
}

export function categoryOf(tags: OsmPoiTags): PlaceCategory | null {
  const { amenity, religion, tourism, historic, leisure } = tags;
  if (amenity === "place_of_worship") {
    if (religion === "jewish") return "sinagoga";
    if (religion === "muslim") return "mezquita";
    return "iglesia";
  }
  if (tourism === "museum" || tourism === "gallery") return "museo";
  if (tourism === "viewpoint") return "mirador";
  if (historic === "city_gate" || historic === "citywalls") return "puerta-muralla";
  if (historic === "bridge") return "puente";
  if (historic === "church") return "iglesia";
  if (
    historic !== undefined &&
    [
      "castle",
      "palace",
      "building",
      "manor",
      "fort",
      "tower",
      "ruins",
      "archaeological_site",
      "monastery",
      "house",
    ].includes(historic)
  ) {
    return "edificio-historico";
  }
  if (
    (historic !== undefined && ["monument", "memorial", "statue"].includes(historic)) ||
    tourism === "artwork"
  ) {
    return "monumento";
  }
  if (leisure === "park") return "parque";
  if (historic !== undefined) return "monumento";
  return null;
}

export const OSM_CATEGORY_LABELS: Record<PlaceCategory, string> = {
  iglesia: "Iglesia",
  museo: "Museo",
  plaza: "Plaza",
  "edificio-historico": "Edificio histórico",
  mirador: "Mirador",
  parque: "Parque",
  mercado: "Mercado",
  monumento: "Monumento",
  barrio: "Barrio",
  "puerta-muralla": "Puerta / muralla",
  puente: "Puente",
  sinagoga: "Sinagoga",
  mezquita: "Mezquita",
};

export function osmCategoryLabel(c: PlaceCategory | null): string {
  return c ? OSM_CATEGORY_LABELS[c] : "Lugar de interés";
}

export const OSM_VISIT_MINUTES: Record<PlaceCategory, number> = {
  museo: 60,
  iglesia: 20,
  sinagoga: 20,
  mezquita: 20,
  "edificio-historico": 30,
  mirador: 15,
  parque: 30,
  mercado: 30,
  monumento: 10,
  "puerta-muralla": 10,
  puente: 10,
  plaza: 15,
  barrio: 45,
};

export function visitMinutesFor(c: PlaceCategory | null): number {
  return c ? OSM_VISIT_MINUTES[c] : 20;
}

const overpassEnvelopeSchema = z.object({ elements: z.array(z.unknown()) });
const overpassElementSchema = z.object({
  type: z.enum(OSM_TYPES),
  id: z.number().int().positive(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.unknown()).optional(),
});

/** Overpass responde 200 con `remark` ante timeouts/falta de memoria: resultado incompleto. */
/**
 * Decide qué hacer cuando un `fetch` a un espejo lanza. Una cancelación por cambio de
 * vista (`viewAborted`) se ignora; cualquier otra (red, timeout) pasa al siguiente espejo.
 */
export function fetchFailureAction(viewAborted: boolean): "ignore" | "next-mirror" {
  return viewAborted ? "ignore" : "next-mirror";
}

export function overpassRemarkError(json: unknown): boolean {
  if (typeof json !== "object" || json === null) return false;
  const remark = (json as { remark?: unknown }).remark;
  if (typeof remark !== "string") return false;
  return /runtime error|timed out|out of memory|too busy|rate.?limit/i.test(remark);
}

export function parseOverpass(json: unknown): OsmPoi[] {
  const env = overpassEnvelopeSchema.safeParse(json);
  if (!env.success) return [];
  const seen = new Set<string>();
  const out: OsmPoi[] = [];
  for (const raw of env.data.elements) {
    const parsed = overpassElementSchema.safeParse(raw);
    if (!parsed.success) continue;
    const el = parsed.data;
    let lat: number | undefined;
    let lng: number | undefined;
    if (el.type === "node") {
      lat = el.lat;
      lng = el.lon;
    } else if (el.center) {
      lat = el.center.lat;
      lng = el.center.lon;
    } else {
      lat = el.lat;
      lng = el.lon;
    }
    if (lat === undefined || lng === undefined) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const rawName = el.tags?.name;
    const name = typeof rawName === "string" ? rawName.trim().slice(0, 200) : "";
    if (!name) continue;
    const key = osmPoiKey(el.type, el.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const tags = pickOsmTags(el.tags ?? {});
    out.push({
      osmType: el.type,
      osmId: el.id,
      name,
      lat,
      lng,
      category: categoryOf(tags),
      tags,
    });
  }
  return out;
}

// Grilla de caché ----------------------------------------------------------

const clean = (x: number) => Number(x.toFixed(6));

export function snapBbox(bbox: Bbox, step = OSM_GRID_DEG): Bbox {
  const [w, s, e, n] = bbox;
  return [
    clean(Math.floor(w / step) * step),
    clean(Math.floor(s / step) * step),
    clean(Math.ceil(e / step) * step),
    clean(Math.ceil(n / step) * step),
  ];
}

export function cellKey(ix: number, iy: number): string {
  return `${ix}:${iy}`;
}

export function cellsForBbox(bbox: Bbox, step = OSM_GRID_DEG): string[] {
  const [w, s, e, n] = bbox;
  // Tolerancia para ruido flotante en bordes ya alineados a la grilla.
  const eps = 1e-9;
  const x0 = Math.floor(w / step + eps);
  const x1 = Math.ceil(e / step - eps) - 1;
  const y0 = Math.floor(s / step + eps);
  const y1 = Math.ceil(n / step - eps) - 1;
  const keys: string[] = [];
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) keys.push(cellKey(ix, iy));
  }
  return keys;
}

function parseCell(key: string): [number, number] {
  const [ix, iy] = key.split(":").map(Number);
  return [ix, iy];
}

export function cellBbox(key: string, step = OSM_GRID_DEG): Bbox {
  const [ix, iy] = parseCell(key);
  return [clean(ix * step), clean(iy * step), clean((ix + 1) * step), clean((iy + 1) * step)];
}

export function bboxOfCells(keys: string[], step = OSM_GRID_DEG): Bbox {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const k of keys) {
    const [cw, cs, ce, cn] = cellBbox(k, step);
    w = Math.min(w, cw);
    s = Math.min(s, cs);
    e = Math.max(e, ce);
    n = Math.max(n, cn);
  }
  return [w, s, e, n];
}

export function cellOfPoint(lat: number, lng: number, step = OSM_GRID_DEG): string {
  return cellKey(Math.floor(lng / step), Math.floor(lat / step));
}

// URLs ---------------------------------------------------------------------

export function osmElementUrl(type: OsmElementType, id: number): string {
  return `https://www.openstreetmap.org/${type}/${id}`;
}

export function wikipediaUrl(tag?: string): string | null {
  if (!tag) return null;
  const idx = tag.indexOf(":");
  if (idx < 0) return null;
  const lang = tag.slice(0, idx);
  const title = tag.slice(idx + 1).trim();
  if (!/^[a-z-]{2,12}$/.test(lang) || !title) return null;
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
}

export function safeHttpUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function osmSlug(name: string, osmType: OsmElementType, osmId: number): string {
  const base = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base ? `${base}-osm-${osmType}-${osmId}` : `osm-${osmType}-${osmId}`;
}

// Esquemas de entrada (Server Actions) ------------------------------------

export const osmTagsInputSchema = z.partialRecord(
  z.enum(OSM_TAG_WHITELIST),
  z.string().trim().min(1).max(255),
);
const osmIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const osmPlaceInputSchema = z.strictObject({
  osmType: z.enum(OSM_TYPES),
  osmId: osmIdSchema,
  name: z.string().trim().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  category: z.enum(PLACE_CATEGORIES).nullable(),
  tags: osmTagsInputSchema,
});
export type OsmPlaceInput = z.infer<typeof osmPlaceInputSchema>;
export const osmRefsInputSchema = z
  .array(z.strictObject({ osmType: z.enum(OSM_TYPES), osmId: osmIdSchema }))
  .max(500);

// Caché LRU + TTL ----------------------------------------------------------

export class TtlLruCache<V> {
  private readonly map = new Map<string, { value: V; at: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(maxEntries: number, ttlMs: number, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.now = now;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    if (this.now() - entry.at >= this.ttlMs) return undefined;
    this.map.set(key, entry);
    return entry.value;
  }

  has(key: string): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (this.now() - entry.at >= this.ttlMs) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, { value, at: this.now() });
    while (this.map.size > this.maxEntries) {
      const first = this.map.keys().next().value;
      if (first === undefined) break;
      this.map.delete(first);
    }
  }
}
