-- content_requests: el lugar y la guía deben ser del mismo usuario, y la guía del mismo lugar.
CREATE OR REPLACE FUNCTION "public"."content_requests_check_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.places p WHERE p.id = NEW.place_id AND p.user_id <> NEW.user_id) THEN
    RAISE EXCEPTION 'El lugar pertenece a otro usuario' USING ERRCODE = 'RB004';
  END IF;
  IF NEW.guide_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.guides g
    WHERE g.id = NEW.guide_id AND g.user_id = NEW.user_id AND g.place_id = NEW.place_id
  ) THEN
    RAISE EXCEPTION 'La guía pertenece a otro usuario o a otro lugar' USING ERRCODE = 'RB004';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "content_requests_owner" BEFORE INSERT OR UPDATE OF "user_id", "place_id", "guide_id" ON "content_requests" FOR EACH ROW EXECUTE FUNCTION "public"."content_requests_check_owner"();
