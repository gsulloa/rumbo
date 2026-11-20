import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { places, userPlaces, type PlaceSource } from "@/db/schema";
import { hasGuideExpr } from "@/server/place-flags";
import {
  wikiArticleUrl,
  wikidataUrl,
  wikiLabel,
  wikiSlug,
  type WikiPlaceInput,
} from "@/lib/wiki-geosearch";

export type WikipediaPlaceMatch = {
  id: string;
  slug: string;
  name: string;
  wikidataId: string;
  hasGuide: boolean;
  saved: boolean;
};
/** `created`: el lugar se agregó ahora a la biblioteca del usuario (false si ya estaba). */
export type AddWikipediaPlaceResult = { place: WikipediaPlaceMatch; created: boolean };

/**
 * `input` ya validado con zod en la action. Registra el destacado en el catálogo (dedup global por
 * wikidata_id) y lo guarda en la biblioteca del usuario. Un solo `db.batch` (transacción).
 * Única escritura de la app en una tabla de catálogo: registra un lugar público (insert
 * idempotente), nunca actualiza ni borra.
 */
export async function addWikipediaPlace(
  userId: string,
  input: WikiPlaceInput,
): Promise<AddWikipediaPlaceResult> {
  const db = getDb();
  const sources: PlaceSource[] = [
    {
      title: `Wikipedia: ${input.title}`,
      url: wikiArticleUrl(input.pageId),
      license: "CC BY-SA 4.0",
    },
    { title: `Wikidata ${input.wikidata}`, url: wikidataUrl(input.wikidata), license: "CC0" },
  ];
  const match = eq(places.wikidataId, input.wikidata);
  const [, linked, found] = await db.batch([
    db
      .insert(places)
      .values({
        slug: wikiSlug(input.title, input.wikidata),
        name: wikiLabel(input.title).slice(0, 200),
        lat: input.lat,
        lng: input.lng,
        categories: [],
        sources,
        origin: "wikipedia",
        wikidataId: input.wikidata,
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
    place: { ...row, wikidataId: input.wikidata, saved: true },
    created: linked.length > 0,
  };
}
