-- #84: solicitudes de ruta curada. Aditiva y compatible hacia atrás.
-- 'route' se compara como texto: el valor del enum no se puede usar en la misma transacción que lo crea.
ALTER TYPE "public"."content_request_kind" ADD VALUE 'route';--> statement-breakpoint
DROP INDEX "content_requests_open_place_unique";--> statement-breakpoint
ALTER TABLE "content_requests" ALTER COLUMN "place_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "content_requests" ADD COLUMN "route_id" uuid;--> statement-breakpoint
ALTER TABLE "content_requests" ADD COLUMN "route_brief" jsonb;--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_requests_open_place_unique" ON "content_requests" USING btree ("place_id","kind") WHERE "content_requests"."kind" in ('guide', 'stops') and "content_requests"."status" in ('pending', 'in_progress');--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_place_required" CHECK ("content_requests"."kind"::text = 'route' or "content_requests"."place_id" is not null);--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_route_brief" CHECK (("content_requests"."kind"::text = 'route') = ("content_requests"."route_brief" is not null));--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_route_note" CHECK ("content_requests"."kind"::text <> 'route' or coalesce(char_length(btrim("content_requests"."note")), 0) >= 10);--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_route_result" CHECK ("content_requests"."route_id" is null or "content_requests"."kind"::text = 'route');--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_route_brief_shape" CHECK (jsonb_typeof("content_requests"."route_brief") = 'object' and octet_length("content_requests"."route_brief"::text) <= 4000);--> statement-breakpoint
-- route_id solo puede apuntar a una ruta curada (catálogo). Mantiene la regla de 0007 sobre guide_id.
CREATE OR REPLACE FUNCTION "public"."content_requests_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.guide_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.guides g WHERE g.id = NEW.guide_id AND g.place_id = NEW.place_id
  ) THEN
    RAISE EXCEPTION 'La guía pertenece a otro lugar' USING ERRCODE = 'RB004';
  END IF;
  IF NEW.route_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.routes r WHERE r.id = NEW.route_id AND r.user_id IS NULL
  ) THEN
    RAISE EXCEPTION 'La ruta de una solicitud debe ser una ruta curada del catálogo' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "content_requests_owner" ON "content_requests";--> statement-breakpoint
CREATE TRIGGER "content_requests_owner" BEFORE INSERT OR UPDATE OF "place_id", "guide_id", "route_id" ON "content_requests" FOR EACH ROW EXECUTE FUNCTION "public"."content_requests_check_owner"();
