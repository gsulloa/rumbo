import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { places, type PlaceSource } from "@/db/schema";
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
};
export type AddWikipediaPlaceResult = { place: WikipediaPlaceMatch; created: boolean };

/** `input` ya validado con zod en la action. Idempotente por (user_id, wikidata_id). */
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
  const inserted = await db
    .insert(places)
    .values({
      userId,
      slug: wikiSlug(input.title, input.wikidata),
      name: wikiLabel(input.title).slice(0, 200),
      lat: input.lat,
      lng: input.lng,
      categories: [],
      sources,
      origin: "wikipedia",
      wikidataId: input.wikidata,
    })
    .onConflictDoNothing()
    .returning({ id: places.id, slug: places.slug, name: places.name });
  const row = inserted[0];
  if (row) {
    return { place: { ...row, wikidataId: input.wikidata, hasGuide: false }, created: true };
  }

  const hasGuide = hasGuideExpr(db, userId);
  const existing = await db
    .select({ id: places.id, slug: places.slug, name: places.name, hasGuide })
    .from(places)
    .where(and(eq(places.userId, userId), eq(places.wikidataId, input.wikidata)))
    .limit(1);
  const found = existing[0];
  if (!found) throw new Error("Ya tienes un lugar con el mismo identificador (slug).");
  return { place: { ...found, wikidataId: input.wikidata }, created: false };
}
