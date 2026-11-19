ALTER TABLE "route_items" ADD CONSTRAINT "route_items_route_position_unique" UNIQUE ("route_id", "position") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE "trip_items" ADD CONSTRAINT "trip_items_trip_position_unique" UNIQUE ("trip_id", "position") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."route_items_check_nesting"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.child_route_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- (c) la hija debe ser del mismo usuario que la padre
  IF (SELECT user_id FROM public.routes WHERE id = NEW.child_route_id)
     IS DISTINCT FROM (SELECT user_id FROM public.routes WHERE id = NEW.route_id) THEN
    RAISE EXCEPTION 'La ruta hija pertenece a otro usuario' USING ERRCODE = 'RB003';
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
CREATE TRIGGER "route_items_nesting" BEFORE INSERT OR UPDATE OF "route_id", "child_route_id" ON "route_items" FOR EACH ROW EXECUTE FUNCTION "public"."route_items_check_nesting"();
