-- #80: catálogo global. places/guides sin dueño, rutas curadas con user_id NULL, biblioteca en user_places.
-- No es compatible hacia atrás con el código anterior: aplicar y desplegar juntos (docs/deploy.md).
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM (SELECT slug FROM public.places GROUP BY slug HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % slugs de lugares repetidos entre usuarios; unifícalos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM (SELECT osm_type, osm_id FROM public.places WHERE osm_id IS NOT NULL GROUP BY osm_type, osm_id HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % elementos OSM guardados por más de un usuario; unifícalos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM (SELECT wikidata_id FROM public.places WHERE wikidata_id IS NOT NULL GROUP BY wikidata_id HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % QID de Wikidata repetidos entre usuarios; unifícalos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM (SELECT slug FROM public.guides GROUP BY slug HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % slugs de guías repetidos entre usuarios; unifícalos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM (SELECT slug FROM public.routes WHERE slug IS NOT NULL GROUP BY slug HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % slugs de rutas importadas repetidos entre usuarios; unifícalos antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM public.route_items ri
    JOIN public.routes p ON p.id = ri.route_id
    JOIN public.routes c ON c.id = ri.child_route_id
    WHERE (p.slug IS NULL) <> (c.slug IS NULL);
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % rutas propias (sin slug) e importadas (con slug) anidadas entre sí; sepáralas antes de migrar', n;
  END IF;
  SELECT count(*) INTO n FROM (
    SELECT place_id, kind FROM public.content_requests
    WHERE kind <> 'audio' AND status IN ('pending', 'in_progress')
    GROUP BY place_id, kind HAVING count(*) > 1) d;
  IF n > 0 THEN
    RAISE EXCEPTION '0007_global_catalog: hay % solicitudes abiertas duplicadas entre usuarios; cierra las sobrantes antes de migrar', n;
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "user_places" (
	"user_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_places_pk" PRIMARY KEY("user_id","place_id")
);
--> statement-breakpoint
ALTER TABLE "user_places" ADD CONSTRAINT "user_places_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_places" ADD CONSTRAINT "user_places_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Biblioteca: cada lugar queda guardado por su dueño actual (conserva la fecha de alta).
INSERT INTO "user_places" ("user_id", "place_id", "created_at")
  SELECT "user_id", "id", "created_at" FROM "places"
  ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Triggers de propiedad que dejan de tener sentido (lugares y guías son catálogo).
DROP TRIGGER IF EXISTS "guides_owner" ON "guides";--> statement-breakpoint
DROP FUNCTION IF EXISTS "public"."guides_check_owner"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "route_items_owner" ON "route_items";--> statement-breakpoint
DROP FUNCTION IF EXISTS "public"."route_items_check_owner"();--> statement-breakpoint
-- Rutas importadas (con slug) pasan al catálogo.
ALTER TABLE "routes" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
UPDATE "routes" SET "user_id" = NULL WHERE "slug" IS NOT NULL;--> statement-breakpoint
DROP INDEX "routes_user_slug_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "routes_slug_unique" ON "routes" USING btree ("slug") WHERE "routes"."slug" is not null;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_catalog_slug" CHECK (("routes"."user_id" is null) = ("routes"."slug" is not null));--> statement-breakpoint
-- places: sin dueño, únicos globales.
ALTER TABLE "places" DROP CONSTRAINT "places_user_slug_unique";--> statement-breakpoint
ALTER TABLE "places" DROP CONSTRAINT "places_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "places_user_osm_unique";--> statement-breakpoint
DROP INDEX "places_user_wikidata_unique";--> statement-breakpoint
DROP INDEX "places_user_lat_lng_idx";--> statement-breakpoint
ALTER TABLE "places" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "places" ADD CONSTRAINT "places_slug_unique" UNIQUE("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "places_osm_unique" ON "places" USING btree ("osm_type","osm_id") WHERE "places"."osm_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "places_wikidata_unique" ON "places" USING btree ("wikidata_id") WHERE "places"."wikidata_id" is not null;--> statement-breakpoint
CREATE INDEX "places_lat_lng_idx" ON "places" USING btree ("lat","lng");--> statement-breakpoint
-- guides: sin dueño.
ALTER TABLE "guides" DROP CONSTRAINT "guides_user_slug_unique";--> statement-breakpoint
ALTER TABLE "guides" DROP CONSTRAINT "guides_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "guides_user_place_idx";--> statement-breakpoint
ALTER TABLE "guides" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "guides" ADD CONSTRAINT "guides_slug_unique" UNIQUE("slug");--> statement-breakpoint
CREATE INDEX "guides_place_idx" ON "guides" USING btree ("place_id");--> statement-breakpoint
-- content_requests: una sola solicitud abierta guide/stops por lugar, sea de quien sea.
DROP INDEX "content_requests_open_place_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "content_requests_open_place_unique" ON "content_requests" USING btree ("place_id","kind") WHERE "content_requests"."kind" <> 'audio' and "content_requests"."status" in ('pending', 'in_progress');--> statement-breakpoint
-- Anidamiento: igual que 0002; las curadas (user_id NULL) comparten la clave de lock 'catalog'.
CREATE OR REPLACE FUNCTION "public"."route_items_check_nesting"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_owner uuid;
BEGIN
  IF NEW.child_route_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT user_id INTO v_owner FROM public.routes WHERE id = NEW.route_id;
  PERFORM pg_advisory_xact_lock(1001, hashtext(coalesce(v_owner::text, 'catalog')));
  -- (c) la hija debe tener el mismo dueño que la padre (NULL = catálogo; una propia no contiene curadas)
  IF (SELECT user_id FROM public.routes WHERE id = NEW.child_route_id)
     IS DISTINCT FROM (SELECT user_id FROM public.routes WHERE id = NEW.route_id) THEN
    RAISE EXCEPTION 'La ruta hija pertenece a otro usuario o al catálogo' USING ERRCODE = 'RB003';
  END IF;
  -- (a) la hija no puede tener a su vez rutas hijas
  IF EXISTS (SELECT 1 FROM public.route_items
             WHERE route_id = NEW.child_route_id AND child_route_id IS NOT NULL) THEN
    RAISE EXCEPTION 'La ruta hija ya contiene otras rutas (máximo un nivel)' USING ERRCODE = 'RB001';
  END IF;
  -- (b) la padre no puede ser hija de otra ruta
  IF EXISTS (SELECT 1 FROM public.route_items WHERE child_route_id = NEW.route_id) THEN
    RAISE EXCEPTION 'La ruta padre ya es hija de otra ruta (máximo un nivel)' USING ERRCODE = 'RB002';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- trip_items: la ruta debe ser del dueño del viaje o curada. Los lugares son catálogo.
CREATE OR REPLACE FUNCTION "public"."trip_items_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.route_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.routes r JOIN public.trips t ON t.id = NEW.trip_id
    WHERE r.id = NEW.route_id AND r.user_id IS NOT NULL AND r.user_id <> t.user_id
  ) THEN
    RAISE EXCEPTION 'La ruta pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trip_items_owner" ON "trip_items";--> statement-breakpoint
CREATE TRIGGER "trip_items_owner" BEFORE INSERT OR UPDATE OF "trip_id", "route_id" ON "trip_items" FOR EACH ROW EXECUTE FUNCTION "public"."trip_items_check_owner"();--> statement-breakpoint
-- visits: el viaje debe ser del mismo usuario. Los lugares son catálogo.
CREATE OR REPLACE FUNCTION "public"."visits_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.trip_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.trips t WHERE t.id = NEW.trip_id AND t.user_id <> NEW.user_id
  ) THEN
    RAISE EXCEPTION 'El viaje pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "visits_owner" ON "visits";--> statement-breakpoint
CREATE TRIGGER "visits_owner" BEFORE INSERT OR UPDATE OF "user_id", "trip_id" ON "visits" FOR EACH ROW EXECUTE FUNCTION "public"."visits_check_owner"();--> statement-breakpoint
-- content_requests: la guía debe ser del mismo lugar. Lugar y guía son catálogo.
CREATE OR REPLACE FUNCTION "public"."content_requests_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.guide_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.guides g WHERE g.id = NEW.guide_id AND g.place_id = NEW.place_id
  ) THEN
    RAISE EXCEPTION 'La guía pertenece a otro lugar' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "content_requests_owner" ON "content_requests";--> statement-breakpoint
CREATE TRIGGER "content_requests_owner" BEFORE INSERT OR UPDATE OF "place_id", "guide_id" ON "content_requests" FOR EACH ROW EXECUTE FUNCTION "public"."content_requests_check_owner"();
