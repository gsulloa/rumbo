-- #82: rol restringido para la app (Vercel usa DATABASE_URL_APP con este rol).
-- El worker, el importador y las migraciones siguen con el rol dueño, que no está sujeto a RLS.
-- La contraseña se pone a mano (docs/deploy.md); nunca en el repo. Compatible hacia atrás.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rumbo_app') THEN
    CREATE ROLE rumbo_app NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO rumbo_app;--> statement-breakpoint
GRANT SELECT ON ALL TABLES IN SCHEMA public TO rumbo_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO rumbo_app;--> statement-breakpoint
GRANT INSERT ON "places" TO rumbo_app;--> statement-breakpoint
GRANT INSERT, DELETE ON "user_places" TO rumbo_app;--> statement-breakpoint
GRANT INSERT, DELETE ON "content_requests" TO rumbo_app;--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON "routes", "route_items", "trips", "trip_items", "visits" TO rumbo_app;--> statement-breakpoint
-- Rutas curadas (user_id NULL): rumbo_app las lee pero no las escribe. El dueño se salta RLS (sin FORCE).
ALTER TABLE "routes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "routes_app_read" ON "routes";--> statement-breakpoint
CREATE POLICY "routes_app_read" ON "routes" FOR SELECT TO rumbo_app USING (true);--> statement-breakpoint
DROP POLICY IF EXISTS "routes_app_write" ON "routes";--> statement-breakpoint
CREATE POLICY "routes_app_write" ON "routes" FOR ALL TO rumbo_app
  USING ("user_id" IS NOT NULL) WITH CHECK ("user_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "route_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "route_items_app_read" ON "route_items";--> statement-breakpoint
CREATE POLICY "route_items_app_read" ON "route_items" FOR SELECT TO rumbo_app USING (true);--> statement-breakpoint
DROP POLICY IF EXISTS "route_items_app_write" ON "route_items";--> statement-breakpoint
CREATE POLICY "route_items_app_write" ON "route_items" FOR ALL TO rumbo_app
  USING (EXISTS (SELECT 1 FROM public.routes r WHERE r.id = "route_items"."route_id" AND r.user_id IS NOT NULL))
  WITH CHECK (EXISTS (SELECT 1 FROM public.routes r WHERE r.id = "route_items"."route_id" AND r.user_id IS NOT NULL));
