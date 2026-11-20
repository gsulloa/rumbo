-- Verificación del schema de dominio (catálogo global, #80). No deja datos (BEGIN ... ROLLBACK).
-- Uso:
--   psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<uuid> -v u2=<uuid> \
--     -f scripts/db/verify-schema.sql
-- En Neon, u1 = tu id en neon_auth.user; u2 = otro usuario existente o el mismo
-- (en ese caso los casos 9, 11, 15i y 15k imprimen SKIP). Cada caso imprime PASS o FAIL.
BEGIN;
SELECT set_config('rb.u1', :'u1', true), set_config('rb.u2', :'u2', true);

DO $$
DECLARE
  u1 uuid := current_setting('rb.u1')::uuid;
  u2 uuid := current_setting('rb.u2')::uuid;
  p_cat uuid; p_llo uuid; p_tor uuid;
  r_a uuid; r_b uuid; r_c uuid; r_d uuid;
  r_cur uuid; p_x uuid; t_a uuid; t_x uuid; v_a uuid;
  g_llo uuid; g_stop uuid; cr_a uuid;
  cr_r uuid; r_cur2 uuid; cr_g uuid;
  brief jsonb := '{"area":{"name":"Valencia","center":{"lat":39.47,"lng":-0.37},"bbox":[-0.42,39.44,-0.33,39.5]},"durationMinutes":240,"mode":"walk","theme":null}';
BEGIN
  INSERT INTO places (slug, name, lat, lng) VALUES ('catedral-de-valencia', 'Catedral de Valencia', 39.4755, -0.3753) RETURNING id INTO p_cat;
  INSERT INTO places (slug, name, lat, lng) VALUES ('llotja-de-la-seda', 'Llotja de la Seda', 39.4744, -0.3784) RETURNING id INTO p_llo;
  INSERT INTO places (slug, name, lat, lng) VALUES ('torres-de-serranos', 'Torres de Serranos', 39.4791, -0.3759) RETURNING id INTO p_tor;
  INSERT INTO routes (user_id, name) VALUES (u1, 'A') RETURNING id INTO r_a;
  INSERT INTO routes (user_id, name) VALUES (u1, 'B') RETURNING id INTO r_b;
  INSERT INTO routes (user_id, name) VALUES (u1, 'C') RETURNING id INTO r_c;
  INSERT INTO visits (user_id, place_id) VALUES (u1, p_cat);

  -- 1. slug duplicado
  BEGIN
    INSERT INTO places (slug, name, lat, lng) VALUES ('catedral-de-valencia', 'Dup', 0, 0);
    RAISE NOTICE 'FAIL 1: slug duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 1: slug duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 1: %', SQLSTATE; END IF;
  END;

  -- 2. lat fuera de rango
  BEGIN
    INSERT INTO places (slug, name, lat, lng) VALUES ('lat-mala', 'Lat', 91, 0);
    RAISE NOTICE 'FAIL 2: lat=91 aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 2: lat=91 (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 2: %', SQLSTATE; END IF;
  END;

  -- 3. OSM duplicado
  INSERT INTO places (slug, name, lat, lng, origin, osm_type, osm_id) VALUES ('osm-uno', 'OSM 1', 1, 1, 'osm', 'node', 123);
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin, osm_type, osm_id) VALUES ('osm-dos', 'OSM 2', 1, 1, 'osm', 'node', 123);
    RAISE NOTICE 'FAIL 3: OSM duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 3: OSM duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 3: %', SQLSTATE; END IF;
  END;

  -- 4. origin osm sin osm_id falla; curated con osm_id pasa
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin) VALUES ('osm-sin-id', 'Sin id', 1, 1, 'osm');
    RAISE NOTICE 'FAIL 4a: osm sin osm_id aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 4a: osm sin osm_id (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 4a: %', SQLSTATE; END IF;
  END;
  INSERT INTO places (slug, name, lat, lng, origin, osm_type, osm_id) VALUES ('curated-con-osm', 'Curated', 1, 1, 'curated', 'way', 456);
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

  -- 9b. una ruta propia no puede contener una curada (user_id NULL)
  INSERT INTO routes (user_id, slug, name) VALUES (NULL, 'curada-a', 'Curada A') RETURNING id INTO r_cur;
  BEGIN
    INSERT INTO route_items (route_id, position, child_route_id) VALUES (r_c, 8, r_cur);
    RAISE NOTICE 'FAIL 9b: curada dentro de ruta propia aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB003' THEN RAISE NOTICE 'PASS 9b: curada en ruta propia (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 9b: %', SQLSTATE; END IF;
  END;
  -- 9c. ruta sin dueño exige slug
  BEGIN
    INSERT INTO routes (user_id, name) VALUES (NULL, 'Sin slug');
    RAISE NOTICE 'FAIL 9c: curada sin slug aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 9c: curada sin slug (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 9c: %', SQLSTATE; END IF;
  END;
  -- 9d. ruta propia no lleva slug
  BEGIN
    INSERT INTO routes (user_id, slug, name) VALUES (u1, 'propia-con-slug', 'X');
    RAISE NOTICE 'FAIL 9d: propia con slug aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 9d: propia con slug (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 9d: %', SQLSTATE; END IF;
  END;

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

  -- 11. propiedad (RB004) y catálogo: referencias a datos de otro usuario
  IF u1 <> u2 THEN
    INSERT INTO places (slug, name, lat, lng) VALUES ('ajeno', 'Ajeno', 1, 1) RETURNING id INTO p_x;
    INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u1, 'Viaje A', 'Valencia', 39.47, -0.37) RETURNING id INTO t_a;
    INSERT INTO trips (user_id, name, destination_name, destination_lat, destination_lng) VALUES (u2, 'Viaje X', 'Valencia', 39.47, -0.37) RETURNING id INTO t_x;
    BEGIN
      INSERT INTO route_items (route_id, position, place_id) VALUES (r_c, 20, p_x);
      RAISE NOTICE 'PASS 11a: lugar del catálogo en ruta propia';
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'FAIL 11a: %', SQLSTATE;
    END;
    BEGIN
      INSERT INTO trip_items (trip_id, position, route_id) VALUES (t_a, 1, r_d);
      RAISE NOTICE 'FAIL 11d: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 11d: %', SQLSTATE; ELSE RAISE NOTICE 'FAIL 11d: %', SQLSTATE; END IF;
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
    BEGIN
      INSERT INTO trip_items (trip_id, position, route_id) VALUES (t_a, 4, r_cur);
      RAISE NOTICE 'PASS 11i: ruta curada en viaje';
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'FAIL 11i: %', SQLSTATE;
    END;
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

  -- 13. lugares de Wikipedia (#49): dedupe global por wikidata_id, checks de origen y formato
  INSERT INTO places (slug, name, lat, lng, origin, wikidata_id) VALUES ('torres-de-serranos-wd-q1192737', 'Torres de Serranos', 39.4791, -0.3759, 'wikipedia', 'Q1192737');
  RAISE NOTICE 'PASS 13a: wikipedia con QID';
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin, wikidata_id) VALUES ('otra-wd', 'Otra', 1, 1, 'wikipedia', 'Q1192737');
    RAISE NOTICE 'FAIL 13b: QID duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 13b: QID duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13b: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin) VALUES ('wiki-sin-qid', 'Sin QID', 1, 1, 'wikipedia');
    RAISE NOTICE 'FAIL 13c: wikipedia sin QID aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 13c: wikipedia sin QID (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13c: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO places (slug, name, lat, lng, wikidata_id) VALUES ('qid-malo', 'QID malo', 1, 1, 'X12');
    RAISE NOTICE 'FAIL 13d: QID inválido aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 13d: QID inválido (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13d: %', SQLSTATE; END IF;
  END;
  INSERT INTO places (slug, name, lat, lng, wikidata_id) VALUES ('curado-con-qid', 'Curado', 1, 1, 'Q42');
  RAISE NOTICE 'PASS 13e: curado con QID distinto';
  BEGIN
    INSERT INTO places (slug, name, lat, lng, origin, wikidata_id) VALUES ('torres-de-serranos-wd-q1192737-b', 'Dup', 1, 1, 'wikipedia', 'Q1192737');
    RAISE NOTICE 'FAIL 13f: mismo QID en otro lugar aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 13f: mismo QID en otro lugar (dedup global) (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 13f: %', SQLSTATE; END IF;
  END;

  -- 14. puntos internos (#53): una guía general por (lugar, idioma) y N puntos con stop_position >= 1
  INSERT INTO guides (place_id, slug, language, title, summary, body, script_long, content_hash)
    VALUES (p_llo, 'llotja-de-la-seda-es', 'es', 'Llotja', 'Resumen', 'Cuerpo', 'Guion', 'hash-a');
  SELECT id INTO g_llo FROM guides WHERE slug = 'llotja-de-la-seda-es';
  RAISE NOTICE 'PASS 14a: guía general';
  BEGIN
    INSERT INTO guides (place_id, slug, language, title, summary, body, script_long, content_hash)
      VALUES (p_llo, 'llotja-dup-es', 'es', 'Otra general', 'Resumen', 'Cuerpo', 'Guion', 'hash-b');
    RAISE NOTICE 'FAIL 14b: segunda guía general aceptada';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 14b: segunda guía general (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 14b: %', SQLSTATE; END IF;
  END;
  INSERT INTO guides (place_id, slug, language, title, summary, body, script_long, content_hash, stop_position)
    VALUES (p_llo, 'llotja-sala-es', 'es', 'Sala', 'Resumen', 'Cuerpo', 'Guion', 'hash-c', 1);
  SELECT id INTO g_stop FROM guides WHERE slug = 'llotja-sala-es';
  RAISE NOTICE 'PASS 14c: punto interno junto a la guía general';
  BEGIN
    INSERT INTO guides (place_id, slug, language, title, summary, body, script_long, content_hash, stop_position)
      VALUES (p_llo, 'llotja-cero-es', 'es', 'Cero', 'Resumen', 'Cuerpo', 'Guion', 'hash-d', 0);
    RAISE NOTICE 'FAIL 14d: stop_position 0 aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 14d: stop_position 0 (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 14d: %', SQLSTATE; END IF;
  END;

  -- 15. solicitudes de contenido (#67): únicos abiertos, check de guide_id, trigger de guía/lugar (RB004), dedup global, largo de nota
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
      INSERT INTO content_requests (user_id, kind, place_id) VALUES (u2, 'guide', p_tor);
      RAISE NOTICE 'FAIL 15i: aceptado';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 15i: solicitud duplicada global (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15i: %', SQLSTATE; END IF;
    END;
    BEGIN
      INSERT INTO content_requests (user_id, kind, place_id) VALUES (u2, 'stops', p_tor);
      RAISE NOTICE 'PASS 15k: otra solicitud (stops) aceptada';
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'FAIL 15k: %', SQLSTATE;
    END;
  ELSE
    RAISE NOTICE 'SKIP 15i: u1 y u2 son iguales';
    RAISE NOTICE 'SKIP 15k: u1 y u2 son iguales';
  END IF;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, note) VALUES (u1, 'stops', p_tor, repeat('a', 501));
    RAISE NOTICE 'FAIL 15j: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 15j: nota de 501 caracteres (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 15j: %', SQLSTATE; END IF;
  END;

  -- 16. user_places (biblioteca personal)
  INSERT INTO user_places (user_id, place_id) VALUES (u1, p_cat);
  RAISE NOTICE 'PASS 16a: lugar guardado';
  BEGIN
    INSERT INTO user_places (user_id, place_id) VALUES (u1, p_cat);
    RAISE NOTICE 'FAIL 16b: guardado duplicado aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23505' THEN RAISE NOTICE 'PASS 16b: guardado duplicado (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 16b: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO user_places (user_id, place_id) VALUES (u1, gen_random_uuid());
    RAISE NOTICE 'FAIL 16c: lugar inexistente aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23503' THEN RAISE NOTICE 'PASS 16c: lugar inexistente (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 16c: %', SQLSTATE; END IF;
  END;

  -- 17. places y guides ya no tienen columna de dueño
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name IN ('places', 'guides') AND column_name = 'user_id') THEN
    RAISE NOTICE 'FAIL 17: places/guides conservan user_id';
  ELSE
    RAISE NOTICE 'PASS 17: sin user_id en places/guides';
  END IF;

  -- 18. solicitudes de ruta (#84): place_id opcional, route_brief, route_id curada (RB004), índice abierto solo guide/stops
  INSERT INTO content_requests (user_id, kind, note, route_brief) VALUES (u1, 'route', 'Ruta de un día por Valencia', brief) RETURNING id INTO cr_r;
  RAISE NOTICE 'PASS 18a: solicitud route';
  BEGIN
    INSERT INTO content_requests (user_id, kind, note, route_brief) VALUES (u1, 'route', 'corta', brief);
    RAISE NOTICE 'FAIL 18b: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 18b: nota corta (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18b: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, note) VALUES (u1, 'route', 'Ruta de un día por Valencia');
    RAISE NOTICE 'FAIL 18c: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 18c: route sin route_brief (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18c: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id) VALUES (u1, 'guide', NULL);
    RAISE NOTICE 'FAIL 18d: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 18d: guide sin lugar (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18d: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, note, route_brief) VALUES (u1, 'stops', p_tor, NULL, brief);
    RAISE NOTICE 'FAIL 18e: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 18e: route_brief fuera de route (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18e: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO content_requests (user_id, kind, place_id, note, route_brief) VALUES (u1, 'route', p_tor, 'Ruta desde las Torres', brief);
    INSERT INTO content_requests (user_id, kind, place_id, note, route_brief) VALUES (u1, 'route', p_tor, 'Otra ruta desde las Torres', brief);
    RAISE NOTICE 'PASS 18f: dos route abiertas con el mismo lugar de partida';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 18f: %', SQLSTATE;
  END;
  BEGIN
    UPDATE content_requests SET route_id = r_c WHERE id = cr_r;
    RAISE NOTICE 'FAIL 18g: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'RB004' THEN RAISE NOTICE 'PASS 18g: route_id de ruta propia (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18g: %', SQLSTATE; END IF;
  END;
  BEGIN
    INSERT INTO routes (user_id, slug, name) VALUES (NULL, 'curada-18', 'Curada 18') RETURNING id INTO r_cur2;
    UPDATE content_requests SET status = 'done', route_id = r_cur2 WHERE id = cr_r;
    RAISE NOTICE 'PASS 18h: route_id de ruta curada';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FAIL 18h: %', SQLSTATE;
  END;
  BEGIN
    SELECT id INTO cr_g FROM content_requests WHERE kind = 'guide' AND status = 'pending' AND place_id = p_tor LIMIT 1;
    UPDATE content_requests SET route_id = r_cur2 WHERE id = cr_g;
    RAISE NOTICE 'FAIL 18i: aceptado';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23514' THEN RAISE NOTICE 'PASS 18i: route_id en una guide (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 18i: %', SQLSTATE; END IF;
  END;
END $$;

ROLLBACK;
