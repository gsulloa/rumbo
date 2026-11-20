-- SOLO Postgres local. Nunca contra Neon. Requiere scripts/db/local-neon-auth-stub.sql.
-- Datos representativos sobre el esquema 0006 (con user_id en places/guides) para probar
-- drizzle/0007_global_catalog.sql (#80). Se aplica antes de 0007; después se corre
-- scripts/db/global-catalog-check.sql.
-- u1 = 00000000-0000-4000-8000-000000000001 (dueño del contenido importado), u2 = ...0002.
-- UUIDs fijos: 1... lugares, 2... guías, 3... rutas, 4... viajes, 5... visitas, 6... solicitudes.

-- Lugares de u1 (created_at distintos para comprobar que user_places los conserva)
INSERT INTO places (id, user_id, slug, name, lat, lng, origin, osm_type, osm_id, wikidata_id, created_at) VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'catedral-de-valencia', 'Catedral de Valencia', 39.4755, -0.3753, 'curated', NULL, NULL, NULL, now() - interval '50 days'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'llotja-de-la-seda', 'Llotja de la Seda', 39.4744, -0.3784, 'curated', 'way', 1001, NULL, now() - interval '40 days'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'torres-de-serranos', 'Torres de Serranos', 39.4791, -0.3759, 'curated', NULL, NULL, 'Q1192737', now() - interval '30 days'),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'monumento-a-maximiliano-thous-osm-node-2002', 'Monumento a Maximiliano Thous', 39.4700, -0.3700, 'osm', 'node', 2002, NULL, now() - interval '20 days'),
  ('10000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'castillo-de-sagunto-wd-q123', 'Castillo de Sagunto', 39.6800, -0.2700, 'wikipedia', NULL, NULL, 'Q123', now() - interval '10 days');

-- Lugar de u2 (otro usuario)
INSERT INTO places (id, user_id, slug, name, lat, lng, origin, osm_type, osm_id, created_at) VALUES
  ('10000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002', 'plaza-del-ayuntamiento-osm-node-3003', 'Plaza del Ayuntamiento', 39.4697, -0.3774, 'osm', 'node', 3003, now() - interval '5 days');

-- Guías de u1: G1/G2/G4 generales, G3 punto interno de P2
INSERT INTO guides (id, user_id, place_id, slug, language, title, summary, body, script_long, content_hash, stop_position) VALUES
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'catedral-de-valencia-es', 'es', 'Catedral', 'Resumen', 'Cuerpo', 'Guion', 'h1', NULL),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'llotja-de-la-seda-es', 'es', 'Llotja', 'Resumen', 'Cuerpo', 'Guion', 'h2', NULL),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'llotja-de-la-seda-sala-es', 'es', 'Sala', 'Resumen', 'Cuerpo', 'Guion', 'h3', 1),
  ('20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 'monumento-a-maximiliano-thous-osm-node-2002-es', 'es', 'Monumento', 'Resumen', 'Cuerpo', 'Guion', 'h4', NULL);

-- Audios: G1 long+short, G3 long
INSERT INTO guide_audios (guide_id, variant, url, duration_seconds, bytes, sha256) VALUES
  ('20000000-0000-4000-8000-000000000001', 'long', 'https://example.com/audio/catedral-de-valencia-es/long-aaaaaaaa.mp3', 120, 960000, 'aaaaaaaa'),
  ('20000000-0000-4000-8000-000000000001', 'short', 'https://example.com/audio/catedral-de-valencia-es/short-bbbbbbbb.mp3', 40, 320000, 'bbbbbbbb'),
  ('20000000-0000-4000-8000-000000000003', 'long', 'https://example.com/audio/llotja-de-la-seda-sala-es/long-cccccccc.mp3', 90, 720000, 'cccccccc');

-- Rutas: R1/R2 importadas (slug), R3 propia de u1, R4 propia de u2
INSERT INTO routes (id, user_id, slug, name) VALUES
  ('30000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'centro-historico', 'Centro histórico'),
  ('30000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'valencia-esencial', 'Valencia esencial'),
  ('30000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', NULL, 'Mi ruta'),
  ('30000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', NULL, 'Ruta de u2');
INSERT INTO route_items (route_id, position, place_id, child_route_id) VALUES
  ('30000000-0000-4000-8000-000000000001', 0, '10000000-0000-4000-8000-000000000001', NULL),
  ('30000000-0000-4000-8000-000000000001', 1, '10000000-0000-4000-8000-000000000002', NULL),
  ('30000000-0000-4000-8000-000000000002', 0, NULL, '30000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', 1, '10000000-0000-4000-8000-000000000003', NULL),
  ('30000000-0000-4000-8000-000000000003', 0, '10000000-0000-4000-8000-000000000003', NULL),
  ('30000000-0000-4000-8000-000000000003', 1, '10000000-0000-4000-8000-000000000004', NULL),
  ('30000000-0000-4000-8000-000000000004', 0, '10000000-0000-4000-8000-000000000006', NULL);

-- Viajes
INSERT INTO trips (id, user_id, name, destination_name, destination_lat, destination_lng, current_place_id) VALUES
  ('40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Viaje 1', 'Valencia', 39.47, -0.37, '10000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Viaje 2', 'Valencia', 39.47, -0.37, NULL),
  ('40000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 'Viaje de u2', 'Valencia', 39.47, -0.37, NULL);
INSERT INTO trip_items (trip_id, position, place_id, route_id) VALUES
  ('40000000-0000-4000-8000-000000000001', 0, NULL, '30000000-0000-4000-8000-000000000002'),
  ('40000000-0000-4000-8000-000000000001', 1, '10000000-0000-4000-8000-000000000005', NULL),
  ('40000000-0000-4000-8000-000000000002', 0, NULL, '30000000-0000-4000-8000-000000000003'),
  ('40000000-0000-4000-8000-000000000003', 0, NULL, '30000000-0000-4000-8000-000000000004');

-- Visitas
INSERT INTO visits (id, user_id, place_id, trip_id, status, notes) VALUES
  ('50000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'visited', NULL),
  ('50000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', NULL, 'visited', 'nota personal'),
  ('50000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000006', NULL, 'visited', NULL);

-- Solicitudes
INSERT INTO content_requests (id, user_id, kind, place_id, guide_id, status, error) VALUES
  ('60000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'guide', '10000000-0000-4000-8000-000000000004', NULL, 'done', NULL),
  ('60000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'audio', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'pending', NULL),
  ('60000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'stops', '10000000-0000-4000-8000-000000000001', NULL, 'failed', 'x'),
  ('60000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', 'guide', '10000000-0000-4000-8000-000000000006', NULL, 'pending', NULL);
