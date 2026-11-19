-- Verificación del schema de dominio. No deja datos (BEGIN ... ROLLBACK).
-- Uso:
--   psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<uuid> -v u2=<uuid> \
--     -f scripts/db/verify-schema.sql
-- En Neon, u1 = tu id en neon_auth.user; u2 = otro usuario existente o el mismo
-- (en ese caso el caso 9 imprime SKIP). Cada caso imprime PASS o FAIL.
BEGIN;
SELECT set_config('rb.u1', :'u1', true), set_config('rb.u2', :'u2', true);

DO $$
DECLARE
  u1 uuid := current_setting('rb.u1')::uuid;
  u2 uuid := current_setting('rb.u2')::uuid;
  p_cat uuid; p_llo uuid; p_tor uuid;
  r_a uuid; r_b uuid; r_c uuid; r_d uuid;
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
    IF SQLSTATE = '23503' THEN RAISE NOTICE 'PASS 5: lugar con visita (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 5: %', SQLSTATE; END IF;
  END;

  -- 6. borrar lugar usado en una ruta
  INSERT INTO route_items (route_id, position, place_id) VALUES (r_a, 0, p_llo);
  BEGIN
    DELETE FROM places WHERE id = p_llo;
    RAISE NOTICE 'FAIL 6: borrado de lugar en ruta';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '23503' THEN RAISE NOTICE 'PASS 6: lugar en ruta (%)', SQLSTATE; ELSE RAISE NOTICE 'FAIL 6: %', SQLSTATE; END IF;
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
END $$;

ROLLBACK;
