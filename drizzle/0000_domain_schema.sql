CREATE TYPE "public"."audio_variant" AS ENUM('long', 'short');--> statement-breakpoint
CREATE TYPE "public"."osm_type" AS ENUM('node', 'way', 'relation');--> statement-breakpoint
CREATE TYPE "public"."place_origin" AS ENUM('curated', 'osm');--> statement-breakpoint
CREATE TYPE "public"."visit_status" AS ENUM('visited', 'skipped');--> statement-breakpoint
CREATE TABLE "guide_audios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guide_id" uuid NOT NULL,
	"variant" "audio_variant" NOT NULL,
	"url" text NOT NULL,
	"duration_seconds" integer NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"content_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guide_audios_guide_variant_unique" UNIQUE("guide_id","variant"),
	CONSTRAINT "guide_audios_content_version_min" CHECK ("guide_audios"."content_version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "guides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"language" text DEFAULT 'es' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"body" text NOT NULL,
	"script_long" text NOT NULL,
	"script_short" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"content_version" integer DEFAULT 1 NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guides_user_slug_unique" UNIQUE("user_id","slug"),
	CONSTRAINT "guides_place_language_unique" UNIQUE("place_id","language"),
	CONSTRAINT "guides_content_version_min" CHECK ("guides"."content_version" >= 1),
	CONSTRAINT "guides_slug_format" CHECK ("guides"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"summary" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"address" text,
	"city" text,
	"country" text,
	"categories" text[] DEFAULT '{}'::text[] NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"estimated_visit_minutes" integer DEFAULT 30 NOT NULL,
	"origin" "place_origin" DEFAULT 'curated' NOT NULL,
	"osm_type" "osm_type",
	"osm_id" bigint,
	"osm_tags" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "places_user_slug_unique" UNIQUE("user_id","slug"),
	CONSTRAINT "places_lat_range" CHECK ("places"."lat" between -90 and 90),
	CONSTRAINT "places_lng_range" CHECK ("places"."lng" between -180 and 180),
	CONSTRAINT "places_visit_minutes_range" CHECK ("places"."estimated_visit_minutes" between 1 and 600),
	CONSTRAINT "places_slug_format" CHECK ("places"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "places_osm_origin" CHECK ("places"."origin" <> 'osm' or "places"."osm_id" is not null),
	CONSTRAINT "places_osm_pair" CHECK (("places"."osm_type" is null) = ("places"."osm_id" is null))
);
--> statement-breakpoint
CREATE TABLE "route_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"route_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"place_id" uuid,
	"child_route_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_items_route_place_unique" UNIQUE("route_id","place_id"),
	CONSTRAINT "route_items_route_child_unique" UNIQUE("route_id","child_route_id"),
	CONSTRAINT "route_items_one_target" CHECK (num_nonnulls("route_items"."place_id", "route_items"."child_route_id") = 1),
	CONSTRAINT "route_items_not_self" CHECK ("route_items"."child_route_id" is distinct from "route_items"."route_id"),
	CONSTRAINT "route_items_position_min" CHECK ("route_items"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text,
	"name" text NOT NULL,
	"description" text,
	"walking_speed_kmh" double precision DEFAULT 4.5 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_slug_format" CHECK ("routes"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "trip_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"place_id" uuid,
	"route_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_items_trip_place_unique" UNIQUE("trip_id","place_id"),
	CONSTRAINT "trip_items_trip_route_unique" UNIQUE("trip_id","route_id"),
	CONSTRAINT "trip_items_one_target" CHECK (num_nonnulls("trip_items"."place_id", "trip_items"."route_id") = 1),
	CONSTRAINT "trip_items_position_min" CHECK ("trip_items"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"destination_name" text NOT NULL,
	"destination_lat" double precision NOT NULL,
	"destination_lng" double precision NOT NULL,
	"destination_bbox" jsonb,
	"available_minutes" integer DEFAULT 240 NOT NULL,
	"start_lat" double precision,
	"start_lng" double precision,
	"walking_speed_kmh" double precision DEFAULT 4.5 NOT NULL,
	"planned_total_minutes" integer,
	"current_place_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trips_available_minutes_positive" CHECK ("trips"."available_minutes" > 0),
	CONSTRAINT "trips_destination_lat_range" CHECK ("trips"."destination_lat" between -90 and 90),
	CONSTRAINT "trips_destination_lng_range" CHECK ("trips"."destination_lng" between -180 and 180),
	CONSTRAINT "trips_start_lat_range" CHECK ("trips"."start_lat" between -90 and 90),
	CONSTRAINT "trips_start_lng_range" CHECK ("trips"."start_lng" between -180 and 180)
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"trip_id" uuid,
	"status" "visit_status" DEFAULT 'visited' NOT NULL,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guide_audios" ADD CONSTRAINT "guide_audios_guide_id_guides_id_fk" FOREIGN KEY ("guide_id") REFERENCES "public"."guides"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guides" ADD CONSTRAINT "guides_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guides" ADD CONSTRAINT "guides_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_items" ADD CONSTRAINT "route_items_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_items" ADD CONSTRAINT "route_items_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_items" ADD CONSTRAINT "route_items_child_route_id_routes_id_fk" FOREIGN KEY ("child_route_id") REFERENCES "public"."routes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_items" ADD CONSTRAINT "trip_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_items" ADD CONSTRAINT "trip_items_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_items" ADD CONSTRAINT "trip_items_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_current_place_id_places_id_fk" FOREIGN KEY ("current_place_id") REFERENCES "public"."places"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guides_user_place_idx" ON "guides" USING btree ("user_id","place_id");--> statement-breakpoint
CREATE UNIQUE INDEX "places_user_osm_unique" ON "places" USING btree ("user_id","osm_type","osm_id") WHERE "places"."osm_id" is not null;--> statement-breakpoint
CREATE INDEX "places_user_lat_lng_idx" ON "places" USING btree ("user_id","lat","lng");--> statement-breakpoint
CREATE INDEX "route_items_child_route_idx" ON "route_items" USING btree ("child_route_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_user_slug_unique" ON "routes" USING btree ("user_id","slug") WHERE "routes"."slug" is not null;--> statement-breakpoint
CREATE INDEX "routes_user_updated_idx" ON "routes" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "trip_items_route_idx" ON "trip_items" USING btree ("route_id");--> statement-breakpoint
CREATE INDEX "trips_user_updated_idx" ON "trips" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "visits_user_place_idx" ON "visits" USING btree ("user_id","place_id");