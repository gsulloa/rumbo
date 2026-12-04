# Arquitectura de Rumbo

## Producto

- **Biblioteca de lugares:** lugares guardados con coordenadas, notas y etiquetas.
- **Planificación de rutas:** secuencias ordenadas de lugares sobre el mapa.
- **Audioguías pregeneradas:** cada lugar o tramo puede tener un audio que se reproduce al recorrer la ruta.
- **Seguimiento con geolocalización:** recorrer una ruta con la ubicación del dispositivo y registrar visitas.
- **Contenido bajo demanda:** el usuario solicita guías y audios desde la app; un worker local los genera y los escribe en la DB y en Blob.
- **Login con Google (Neon Auth).** **Catálogo común:** lugares, guías, audios y rutas curadas los ve todo usuario autenticado y solo los escribe el worker/importador offline. **Datos personales** (biblioteca de lugares guardados, rutas propias, viajes, visitas, solicitudes) aislados por usuario.

IA y TTS quedan fuera del runtime: el contenido se genera offline con el worker de contenido y se escribe en la DB y en Blob. Objetivo de coste cero. Inicialmente un solo usuario.

## Stack

- **Base:** Next.js 16 (App Router, `src/`, TypeScript, Turbopack), React 19, Node 24.x, pnpm 10.
- **UI:** Tailwind CSS 4 y shadcn/ui (`button`, `card`, `sonner`, `toggle`, `toggle-group`).
- **Base de datos:** Neon Postgres (Marketplace de Vercel), Drizzle ORM, drizzle-kit y `@neondatabase/serverless` con el driver HTTP. Validaciones con `zod`.
- **Auth:** Neon Auth (Better Auth gestionado) con Google vía `@neon/auth` (0.8.x). Los usuarios quedan en el schema `neon_auth` de la misma base (`neon_auth.user`); la app no crea tablas de auth.
- **Deploy:** Vercel Hobby (el repo personal se puede conectar; Hobby no permite repos de organizaciones).

El cliente Drizzle (`src/db/index.ts`) es perezoso: `getDb()` falla con un mensaje claro solo si se usa sin `DATABASE_URL`, así `next build` pasa sin la base provisionada.

## Región de Vercel y Neon

`vercel.json` fija `regions` para las funciones. **Debe coincidir con la región de Neon**:

El usuario usa la app desde Europa: el proyecto de Neon debe crearse en `aws-eu-central-1` (Frankfurt) y las funciones de Vercel corren en `fra1`.

| Neon | Vercel (`regions`) |
|---|---|
| `aws-eu-central-1` (Frankfurt) | `fra1` (valor actual) |
| `aws-sa-east-1` | `gru1` |
| `aws-us-east-1` | `iad1` |

Neon Auth solo funciona en regiones AWS y con front y back en el mismo dominio (sin dominios cruzados).

## Autenticación

Archivos: `src/server/neon-auth.ts` (instancia perezosa), `src/server/auth.ts` (`requireUser()`, `getCurrentUser()`), `src/proxy.ts`, `src/app/api/auth/[...path]/route.ts`, `src/app/auth/sign-in`, `src/app/actions/auth.ts`.

- **Variables:** `NEON_AUTH_BASE_URL` (Auth URL de la consola de Neon) y `NEON_AUTH_COOKIE_SECRET` (mínimo 32 caracteres, `openssl rand -base64 32`).
- **Flujo OAuth:** el botón "Continuar con Google" (client) crea el `authClient` al hacer clic y llama `signIn.social({ provider: "google", callbackURL })` -> POST `/api/auth/sign-in/social` (nuestro route handler) -> Google -> Neon Auth -> vuelve a `/mapa?neon_auth_session_verifier=...` -> el proxy intercambia el verifier por la cookie de sesión y redirige a la URL limpia. Por eso `callbackURL` debe estar cubierta por el matcher del proxy.
- **Rutas públicas:** login (`/auth/sign-in`), vistas `/auth/*` de Neon y `/api/auth/*`. Todo lo demás lo protege el proxy (sin cookie de sesión redirige al login sin llamada de red). Los assets de la PWA (`/manifest.webmanifest`, `/icons/*`, `/apple-icon`, `/icon.svg`) están excluidos del matcher del proxy, así que no lo invocan. También `/sw.js` y `/offline` (el navegador pide el service worker sin sesión y `/offline` se precachea en `install`). Las exclusiones están ancladas (`$`), así que rutas como `/offline-x` siguen protegidas.
- **`requireUser()`** es la única fuente de `userId` para `src/server/*`; no recibe argumentos y redirige al login sin sesión.
- **Build sin env:** `getAuth()` es perezoso (no lee `process.env` al importar), así `pnpm build` pasa sin variables. Route handler y proxy lo evalúan por request.
- **Cookie de sesión en caché:** el proxy la valida localmente (JWT, TTL 5 min, sin red); solo cada ~5 min hay una llamada a Neon Auth para re-emitirla. El proxy reenvía las cookies refrescadas en los headers del request para que el Server Component no vaya upstream ni intente setear cookies durante el render.
- **Google:** desarrollo con las credenciales compartidas de Neon; producción con credenciales OAuth propias (guía en [`docs/deploy.md`](deploy.md)).

## Catálogo común y datos por usuario

- **Catálogo común** = `places`, `guides`, `guide_audios`, `routes` con `user_id IS NULL` (rutas curadas) y sus `route_items`. Se lee sin filtro de usuario, pero siempre tras `requireUser()` (nada es público para anónimos).
- **Solo el worker y el importador escriben el catálogo** (`scripts/*`, credencial de admin de `.env.local`). La app no tiene funciones ni Server Actions que escriban `guides`, `guide_audios` o rutas curadas, ni que actualicen o borren `places`. Única excepción: registrar un lugar externo (POI de OSM o destacado de Wikipedia) con `INSERT … ON CONFLICT DO NOTHING` en `places` al guardarlo (más el vínculo en `user_places`, en un solo `db.batch`).
- **Datos personales** = `user_places`, `routes` con `user_id`, `trips`, `trip_items`, `visits`, `content_requests`. `userId` solo sale de `requireUser()` (nunca del cliente); toda query sobre datos personales filtra por `user_id`; updates y deletes llevan la propiedad en el `WHERE`. Las rutas que referencia un viaje deben ser propias o curadas; las que se anidan, propias; cualquier lugar del catálogo es referenciable.
- Las solicitudes de otros usuarios solo se muestran como estado (`mine: false`), sin identidad.
- **Revisión rápida:** `grep -n "user_id\|userId" src/server/*.ts` y comprobar que las funciones de catálogo no escriban.
- **Rol restringido:** la app se conecta con `rumbo_app` (`DATABASE_URL_APP`; sin ella usa `DATABASE_URL`, el rol dueño). Privilegios: `SELECT` en todo; `INSERT` en `places` (solo POIs); `INSERT`/`DELETE` en `user_places` y `content_requests`; sin escritura en `guides`/`guide_audios`; escritura completa en `routes`, `route_items`, `trips`, `trip_items` y `visits`. La DB rechaza (`42501`) cualquier escritura de catálogo, venga de donde venga. El worker, el importador y las migraciones siguen con el rol dueño. Matriz y despliegue en `docs/deploy.md` (`0008_app_role`).
- **RLS solo en `routes`/`route_items`**, con políticas `TO rumbo_app`, para separar las rutas curadas (`user_id` nulo, solo lectura) de las propias. No hay RLS por usuario: el driver `neon-http` no tiene transacciones interactivas para fijar `app.user_id` por request, y la alternativa de Neon (RLS con JWT) obliga a reescribir la capa de datos. El aislamiento entre usuarios sigue en `src/server/*` + `requireUser()` + ownership en SQL. El dueño se salta RLS (sin `FORCE`).
- **Rollback:** borrar `DATABASE_URL_APP` en Vercel y redeploy.

## cacheComponents y datos por usuario

Se mantiene `cacheComponents: true` (con `partialPrefetching`): el shell (layout, navegación, placeholders, login) se prerenderiza como estático y sale de la CDN sin gastar CPU de Vercel ni despertar Neon; lo dinámico por usuario se lee en request time dentro de `<Suspense>`. Reglas:

- Toda lectura de sesión (`requireUser()`, `getCurrentUser()`) y de datos por usuario ocurre en componentes dentro de un `<Suspense>`, o en Server Actions / Route Handlers. Nunca en el nivel superior de un layout ni fuera de `<Suspense>`. `readCurrentUser` llama `await connection()` para diferir al request time.
- **Prohibido** `"use cache"` / `"use cache: remote"` en funciones que devuelvan datos de usuario o lean la sesión. React `cache()` (memo por request) sí está permitido.
- **Prohibido** `export const dynamic`, `revalidate`, `fetchCache` y `runtime` en segmentos (incompatibles con `cacheComponents`).
- Nada de `new Date()`/`Date.now()`/`Math.random()` en código prerenderizado; si hace falta, dentro de `<Suspense>` tras `await connection()`.
- `notFound()` dentro de `<Suspense>` responde **HTTP 200** con la UI de not-found y `<meta name="robots" content="noindex">` (el streaming ya empezó). Se acepta: la verificación necesita `requireUser()`, que debe ir dentro de `<Suspense>`, y la app es privada, sin SEO.

## Cabeceras de seguridad

`next.config.ts` → `headers()` las aplica a todas las rutas:

- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `X-Frame-Options: DENY` y `Content-Security-Policy: frame-ancestors 'none'`: anti-clickjacking.
- `Permissions-Policy` restrictiva (sin cámara, micrófono, pagos, USB ni topics); `geolocation=(self)` porque el seguimiento de rutas usará la ubicación del propio origen.
- **HSTS** lo envía Vercel (`max-age=63072000; includeSubDomains; preload`); no se duplica.
- **Sin CSP completa:** Next usa scripts inline (payload RSC, hidratación) y haría falta un nonce por request vía proxy, lo que fuerza render dinámico y rompe el shell estático de `cacheComponents`. Queda como seguimiento. Si se implementa, incluir `manifest-src 'self'` Si se implementa, incluir además `worker-src 'self' blob:` (service worker de RB-10 y workers de MapLibre), `connect-src https://tiles.openfreemap.org https://overpass-api.de https://*.public.blob.vercel-storage.com` (y el espejo de Overpass si se configura; la descarga offline hace `fetch` a Vercel Blob) y `media-src` del dominio de Vercel Blob.
- **Neon Auth no se ve afectado:** usa una ventana emergente solo si la app corre dentro de un iframe; con `DENY` siempre redirige a página completa. Por eso no se pone `Cross-Origin-Opener-Policy`.
- Las Server Actions ya validan `Origin` (protección CSRF integrada de Next).

## PWA

- **Archivos:** `src/app/manifest.ts` (`/manifest.webmanifest`), `src/app/icon.svg` (favicon), `public/icons/icon.svg` y `icon-maskable.svg` (manifest), `src/app/apple-icon.tsx` (PNG 180×180 generado en build con `next/og`), `viewport`/`appleWebApp` en `layout.tsx`.
- **Íconos:** glifo `route` de lucide en blanco sobre `#0F766E`; el maskable deja el glifo dentro de la zona segura del 80 %. Sin Playwright ni sharp. Si alguna plataforma exige PNG 192/512, se agregan en una issue aparte.
- Service worker propio en `public/sw.js`; ver Offline (RB-10).
- **Proxy:** los assets de la PWA están fuera del matcher; un redirect al login haría fallar la instalación en silencio.
- **Theme color:** sigue `prefers-color-scheme` (`#F8FAFC` / `#0F172A`).

## Decisiones planificadas (no implementadas)

### Mapas

MapLibre GL JS (client component cargado dinámicamente solo en `/mapa` y `/rutas`), estilo `https://tiles.openfreemap.org/styles/liberty`, sin API key, atribución © OpenStreetMap contributors / OpenFreeMap visible. Coordenadas `lat`/`lng` `double precision` WGS84; `[lng, lat]` en GeoJSON. Sin PostGIS de inicio (el volumen personal permite filtrar por bounding box con índices simples).

### Audio

Vercel Blob, store público, subida offline (script o action admin) y reproducción directa por URL con `<audio>`. La DB guarda URL, duración, tamaño y tipo. Formato MP3/AAC mono ~64 kbps (~0,5 MB/min). Alternativa si se supera la cuota Hobby: Cloudflare R2 (10 GB gratis, egress sin coste). Verificar cuotas vigentes en <https://vercel.com/docs/vercel-blob/usage-and-pricing> antes de implementar.

### Reproductor de audio (RB-7)

- Lógica pura y tests en `src/lib/player.ts` / `player.test.ts`; UI en `src/components/audio/*` (`PlayerProvider`, `AudioGuidePlayer`, `MiniPlayer`).
- Único `<audio>` de la app en `PlayerProvider`, montado dentro de `<main>` del layout `(app)`; sobrevive a la navegación. Ningún otro componente crea `<audio>`.
- API `usePlayer()`: `load(track, { autoplay })` (llamar desde un gesto del usuario por iOS), `play/pause/toggle`, `seekBy/seekTo`, `setRate` (1×, 1,25×, 1,5×), `close` y `setQueueHandlers` (anterior/siguiente, para RB-9; opcionalmente `onEnded`, al terminar la pista: la ficha de un sitio encadena sus puntos, el recorrido no). `Track` es un tipo propio; RB-6/RB-9 mapean `guide_audios` → `Track` con `makeTrackId`.
- Media Session: metadata, `play`, `pause`, `seekbackward/forward`, `seekto`, `previoustrack/nexttrack` (solo con cola) y `setPositionState`. En iOS la pantalla bloqueada muestra botones de pista o de ±salto, según haya handlers de cola.
- Posición guardada en `localStorage` con clave `rumbo:player:position:<trackId>` (cada ≥ 5 s, al pausar, al cambiar/cerrar y en `pagehide`); se borra al terminar.
- Sin `crossOrigin` en el `<audio>` (RB-10 lo confirmó: el SW responde a requests `no-cors`).
- El `MiniPlayer` queda fijo sobre la navegación inferior, se oculta si hay un `AudioGuidePlayer` montado y publica su altura en la variable CSS `--mini-player-height` (en `document.documentElement`; `0px` sin mini-player) para que vistas a pantalla completa, como el mapa, reserven espacio inferior con `var(--mini-player-height, 0px)`.
- Página de prueba `/dev/audio` con fixtures de `public/fixtures/audio/` (`scripts/generate-audio-fixtures.sh`); activa fuera de producción o con `RUMBO_DEV_PAGES=1`.

### Contenido generado (IA y TTS)

Fuera del runtime. Pipeline offline → JSON validado con zod en la importación + audios en Blob. Sin claves de IA en Vercel. El texto lo escribe un agente local con Codex CLI (`scripts/content-agent/prompt.md`) en un sandbox sin credenciales, y lo aplica el worker.

## Planificador

Lógica pura (sin DB ni UI) en `src/lib/`; RB-8, RB-13, RB-9 y RB-10 solo la importan.

- `geo.ts`: haversine, minutos a pie y bounding boxes.
- `route-tree.ts`: validación del grafo de rutas (`validateRouteGraph`, `canNest`) y aplanado
  (`flattenRoute`, `flattenTrip`).
- `duration.ts`: duración de una secuencia de paradas y de una ruta (visitas + caminata).
- `trip-planner.ts`: `planTrip`, orden de lugares sueltos y bloques (rutas aplanadas).

**Modelo de costo.** Caminata = haversine × factor de desvío (1,3) a 4,5 km/h, más los minutos de
visita. Es asimétrico por bloques: la entrada es la primera parada y la salida la última; el orden
interno de un bloque es fijo.

**Algoritmo.** Vecino más cercano (desde `start` o el mejor de todos los inicios), luego 2-opt y
or-opt de 1 ítem con costo completo hasta no mejorar. Con presupuesto, se quita el ítem de mayor
ahorro (nunca los de `mustInclude`) y se re-optimiza. Es determinista: orden y desempates por `id`.

**Árbol de rutas.** `validateRouteGraph` reporta `self-reference`, `cycle`, `too-deep`,
`nested-parent` y `duplicate-item`; por defecto 1 nivel de anidamiento (`maxDepth`). El aplanado
deduplica lugares (se queda la primera aparición) y devuelve el `path` de rutas de cada parada.

**Límites.** No considera calles reales, desniveles, horarios de apertura ni transporte. Los
caminos son abiertos (no vuelven al inicio). Los valores no se redondean (la UI redondea). El bbox
no soporta el antimeridiano. Pensado para ≲ 50 ítems.

### Mapa y explorador (RB-5)

- **`maplibre-gl` 5.x**, no la 6.x: la 6.x es ESM y resuelve el worker en runtime con `new URL(..., import.meta.url)`, que Turbopack no publica en `/_next/static`. La 5.x trae el worker embebido. Migrar a 6.x exigiría copiar el worker a `public/`, usar `setWorkerUrl` y excluirlo del matcher de `src/proxy.ts`.
- **`LazyRumboMap`** (`src/components/map/lazy-rumbo-map.tsx`) es el único punto de entrada: carga `rumbo-map.tsx` con `next/dynamic` (`ssr: false`), así que el bundle de MapLibre solo se descarga en páginas con mapa. Nada fuera de `src/components/map/` importa `maplibre-gl`.
- **Atribución:** `AttributionControl` sin compactar, abajo a la derecha, con «© OpenStreetMap contributors (ODbL)» más la del TileJSON de OpenFreeMap (OpenMapTiles). Siempre visible.
- **Contrato de capa** (`src/components/explore/types.ts`): hook `({view, active, selectedId, onSelect}) => {markers, sheet}`. Stubs con dueña: `guides-layer.tsx` (RB-6), `osm-layer.tsx` (RB-12) y `destination-search.tsx` (RB-14).
- **`?modo=`** (`todo` | `guias`, por defecto `guias`) se escribe con `window.history.replaceState`: cambiar de modo no hace requests al servidor.
- **Borrador de viaje** en `localStorage` (`rumbo:trip-draft:v1`, máx. 100 ítems, sin coordenadas). No es por usuario: RB-13 debe validar cada id contra `user_id` en el servidor y descartar los ajenos o inexistentes.
- **`--mini-player-height`:** el explorador reserva `var(--mini-player-height, 0px)` en su borde inferior; el mini-player puede publicarla en `document.documentElement`.
- **Centro por defecto:** Valencia (`39.4699, -0.3763`, zoom 14).
- `/dev/mapa` solo existe fuera de producción (`VERCEL_ENV` distinto de `production`, o `NODE_ENV` sin Vercel).

### Destino y datos externos: Nominatim (RB-14)

- **Archivos:** lista curada en `src/lib/destinations.ts`; lógica pura en `src/lib/geocode.ts` y
  `src/lib/serial-throttle.ts`; servidor en `src/server/geocode.ts`; endpoint
  `GET /api/geocode?q=`; UI en `src/components/explore/destination-search.tsx`.
- **Política de Nominatim respetada** (<https://operations.osmfoundation.org/policies/nominatim/>):
  - `User-Agent: Rumbo/0.1 (+https://github.com/gsulloa/rumbo)` + `Referer`, sin email personal;
  - throttle serial >= 1100 ms por instancia;
  - búsqueda sólo al enviar, sin autocompletar;
  - caché `"use cache"` + `cacheLife("weeks")` por consulta normalizada, más
    `Cache-Control: private, max-age=86400` y memo en el cliente;
  - lista curada primero;
  - atribución visible en el panel.
- **Límite conocido:** la caché del servidor y el throttle son por instancia de Vercel. Para uso
  personal basta. Si hiciera falta, migrar a `"use cache: remote"` (Runtime Cache, cuota Hobby).
- **Sesión:** el proxy redirige sin cookie y el handler llama `requireUser()` *fuera* de la función
  cacheada. La caché nunca depende del usuario.
- **Recientes:** `localStorage` con la clave `rumbo:recent-destinations:v1` (máx. 5, no es por
  usuario).

### Rutas jerárquicas (RB-8)

- **Módulos:** `src/server/routes.ts` (lecturas y escrituras), `src/app/actions/routes.ts` (Server Actions con zod) y `src/lib/route-editor.ts` (lógica pura del editor, con test).
- **Un round-trip por pantalla:** el grafo visible (rutas propias + curadas, ítems y lugares) se carga en un solo `db.batch` (tope 300 rutas / 1000 lugares: biblioteca + usados por rutas visibles + catálogo con guía). Duración, `canNest` y orden por cercanía se calculan en JS; solo los conteos de uso en viajes van en SQL.
- **Guardar** reemplaza los ítems en un `db.batch` atómico (`update routes` + `delete route_items` + `insert route_items` con posiciones 0..n-1); `createRoute` genera el `id` en el servidor para insertar ruta e ítems en el mismo batch.
- **Validación (D14):** cada lugar debe existir en el catálogo y cada subruta ser propia (las curadas no se editan ni se anidan), luego `validateRouteGraph({maxDepth: 1})` sobre un grafo simulado. El trigger `route_items_nesting` queda como respaldo y su error se traduce con `routeNestingErrorMessage`.
- **Rutas curadas en la UI:** se muestran con el distintivo Curada y sin Editar/Borrar.
- **Borrar** se bloquea si la ruta se usa en otras rutas o en viajes (mensaje con los nombres); las FK `restrict` son el respaldo.
- **404:** un id ajeno, inexistente o no uuid devuelve `notFound()` en detalle y editor.
- **`getRouteGraph(userId, ids)`** es el contrato para RB-13: rutas pedidas (propias o curadas) + sus hijas directas y los lugares que usan.

### Viajes (RB-13)

- Módulos: `src/server/trips.ts`, `src/app/actions/trips.ts`, `src/lib/trip-itinerary.ts` (+ test) y pantallas `/viajes/**`.
- **Rutas vivas (D9):** `trip_items` referencia `routes.id`; el itinerario se aplana al leer, así que editar una ruta cambia todos los viajes que la usan. Reutilizar una ruta no copia lugares, guías ni rutas: sólo inserta una fila en `trip_items`.
- **Cálculo del itinerario:** «Optimizar» = `planTrip` (lugares sueltos + rutas como bloques: entrada = primera parada, salida = última, orden interno fijo) con el tiempo disponible como presupuesto; los excluidos no se guardan. Totales = paradas aplanadas y deduplicadas (primera aparición) en el orden actual, haversine × 1,3 a 4,5 km/h desde la partida + visitas. `planned_total_minutes` lo calcula el servidor con la misma función. Límite: `planTrip` cuenta dos veces un lugar repetido al decidir exclusiones.
- **Borrador:** `/viajes/nuevo` precarga el borrador de `localStorage`, descarta ids inexistentes o no visibles para el usuario y lo vacía al guardar.
- **Lecturas:** planificador = 1 round-trip (`getRouteEditorData`) + viaje en paralelo al editar; lista y detalle = 1 `db.batch` + `getRouteGraph`.
- **Seguridad (D14):** cada `place_id` se valida como existente en el catálogo y cada `route_id` como propia o curada antes de escribir; update/delete del viaje con `id` + `user_id`; ids ajenos → 404.
- **Borrar** un viaje no borra lugares, rutas ni visitas (`visits.trip_id` → null).
- **Partida:** un único punto elegido por el usuario (`start_lat/lng`, 5 decimales); no se guarda rastro.

### Datos externos: Overpass (RB-12)

- **Desde el cliente (D10):** el modo «Explorar todo» consulta Overpass directamente desde el navegador: cero invocaciones de Vercel, cuota por IP del usuario, CORS abierto y sin secretos. `POST` con cuerpo `application/x-www-form-urlencoded` (petición CORS simple, sin preflight). Endpoints configurables con `NEXT_PUBLIC_OVERPASS_URL` (lista separada por comas, con fallback ante un error de red o HTTP).
- **Política respetada** ([instancias públicas](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances)): solo zoom >= 15; debounce de 800 ms (además de los 400 ms del mapa); `AbortController`; grilla de 0,01° con caché LRU de 64 celdas y TTL de 15 min en memoria; `[timeout:15]` y `out center tags 300`; backoff de 2/4/8 s ante 429/504; máximo 40 celdas por vista.
- **Persistencia:** solo se guarda el POI que el usuario agrega (`origin = 'osm'`, slug `<nombre>-osm-<tipo>-<id>`, `sources` OSM/ODbL, `osm_tags` con lista blanca de 19 claves), dedup global por `(osm_type, osm_id)`: guardar = registrar el POI en el catálogo (`ON CONFLICT DO NOTHING`) + vínculo en `user_places`.
- **Coincidencias con el catálogo:** Server Action `matchOsmPlaces`, una por lote de POIs nuevos.
- **Atribución:** control del mapa + `OsmAttribution` en la hoja; RB-6 debe usarla en la ficha de lugares con `origin = osm`.
- **Contrato de capa:** `ExploreLayerResult` gana `overlay?` (avisos de estado bajo el buscador).

### Recorrido (RB-9)
- Módulos: lógica pura en `src/lib/trip-run.ts`; datos en `src/server/{visits,trip-run}.ts`; actions en `src/app/actions/visits.ts`; pantalla en `/viajes/[id]/recorrido`.
- El estado de una parada es su última visita del viaje (`visited`, `skipped` o pendiente). Una omitida cuenta como hecha para avanzar y completar el viaje, pero no como visitada.
- Marcar avanza `trips.current_place_id` a la siguiente pendiente (con vuelta al inicio). Deshacer borra la última visita del viaje y vuelve a esa parada.
- Lecturas: `getTripDetail` + `current_place_id` + visitas en paralelo, luego guías y audios de las paradas con guía. Escrituras: un `db.batch` atómico (insert/delete de visita + update de `trips`), siempre con `user_id` y validando que el lugar sea parada del viaje.
- Privacidad: la ubicación vive sólo en el cliente (`watchPosition`), nunca se envía ni se guarda. Anterior/siguiente del lock screen saltan entre paradas con guía.

## Límites de la capa gratuita

| Límite | Regla de diseño |
|---|---|
| Neon: 100 CU-h/mes, scale-to-zero a los 5 min | Nada de polling, keep-alive ni crons que despierten la DB. Datos con Server Components y Server Actions, una sola consulta agregada por pantalla. El seguimiento de ruta corre en el cliente y escribe solo eventos discretos (p. ej. "visitado"), nunca la posición en bucle. |
| Neon: 1 GB de almacenamiento | Sin audios, imágenes ni blobs en la DB (van a Vercel Blob). Solo índices necesarios (`(user_id, …)` en datos personales, únicos de dedup en catálogo). |
| Neon Auth: solo regiones AWS, front y back en el mismo dominio | Funciones de Vercel en la región más cercana a Neon (`vercel.json` → `regions`). Sin dominios cruzados. |
| Vercel: 4 h de CPU activa y 1M invocaciones al mes | Sin fetch del cliente en bucle. Agregaciones en SQL, no en JS. Listados paginados (limit/cursor). |
| Vercel: cron como máximo 1 vez al día | Sin crons; todo se calcula al leer. |
| Vercel: 5K optimizaciones de imagen al mes | No usar `next/image` con imágenes remotas. Iconos SVG (lucide). |
| Vercel Blob (Hobby): almacenamiento y transferencia mensuales limitados | Audio comprimido (MP3/AAC mono ~64 kbps), subido una vez y servido directo desde su URL pública; sin re-procesar ni proxyar audio por funciones. |
| OpenFreeMap: gratis, sin key, uso razonable | Tiles cargados por MapLibre en el cliente; sin pre-descarga masiva ni proxy de tiles. |
| Vercel: logs de runtime de 1 h, 100 deploys al día | Errores con mensajes claros en la UI. No empujar commits en bucle. |
| Hobby: uso no comercial | App personal, sin pagos ni anuncios. |

## Modelo de datos

10 tablas propias en `public` más `neon_auth.user` (gestionada por Neon Auth; se declara en `src/db/neon-auth.ts`, fuera de `schema.ts`, para que drizzle-kit no la migre). Schema en `src/db/schema.ts`; migraciones en `drizzle/` (`0000_domain_schema` generada, `0001_route_constraints` y `0002_owner_checks` custom, `0003_wikipedia_places`, `0004_site_stops` y `0005_content_requests` generadas, `0006_content_requests_owner` custom, `0007_global_catalog` generada + reescrita con prechecks y backfill, `0008_app_role` custom y `0009_route_requests` generada + trigger).

### Convenciones comunes
- `id uuid` (`gen_random_uuid()`).
- `user_id uuid not null` → `neon_auth.user(id)` `on delete cascade` **solo en tablas personales** (`user_places`, `trips`, `visits`, `content_requests`). `places`, `guides` y `guide_audios` son catálogo y no lo llevan; `routes.user_id` es nullable (`NULL` = ruta curada; el check `routes_catalog_slug` exige slug si y solo si es curada).
- `created_at` / `updated_at` `timestamptz`.
- Coordenadas `lat` / `lng` `double precision` en grados decimales WGS84 (`[lng, lat]` en GeoJSON y MapLibre). `Bbox = [west, south, east, north]`.
- Las tablas hijas (`guide_audios`, `route_items`, `trip_items`) no tienen `user_id`: heredan el dueño del padre y se consultan siempre con join al padre (`guide_audios` y los `route_items` de rutas curadas son catálogo; `trip_items` y los `route_items` de rutas propias, con el padre filtrado por `user_id`).
- Triggers vigentes tras `drizzle/0007_global_catalog.sql` (códigos `RB001`–`RB004`): `route_items_nesting` (anidamiento; la hija debe tener el mismo dueño que la padre, `NULL` = catálogo, `RB003`), `trip_items_owner` (la ruta debe ser del dueño del viaje o curada), `visits_owner` (el viaje debe ser del mismo usuario) y `content_requests_owner` (la guía debe ser del mismo lugar). Ya no existen `guides_owner` ni `route_items_owner`: lugares y guías son catálogo. Se eligieron triggers y no FK compuestas `(id, user_id)` porque `route_items`/`trip_items` no tienen `user_id`. Límite: `trips.current_place_id` no está cubierto. `src/server/*` sigue validando antes de escribir; los triggers son la segunda línea.
- `0007` **no es compatible hacia atrás**: el código anterior filtra por `places.user_id`. Se aplica y se despliega junto (ver [deploy.md](./deploy.md)).

### Entidades

| Tabla | Columnas clave | Únicos | Notas |
|---|---|---|---|
| `places` | `slug`, `name`, `summary?`, `lat`, `lng`, `city?`, `country?`, `categories[]`, `sources`, `photos`, `estimated_visit_minutes`, `origin` (`curated`/`osm`/`wikipedia`), `osm_type?`, `osm_id?`, `osm_tags?`, `wikidata_id?` | `slug`, parcial `(osm_type, osm_id)`, parcial `wikidata_id` (globales) | Catálogo común. Un lugar puede no tener guía. Checks de rangos lat/lng, minutos 1–600, slug. |
| `guides` | `place_id`, `slug`, `language`, `title`, `summary`, `body`, `script_long`, `script_short?`, `sources`, `content_version`, `content_hash`, `stop_position?` | `slug`, `(place_id, language) WHERE stop_position IS NULL` | Catálogo. Guía general (`stop_position` nulo) o punto interno de un sitio (orden ≥ 1). |
| `guide_audios` | `guide_id`, `variant` (`long`/`short`), `url`, `duration_seconds`, `bytes`, `sha256`, `content_version` | `(guide_id, variant)` | Solo metadatos; el audio vive en Vercel Blob. |
| `routes` | `slug?`, `name`, `description?`, `walking_speed_kmh` | parcial `slug` (global); `user_id` nullable | Contenedor jerárquico. `user_id NULL` = ruta curada (catálogo, con slug); con valor = ruta propia (sin slug). |
| `user_places` | `user_id`, `place_id`, `created_at` | PK `(user_id, place_id)` | Biblioteca personal: lugares del catálogo guardados por el usuario. |
| `route_items` | `route_id`, `position`, `place_id` XOR `child_route_id` | `(route_id, place_id)`, `(route_id, child_route_id)`, `(route_id, position)` diferido | Check `route_items_one_target`. |
| `trips` | `name`, `destination_name`, `destination_lat/lng`, `destination_bbox?`, `available_minutes`, `start_lat/lng?`, `walking_speed_kmh`, `planned_total_minutes?`, `current_place_id?` | — | Viaje planificado. |
| `trip_items` | `trip_id`, `position`, `place_id` XOR `route_id` | `(trip_id, place_id)`, `(trip_id, route_id)`, `(trip_id, position)` diferido | Check `trip_items_one_target`. |
| `visits` | `place_id`, `trip_id?`, `status` (`visited`/`skipped`), `visited_at`, `notes?` | — | Historial. |
| `content_requests` | `kind` (`guide`/`stops`/`audio`/`route`), `place_id?` (obligatorio salvo en `route`, donde es el lugar de partida), `guide_id?` (obligatorio solo en `audio`), `route_brief?` (obligatorio solo en `route`: zona, duración, modo, temática), `route_id?` (ruta curada creada; `on delete set null`; el trigger exige `user_id IS NULL`), `note?` (≤ 500; en `route`, 10–500), `status` (`pending`/`in_progress`/`done`/`failed`), `error?`, `claimed_at?`, `completed_at?` | parciales abiertos (`pending`/`in_progress`): `(place_id, kind)` solo para `guide`/`stops` (global, de cualquier usuario) y `(guide_id)` para `audio` | Personal (`user_id` = quién la pidió). La app crea y cancela (solo `pending`); el worker de contenido reclama y cierra. |

### Por qué cada `on delete`
- `user_id`: **cascade** (borrar la cuenta borra todo).
- `guides.place_id` y `guide_audios.guide_id`: **cascade** (la guía no existe sin su lugar).
- `content_requests.place_id` y `content_requests.guide_id`: **cascade** (la solicitud no tiene sentido sin su lugar o su guía).
- `content_requests.route_id`: **set null** (la solicitud cerrada se conserva aunque se borre la ruta).
- `route_items.route_id` y `trip_items.trip_id`: **cascade** (los ítems son parte del padre).
- `route_items.place_id`, `route_items.child_route_id`, `trip_items.place_id`, `trip_items.route_id`, `visits.place_id`: **restrict**. Reimportar o borrar nunca destruye rutas, viajes ni historial: hay que quitar el ítem primero (RB-8 informa dónde se usa).
- `visits.trip_id` y `trips.current_place_id`: **set null** (borrar un viaje conserva las visitas).

### Anidamiento de rutas
Un solo nivel. El trigger `route_items_nesting` rechaza con códigos propios: `RB001` (la ruta hija ya contiene rutas), `RB002` (la ruta padre ya es hija de otra), `RB003` (la ruta hija es de otro usuario). El check `route_items_not_self` impide que una ruta se contenga a sí misma. Con un nivel no hay ciclos; la validación genérica vive en la lib de RB-4 y en el servidor de RB-8. `routeNestingErrorMessage` (`src/db/route-nesting.ts`) traduce estos errores a español. Desde `0002`, el trigger toma `pg_advisory_xact_lock(1001, hashtext(user_id))` antes de comprobar, para que dos altas concurrentes del mismo usuario no creen dos niveles. Los códigos `RB001`–`RB004` se traducen en `routeNestingErrorMessage`. El lock se retiene hasta el final de la transacción: en un caso raro (`updateRoute` que borra ítems y anida mientras otra transacción anida la misma ruta) Postgres aborta una con `40P01`; `writeErrorMessage` lo traduce a un mensaje de reintento. No se toma el lock al inicio de toda escritura de rutas para no sumar una migración por un caso marginal.

### Reordenar = `db.batch` con únicos diferidos
`neon-http` no tiene transacciones interactivas; `db.batch([...])` es una transacción no interactiva. `(route_id, position)` y `(trip_id, position)` son `DEFERRABLE INITIALLY DEFERRED` y se validan al commit (no sirven como árbitro de `ON CONFLICT`). Ejemplo: `db.batch([db.update(routeItems).set({ position: 1 }).where(...), db.update(routeItems).set({ position: 0 }).where(...)])`. Estos únicos no están en `schema.ts` (Drizzle no soporta `deferrable`); viven en `drizzle/0001_route_constraints.sql`.

### Lecturas base
`src/server/places.ts` (`listPlaces`, `getPlaceById`, `findPlacesByOsmIds`): una consulta cada una, `hasGuide`/`visited` con `exists` en SQL. Las demás unidades agregan funciones en sus propios módulos.

### OSM
`origin = 'osm'` exige `osm_id`; `osm_type` y `osm_id` van juntos. Un lugar `curated` puede conservar `osm_type`/`osm_id` (adopción de RB-3). Único parcial global `(osm_type, osm_id)`.

### Wikipedia
`origin = 'wikipedia'` exige `wikidata_id` (QID, `^Q[1-9][0-9]*$`); dedupe global por `wikidata_id`. Solo se guardan nombre, coordenadas, QID y fuentes (Wikipedia CC BY-SA 4.0 / Wikidata CC0), sin texto de artículos; slug `<nombre>-wd-<qid>`. El botón «Agregar a la biblioteca» aparece tras «Ver de cerca» cuando el destacado no tiene pareja OSM. Los checks comparan `origin::text` porque `ADD VALUE` no se puede usar en la misma transacción que lo crea (`drizzle-kit migrate` aplica todo en una).

**Destacados.** GeoSearch pide además `description` (Wikidata) y `langlinkscount` en la misma request, sin llamadas a Wikidata. El parseo excluye por el núcleo de la descripción (lista negra de tipos: bancos, organismos, eventos, universidades…) y por título solo cuando no hay descripción. El ranking usa `wikiScore = 0,5·ln(1+length) + 1,2·ln(1+idiomas) + 1,5 si hay término de patrimonio`, calibrado con Valencia y Toledo; los fixtures publicables actuales (`src/lib/fixtures/`) son sintéticos y comprueban reglas de selección, no respuestas reales. Siguen igual: 6 celdas por vista, debounce de 800 ms y caché de 24 h en memoria.

## Formato de contenido (RB-2)

Los schemas zod puros de `src/lib/content/` validan el JSON de guía que escribe el agente
(`content-worker apply-guide`) y las carpetas de `content-import --dir` (`validateContentSet` valida el
conjunto completo). Actualmente el repo no contiene contenido: la DB es la única fuente. Más detalle en
[content-format.md](./content-format.md), [content-worker.md](./content-worker.md) y [tts.md](./tts.md).

## Importación de contenido (RB-3)

`pnpm content-import` (`scripts/content-import/`) es un CLI local, fuera de Next, para importación masiva desde una carpeta fuera del repo (`--dir` obligatorio). Usa postgres.js (TCP,
conexión directa) con `drizzle-orm/postgres-js` en vez de `neon-http`, para tener transacciones reales:
cada recurso se escribe en una transacción y se puede verificar contra un Postgres en Docker. La
validación es todo o nada (si algo es inválido o `stale`, no se escribe nada). Un lugar `osm` o `wikipedia` existente
se adopta por su referencia OSM o QID de Wikidata conservando su `id`. Los MP3 van a Vercel Blob con pathname inmutable
(`audio/<guía>/<variante>-<sha8>.mp3`) y sha256 en `guide_audios` para no resubir. Nunca borra. Detalle
en [content-import.md](./content-import.md).

### Audioguías (RB-6)

- `/lugares` tiene dos vistas: Guardados (`user_places`) y Catálogo (`?ver=catalogo`, lugares con guía).
- La capa «Audioguías» pide los lugares con guía una sola vez (tope 500) al activarse, con una Server Action (`src/app/actions/guides.ts`); mover el mapa no genera requests.
- El detalle de la hoja se pide al seleccionar un marcador (un request por toque), así `load()` del reproductor corre dentro del gesto.
- `getPlaceDetail` (`src/server/guides.ts`) usa una sola consulta relacional de Drizzle; lugar y guías son catálogo; visitas y `saved` (biblioteca) filtran por `user_id`; las solicitudes abiertas son de cualquier usuario y se devuelven como `{kind, guideId, status, mine}`.
- `/lugares` usa `db.batch` (lista + estadísticas agregadas) en un solo request a Neon; los filtros viven en `searchParams` (`q`, `guia`, `estado`). Tope de 500 filas, sin cursor.
- «Cerca de mí» ordena en el cliente con haversine; la ubicación nunca sale del navegador.
- La ficha `/lugares/[slug]` llama `notFound()` dentro de `<Suspense>`: se muestra la UI 404, pero por el streaming el código HTTP puede ser 200.
- Las fotos usan `<img>` directo (solo URLs https), nunca `next/image`.

### Puntos internos de un sitio

Algunos sitios grandes tienen partes con guía propia (la Sala de Contratación de la Lonja, el Salón del Trono del Palacio Real). Se compararon tres modelos:

| | (a) lugares hijos | **(b) guías con `stop_position`** | (c) ruta interna |
|---|---|---|---|
| Coordenadas | `places.lat/lng` son `NOT NULL`: coordenadas inventadas | Lista ordenada sin coordenadas | Como (a) |
| Viajes y recorrido | Los hijos aparecen como lugares sueltos y hay que filtrarlos | El sitio sigue siendo una parada | Choca con el anidamiento de un nivel (`RB001`/`RB002`) |
| Triggers | Uno nuevo para el padre | Ninguno: `RB004` de `guides.place_id` ya cubre los puntos | Ninguno |
| Migración | Columna, FK, trigger y filtros en muchas queries | 1 columna nullable, único parcial y 1 check | Sin migración, cambios grandes en importador y UI |

**Decisión: (b).** `guides.stop_position integer NULL`: `NULL` es la guía general (única por lugar e idioma, índice parcial `guides_place_language_overview_unique`) y `>= 1` un punto interno con su orden recomendado (check `guides_stop_position_min`). El título del punto es `guides.title`. No hay único por orden en la DB (reordenar rompería un `UNIQUE` no diferido): el contenido se valida con zod y el desempate al leer es por título. La migración `0004` es aditiva; el código que lee guías debe filtrar `stop_position IS NULL` para la guía general (`pickGuide`/`splitSiteGuides`, `getTripRun`, manifiesto offline).

- **Contenido:** guía con `"stop": { "order": n }` y slug `<lugar>-<punto>-es` (ver [content-format.md](./content-format.md)); en una carpeta de importación va en `places/<lugar>/stops/<punto>/`.
- **Ficha:** sección «Dentro del sitio» con los puntos en orden, «Escuchar» por punto y el texto desplegable. Los puntos sin audio muestran «Audio pendiente · ≈ N min de lectura» (2,9 palabras/s, ritmo medido de Kokoro).
- **Cola:** `SiteQueue` registra con `setQueueHandlers` la guía general y los puntos con audio; anterior/siguiente (también desde la pantalla bloqueada) y avance automático con `onEnded`.
- **Planificador y recorrido:** el sitio sigue siendo una sola parada; `estimated_visit_minutes` es la duración del sitio completo y el recorrido reproduce solo la guía general. Sin coordenadas, visitas ni «escuchado» por punto en este corte.
- **Offline:** el manifiesto del viaje incluye la guía general y los puntos; `sw.js` y `offline-audio.ts` no cambian.

### Solicitudes de contenido

- **Tipos y estados:** `guide` (escribir o ampliar la guía general), `stops` (puntos internos) y `audio` (audio de una guía concreta, general o punto). Estados `pending` → `in_progress` → `done` | `failed`; la app solo crea (`pending`) y cancela (borra las `pending`).
- **Sin duplicados abiertos:** dos únicos parciales sobre `pending`/`in_progress` (globales: si otra persona ya pidió lo mismo, `createContentRequest` devuelve `duplicate: true`); una solicitud `done` o `failed` no bloquea otra. Una guía con `long` al día (`content_version >= guides.content_version`) no admite solicitud de audio.
- **La ficha sigue con 1 consulta:** `getPlaceDetail` trae las solicitudes abiertas con `with: contentRequests` en la misma consulta relacional.
- **`/solicitudes`:** una consulta por página, keyset `(created_at desc, id desc)` de 20 con `?cursor=<iso>_<uuid>`; un cursor inválido muestra la primera página.
- **Sin polling:** el estado se ve al recargar o navegar.
- **Rutas:** `/rutas/solicitar` (o «Solicitar una ruta desde aquí» en la ficha y la hoja del mapa). Texto libre obligatorio + zona (buscador de destinos) + duración, modo y temática opcionales. Máximo 3 abiertas por usuario y sin dedup por texto. Al completarse, `/solicitudes` enlaza a la ruta curada. Las resuelve el agente con `catalog` + `apply-route`: el resultado es una ruta curada (`user_id` nulo, con slug) enlazada por `route_id`.
- **La app nunca procesa solicitudes:** las toma un worker offline.
- Archivos: `src/lib/content-requests.ts`, `src/server/content-requests.ts`, `src/app/actions/content-requests.ts`, `src/components/{places/request-content-button,requests/cancel-request-button}.tsx`.

### Worker de contenido

- **CLI local** (`pnpm content-worker`, postgres.js, sin Vercel): reutiliza `scripts/content-import/core/*` y no pasa por funciones ni por `src/server/*`. Sin `--email`: trabaja sobre el catálogo común y la cola global de solicitudes (de todos los usuarios) con la credencial de admin; el usuario de una solicitud solo indica quién la pidió. `--email` da error de uso (código 2).
- **Subcomandos:** `queue`, `show`, `stats`, `catalog` (JSON, solo lectura); `claim`, `done`, `fail`, `apply-guide`, `apply-route`, `audio` y `run` (dry-run salvo `--commit`). `apply-route` aplica una ruta solicitada (lugares nuevos, guías, ruta curada y cierre de la solicitud) todo o nada en una transacción.
- **Directorio de trabajo fuera del repo** (`RUMBO_WORKER_DIR`): el worker se niega a usar o leer archivos del repo; ningún texto ni audio queda en git.
- **Audio al día:** `guide_audios.content_version >= guides.content_version` por variante (`long` siempre; `short` solo en guías generales con guion corto). Cambiar el guion exige subir `contentVersion`.
- **Bloqueo por `content_hash`:** al registrar un audio, la transacción hace `select … for update` de la guía con su hash; si cambió mientras corría Kokoro, no se registra.
- **Conexiones cortas:** `audio` y `run` cierran la conexión mientras corre Kokoro y abren otra para escribir; sin keep-alive.
- **Kokoro en modo manifiesto** (`--manifest/--report`), con sus MP3 temporales en el directorio de trabajo.
- **Agente con `launchd`:** `scripts/content-agent/run.sh` una vez al día; audio primero (sin agente) y `codex exec` (vía `scripts/content-agent/text-agent.ts`) solo si hay texto pendiente. Sin crons de Vercel.
- Detalle en `docs/content-worker.md`.

### Offline (RB-10)

- **Archivos:** `public/sw.js`, `src/lib/{range,offline-set,offline-audio}.ts`, `src/server/trips-audio.ts`, `src/components/{pwa,offline}/*`, página pública `/offline`. `/sw.js` se sirve sin caché; solo recibe la CSP global `frame-ancestors 'none'` (sin `connect-src`, que limitaría sus `fetch` a Vercel Blob); está fuera del matcher del proxy.
- **Cachés y estrategias:**

  | Caché | Contenido | Estrategia |
  |---|---|---|
  | `rumbo-shell-v1` | `/offline`, manifest, icono | precache en `install`, cache-first |
  | `rumbo-pages-v1` | navegaciones same-origin (máx. 30) | network-first, cae a la copia o a `/offline` |
  | `rumbo-static-v1` | `/_next/static/*` (máx. 200) | cache-first |
  | `rumbo-audio-v1` | MP3 descargados por el usuario | cache-first, responde `206` a `Range` (Safari) |

  Tiles, Overpass, Server Actions y `/api/*` no se interceptan. **`rumbo-audio-v1` nunca se renombra** (borraría las descargas); las demás se versionan y `activate` borra las `rumbo-*` viejas.
- **Descarga por viaje:** `getTripAudioManifest(userId, trip)` aplana las rutas del viaje y elige por lugar la guía general `es` (o la primera por idioma) y, a continuación, los puntos internos del mismo idioma en su orden, cada uno con `long` y `short`. El cliente descarga en serie con `fetch` directo a Vercel Blob (CORS `*` verificado); el audio nunca pasa por funciones de Vercel.
- **Registro** en `localStorage` (`rumbo:offline-trips:v1`, `tripId -> URLs`). «Quitar descarga» borra las URLs del viaje menos las usadas por otros viajes descargados. El estado del botón se calcula contra la Cache API.
- **Mensajes al SW:** acepta `rumbo:forget-audio` («Quitar descarga»: invalida el memo de audio) y `rumbo:purge` (cerrar sesión: borra páginas y audios y bloquea escrituras en esas cachés durante 10 s). `purgeUntil` vive en memoria (ver comentario en `sw.js`). Al cerrar sesión, `clearOfflineUserData` aborta la descarga activa; las descargas de otras pestañas se cortan al detectar que desapareció la clave del registro, y borran el archivo recién guardado.
- **Paridad:** `sw.js` es copia de `parseRange` de `src/lib/range.ts`; `src/lib/sw-script.test.ts` carga el SW en `node:vm` y verifica la paridad, el `206` y la limpieza de cachés.
- **Registro del SW** solo en producción o con `NEXT_PUBLIC_ENABLE_SW=1` (en `next dev` interfiere con HMR). Probar con `pnpm build && pnpm start`.
- **iOS:** instalar la PWA en la pantalla de inicio (Safari puede borrar el almacenamiento de sitios no instalados); `persist()` se pide al descargar.
- **Limitaciones:** al cerrar sesión se purgan páginas y audios; el bloqueo de escrituras del SW no sobrevive a un reinicio del SW (sin impacto práctico, ver `sw.js`); sin tiles offline; marcar visitado sin red falla con el mensaje de RB-9.
