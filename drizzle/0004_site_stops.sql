ALTER TABLE "guides" DROP CONSTRAINT "guides_place_language_unique";--> statement-breakpoint
ALTER TABLE "guides" ADD COLUMN "stop_position" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "guides_place_language_overview_unique" ON "guides" USING btree ("place_id","language") WHERE "guides"."stop_position" is null;--> statement-breakpoint
ALTER TABLE "guides" ADD CONSTRAINT "guides_stop_position_min" CHECK ("guides"."stop_position" >= 1);