import "server-only";
import { and, asc, eq, gte, ilike, inArray, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { hasGuideExpr, savedExpr, visitedExpr } from "@/server/place-flags";
import { places, type Bbox, type OsmType, type Place } from "@/db/schema";

// Lecturas base del contrato de RB-1. Las demás unidades NO editan este archivo:
// agregan sus funciones en su propio módulo de `src/server/`.
// `userId` siempre viene de `requireUser()` en el llamador, nunca del cliente.
// `places` es catálogo común (sin filtro de usuario); lo personal (`visited`, `saved`) filtra por user_id.

export type ListPlacesOptions = {
  /** [west, south, east, north] */
  bbox?: Bbox;
  /** true: solo con guía; false: solo sin guía; undefined: todos */
  withGuide?: boolean;
  /** Búsqueda por nombre (ilike). */
  q?: string;
  /** Por defecto 200, acotado a [1, 500]. */
  limit?: number;
};

export type PlaceListItem = Pick<
  Place,
  | "id"
  | "slug"
  | "name"
  | "summary"
  | "lat"
  | "lng"
  | "city"
  | "country"
  | "categories"
  | "estimatedVisitMinutes"
  | "origin"
  | "osmType"
  | "osmId"
> & { hasGuide: boolean; visited: boolean; saved: boolean };

export type OsmRef = { osmType: OsmType; osmId: number };
export type OsmPlaceMatch = {
  id: string;
  slug: string;
  name: string;
  osmType: OsmType;
  osmId: number;
  hasGuide: boolean;
  saved: boolean;
};

function escapeLike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function clampLimit(value: number | undefined): number {
  const n = value === undefined || !Number.isFinite(value) ? 200 : Math.trunc(value);
  return Math.min(500, Math.max(1, n));
}

export async function listPlaces(
  userId: string,
  opts: ListPlacesOptions = {},
): Promise<PlaceListItem[]> {
  const hasGuide = hasGuideExpr(getDb());
  const visited = visitedExpr(getDb(), userId);

  const conds: SQL[] = [];

  if (opts.bbox) {
    const [west, south, east, north] = opts.bbox;
    if (![west, south, east, north].every(Number.isFinite)) {
      throw new Error("bbox inválido");
    }
    conds.push(
      gte(places.lng, west),
      lte(places.lng, east),
      gte(places.lat, south),
      lte(places.lat, north),
    );
  }

  if (opts.withGuide === true) conds.push(hasGuide);
  else if (opts.withGuide === false) conds.push(sql`not ${hasGuide}`);

  const q = opts.q?.trim().slice(0, 100);
  if (q) conds.push(ilike(places.name, `%${escapeLike(q)}%`));

  return getDb()
    .select({
      id: places.id,
      slug: places.slug,
      name: places.name,
      summary: places.summary,
      lat: places.lat,
      lng: places.lng,
      city: places.city,
      country: places.country,
      categories: places.categories,
      estimatedVisitMinutes: places.estimatedVisitMinutes,
      origin: places.origin,
      osmType: places.osmType,
      osmId: places.osmId,
      hasGuide,
      visited,
      saved: savedExpr(getDb(), userId),
    })
    .from(places)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(places.name), asc(places.id))
    .limit(clampLimit(opts.limit));
}

/** Lugar del catálogo por id (solo lectura; sin llamadores hoy, se conserva por contrato). */
export async function getPlaceById(id: string): Promise<Place | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const rows = await getDb()
    .select()
    .from(places)
    .where(eq(places.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function findPlacesByOsmIds(
  userId: string,
  refs: OsmRef[],
): Promise<OsmPlaceMatch[]> {
  if (refs.length === 0) return [];
  if (refs.length > 500) throw new Error("Demasiados POIs");

  const ids = [...new Set(refs.map((r) => r.osmId))];
  const wanted = new Set(refs.map((r) => `${r.osmType}/${r.osmId}`));
  const hasGuide = hasGuideExpr(getDb());

  const rows = await getDb()
    .select({
      id: places.id,
      slug: places.slug,
      name: places.name,
      osmType: places.osmType,
      osmId: places.osmId,
      hasGuide,
      saved: savedExpr(getDb(), userId),
    })
    .from(places)
    .where(inArray(places.osmId, ids));

  const matches: OsmPlaceMatch[] = [];
  for (const row of rows) {
    if (row.osmType === null || row.osmId === null) continue;
    if (!wanted.has(`${row.osmType}/${row.osmId}`)) continue;
    matches.push({ ...row, osmType: row.osmType, osmId: row.osmId });
  }
  return matches;
}
