# Deploy y configuración

Guía para crear desde cero la infraestructura de Rumbo (Neon + Neon Auth + Vercel) y dejar `.env.local` listo. Todo en capas gratuitas. Rumbo usa la **misma región que moneytor**.

## 1. Resumen

- Vercel Hobby, proyecto `rumbo` (repo `gsulloa/rumbo`), funciones en `fra1`.
- Neon: proyecto **nuevo** `rumbo` en `aws-eu-central-1` (Frankfurt), con Neon Auth habilitado.
- Variables (Production, Preview y Development): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`.

## 2. Proyecto en Vercel

1. <https://vercel.com/new> → importa `gsulloa/rumbo` en tu cuenta personal (Hobby no admite repos de organizaciones). Framework: Next.js; build y output por defecto.
2. Project → Settings → General → **Node.js Version: 24.x**.
3. En local, con la CLI (`pnpm dlx vercel@latest` o `vercel` si está instalada): `vercel link` → elige el proyecto `rumbo`. Crea `.vercel/` (gitignored).
4. El primer deploy puede fallar en runtime hasta completar los pasos 3–5 (el build sí pasa sin variables).

## 3. Base de datos Neon

Opción recomendada (como moneytor): **Vercel → Project `rumbo` → Storage → Create Database → Neon (Serverless Postgres)**.

1. Región: **AWS Europe Central 1 (Frankfurt)** — `aws-eu-central-1`. Debe coincidir con `vercel.json` (`fra1`).
2. Nombre: `rumbo`. Plan: Free.
3. Conecta la base al proyecto `rumbo` para los entornos Production, Preview y Development. Vercel crea `DATABASE_URL` (pooled) y `DATABASE_URL_UNPOOLED` (directa) automáticamente.
4. Alternativa: crear el proyecto en <https://console.neon.tech> (misma región) y cargar a mano en Vercel → Settings → Environment Variables la connection string *pooled* como `DATABASE_URL` y la *direct* como `DATABASE_URL_UNPOOLED`.
5. Comprueba en Neon Console → proyecto → Settings → Compute: tamaño mínimo 0,25 CU y *Scale to zero* activo (5 min).

## 4. Neon Auth con Google

1. Neon Console → proyecto `rumbo` → rama de producción → **Auth** → **Enable Neon Auth**. Crea el schema `neon_auth` en la misma base.
2. Copia la **Auth URL** (forma `https://ep-xxxx.neonauth.eu-central-1.aws.neon.tech/neondb/auth`) → variable `NEON_AUTH_BASE_URL`.
3. Genera el secreto de la cookie: `openssl rand -base64 32` → variable `NEON_AUTH_COOKIE_SECRET` (mínimo 32 caracteres).
4. Carga ambas en Vercel → Settings → Environment Variables (Production, Preview y Development).
5. **Google**: viene habilitado con credenciales compartidas de Neon, suficiente para desarrollo. Para producción, credenciales propias:
   1. [Google Cloud Console](https://console.cloud.google.com) → proyecto `rumbo`.
   2. **Google Auth Platform → Branding:** nombre `Rumbo`, correos de asistencia y desarrollador. Sin logo (obliga a verificar la marca).
   3. **Audience:** External, en **Testing**, con tu cuenta Google (y una segunda para probar aislamiento) como *test users*.
   4. **Data access:** `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`.
   5. **Clients → Create client** → Web application `rumbo-neon-auth`:
      - Authorized JavaScript origins: `https://<dominio-de-produccion>.vercel.app` y `http://localhost:3000`.
      - Authorized redirect URIs: `<NEON_AUTH_BASE_URL>/callback/google` (cópiala del diálogo de Neon; **no** es la URL de la app).
   6. Neon Console → Auth → OAuth providers → Google → Configure → pega Client ID y Secret. Desaparece el badge *Shared credentials*. El secreto nunca va al repo.
6. **Trusted domains:** Auth → Configuration → Domains → agrega `https://<dominio-de-produccion>.vercel.app` (con `https://`, sin barra final). `localhost` ya viene aprobado. Para previews, el comodín del proyecto (p. ej. `https://rumbo-*-<scope>.vercel.app`), nunca `*.vercel.app`. Un origen faltante da `INVALID_ORIGIN`.
7. Fuentes: <https://neon.com/docs/auth/guides/setup-oauth> y <https://neon.com/docs/auth/guides/configure-domains>.

## 5. `.env.local` para desarrollo

```bash
vercel env pull .env.local          # entorno development
```

O copia `.env.example` a `.env.local` y rellena las 4 variables a mano. Nunca commitees `.env.local` (está en `.gitignore`).

## 6. Región

`vercel.json` → `"regions": ["fra1"]` ↔ Neon `aws-eu-central-1`. Verifica en Vercel → Settings → Functions → Function Region (`fra1`) o en el header `x-vercel-id` (`fra1::`). Equivalencias en [`architecture.md`](architecture.md#región-de-vercel-y-neon).

## 7. Migraciones

Las migraciones están en `drizzle/` (10 tablas de dominio + trigger de anidamiento + triggers de propiedad). Requiere Neon Auth habilitado (las FK apuntan a `neon_auth.user`).

**Dev** (primera vez, cuando exista la base de Neon):

1. `.env.local` con la rama de desarrollo.
2. `pnpm db:migrate`.
3. `psql "$DATABASE_URL_UNPOOLED" -c '\dt public.*'` debe listar 10 tablas.
4. `psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<tu id> -v u2=<tu id u otro> -f scripts/db/verify-schema.sql` (hace `ROLLBACK`, no deja datos).

**Producción:**

1. `vercel env pull .env.local --environment=production`.
2. Comprueba que el host de `DATABASE_URL_UNPOOLED` es la rama de producción.
3. `pnpm db:migrate`.
4. Borra o restaura `.env.local` si apunta a producción.

Aplica la migración en producción **antes** de mergear RB-3, RB-6, RB-8, RB-12 o RB-13.

### 0002_owner_checks

1. Es compatible hacia atrás con el código: se puede aplicar antes o después del merge.
2. Comprobación previa opcional, solo lectura (tiene que dar 0; de todos modos la migración aborta sola si encuentra violaciones):

   ```bash
   PGOPTIONS='-c default_transaction_read_only=on' psql "$DATABASE_URL_UNPOOLED" -c "
   select (select count(*) from route_items ri join routes r on r.id = ri.route_id join places p on p.id = ri.place_id where p.user_id <> r.user_id)
        + (select count(*) from trip_items ti join trips t on t.id = ti.trip_id join places p on p.id = ti.place_id where p.user_id <> t.user_id)
        + (select count(*) from trip_items ti join trips t on t.id = ti.trip_id join routes r on r.id = ti.route_id where r.user_id <> t.user_id)
        + (select count(*) from guides g join places p on p.id = g.place_id where p.user_id <> g.user_id)
        + (select count(*) from visits v join places p on p.id = v.place_id where p.user_id <> v.user_id)
        + (select count(*) from visits v join trips t on t.id = v.trip_id where t.user_id <> v.user_id) as violaciones"
   ```

3. Producción: los mismos pasos 1–4 de "Producción" (`vercel env pull …`, comprobar host, `pnpm db:migrate`, limpiar `.env.local`).
4. Verificación: `psql "$DATABASE_URL_UNPOOLED" -c "select tgname from pg_trigger where not tgisinternal order by 1"` tiene que listar `guides_owner`, `route_items_nesting`, `route_items_owner`, `trip_items_owner` y `visits_owner`. Luego `scripts/db/verify-schema.sql` (hace ROLLBACK; con un solo usuario los casos 9 y 11 dan SKIP).
5. Rollback manual si hiciera falta: `DROP TRIGGER … ; DROP FUNCTION …` de los 4 triggers nuevos y volver a crear `route_items_check_nesting` con el cuerpo de `0001`.

### 0007_global_catalog

**No es compatible hacia atrás:** el código anterior filtra por `places.user_id`, que desaparece. Se aplica la migración e **inmediatamente** se mergea la PR (ventana de 1-3 min mientras Vercel despliega). Lo ejecuta el dueño o el orquestador tras `VERDICT: WORKS` y `pnpm check` verde. **Nunca el coder.**

La migración aborta sola, sin cambiar nada (prechecks), si encuentra slugs de lugares, guías o rutas importadas repetidos entre usuarios, elementos OSM o QID de Wikidata guardados por más de un usuario, rutas propias (sin slug) e importadas (con slug) anidadas entre sí, o solicitudes abiertas duplicadas entre usuarios. Con un solo usuario (producción hoy) no debería abortar.

0. **Preparación.**
   - PR correspondiente lista (no draft) y sin mergear.
   - Pausa el agente diario para que no corra con el código viejo durante la ventana: `launchctl bootout gui/$(id -u)/com.rumbo.content-agent` (si está instalado).
1. **Copia de seguridad.** Neon Console → proyecto `rumbo` → Branches → *Create branch* desde la rama de producción, con nombre `pre-0007-global-catalog`. Es el punto de rollback instantáneo.
2. **Ensayo opcional con datos reales** (recomendado), sin escribir en Neon:

   ```bash
   vercel env pull .env.prod.local --environment=production
   set -a; . ./.env.prod.local; set +a
   pg_dump "$DATABASE_URL_UNPOOLED" --no-owner --no-privileges -n public -n neon_auth -n drizzle -f /tmp/rumbo-prod.sql
   # Contenedor postgres:17 nuevo (como en docs/content-import.md), restaura y migra:
   psql "$U" -v ON_ERROR_STOP=1 -f /tmp/rumbo-prod.sql
   DATABASE_URL="$U" DATABASE_URL_UNPOOLED="$U" pnpm db:migrate   # desde la rama feat/80
   ```

   - Compara los conteos del paso 3 en el contenedor, antes y después.
   - Borra `/tmp/rumbo-prod.sql` y `.env.prod.local` al terminar.
   - `pg_dump` debe ser de la misma versión mayor que el servidor de Neon.
3. **Conteos «antes»** (solo lectura, contra producción):

   ```bash
   PGOPTIONS='-c default_transaction_read_only=on' psql "$DATABASE_URL_UNPOOLED" -c "
   select (select count(*) from places) places, (select count(*) from guides) guides,
          (select count(*) from guide_audios) audios, (select count(*) from routes) routes,
          (select count(*) from routes where slug is not null) curated_routes,
          (select count(*) from route_items) route_items, (select count(*) from trips) trips,
          (select count(*) from trip_items) trip_items, (select count(*) from visits) visits,
          (select count(*) from content_requests) requests,
          (select count(distinct user_id) from places) place_owners"
   ```

   Esperado aproximado: `places` ≈ 89, `guides` ≈ 100, `audios` ≈ 45; `routes` = 11, `curated_routes` = 11; `place_owners` = 1. Guarda la salida.
4. **Migrar** (desde un checkout de la rama `feat/80-global-catalog-data`):
   - comprueba que el host de `DATABASE_URL_UNPOOLED` es la rama de producción;
   - `pnpm db:migrate`.
   - Si aborta, no cambió nada: diagnostica con «Si una migración aborta» (más abajo) y **no mergees**.
5. **Inmediatamente**, `gh pr merge 80 --squash --delete-branch`. Vercel despliega en 1-3 min. Durante ese lapso, la versión vieja en producción falla al leer lugares (ventana aceptada).
6. **Conteos «después»:**

   ```bash
   PGOPTIONS='-c default_transaction_read_only=on' psql "$DATABASE_URL_UNPOOLED" -c "
   select (select count(*) from places) places, (select count(*) from user_places) user_places,
          (select count(*) from guides) guides, (select count(*) from guide_audios) audios,
          (select count(*) from routes) routes, (select count(*) from routes where user_id is null) curated_routes,
          (select count(*) from route_items) route_items, (select count(*) from trips) trips,
          (select count(*) from trip_items) trip_items, (select count(*) from visits) visits,
          (select count(*) from content_requests) requests"
   ```

   Esperado: `places`, `guides`, `audios`, `routes`, `route_items`, `trips`, `trip_items`, `visits` y `requests` iguales al paso 3; `user_places` = `places` del paso 3; `curated_routes` = `curated_routes` del paso 3. Cualquier diferencia → rollback.
7. **Smoke test** (con sesión), cuando el deploy esté en `Ready`:
   - `/lugares` muestra los mismos lugares que antes (≈ 89), con los mismos contadores de visitados y con audioguía.
   - `/mapa?modo=guias` muestra los marcadores de los lugares con guía; la hoja de un lugar reproduce su audio.
   - `/lugares/<slug>` abre la ficha con guía, puntos internos y audio.
   - `/rutas` lista las 11 rutas curadas; `/rutas/<id-curada>/editar` responde 404; «Nueva ruta» crea una ruta propia con dos lugares.
   - `/viajes/nuevo`: un viaje con una ruta curada + un lugar se guarda; `/viajes/<id>/recorrido` marca una visita y suena el audio.
   - «Explorar todo» → «Agregar a la biblioteca» sobre un POI nuevo lo agrega a `/lugares`; repetirlo dice «Ya estaba en tu biblioteca».
   - En la ficha de un lugar sin audio, «Solicitar audio» crea la solicitud y `/solicitudes` la lista.
8. **Cierre.**
   - Borra o restaura `.env.local` si apuntaba a producción.
   - `git switch main && git pull`.
   - En `~/.config/rumbo/content-agent.env`, `RUMBO_OWNER_EMAIL` ya no hace falta.
   - Reinstala el agente (`launchctl bootstrap …`, ver [content-worker.md](./content-worker.md)).
   - `pnpm -s content-worker stats` debe mostrar los conteos globales.
   - Borra la rama `pre-0007-global-catalog` tras unos días sin incidencias (Free tiene un cupo de ramas).

**Rollback**, si el paso 6 o el 7 fallan:

1. `git revert` del merge y push a `main` (o Vercel → Deployments → *Promote* el deploy anterior, instantáneo).
2. Neon Console → rama de producción → *Restore* desde `pre-0007-global-catalog`.
3. Verifica los conteos del paso 3.

**Variante de ventana mínima** (opcional):

1. Antes del paso 4, construye el deploy sin publicarlo con `vercel deploy --prod --skip-domain` desde la rama.
2. Tras el paso 4, `vercel promote <url>` (segundos).
3. Mergea después: el deploy de `main` reconstruye el mismo código.

**Verificación local de la migración (solo Docker, nunca Neon):** `scripts/db/global-catalog-seed.sql` crea datos representativos sobre el esquema `0006` (aplica `drizzle/0000`–`0006` con `psql -1`, luego el seed, luego `drizzle/0007_global_catalog.sql` y `scripts/db/global-catalog-check.sql`, que debe imprimir solo `PASS`). `scripts/db/verify-schema.sql` valida el esquema final (sin `FAIL` ni `SKIP` con `u1 ≠ u2`).

### 0008_app_role

Crea el rol `rumbo_app` (sin login, sin contraseña) con privilegios mínimos y activa RLS en `routes`/`route_items`. Es **compatible hacia atrás**: no cambia nada para el rol dueño y la app sigue igual hasta que exista `DATABASE_URL_APP`. Lo ejecuta el dueño u orquestador; el coder nunca toca Neon ni Vercel.

Matriz de `rumbo_app` (derivada de `src/server/*`):

| Tabla | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `places` | sí | sí (solo POIs) | no | no |
| `guides`, `guide_audios` | sí | no | no | no |
| `user_places`, `content_requests` | sí | sí | no | sí |
| `routes`, `route_items` (RLS: solo filas propias, `user_id` no nulo) | sí | sí | sí | sí |
| `trips`, `trip_items`, `visits` | sí | sí | sí | sí |

Sin acceso a los schemas `drizzle` ni `neon_auth`. Toda tabla nueva que la app escriba necesita su `GRANT` en la migración que la crea.

1. **Migrar** (antes o después del merge):

   ```bash
   vercel env pull .env.local --environment=production   # comprueba el host de DATABASE_URL_UNPOOLED (deja URLs de producción en disco: bórralo o restaura tu `.env.local` al terminar el procedimiento)
   pnpm db:migrate
   psql "$DATABASE_URL_UNPOOLED" -c "select rolname, rolcanlogin from pg_roles where rolname='rumbo_app'"   # una fila, rolcanlogin = f
   ```

2. **Contraseña** (Neon recomienda enviarla en texto plano; no uses `\password`). La contraseña viaja como variable de psql, no queda en el historial ni en el repo. Aun así, el `ALTER ROLE` llega al servidor con la contraseña en claro y podría registrarse en los logs del servidor; si sospechas exposición, rota la contraseña con el paso 8:

   ```bash
   PW=$(openssl rand -hex 24)
   echo "ALTER ROLE rumbo_app WITH LOGIN PASSWORD :'pw';" | psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v pw="$PW"
   APP_URL=$(node -e 'const u=new URL(process.argv[1]);u.username="rumbo_app";u.password=process.argv[2];console.log(u.toString())' "$DATABASE_URL" "$PW")
   ```

   `DATABASE_URL` es la conexión pooled. Si aparece una `channel_binding` o parámetros extra, se conservan.

3. **Probar la conexión con el rol** (si algo falla, no sigas: la app continúa con el rol dueño):

   ```bash
   psql "$APP_URL" -c "select count(*) from places"                    # un número
   psql "$APP_URL" -c "delete from guides where false"                 # ERROR: permission denied for table guides
   node -e 'import("@neondatabase/serverless").then(async ({neon}) => console.log(await neon(process.argv[1])`select count(*)::int as n from guides`))' "$APP_URL"   # [ { n: … } ] (driver HTTP de la app)
   ```

   Opcional, batería completa con el dueño (si `SET ROLE` falla por membresía: `GRANT rumbo_app TO CURRENT_USER`):

   ```bash
   psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -v u1=<tu id> -v u2=<tu id u otro> -f scripts/db/verify-app-role.sql 2>&1 | grep -E "PASS|FAIL|SKIP"
   ```

4. **Vercel:** crea `DATABASE_URL_APP` en **Production** (y en Preview solo si los previews usan esta misma base) y limpia las variables del shell:

   ```bash
   printf '%s' "$APP_URL" | vercel env add DATABASE_URL_APP production
   unset PW APP_URL
   ```

5. **Redeploy** (merge de la PR correspondiente o *Redeploy* de `main`): el deploy toma la variable.
6. **Smoke test:** guardar un POI desde «Explorar todo»; crear, editar y borrar una ruta propia; crear un viaje con una ruta curada; marcar una visita; solicitar y cancelar contenido; quitar y guardar un lugar. Vercel → Logs filtrando por `permission denied` y `42501`: no debe haber ninguno.
7. **Rollback de la app:** `vercel env rm DATABASE_URL_APP production` y *Redeploy*: la app vuelve al rol dueño. Opcional: `ALTER ROLE rumbo_app NOLOGIN;` para cerrar el acceso. El rol y las políticas pueden quedarse: no afectan al dueño.
8. **Rotar la contraseña:** repite 2-5.

**Rollback completo de la migración** (solo si hay que eliminar el rol; antes quita `DATABASE_URL_APP` y redeploya):

```sql
BEGIN;
DROP POLICY IF EXISTS "route_items_app_write" ON "route_items";
DROP POLICY IF EXISTS "route_items_app_read" ON "route_items";
DROP POLICY IF EXISTS "routes_app_write" ON "routes";
DROP POLICY IF EXISTS "routes_app_read" ON "routes";
ALTER TABLE "route_items" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "routes" DISABLE ROW LEVEL SECURITY;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM rumbo_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM rumbo_app;
REVOKE USAGE ON SCHEMA public FROM rumbo_app;
DROP ROLE rumbo_app;
COMMIT;
```

La fila de `drizzle.__drizzle_migrations` de `0008` se deja: borrarla solo haría que `pnpm db:migrate` reaplique `0008` (es idempotente) y no hace falta si se revierte también el código. Para volver a crear el rol más adelante, borra esa fila (`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations)`, comprobando antes que es la de `0008`) y corre `pnpm db:migrate`.

**Verificación local (solo Docker):** con `scripts/db/local-neon-auth-stub.sql`, `pnpm db:migrate` y luego `scripts/db/verify-app-role.sql` (todo `PASS`). Para probar el login real: `ALTER ROLE rumbo_app WITH LOGIN PASSWORD 'app-local'`.

### 0009_route_requests

La migración es **aditiva y compatible hacia atrás**: el código anterior no lee las columnas nuevas y no hay solicitudes `route` hasta desplegar la UI. No necesita GRANTs nuevos (`0008` concede `INSERT, DELETE` en `content_requests` a nivel de tabla). Lo ejecuta el orquestador o el dueño tras `VERDICT: WORKS`; el coder no toca Neon.

1. `vercel env pull .env.local --environment=production` y comprueba el host de `DATABASE_URL_UNPOOLED`.
2. `pnpm db:migrate` desde la rama, antes del merge.
3. Verifica: `psql "$DATABASE_URL_UNPOOLED" -c "select enum_range(null::content_request_kind)"` incluye `route`, y `psql "$DATABASE_URL_UNPOOLED" -c "\d content_requests"` muestra `route_id`, `route_brief` y los checks.
4. Merge (squash). Con el deploy en `Ready`, smoke test: pedir una ruta en `/rutas/solicitar` y verla en `/solicitudes`.
5. Rollback: `git revert` del merge (la migración puede quedarse; es aditiva). Si hiciera falta revertir el schema: `delete from content_requests where kind::text = 'route'`, quitar checks, columnas y el índice nuevo; el valor del enum no se puede quitar sin recrear el tipo y no molesta.

**Verificación local (solo Docker):** `pnpm db:migrate`, `scripts/db/verify-schema.sql` (casos 18a–18i) y `scripts/db/verify-app-role.sql` (4h, 2m), todo `PASS`.

### Si una migración aborta

Cuando un precheck de la migración (`RAISE EXCEPTION`, p. ej. el de `0002_owner_checks`) aborta, `drizzle-kit migrate` sale con código 1 pero no imprime el mensaje de Postgres.

Para verlo, ejecuta la migración pendiente con `psql` dentro de una transacción que siempre termina en `ROLLBACK` (no deja cambios aunque la migración termine bien):

```bash
psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -c 'BEGIN' -f drizzle/<NNNN_nombre>.sql -c 'ROLLBACK'
```

`psql` muestra `ERROR: …` con el texto del `RAISE`. Las líneas `--> statement-breakpoint` son comentarios SQL. Con `ON_ERROR_STOP` la sesión se cierra en el error y la transacción se descarta.

Corrige los datos que indica el mensaje y vuelve a correr `pnpm db:migrate`. Nunca ejecutes el `.sql` sin `BEGIN`/`ROLLBACK`: aplicaría la migración sin registrarla en `drizzle.__drizzle_migrations`.

Nunca ejecutes `scripts/db/local-neon-auth-stub.sql` contra Neon (solo para Postgres local).

## 8. Smoke test

- [ ] 1. Ventana privada → `/` redirige a `/mapa` y de ahí a `/auth/sign-in`.
- [ ] 2. `/manifest.webmanifest`, `/icon.svg` y `/apple-icon` responden 200 sin redirigir.
- [ ] 3. "Continuar con Google" → consentimiento (muestra **Rumbo** con credenciales propias) → vuelve a `/mapa` con "Hola, <nombre>." y tu nombre/correo en la cabecera.
- [ ] 4. Bottom nav en móvil: Mapa, Lugares y Rutas navegan y marcan la activa.
- [ ] 5. "Cerrar sesión" vuelve a `/auth/sign-in`; `/mapa` vuelve a pedir login.
- [ ] 6. `curl -sI https://<dominio>/auth/sign-in` muestra `x-content-type-options`, `referrer-policy`, `x-frame-options: DENY`, `content-security-policy: frame-ancestors 'none'` y `permissions-policy` con `geolocation=(self)`.
- [ ] 7. Instalar la PWA en el móvil ("Añadir a pantalla de inicio"): abre en `/mapa` a pantalla completa.

## 9. Monitorear el consumo

- **Neon:** Monitoring (compute vuelve a *Idle* tras ~5 min) y Usage (CU-h frente a 100/mes, storage frente al límite del plan).
- **Vercel:** Usage → Fluid Active CPU (4 h), Function Invocations (1M), Image Optimization (debe ser 0) y, cuando exista, Blob (storage y data transfer).
- Revisión mensual.
