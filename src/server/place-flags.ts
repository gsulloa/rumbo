import "server-only";
import { and, eq, exists, isNull, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { guides, places, userPlaces, visits } from "@/db/schema";

type Db = ReturnType<typeof getDb>;

// Subconsultas en campos del select: usar el query builder, no sql`` con columnas.
// Drizzle no califica columnas de sql`` en selects de una sola tabla (ver #35).
// `userId` viene de `requireUser()`. `hasGuideExpr` es de catálogo (sin usuario); `visitedExpr` y
// `savedExpr` son personales y filtran por user_id.

export function hasGuideExpr(db: Db) {
  const guideOfPlace = db
    .select({ one: sql`1` })
    .from(guides)
    .where(
      and(
        eq(guides.placeId, places.id),
        isNull(guides.stopPosition),
      ),
    );
  return sql<boolean>`${exists(guideOfPlace)}`.mapWith(Boolean);
}

export function visitedExpr(db: Db, userId: string) {
  const visitOfPlace = db
    .select({ one: sql`1` })
    .from(visits)
    .where(
      and(
        eq(visits.placeId, places.id),
        eq(visits.userId, userId),
        eq(visits.status, "visited"),
      ),
    );
  return sql<boolean>`${exists(visitOfPlace)}`.mapWith(Boolean);
}

export function savedExpr(db: Db, userId: string) {
  const savedByUser = db
    .select({ one: sql`1` })
    .from(userPlaces)
    .where(and(eq(userPlaces.placeId, places.id), eq(userPlaces.userId, userId)));
  return sql<boolean>`${exists(savedByUser)}`.mapWith(Boolean);
}
