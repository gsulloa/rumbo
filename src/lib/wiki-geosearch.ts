import { z } from "zod";
import { haversineMeters } from "./geo.ts";
import type { Bbox, LatLng } from "./map-types.ts";
import type { OsmPoi } from "./overpass.ts";

export const WIKI_MIN_ZOOM = 12;
export const WIKI_CELL_DEG = 0.05;
export const WIKI_MAX_CELLS_PER_VIEW = 6;
export const WIKI_HIGHLIGHTS_MAX = 30;
export const WIKI_API_URL = "https://es.wikipedia.org/w/api.php";
export const WIKI_API_USER_AGENT = "Rumbo/0.1 (app personal no comercial)";

export type WikiPlace = {
  pageId: number;
  title: string;
  lat: number;
  lng: number;
  length: number;
  wikidata: string | null;
};

export function wikiCellKey(lat: number, lng: number): string {
  return `${Math.floor(lat / WIKI_CELL_DEG)}:${Math.floor(lng / WIKI_CELL_DEG)}`;
}

export function wikiCellCenter(key: string): LatLng {
  const [i, j] = key.split(":").map(Number);
  return { lat: (i + 0.5) * WIKI_CELL_DEG, lng: (j + 0.5) * WIKI_CELL_DEG };
}

/** Celdas que tocan el bbox, ordenadas por distancia del centro de la celda al centro del bbox; recorta a `max`. */
export function wikiCellsForBbox(
  bbox: Bbox,
  max: number,
): { cells: string[]; truncated: boolean } {
  const [w, s, e, n] = bbox;
  const cLat = (s + n) / 2;
  const cLng = (w + e) / 2;
  const kx = Math.cos((cLat * Math.PI) / 180);
  const i0 = Math.floor(s / WIKI_CELL_DEG);
  const i1 = Math.floor(n / WIKI_CELL_DEG);
  const j0 = Math.floor(w / WIKI_CELL_DEG);
  const j1 = Math.floor(e / WIKI_CELL_DEG);
  if (![i0, i1, j0, j1].every(Number.isFinite) || (i1 - i0 + 1) * (j1 - j0 + 1) > 2500) {
    return { cells: [], truncated: false };
  }
  const all: { key: string; d2: number }[] = [];
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const lat = (i + 0.5) * WIKI_CELL_DEG;
      const lng = (j + 0.5) * WIKI_CELL_DEG;
      all.push({ key: `${i}:${j}`, d2: ((lng - cLng) * kx) ** 2 + (lat - cLat) ** 2 });
    }
  }
  all.sort((a, b) => a.d2 - b.d2);
  return { cells: all.slice(0, max).map((c) => c.key), truncated: all.length > max };
}

/** Celdas de la vista que aún no están en caché, conservando el orden. */
export function wikiMissingCells(cells: string[], has: (key: string) => boolean): string[] {
  return cells.filter((k) => !has(k));
}

export function buildGeosearchUrl(center: LatLng): string {
  return (
    WIKI_API_URL +
    "?" +
    new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      origin: "*",
      generator: "geosearch",
      ggscoord: `${center.lat.toFixed(4)}|${center.lng.toFixed(4)}`,
      ggsradius: "10000",
      ggslimit: "500",
      prop: "coordinates|info|pageprops",
      coprop: "type",
      colimit: "500",
      ppprop: "wikibase_item",
    }).toString()
  );
}

const NOISE_PREFIXES = [
  "anexo:",
  "estación ",
  "sitio de ",
  "batalla ",
  "fallas de ",
  "fiesta ",
  "fiestas ",
  "festividad ",
  "asesinato ",
  "atentado ",
  "reino ",
  "provincia ",
  "historia ",
  "elecciones ",
  "inundación ",
  "incendio ",
  "gay games",
];
const NOISE_COORD_TYPES = new Set([
  "city",
  "adm1st",
  "adm2nd",
  "adm3rd",
  "country",
  "state",
  "event",
  "railwaystation",
]);

export function isNoiseTitle(title: string): boolean {
  const t = title.trim().toLowerCase();
  if (NOISE_PREFIXES.some((p) => t.startsWith(p))) return true;
  return /\(\d{3,4}(-\d{3,4})?\)$/.test(t);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export function parseWikiGeosearch(json: unknown): WikiPlace[] {
  if (!isRecord(json) || !isRecord(json.query)) return [];
  const pages = json.query.pages;
  if (!Array.isArray(pages)) return [];
  const seen = new Set<number>();
  const out: WikiPlace[] = [];
  for (const p of pages) {
    if (!isRecord(p)) continue;
    const pageId = p.pageid;
    if (typeof pageId !== "number" || !Number.isInteger(pageId) || pageId <= 0) continue;
    if (typeof p.title !== "string" || p.title.trim() === "") continue;
    const title = p.title.slice(0, 300);
    const coord = Array.isArray(p.coordinates) ? p.coordinates[0] : undefined;
    if (!isRecord(coord)) continue;
    const lat = coord.lat;
    const lng = coord.lon;
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (typeof coord.type === "string") {
      const type = coord.type.split("(")[0].trim();
      if (NOISE_COORD_TYPES.has(type)) continue;
    }
    if (isNoiseTitle(title)) continue;
    if (seen.has(pageId)) continue;
    seen.add(pageId);
    const item = isRecord(p.pageprops) ? p.pageprops.wikibase_item : undefined;
    out.push({
      pageId,
      title,
      lat,
      lng,
      length: typeof p.length === "number" && Number.isFinite(p.length) ? p.length : 0,
      wikidata: typeof item === "string" && /^Q\d+$/.test(item) ? item : null,
    });
  }
  return out;
}

/** Dentro del bbox, orden length desc y luego title; máx. `max`. */
export function selectWikiHighlights(
  places: WikiPlace[],
  bbox: Bbox,
  max = WIKI_HIGHLIGHTS_MAX,
): WikiPlace[] {
  const [w, s, e, n] = bbox;
  return places
    .filter((p) => p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n)
    .sort((a, b) => b.length - a.length || a.title.localeCompare(b.title, "es"))
    .slice(0, max);
}

/** Quita un " (…)" final del título. */
export function wikiLabel(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, "").trim() || title;
}

export function wikiArticleUrl(pageId: number): string {
  return `https://es.wikipedia.org/?curid=${pageId}`;
}

const STOPWORDS = new Set(["de", "del", "la", "el", "los", "las", "y", "i", "dels", "les", "l", "d"]);

export function normalizeNameTokens(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((t) => t !== "" && !STOPWORDS.has(t));
}

/** POI de los tiles que corresponde al destacado: ≤25 m, o ≤150 m con un token de nombre en común de ≥5 letras. */
export function matchWikiToOsm(
  focus: { lat: number; lng: number; title: string },
  pois: OsmPoi[],
): OsmPoi | null {
  const wikiTokens = new Set(normalizeNameTokens(focus.title).filter((t) => t.length >= 5));
  let best: OsmPoi | null = null;
  let bestD = Infinity;
  for (const poi of pois) {
    const d = haversineMeters(focus, poi);
    if (d > 150 || d >= bestD) continue;
    let ok = d <= 25;
    if (!ok && wikiTokens.size > 0) {
      const tokens = [
        ...normalizeNameTokens(poi.name),
        ...normalizeNameTokens(poi.tags["name:es"] ?? ""),
      ];
      ok = tokens.some((t) => t.length >= 5 && wikiTokens.has(t));
    }
    if (ok) {
      best = poi;
      bestD = d;
    }
  }
  return best;
}

export const WIKIDATA_QID_REGEX = /^Q[1-9]\d*$/;

export function wikidataUrl(qid: string): string {
  return `https://www.wikidata.org/wiki/${qid}`;
}

function slugBase(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** Slug estable de un lugar guardado desde Wikipedia: `<nombre>-wd-<qid>`. */
export function wikiSlug(title: string, qid: string): string {
  const base = slugBase(wikiLabel(title));
  const id = qid.toLowerCase();
  return base ? `${base}-wd-${id}` : `wd-${id}`;
}

export const wikiPlaceInputSchema = z.strictObject({
  pageId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  title: z.string().trim().min(1).max(300),
  wikidata: z.string().max(20).regex(WIKIDATA_QID_REGEX),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type WikiPlaceInput = z.infer<typeof wikiPlaceInputSchema>;
