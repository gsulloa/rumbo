-- Verificación del schema de dominio. No deja datos (BEGIN ... ROLLBACK).
-- Uso:
--   psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<uuid> -v u2=<uuid> \
--     -f scripts/db/verify-schema.sql
-- En Neon, u1 = tu id en neon_auth.user; u2 = otro usuario existente o el mismo
-- (en ese caso los casos 9 y 11 imprimen SKIP). Cada caso imprime PASS o FAIL.
BEGIN;
SELECT set_config('rb.u1', :'u1', true), set_config('rb.u2', :'u2', true);

DO $$
DECLARE
  u1 uuid := current_setting('rb.u1')::uuid;
  u2 uuid := current_setting('rb.u2')::uuid;
  p_cat uuid; p_llo uuid; p_tor uuid;
  r_a uuid; r_b uuid; r_c uuid; r_d uuid;
  p_x uuid; t_a uuid; t_x uuid; v_a uuid;
  g_llo uuid; g_stop uuid; cr_a uuid;
BEGIN
  INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u1, 'catedral-de-valencia', 'Catedral de Valencia', 39.4755, -0.3753) RETURNING id INTO p_cat;
  INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u1, 'llotja-de-la-seda', 'Llotja de la Seda', 39.4744, -0.3784) RETURNING id INTO p_llo;
  INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u1, 'torres-de-serranos', 'Torres de Serranos', 39.4791, -0.3759) RETURNING id INTO p_tor;
  INSERT INTO routes (user_id, name) VALUES (u1, 'A') RETURNING id INTO r_a;
  INSERT INTO routes (user_id, name) VALUES (u1, 'B') RETURNING id INTO r_b;
  INSERT INTO routes (user_id, name) VALUES (u1, 'C') RETURNING id INTO r_c;
  INSERT INTO visits (user_id, place_id) VALUES (u1, p_cat);

  -- 1. slug duplicado
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u1, 'catedral-de-valencia', 'Dup', 0, 0);
    RAISE NOTICE 'FAIL 1: slug duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 1: slug duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 1: %', SQLSTATE; END IF;
  END;

  -- 2. lat fuera de rango
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u1, 'lat-mala', 'Lat', 91, 0);
    RAISE NOTICE 'FAIL 2: lat=91 aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 2: lat=91 (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2: %', SQLSTATE; END IF;
  END;

  -- 3. OSM duplicado
  INSERT INTO places (user_id, slug, name, lat, lng, origin, osm_type, osm_id) VALUES (u1, 'osm-uno', 'OSM 1', 1, 1, 'osm', 'node', 123);
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng, origin, osm_type, osm_id) VALUES (u1, 'osm-dos', 'OSM 2', 1, 1, 'osm', 'node', 123);
    RAISE NOTICE 'FAIL 3: OSM duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 3: OSM duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 3: %', SQLSTATE; END IF;
  END;

  -- 4. origin osm sin osm_id falla; curated con osm_id pasa
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng, origin) VALUES (u1, 'osm-sin-id', 'Sin id', 1, 1, 'osm');
    RAISE NOTICE 'FAIL 4a: osm sin osm_id aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 4a: osm sin osm_id (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 4a: %', SQLSTATE; END IF;
  END;
  INSERT INTO places (user_id, slug, name, lat, lng, origin, osm_type, osm_id) VALUES (u1, 'curated-con-osm', 'Curated', 1, 1, 'curated', 'way', 456);
  RAISE NOTICE 'PASS 4b: curated con osm_id';

  -- 5. borrar lugar con visita
  BEGIN
    DELETE FROM places WHERE id = p_cat;
    RAISE NOTICE 'FAIL 5: borrado de lugar con visita';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE IN ('23503','23001') THEN RAISE NOTICE 'PASS 5: lugar con visita (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 5: %', SQLSTATE; END IF;
  END;

  -- 6. borrar lugar usado en una ruta
  INSERT INTO route_items (route_id, position, place_id) VALUES (r_a, 0, p_llo);
  BEGIN
    DELETE FROM places WHERE id = p_llo;
    RAISE NOTICE 'FAIL 6: borrado de lugar en ruta';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE IN ('23503','23001') THEN RAISE NOTICE 'PASS 6: lugar en ruta (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 6: %', SQLSTATE; END IF;
  END;

  -- 7. lugar y ruta a la vez
  BEGIN
    INSERT INTO route_items (route_id, position, place_id, child_route_id) VALUES (r_b, 5, p_tor, r_c);
    RAISE NOTICE 'FAIL 7: item con lugar y ruta';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 7: lugar y ruta a la vez (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 7: %', SQLSTATE; END IF;
  END;

  -- 8. anidamiento (8d usa C: en A el trigger responde RB001 antes que el check)
  INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_a, 1, r_b);
  RAISE NOTICE 'PASS 8a: B dentro de A';
  BEGIN
    INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_b, 0, r_c);
    RAISE NOTICE 'FAIL 8b: C dentro de B aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB002' THEN RAISE NOTICE 'PASS 8b: C dentro de B (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 8b: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_c, 0, r_a);
    RAISE NOTICE 'FAIL 8c: A dentro de C aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB001' THEN RAISE NOTICE 'PASS 8c: A dentro de C (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 8c: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_c, 9, r_c);
    RAISE NOTICE 'FAIL 8d: C dentro de C aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 8d: C dentro de C (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 8d: %', SQLSTATE; END IF;
  END;

  -- 9. ruta de otro usuario
  IF u1 <> u2 THEN
    INSERT INTO routes (user_id, name) VALUES (u2, 'D') RETURNING id INTO r_d;
    BEGIN
      INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_c, 7, r_d);
      RAISE NOTICE 'FAIL 9: ruta de otro usuario aceptada';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB003' THEN RAISE NOTICE 'PASS 9: otro usuario (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 9: %', SQLSTATE; END IF;
    END;
  ELSE
    RAISE NOTICE 'SKIP 9: u1 y u2 son iguales';
  END IF;

  -- 10. unicos diferidos: intercambio de posiciones
  INSERT INTO route_items (route_id, position, place_id) VALUES (r_c, 0, p_cat), (r_c, 1, p_llo), (r_c, 2, p_tor);
  UPDATE route_items SET position = 2 - position WHERE route_id = r_c;
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE NOTICE 'PASS 10a: intercambio de posiciones';
  SET CONSTRAINTS ALL DEFERRED;
  BEGIN
    UPDATE route_items SET position = 0 WHERE route_id = r_c;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE NOTICE 'FAIL 10b: posiciones duplicadas aceptadas';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 10b: posiciones duplicadas (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 10b: %', SQLSTATE; END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;

  -- 11. propiedad (RB004): referencias a datos de otro usuario
  IF u1 <> u2 THEN
    INSERT INTO places (user_id, slug, name, lat, lng) VALUES (u2, 'ajeno', 'Ajeno', 1, 1) RETURNING id INTO p_x;
    INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u1, 'Viaje A', 'Valencia', 39.47, -0.37) RETURNING id INTO t_a;
    INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u2, 'Viaje X', 'Valencia', 39.47, -0.37) RETURNING id INTO t_x;
    BEGIN
      INSERT INTO route_items (route_id, position, place_id) VALUES (r_c, 20, p_x);
      RAISE NOTICE 'FAIL 11a: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11a: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11a: %', SQLSTATE; END IF;
    END;
    BEGIN
      UPDATE route_items SET place_id = p_x WHERE route_id = r_c AND place_id = p_cat;
      RAISE NOTICE 'FAIL 11b: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11b: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11b: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO trip_items (trip_id, position, place_id) VALUES (t_a, 0, p_x);
      RAISE NOTICE 'FAIL 11c: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11c: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11c: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO trip_items (trip_id, position, route_id) VALUES (t_a, 1, r_d);
      RAISE NOTICE 'FAIL 11d: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11d: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11d: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO guides (user_id, place_id, slug, title, summary, body, script_long, content_hash) VALUES (u1, p_x, 'guia-ajena', 'T', 'S', 'B', 'L', 'h');
      RAISE NOTICE 'FAIL 11e: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11e: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11e: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO visits (user_id, place_id) VALUES (u1, p_x);
      RAISE NOTICE 'FAIL 11f: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11f: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11f: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO visits (user_id, place_id, trip_id) VALUES (u1, p_cat, t_x);
      RAISE NOTICE 'FAIL 11g: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11g: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11g: %', SQLSTATE; END IF;
    END;
    INSERT INTO trip_items (trip_id, position, place_id) VALUES (t_a, 2, p_cat);
    INSERT INTO trip_items (trip_id, position, route_id) VALUES (t_a, 3, r_c);
    RAISE NOTICE 'PASS 11h: mismo usuario aceptado';
  ELSE
    RAISE NOTICE 'SKIP 11: u1 y u2 son iguales';
  END IF;

  -- 12. sin regresiones: la FK responde antes que el trigger; set null de visits.trip_id
  BEGIN
    INSERT INTO route_items (route_id, position, place_id) VALUES (r_c, 30, gen_random_uuid());
    RAISE NOTICE 'FAIL 12a: lugar inexistente aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23503' THEN RAISE NOTICE 'PASS 12a: lugar inexistente (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 12a: %', SQLSTATE; END IF;
  END;
  INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u1, 'Viaje V', 'Valencia', 39.47, -0.37) RETURNING id INTO v_a;
  INSERT INTO visits (user_id, place_id, trip_id) VALUES (u1, p_llo, v_a);
  DELETE FROM trips WHERE id = v_a;
  IF EXISTS (SELECT 1 FROM visits WHERE place_id = p_llo AND trip_id IS NULL) THEN
    RAISE NOTICE 'PASS 12b: set null de visits.trip_id';
  ELSE
    RAISE NOTICE 'FAIL 12b: la visita no quedó con trip_id nulo';
  END IF;

  -- 13. lugares de Wikipedia (#49): dedupe por (user_id, wikidata_id), checks de origen y formato
  INSERT INTO places (user_id, slug, name, lat, lng, origin, wikidata_id) VALUES (u1, 'torres-de-serranos-wd-q1192737', 'Torres de Serranos', 39.4791, -0.3759, 'wikipedia', 'Q1192737');
  RAISE NOTICE 'PASS 13a: wikipedia con QID';
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng, origin, wikidata_id) VALUES (u1, 'otra-wd', 'Otra', 1, 1, 'wikipedia', 'Q1192737');
    RAISE NOTICE 'FAIL 13b: QID duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 13b: QID duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13b: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng, origin) VALUES (u1, 'wiki-sin-qid', 'Sin QID', 1, 1, 'wikipedia');
    RAISE NOTICE 'FAIL 13c: wikipedia sin QID aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 13c: wikipedia sin QID (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13c: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO places (user_id, slug, name, lat, lng, wikidata_id) VALUES (u1, 'qid-malo', 'QID malo', 1, 1, 'X12');
    RAISE NOTICE 'FAIL 13d: QID inválido aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 13d: QID inválido (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13d: %', SQLSTATE; END IF;
  END;
  INSERT INTO places (user_id, slug, name, lat, lng, wikidata_id) VALUES (u1, 'curado-con-qid', 'Curado', 1, 1, 'Q42');
  RAISE NOTICE 'PASS 13e: curado con QID distinto';
  IF u1 <> u2 THEN
    INSERT INTO places (user_id, slug, name, lat, lng, origin, wikidata_id) VALUES (u2, 'torres-de-serranos-wd-q1192737', 'Torres de Serranos', 39.4791, -0.3759, 'wikipedia', 'Q1192737');
    RAISE NOTICE 'PASS 13f: mismo QID en otro usuario';
  ELSE
    RAISE NOTICE 'SKIP 13f: u1 y u2 son iguales';
  END IF;

  -- 14. puntos internos (#53): una guía general por (lugar, idioma) y N puntos con stop_position >= 1
  INSERT INTO guides (user_id, place_id, slug, language, title, summary, body, script_long, content_hash)
    VALUES (u1, p_llo, 'llotja-de-la-seda-es', 'es', 'Llotja', 'Resumen', 'Cuerpo', 'Guion', 'hash-a');
  SELECT id INTO g_llo FROM guides WHERE slug = 'llotja-de-la-seda-es' AND user_id = u1;
  RAISE NOTICE 'PASS 14a: guía general';
  BEGIN
    INSERT INTO guides (user_id, place_id, slug, language, title, summary, body, script_long, content_hash)
      VALUES (u1, p_llo, 'llotja-dup-es', 'es', 'Otra general', 'Resumen', 'Cuerpo', 'Guion', 'hash-b');
    RAISE NOTICE 'FAIL 14b: segunda guía general aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 14b: segunda guía general (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 14b: %', SQLSTATE; END IF;
  END;
  INSERT INTO guides (user_id, place_id, slug, language, title, summary, body, script_long, content_hash, stop_position)
    VALUES (u1, p_llo, 'llotja-sala-es', 'es', 'Sala', 'Resumen', 'Cuerpo', 'Guion', 'hash-c', 1);
  SELECT id INTO g_stop FROM guides WHERE slug = 'llotja-sala-es' AND user_id = u1;
  RAISE NOTICE 'PASS 14c: punto interno junto a la guía general';
  BEGIN
    INSERT INTO guides (user_id, place_id, slug, language, title, summary, body, script_long, content_hash, stop_position)
      VALUES (u1, p_llo, 'llotja-cero-es', 'es', 'Cero', 'Resumen', 'Cuerpo', 'Guion', 'hash-d', 0);
    RAISE NOTICE 'FAIL 14d: stop_position 0 aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 14d: stop_position 0 (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 14d: %', SQLSTATE; END IF;
  END;

  -- 15. solicitudes de contenido (#67): únicos abiertos, check de guide_id, trigger de propiedad, largo de nota
  INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'guide', p_tor) RETURNING id INTO cr_a;
  RAISE NOTICE 'PASS 15a: solicitud guide';
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'guide', p_tor);
    RAISE NOTICE 'FAIL 15b: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 15b: segunda guide abierta (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15b: %', SQLSTATE; END IF;
  END;
  UPDATE content_requests SET status = 'done' WHERE id = cr_a;
  INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'guide', p_tor);
  RAISE NOTICE 'PASS 15c: nueva guide tras cerrar la anterior';
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'audio', p_llo);
    RAISE NOTICE 'FAIL 15d: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 15d: audio sin guide_id (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15d: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, guide_id) VALUES (u1, 'guide', p_llo, g_llo);
    RAISE NOTICE 'FAIL 15e: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 15e: guide con guide_id (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15e: %', SQLSTATE; END IF;
  END;
  INSERT INTO content_requests (user_id, kind, place_id, guide_id) VALUES (u1, 'audio', p_llo, g_stop);
  RAISE NOTICE 'PASS 15f: audio de un punto';
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, guide_id) VALUES (u1, 'audio', p_llo, g_stop);
    RAISE NOTICE 'FAIL 15g: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 15g: segundo audio abierto (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15g: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, guide_id) VALUES (u1, 'audio', p_cat, g_llo);
    RAISE NOTICE 'FAIL 15h: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 15h: guía de otro lugar (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15h: %', SQLSTATE; END IF;
  END;
  IF u1 <> u2 THEN
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id) VALUES (u2, 'stops', p_tor);
    RAISE NOTICE 'FAIL 15i: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 15i: lugar de otro usuario (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15i: %', SQLSTATE; END IF;
  END;
  ELSE
    RAISE NOTICE 'SKIP 15i: u1 y u2 son iguales';
  END IF;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, note) VALUES (u1, 'stops', p_tor, repeat('a', 501));
    RAISE NOTICE 'FAIL 15j: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 15j: nota de 501 caracteres (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15j: %', SQLSTATE; END IF;
  END;
END $$;

ROLLBACK;
