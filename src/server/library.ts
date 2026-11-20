import "server-only";
import { and, asc, count, eq, ilike, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { z } from "zod";
import { hasGuideExpr, savedExpr, visitedExpr } from "@/server/place-flags";
import { places, userPlaces } from "@/db/schema";
import type { PlaceListItem } from "@/server/places";
import type { LibraryFilters } from "@/lib/library";

export const LIBRARY_LIMIT = 500;

export type LibraryStats = { total: number; withGuide: number; visited: number };
export type LibraryItem = Pick<
  PlaceListItem,
  "id" | "slug" | "name" | "summary" | "lat" | "lng" | "city" | "categories" | "hasGuide" | "visited"
> & { saved?: boolean };

function escapeLike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

// `userId` viene de `requireUser()`. La biblioteca = lugares del catálogo guardados en `user_places`
// del usuario; visitas filtran por user_id. Guías (catálogo) sin filtro de usuario.
export async function getLibrary(
  userId: string,
  filters: LibraryFilters,
): Promise<{ items: LibraryItem[]; stats: LibraryStats; truncated: boolean }> {
  const db = getDb();
  const hasGuide = hasGuideExpr(db);
  const visited = visitedExpr(db, userId);

  const conds: SQL[] = [];
  if (filters.guide === "con") conds.push(sql`${hasGuide}`);
  if (filters.guide === "sin") conds.push(sql`not ${hasGuide}`);
  if (filters.status === "visitados") conds.push(sql`${visited}`);
  if (filters.status === "pendientes") conds.push(sql`not ${visited}`);
  if (filters.q) conds.push(ilike(places.name, `%${escapeLike(filters.q.slice(0, 100))}%`));

  const listQuery = db
    .select({
      id: places.id,
      slug: places.slug,
      name: places.name,
      summary: places.summary,
      lat: places.lat,
      lng: places.lng,
      city: places.city,
      categories: places.categories,
      hasGuide,
      visited,
    })
    .from(places)
    .innerJoin(
      userPlaces,
      and(eq(userPlaces.placeId, places.id), eq(userPlaces.userId, userId)),
    )
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(places.name), asc(places.id))
    .limit(LIBRARY_LIMIT + 1);

  const statsQuery = db
    .select({
      total: count(),
      withGuide: sql<number>`count(*) filter (where ${hasGuide})`.mapWith(Number),
      visited: sql<number>`count(*) filter (where ${visited})`.mapWith(Number),
    })
    .from(places)
    .innerJoin(
      userPlaces,
      and(eq(userPlaces.placeId, places.id), eq(userPlaces.userId, userId)),
    );

  const [rows, statsRows] = await db.batch([listQuery, statsQuery]);
  return {
    items: rows.slice(0, LIBRARY_LIMIT),
    stats: statsRows[0] ?? { total: 0, withGuide: 0, visited: 0 },
    truncated: rows.length > LIBRARY_LIMIT,
  };
}

export type LibraryWriteResult = { ok: true } | { ok: false; error: string };

function errorCode(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "string") return code;
    current = cause;
  }
  return null;
}

// `userId` viene de `requireUser()`; el `placeId` del cliente solo identifica el lugar.
export async function savePlace(userId: string, placeId: string): Promise<LibraryWriteResult> {
  if (!z.uuid().safeParse(placeId).success) return { ok: false, error: "El lugar no existe." };
  try {
    await getDb().insert(userPlaces).values({ userId, placeId }).onConflictDoNothing();
    return { ok: true };
  } catch (err) {
    if (errorCode(err) === "23503") return { ok: false, error: "El lugar no existe." };
    console.error(err);
    return { ok: false, error: "No se pudo guardar el lugar. Intenta de nuevo." };
  }
}

export async function unsavePlace(userId: string, placeId: string): Promise<LibraryWriteResult> {
  if (!z.uuid().safeParse(placeId).success) return { ok: true };
  try {
    await getDb()
      .delete(userPlaces)
      .where(and(eq(userPlaces.userId, userId), eq(userPlaces.placeId, placeId)));
    return { ok: true };
  } catch (err) {
    console.error(err);
    return { ok: false, error: "No se pudo quitar el lugar. Intenta de nuevo." };
  }
}

// Catálogo común: `places` sin filtro de usuario; `visited`/`saved` por `userId` de `requireUser()`.
export async function getCatalog(
  userId: string,
  filters: LibraryFilters,
): Promise<{ items: LibraryItem[]; total: number; truncated: boolean }> {
  const db = getDb();
  const hasGuide = hasGuideExpr(db);
  const visited = visitedExpr(db, userId);

  const conds: SQL[] = [sql`${hasGuide}`];
  if (filters.status === "visitados") conds.push(sql`${visited}`);
  if (filters.status === "pendientes") conds.push(sql`not ${visited}`);
  if (filters.q) conds.push(ilike(places.name, `%${escapeLike(filters.q.slice(0, 100))}%`));

  const listQuery = db
    .select({
      id: places.id,
      slug: places.slug,
      name: places.name,
      summary: places.summary,
      lat: places.lat,
      lng: places.lng,
      city: places.city,
      categories: places.categories,
      hasGuide,
      visited,
      saved: savedExpr(db, userId),
    })
    .from(places)
    .where(and(...conds))
    .orderBy(asc(places.name), asc(places.id))
    .limit(LIBRARY_LIMIT + 1);

  const countQuery = db
    .select({ total: count() })
    .from(places)
    .where(sql`${hasGuide}`);

  const [rows, countRows] = await db.batch([listQuery, countQuery]);
  return {
    items: rows.slice(0, LIBRARY_LIMIT),
    total: countRows[0]?.total ?? 0,
    truncated: rows.length > LIBRARY_LIMIT,
  };
}
