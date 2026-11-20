-- Verificación de los privilegios de rumbo_app (#82). No deja datos (BEGIN ... ROLLBACK).
-- Uso (con el rol dueño, no con rumbo_app):
--   psql "$URL_DUENO" -v ON_ERROR_STOP=1 -v u1=<uuid> -v u2=<uuid> \
--     -f scripts/db/verify-app-role.sql 2>&1 | grep -E "PASS|FAIL|SKIP"
-- Requiere 0008 aplicada. En Docker: u1/u2 del stub (scripts/db/local-neon-auth-stub.sql).
-- En Neon, u1 = tu id en neon_auth.user; u2 = otro usuario o el mismo (el caso 5 imprime SKIP).
-- Si `SET ROLE rumbo_app` falla por falta de membresía: GRANT rumbo_app TO CURRENT_USER (solo para
-- esta prueba) y repetir.
-- Cada caso imprime PASS, FAIL o SKIP. Esperado: ningún FAIL.
-- Para añadir un caso: copia el patrón de 4f dentro del bloque de casos.
BEGIN;
SELECT set_config('rb.u1', :'u1', true), set_config('rb.u2', :'u2', true);

-- Fixtures como dueño
DO $$
DECLARE
  u1 uuid := current_setting('rb.u1')::uuid;
  u2 uuid := current_setting('rb.u2')::uuid;
  p uuid; g uuid; ga uuid; rc uuid; rd uuid; t uuid; cr uuid;
BEGIN
  INSERT INTO places (slug, name, lat, lng) VALUES ('lugar-fixture-82', 'Lugar fixture', 39.4755, -0.3753) RETURNING id INTO p;
  INSERT INTO guides (place_id, slug, title, summary, body, script_long, content_hash) VALUES (p, 'lugar-fixture-82-es', 'G', 'x', 'x', 'x', 'h') RETURNING id INTO g;
  INSERT INTO guide_audios (guide_id, variant, url, duration_seconds, bytes, sha256) VALUES (g, 'long', 'https://example.com/a.mp3', 1, 1, 'x') RETURNING id INTO ga;
  INSERT INTO routes (user_id, slug, name) VALUES (NULL, 'curada-test', 'Curada') RETURNING id INTO rc;
  INSERT INTO route_items (route_id, position, place_id) VALUES (rc, 0, p);
  INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u1, 'Viaje fixture', 'Valencia', 39.47, -0.37) RETURNING id INTO t;
  INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'guide', p) RETURNING id INTO cr;
  IF u1 <> u2 THEN
    INSERT INTO routes (user_id, name) VALUES (u2, 'Ruta de u2') RETURNING id INTO rd;
  END IF;
  PERFORM set_config('rb.p', p::text, true);
  PERFORM set_config('rb.g', g::text, true);
  PERFORM set_config('rb.ga', ga::text, true);
  PERFORM set_config('rb.rc', rc::text, true);
  PERFORM set_config('rb.rd', COALESCE(rd::text, ''), true);
  PERFORM set_config('rb.t', t::text, true);
  PERFORM set_config('rb.cr', cr::text, true);
  PERFORM set_config('rb.has_mig', (to_regclass('drizzle.__drizzle_migrations') IS NOT NULL)::text, true);
END $$;

SET LOCAL ROLE rumbo_app;

DO $$
DECLARE
  u1 uuid := current_setting('rb.u1')::uuid;
  u2 uuid := current_setting('rb.u2')::uuid;
  p uuid := current_setting('rb.p')::uuid;
  g uuid := current_setting('rb.g')::uuid;
  ga uuid := current_setting('rb.ga')::uuid;
  rc uuid := current_setting('rb.rc')::uuid;
  rd uuid := NULLIF(current_setting('rb.rd'), '')::uuid;
  t uuid := current_setting('rb.t')::uuid;
  cr uuid := current_setting('rb.cr')::uuid;
  has_mig boolean := current_setting('rb.has_mig')::boolean;
  x uuid;
  n integer;
BEGIN
  IF current_user <> 'rumbo_app' THEN RAISE EXCEPTION 'FAIL 0: el rol activo es %, no rumbo_app', current_user; END IF;
  RAISE NOTICE 'PASS 0: rol activo rumbo_app';

  -- 1. lecturas de las 10 tablas
  BEGIN
    PERFORM count(*) FROM places;
    PERFORM count(*) FROM user_places;
    PERFORM count(*) FROM guides;
    PERFORM count(*) FROM guide_audios;
    PERFORM count(*) FROM routes;
    PERFORM count(*) FROM route_items;
    PERFORM count(*) FROM trips;
    PERFORM count(*) FROM trip_items;
    PERFORM count(*) FROM visits;
    PERFORM count(*) FROM content_requests;
    RAISE NOTICE 'PASS 1: lecturas de las 10 tablas';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 1: % %', SQLSTATE, SQLERRM;
  END;
  -- 2a. INSERT en guides
  BEGIN
    INSERT INTO guides (place_id, slug, title, summary, body, script_long, content_hash) VALUES (p, 'guia-x-es', 'x', 'x', 'x', 'x', 'h');
    RAISE NOTICE 'FAIL 2a: INSERT en guides aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2a: INSERT en guides (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2a: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2b. UPDATE en guides
  BEGIN
    UPDATE guides SET title = 'x' WHERE id = g;
    RAISE NOTICE 'FAIL 2b: UPDATE en guides aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2b: UPDATE en guides (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2b: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2c. DELETE en guides
  BEGIN
    DELETE FROM guides WHERE id = g;
    RAISE NOTICE 'FAIL 2c: DELETE en guides aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2c: DELETE en guides (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2c: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2d. INSERT en guide_audios
  BEGIN
    INSERT INTO guide_audios (guide_id, variant, url, duration_seconds, bytes, sha256) VALUES (g, 'short', 'https://x', 1, 1, 'x');
    RAISE NOTICE 'FAIL 2d: INSERT en guide_audios aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2d: INSERT en guide_audios (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2d: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2e. UPDATE en guide_audios
  BEGIN
    UPDATE guide_audios SET url = 'x';
    RAISE NOTICE 'FAIL 2e: UPDATE en guide_audios aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2e: UPDATE en guide_audios (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2e: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2f. UPDATE en places
  BEGIN
    UPDATE places SET name = 'x' WHERE id = p;
    RAISE NOTICE 'FAIL 2f: UPDATE en places aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2f: UPDATE en places (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2f: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2g. DELETE en places
  BEGIN
    DELETE FROM places WHERE id = p;
    RAISE NOTICE 'FAIL 2g: DELETE en places aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2g: DELETE en places (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2g: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2h. UPDATE de estado en content_requests
  BEGIN
    UPDATE content_requests SET status = 'done' WHERE id = cr;
    RAISE NOTICE 'FAIL 2h: UPDATE de estado en content_requests aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2h: UPDATE de estado en content_requests (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2h: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2m. UPDATE de route_id en content_requests (#84)
  BEGIN
    UPDATE content_requests SET route_id = NULL;
    RAISE NOTICE 'FAIL 2m: UPDATE de route_id en content_requests aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2m: UPDATE de route_id en content_requests (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2m: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2i. UPDATE en user_places
  BEGIN
    UPDATE user_places SET created_at = now();
    RAISE NOTICE 'FAIL 2i: UPDATE en user_places aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2i: UPDATE en user_places (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2i: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2j. DELETE en guide_audios
  BEGIN
    DELETE FROM guide_audios WHERE id = ga;
    RAISE NOTICE 'FAIL 2j: DELETE en guide_audios aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2j: DELETE en guide_audios (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2j: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2k. INSERT ... ON CONFLICT DO UPDATE en places
  BEGIN
    INSERT INTO places (slug, name, lat, lng) VALUES ('lugar-fixture-82', 'x', 1, 1) ON CONFLICT (slug) DO UPDATE SET name = 'x';
    RAISE NOTICE 'FAIL 2k: INSERT ... ON CONFLICT DO UPDATE en places aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2k: INSERT ... ON CONFLICT DO UPDATE en places (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2k: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 2l. TRUNCATE guides
  BEGIN
    TRUNCATE guides;
    RAISE NOTICE 'FAIL 2l: TRUNCATE guides aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 2l: TRUNCATE guides (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2l: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 3a. INSERT de ruta curada (user_id NULL)
  BEGIN
    INSERT INTO routes (user_id, slug, name) VALUES (NULL, 'curada-x', 'X');
    RAISE NOTICE 'FAIL 3a: INSERT de ruta curada (user_id NULL) aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 3a: INSERT de ruta curada (user_id NULL) (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 3a: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 3b. UPDATE de ruta curada afecta 0 filas
  BEGIN
    UPDATE routes SET name = 'x' WHERE id = rc;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE NOTICE 'PASS 3b: UPDATE de ruta curada afecta 0 filas (filas=%)', n; ELSE RAISE NOTICE 'FAIL 3b: UPDATE de ruta curada afecta 0 filas (filas=%, esperado 0)', n; END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 3b: % %', SQLSTATE, SQLERRM;
  END;
  -- 3c. DELETE de ruta curada afecta 0 filas
  BEGIN
    DELETE FROM routes WHERE id = rc;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE NOTICE 'PASS 3c: DELETE de ruta curada afecta 0 filas (filas=%)', n; ELSE RAISE NOTICE 'FAIL 3c: DELETE de ruta curada afecta 0 filas (filas=%, esperado 0)', n; END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 3c: % %', SQLSTATE, SQLERRM;
  END;
  -- 3d. INSERT de route_items en ruta curada
  BEGIN
    INSERT INTO route_items (route_id, position, place_id) VALUES (rc, 5, p);
    RAISE NOTICE 'FAIL 3d: INSERT de route_items en ruta curada aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 3d: INSERT de route_items en ruta curada (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 3d: % %', SQLSTATE, SQLERRM; END IF;
  END;
  -- 3e. DELETE de route_items de ruta curada afecta 0 filas
  BEGIN
    DELETE FROM route_items WHERE route_id = rc;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE NOTICE 'PASS 3e: DELETE de route_items de ruta curada afecta 0 filas (filas=%)', n; ELSE RAISE NOTICE 'FAIL 3e: DELETE de route_items de ruta curada afecta 0 filas (filas=%, esperado 0)', n; END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 3e: % %', SQLSTATE, SQLERRM;
  END;
  -- 4a. registrar POI (INSERT en places ... ON CONFLICT DO NOTHING)
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin, osm_type, osm_id) VALUES ('poi-osm-node-9', 'POI', 1, 1, 'osm', 'node', 9) ON CONFLICT DO NOTHING RETURNING id INTO x;
    IF x IS NULL THEN RAISE EXCEPTION 'no insertó'; END IF;
    RAISE NOTICE 'PASS 4a: registrar POI (INSERT en places ... ON CONFLICT DO NOTHING)';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4a: % %', SQLSTATE, SQLERRM;
  END;
  -- 4b. guardar y quitar lugar (user_places)
  BEGIN
    INSERT INTO user_places (user_id, place_id) VALUES (u1, p);
    DELETE FROM user_places WHERE user_id = u1 AND place_id = p;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'filas=%', n; END IF;
    RAISE NOTICE 'PASS 4b: guardar y quitar lugar (user_places)';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4b: % %', SQLSTATE, SQLERRM;
  END;
  -- 4c. ruta propia: crear, editar, borrar
  BEGIN
    INSERT INTO routes (user_id, name) VALUES (u1, 'Propia') RETURNING id INTO x;
    INSERT INTO route_items (route_id, position, place_id) VALUES (x, 0, p);
    UPDATE routes SET name = 'Propia 2' WHERE id = x AND user_id = u1;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'update filas=%', n; END IF;
    DELETE FROM route_items WHERE route_id = x;
    DELETE FROM routes WHERE id = x AND user_id = u1;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'delete filas=%', n; END IF;
    RAISE NOTICE 'PASS 4c: ruta propia: crear, editar, borrar';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4c: % %', SQLSTATE, SQLERRM;
  END;
  -- 4d. viaje: crear con ruta curada, FOR UPDATE y actualizar
  BEGIN
    INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u1, 'Viaje', 'Valencia', 39.47, -0.37) RETURNING id INTO x;
    INSERT INTO trip_items (trip_id, position, route_id) VALUES (x, 0, rc);
    PERFORM id FROM trips WHERE id = x FOR UPDATE;
    UPDATE trips SET current_place_id = p WHERE id = x;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'update filas=%', n; END IF;
    RAISE NOTICE 'PASS 4d: viaje: crear con ruta curada, FOR UPDATE y actualizar';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4d: % %', SQLSTATE, SQLERRM;
  END;
  -- 4e. visita: crear y borrar
  BEGIN
    INSERT INTO visits (user_id, place_id, trip_id) VALUES (u1, p, t) RETURNING id INTO x;
    DELETE FROM visits WHERE id = x;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'filas=%', n; END IF;
    RAISE NOTICE 'PASS 4e: visita: crear y borrar';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4e: % %', SQLSTATE, SQLERRM;
  END;
  -- 4f. solicitud de contenido: crear (con ON CONFLICT DO NOTHING) y cancelar
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'stops', p) ON CONFLICT DO NOTHING RETURNING id INTO x;
    IF x IS NULL THEN RAISE EXCEPTION 'no insertó'; END IF;
    DELETE FROM content_requests WHERE id = x AND user_id = u1;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'filas=%', n; END IF;
    RAISE NOTICE 'PASS 4f: solicitud de contenido: crear (con ON CONFLICT DO NOTHING) y cancelar';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4f: % %', SQLSTATE, SQLERRM;
  END;
  -- 4h. solicitud de ruta (#84): crear, leer y cancelar (el trigger lee routes bajo RLS)
  BEGIN
    INSERT INTO content_requests (user_id, kind, note, route_brief) VALUES (u1, 'route', 'Ruta de prueba larga', '{"area":{"name":"X","center":{"lat":1,"lng":1},"bbox":[0,0,2,2]},"durationMinutes":null,"mode":"walk","theme":null}') RETURNING id INTO x;
    IF x IS NULL THEN RAISE EXCEPTION 'no insertó'; END IF;
    IF NOT EXISTS (SELECT 1 FROM content_requests WHERE id = x AND user_id = u1 AND kind::text = 'route') THEN RAISE EXCEPTION 'no se puede leer'; END IF;
    DELETE FROM content_requests WHERE id = x AND user_id = u1;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'filas=%', n; END IF;
    RAISE NOTICE 'PASS 4h: solicitud de ruta: crear, leer y cancelar';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4h: % %', SQLSTATE, SQLERRM;
  END;

  -- 5. Trigger de propiedad (RB004) con el rol restringido: ruta ajena en un viaje propio (antes de 4g)
  IF u1 = u2 THEN
    RAISE NOTICE 'SKIP 5: u1 = u2';
  ELSE
    BEGIN
      INSERT INTO trip_items (trip_id, position, route_id) VALUES (t, 1, rd);
      RAISE NOTICE 'FAIL 5: ruta ajena aceptada en viaje';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 5: ruta ajena en viaje (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 5: % %', SQLSTATE, SQLERRM; END IF;
    END;
  END IF;
  -- 4g. borrar viaje (cascada a trip_items)
  BEGIN
    DELETE FROM trips WHERE id = t AND user_id = u1;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'filas=%', n; END IF;
    IF EXISTS (SELECT 1 FROM trip_items WHERE trip_id = t) THEN RAISE EXCEPTION 'trip_items no cascadeó'; END IF;
    RAISE NOTICE 'PASS 4g: borrar viaje (cascada a trip_items)';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 4g: % %', SQLSTATE, SQLERRM;
  END;
  -- 6. drizzle.__drizzle_migrations inaccesible para rumbo_app
  IF NOT has_mig THEN
    RAISE NOTICE 'SKIP 6: drizzle.__drizzle_migrations no existe en este entorno';
  ELSE
    BEGIN
      EXECUTE 'SELECT count(*) FROM drizzle.__drizzle_migrations';
      RAISE NOTICE 'FAIL 6a: SELECT en drizzle.__drizzle_migrations aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 6a: SELECT en drizzle.__drizzle_migrations (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 6a: % %', SQLSTATE, SQLERRM; END IF;
    END;
    BEGIN
      EXECUTE 'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (''x'', 1)';
      RAISE NOTICE 'FAIL 6b: INSERT en drizzle.__drizzle_migrations aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 6b: INSERT en drizzle.__drizzle_migrations (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 6b: % %', SQLSTATE, SQLERRM; END IF;
    END;
    BEGIN
      EXECUTE 'DELETE FROM drizzle.__drizzle_migrations';
      RAISE NOTICE 'FAIL 6c: DELETE en drizzle.__drizzle_migrations aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = '42501' THEN RAISE NOTICE 'PASS 6c: DELETE en drizzle.__drizzle_migrations (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 6c: % %', SQLSTATE, SQLERRM; END IF;
    END;
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
