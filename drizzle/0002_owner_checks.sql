-- Precheck: aborta si ya hay referencias cruzadas entre usuarios.
DO $$
DECLARE n bigint;
BEGIN
  SELECT
    (SELECT count(*) FROM public.route_items ri JOIN public.routes r ON r.id = ri.route_id
       JOIN public.places p ON p.id = ri.place_id WHERE p.user_id <> r.user_id)
    + (SELECT count(*) FROM public.trip_items ti JOIN public.trips t ON t.id = ti.trip_id
       JOIN public.places p ON p.id = ti.place_id WHERE p.user_id <> t.user_id)
    + (SELECT count(*) FROM public.trip_items ti JOIN public.trips t ON t.id = ti.trip_id
       JOIN public.routes r ON r.id = ti.route_id WHERE r.user_id <> t.user_id)
    + (SELECT count(*) FROM public.guides g JOIN public.places p ON p.id = g.place_id
       WHERE p.user_id <> g.user_id)
    + (SELECT count(*) FROM public.visits v JOIN public.places p ON p.id = v.place_id
       WHERE p.user_id <> v.user_id)
    + (SELECT count(*) FROM public.visits v JOIN public.trips t ON t.id = v.trip_id
       WHERE t.user_id <> v.user_id)
  INTO n;
  IF n > 0 THEN
    RAISE EXCEPTION 'Hay % filas con referencias a datos de otro usuario; corrígelas antes de aplicar 0002_owner_checks', n;
  END IF;
END $$;
--> statement-breakpoint
-- Anidamiento de rutas (como en 0001) más advisory lock por usuario para serializar altas de rutas hijas.
CREATE OR REPLACE FUNCTION "public"."route_items_check_nesting"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_owner uuid;
BEGIN
  IF NEW.child_route_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT user_id INTO v_owner FROM public.routes WHERE id = NEW.route_id;
  IF v_owner IS NOT NULL THEN
    -- Serializa altas de rutas hijas del mismo usuario (clase 1001 = anidamiento de rutas).
    PERFORM pg_advisory_xact_lock(1001, hashtext(v_owner::text));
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
-- route_items: el lugar debe ser del mismo usuario que la ruta.
CREATE OR REPLACE FUNCTION "public"."route_items_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.place_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.places p JOIN public.routes r ON r.id = NEW.route_id
    WHERE p.id = NEW.place_id AND p.user_id <> r.user_id
  ) THEN
    RAISE EXCEPTION 'El lugar pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "route_items_owner" BEFORE INSERT OR UPDATE OF "route_id", "place_id" ON "route_items" FOR EACH ROW EXECUTE FUNCTION "public"."route_items_check_owner"();
--> statement-breakpoint
-- trip_items: lugar y ruta deben ser del mismo usuario que el viaje.
CREATE OR REPLACE FUNCTION "public"."trip_items_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.place_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.places p JOIN public.trips t ON t.id = NEW.trip_id
    WHERE p.id = NEW.place_id AND p.user_id <> t.user_id
  ) THEN
    RAISE EXCEPTION 'El lugar pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  IF NEW.route_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.routes r JOIN public.trips t ON t.id = NEW.trip_id
    WHERE r.id = NEW.route_id AND r.user_id <> t.user_id
  ) THEN
    RAISE EXCEPTION 'La ruta pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "trip_items_owner" BEFORE INSERT OR UPDATE OF "trip_id", "place_id", "route_id" ON "trip_items" FOR EACH ROW EXECUTE FUNCTION "public"."trip_items_check_owner"();
--> statement-breakpoint
-- guides: el lugar debe ser del mismo usuario que la guía.
CREATE OR REPLACE FUNCTION "public"."guides_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.places p WHERE p.id = NEW.place_id AND p.user_id <> NEW.user_id) THEN
    RAISE EXCEPTION 'El lugar pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "guides_owner" BEFORE INSERT OR UPDATE OF "user_id", "place_id" ON "guides" FOR EACH ROW EXECUTE FUNCTION "public"."guides_check_owner"();
--> statement-breakpoint
-- visits: lugar y viaje deben ser del mismo usuario que la visita.
CREATE OR REPLACE FUNCTION "public"."visits_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.places p WHERE p.id = NEW.place_id AND p.user_id <> NEW.user_id) THEN
    RAISE EXCEPTION 'El lugar pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  IF NEW.trip_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.trips t WHERE t.id = NEW.trip_id AND t.user_id <> NEW.user_id
  ) THEN
    RAISE EXCEPTION 'El viaje pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "visits_owner" BEFORE INSERT OR UPDATE OF "user_id", "place_id", "trip_id" ON "visits" FOR EACH ROW EXECUTE FUNCTION "public"."visits_check_owner"();
