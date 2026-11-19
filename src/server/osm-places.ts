import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { guides, places, type PlaceSource } from "@/db/schema";
import type { OsmPlaceMatch } from "@/server/places";
import { osmElementUrl, osmSlug, visitMinutesFor, type OsmPlaceInput } from "@/lib/overpass";

export type AddOsmPlaceResult = { place: OsmPlaceMatch; created: boolean };

/** `input` ya validado con zod en la action. Idempotente por (user_id, osm_type, osm_id). */
export async function addOsmPlace(
  userId: string,
  input: OsmPlaceInput,
): Promise<AddOsmPlaceResult> {
  const db = getDb();
  const sources: PlaceSource[] = [
    { title: "OpenStreetMap", url: osmElementUrl(input.osmType, input.osmId), license: "ODbL" },
  ];
  const inserted = await db
    .insert(places)
    .values({
      userId,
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
    .onConflictDoNothing()
    .returning({ id: places.id, slug: places.slug, name: places.name });
  const row = inserted[0];
  if (row) {
    return {
      place: { ...row, osmType: input.osmType, osmId: input.osmId, hasGuide: false },
      created: true,
    };
  }

  const hasGuide = sql<boolean>`exists (select 1 from ${guides} where ${guides.placeId} = ${places.id} and ${guides.userId} = ${userId})`.mapWith(
    Boolean,
  );
  const existing = await db
    .select({ id: places.id, slug: places.slug, name: places.name, hasGuide })
    .from(places)
    .where(
      and(
        eq(places.userId, userId),
        eq(places.osmType, input.osmType),
        eq(places.osmId, input.osmId),
      ),
    )
    .limit(1);
  const found = existing[0];
  if (!found) throw new Error("Ya tienes un lugar con el mismo identificador (slug).");
  return { place: { ...found, osmType: input.osmType, osmId: input.osmId }, created: false };
}
