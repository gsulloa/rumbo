import "server-only";
import { and, asc, count, eq, ilike, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { guides, places, visits } from "@/db/schema";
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

// `userId` viene de `requireUser()`. Todo filtra por user_id (lugares, guías y visitas).
export async function getLibrary(
  userId: string,
  filters: LibraryFilters,
): Promise<{ items: LibraryItem[]; stats: LibraryStats; truncated: boolean }> {
  const db = getDb();
  const hasGuide = sql<boolean>`exists (select 1 from ${guides} where ${guides.placeId} = ${places.id} and ${guides.userId} = ${userId})`.mapWith(
    Boolean,
  );
  const visited = sql<boolean>`exists (select 1 from ${visits} where ${visits.placeId} = ${places.id} and ${visits.userId} = ${userId} and ${visits.status} = 'visited')`.mapWith(
    Boolean,
  );

  const conds = [eq(places.userId, userId)];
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
    .where(and(...conds))
    .orderBy(asc(places.name), asc(places.id))
    .limit(LIBRARY_LIMIT + 1);

  const statsQuery = db
    .select({
      total: count(),
      withGuide: sql<number>`count(*) filter (where ${hasGuide})`.mapWith(Number),
      visited: sql<number>`count(*) filter (where ${visited})`.mapWith(Number),
    })
    .from(places)
    .where(eq(places.userId, userId));

  const [rows, statsRows] = await db.batch([listQuery, statsQuery]);
  return {
    items: rows.slice(0, LIBRARY_LIMIT),
    stats: statsRows[0] ?? { total: 0, withGuide: 0, visited: 0 },
    truncated: rows.length > LIBRARY_LIMIT,
  };
}
