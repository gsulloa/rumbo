import "server-only";
import { and, asc, count, eq, ilike, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { hasGuideExpr, visitedExpr } from "@/server/place-flags";
import { places, userPlaces } from "@/db/schema";
import type { PlaceListItem } from "@/server/places";
import type { LibraryFilters } from "@/lib/library";

export const LIBRARY_LIMIT = 500;

export type LibraryStats = { total: number; withGuide: number; visited: number };
export type LibraryItem = Pick<
  PlaceListItem,
  "id" | "slug" | "name" | "summary" | "lat" | "lng" | "city" | "categories" | "hasGuide" | "visited"
>;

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
