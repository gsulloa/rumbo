import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { hasGuideExpr } from "@/server/place-flags";
import { places, userPlaces, type PlaceSource } from "@/db/schema";
import type { OsmPlaceMatch } from "@/server/places";
import { osmElementUrl, osmSlug, visitMinutesFor, type OsmPlaceInput } from "@/lib/overpass";

/** `created`: el lugar se agregó ahora a la biblioteca del usuario (false si ya estaba). */
export type AddOsmPlaceResult = { place: OsmPlaceMatch; created: boolean };

/**
 * `input` ya validado con zod en la action. Registra el POI en el catálogo (dedup global por
 * (osm_type, osm_id)) y lo guarda en la biblioteca del usuario. Un solo `db.batch` (transacción).
 * Única escritura de la app en una tabla de catálogo: registra un POI público (insert idempotente),
 * nunca actualiza ni borra.
 */
export async function addOsmPlace(
  userId: string,
  input: OsmPlaceInput,
): Promise<AddOsmPlaceResult> {
  const db = getDb();
  const sources: PlaceSource[] = [
    { title: "OpenStreetMap", url: osmElementUrl(input.osmType, input.osmId), license: "ODbL" },
  ];
  const match = and(eq(places.osmType, input.osmType), eq(places.osmId, input.osmId));
  const [, linked, found] = await db.batch([
    db
      .insert(places)
      .values({
        slug: osmSlug(input.name, input.osmType, input.osmId),
        name: input.name,
        lat: input.lat,
        lng: input.lng,
        city: input.tags["addr:city"] ?? null,
        categories: input.category ? [input.category] : [],
        sources,
        estimatedVisitMinutes: visitMinutesFor(input.category),
        origin: "osm",
        osmType: input.osmType,
        osmId: input.osmId,
        osmTags: input.tags,
      })
      .onConflictDoNothing(),
    db
      .insert(userPlaces)
      .select(
        db
          .select({
            userId: sql`${userId}::uuid`.as("user_id"),
            placeId: places.id,
            createdAt: sql`now()`.as("created_at"),
          })
          .from(places)
          .where(match),
      )
      .onConflictDoNothing()
      .returning({ placeId: userPlaces.placeId }),
    db
      .select({ id: places.id, slug: places.slug, name: places.name, hasGuide: hasGuideExpr(db) })
      .from(places)
      .where(match)
      .limit(1),
  ]);
  const row = found[0];
  if (!row) throw new Error("Ya existe un lugar con el mismo identificador (slug).");
  return {
    place: { ...row, osmType: input.osmType, osmId: input.osmId, saved: true },
    created: linked.length > 0,
  };
}
