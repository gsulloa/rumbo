-- SOLO Postgres local. Comprobaciones tras aplicar drizzle/0007_global_catalog.sql sobre
-- scripts/db/global-catalog-seed.sql (#80). Falla (RAISE EXCEPTION) en la primera discrepancia.
-- Uso: psql "$U" -v ON_ERROR_STOP=1 -f scripts/db/global-catalog-check.sql
DO $$
DECLARE
  u1 constant uuid := '00000000-0000-4000-8000-000000000001';
  u2 constant uuid := '00000000-0000-4000-8000-000000000002';
  n bigint;
  t record;
BEGIN
  -- 1. conteos (seed: 6 lugares [5 de u1 + 1 de u2], 4 rutas [R1-R3 de u1 + R4 de u2], 7 ítems de ruta, 3 viajes)
  FOR t IN SELECT * FROM (VALUES
    ('places', 6), ('guides', 4), ('guide_audios', 3), ('routes', 4), ('route_items', 7),
    ('trips', 3), ('trip_items', 4), ('visits', 3), ('content_requests', 4)
  ) AS v(tbl, expected) LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', t.tbl) INTO n;
    IF n <> t.expected THEN RAISE EXCEPTION 'FAIL 1: % tiene % filas, esperaba %', t.tbl, n, t.expected; END IF;
  END LOOP;
  RAISE NOTICE 'PASS 1: conteos de tablas intactos';

  -- 2. user_places: 5 de u1 + 1 de u2, con created_at del lugar
  SELECT count(*) INTO n FROM user_places;
  IF n <> 6 THEN RAISE EXCEPTION 'FAIL 2: user_places tiene % filas, esperaba 6', n; END IF;
  SELECT count(*) INTO n FROM user_places WHERE user_id = u1;
  IF n <> 5 THEN RAISE EXCEPTION 'FAIL 2: u1 tiene % lugares guardados, esperaba 5', n; END IF;
  SELECT count(*) INTO n FROM user_places WHERE user_id = u2 AND place_id = '10000000-0000-4000-8000-000000000006';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 2: u2 no guardó su lugar'; END IF;
  SELECT count(*) INTO n FROM user_places up JOIN places p ON p.id = up.place_id WHERE up.created_at <> p.created_at;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 2: % user_places con created_at distinto al del lugar', n; END IF;
  RAISE NOTICE 'PASS 2: user_places';

  -- 3. rutas curadas vs propias
  SELECT count(*) INTO n FROM routes WHERE id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002') AND user_id IS NULL;
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL 3: R1/R2 no quedaron curadas'; END IF;
  SELECT count(*) INTO n FROM routes WHERE id = '30000000-0000-4000-8000-000000000003' AND user_id = u1 AND slug IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 3: R3 no sigue siendo propia de u1'; END IF;
  SELECT count(*) INTO n FROM routes WHERE id = '30000000-0000-4000-8000-000000000004' AND user_id = u2 AND slug IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 3: R4 no sigue siendo propia de u2'; END IF;
  RAISE NOTICE 'PASS 3: rutas curadas y propias';

  -- 4. referencias personales intactas
  SELECT count(*) INTO n FROM trip_items WHERE trip_id = '40000000-0000-4000-8000-000000000001' AND route_id = '30000000-0000-4000-8000-000000000002';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4: T1 perdió su ruta R2'; END IF;
  SELECT count(*) INTO n FROM trips WHERE id = '40000000-0000-4000-8000-000000000001' AND current_place_id = '10000000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4: T1 perdió current_place_id'; END IF;
  SELECT count(*) INTO n FROM visits WHERE id = '50000000-0000-4000-8000-000000000002' AND notes = 'nota personal';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4: V2 perdió sus notas'; END IF;
  SELECT count(*) INTO n FROM content_requests WHERE id = '60000000-0000-4000-8000-000000000002'
    AND guide_id = '20000000-0000-4000-8000-000000000002' AND status = 'pending' AND user_id = u1;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4: CR2 cambió'; END IF;
  SELECT count(*) INTO n FROM content_requests WHERE id = '60000000-0000-4000-8000-000000000004' AND user_id = u2;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL 4: CR4 de u2 cambió'; END IF;
  RAISE NOTICE 'PASS 4: viajes, visitas y solicitudes';

  -- 5. sin user_id en places/guides
  SELECT count(*) INTO n FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN ('places', 'guides') AND column_name = 'user_id';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 5: places/guides conservan user_id'; END IF;
  RAISE NOTICE 'PASS 5: sin user_id en places/guides';

  -- 6. triggers
  SELECT count(*) INTO n FROM pg_trigger
    WHERE NOT tgisinternal AND tgname IN ('route_items_nesting', 'trip_items_owner', 'visits_owner', 'content_requests_owner');
  IF n <> 4 THEN RAISE EXCEPTION 'FAIL 6: faltan triggers (hay %, esperaba 4)', n; END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('guides_owner', 'route_items_owner');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL 6: siguen existiendo guides_owner/route_items_owner'; END IF;
  RAISE NOTICE 'PASS 6: triggers';
END $$;
