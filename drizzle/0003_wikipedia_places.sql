-- #49: lugares guardados desde Wikipedia. Los checks comparan origin como texto (ADD VALUE en la misma transacción).
ALTER TYPE "public"."place_origin" ADD VALUE 'wikipedia';--> statement-breakpoint
ALTER TABLE "places" ADD COLUMN "wikidata_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "places_user_wikidata_unique" ON "places" USING btree ("user_id","wikidata_id") WHERE "places"."wikidata_id" is not null;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_wikidata_format" CHECK ("places"."wikidata_id" ~ '^Q[1-9][0-9]*$');--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_wikipedia_origin" CHECK ("places"."origin"::text <> 'wikipedia' or "places"."wikidata_id" is not null);