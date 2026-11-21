# Rumbo

## Proyecto

App web personal, mobile-first e instalable (PWA), para descubrir lugares, planificar rutas y
recorrerlas escuchando audioguías pregeneradas. Funcionalidades previstas (se construyen en la
issue de orquestación del MVP, no en el setup):

- **Biblioteca de lugares:** lugares guardados con coordenadas, notas y etiquetas, vistos en un
  mapa.
- **Planificación de rutas:** secuencias ordenadas de lugares sobre el mapa.
- **Audioguías:** cada lugar o tramo puede tener un audio pregenerado que se reproduce al
  recorrer la ruta.
- **Seguimiento:** recorrer una ruta con la ubicación del dispositivo y registrar visitas.
- **Contenido en la DB:** guías y audios viven solo en la base de datos y en Vercel Blob. Se piden
  desde la app (`/solicitudes`) y los completa en local el worker `pnpm content-worker`, con un
  agente local (Codex CLI, `scripts/content-agent/`) para el texto y Kokoro para el audio. El repo no contiene textos ni audios de
  guías.
- Login con Google (Neon Auth). **Catálogo común:** lugares, guías, audios y rutas curadas los ve
  todo usuario autenticado y solo los escribe el worker/importador offline. **Datos personales**
  (biblioteca de lugares guardados, rutas propias, viajes, visitas, solicitudes) aislados por usuario.

**IA y TTS fuera del runtime:** los textos y audios de las audioguías se generan offline (fuera
de la app, en la máquina local con el worker de contenido) y se escriben en la DB y en Vercel Blob. La app nunca llama a LLMs ni a servicios de
TTS. **Objetivo de coste cero:** todo cabe en capas gratuitas (Vercel Hobby, Neon Free,
OpenFreeMap, Vercel Blob Hobby).

Uso personal y no comercial (Vercel Hobby). Inicialmente un solo usuario. Modelo de datos y
decisiones de arquitectura en `docs/architecture.md`.

## Stack

Next.js 16 (App Router, `src/`, Turbopack), React 19, TypeScript, Node 24, pnpm 10,
Tailwind CSS 4, shadcn/ui, Neon Postgres (driver HTTP `@neondatabase/serverless`),
Drizzle ORM + drizzle-kit, zod, Neon Auth (Google). Deploy en Vercel Hobby.

Decisiones ya tomadas para features futuras (todavía no instaladas):

- **Mapas:** MapLibre GL JS con tiles vectoriales gratuitos basados en OSM de OpenFreeMap
  (`https://tiles.openfreemap.org/styles/liberty`), sin API key. Atribución OSM siempre visible.
- **Audio:** archivos en Vercel Blob (store público); la DB guarda solo URL y metadatos.
  Alternativa si se supera la cuota: Cloudflare R2.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Servidor de desarrollo (localhost:3000) |
| `pnpm build` | Build de producción |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `next typegen` + `tsc --noEmit` (funciona sin `.next`) |
| `pnpm test` | Tests unitarios de lógica pura (`node --test`, `src/lib/**/*.test.ts`) |
| `pnpm check` | lint + typecheck + test + build (debe estar verde antes de cada PR) |
| `pnpm db:generate` | Genera migraciones SQL desde el schema |
| `pnpm db:migrate` | Aplica migraciones |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm content-import` | Importación masiva desde una carpeta **fuera** del repo (`--dir` obligatorio); dry-run salvo `--commit` (ver `docs/content-import.md`) |
| `pnpm content-worker` | Procesa solicitudes de contenido: cola, aplicar guías, generar y subir audio; dry-run salvo `--commit` (ver `docs/content-worker.md`) |

## Pipeline de agentes

Antes de **cualquier tarea de desarrollo** (feature, fix, chore sobre una issue),
lee `.claude/pipeline/PIPELINE.md` completo y síguelo. El hilo principal orquesta;
no implementa.

| Etapa | Agente | Modelo |
|---|---|---|
| 1. Plan | `planner` | opus |
| 2. Implementación | `coder` | sonnet |
| 3. PR draft | orquestador (push + `gh pr create --draft`) | — |
| 4. Verificación y review | `reviewer` | sonnet |
| 5. Fix (máx. 1 ronda) | `coder` en modo fix, luego `reviewer` re-verifica una vez | sonnet |

Los gates (plan, PR, hallazgos, cierre) son **automáticos**: solo hay pausa si el
planner devuelve `BLOCKED — QUESTIONS:`. Con `VERDICT: WORKS` la PR pasa a ready;
el merge sigue la regla de abajo.
Una rama por issue (`feat/<issue>-<slug>`) desde `main`; nunca commitear en `main`.

### Regla de merge

- El orquestador (hilo principal) **puede mergear** una PR
  (`gh pr merge --squash --delete-branch`) solo si se cumplen **todas**:
  - el reviewer devolvió `VERDICT: WORKS`;
  - CI / `pnpm check` en verde;
  - la PR no es draft.
- Tras mergear: actualiza `main` en local y verifica que `pnpm check` siga verde. Si
  se rompe, abre una PR de fix de inmediato.
- Los subagentes (planner, coder, reviewer) **nunca** mergean.
- Nunca force-push a `main` ni merge con checks en rojo.

### Cómo lanzar agentes

- Toda tarea se ejecuta con subagentes. Planeación y exploración usan el último
  modelo de Opus; implementación, review y fixes usan Sonnet (como en la tabla).
- Si el usuario pide "lanzar agentes" para issues: un agente por issue, en segundo
  plano, con `isolation: worktree` cuando corren varios en paralelo. Cada agente
  sigue este CLAUDE.md y `PIPELINE.md` completos (plan → código → PR draft → review →
  máx. 1 fix → ready).
  - Por defecto, salvo que el usuario diga otra cosa: agentes Opus con esfuerzo medio
    cuando pide orquestar agentes, y modo bypass permissions.
  - "Con las mismas reglas de hasta ahora" significa exactamente esta sección más
    Seguridad.
- El handoff a cada agente debe ser explícito: número de issue, nombre de rama, ruta
  del plan, número de PR. Los agentes no comparten contexto.
- Tras crear cada issue o PR, agrega la entrada a la bitácora diaria (regla global).
- En la issue de orquestación del MVP, actualiza el estado de la sub-issue con el
  skill `orchestration-issues`.

## Convenciones de código

- **Server Components por defecto.** `"use client"` solo para interactividad real (el mapa y
  el reproductor de audio serán client components aislados).
- **Server Actions** para mutaciones, con la entrada validada con **zod**. La importación JSON
  también se valida con zod antes de escribir.
- **Coordenadas** en grados decimales WGS84: columnas `lat`/`lng` `double precision`. Ojo al
  orden: GeoJSON y MapLibre usan `[lng, lat]`.
- **Fechas/horas** de visitas y seguimiento como `timestamptz`.
- **Formato** es-CL con `Intl.NumberFormat` / `Intl.DateTimeFormat`.
- Componentes de **shadcn/ui** en `src/components/ui`; no reinventar los base.
- **Acceso a datos** solo en `src/server/*`; la UI y las actions no importan `db`
  directamente.
- **Sesión y datos por usuario dentro de `<Suspense>`** (`cacheComponents` activo): nunca
  leer `requireUser()` en el nivel superior de un layout ni fuera de `<Suspense>`. Sin
  `export const dynamic`/`revalidate`/`runtime`.
- **Nunca `"use cache"`** en funciones que lean la sesión o devuelvan datos de usuario.
- **Sin blobs en la DB:** audios e imágenes van a Vercel Blob; la DB guarda la URL.
- Tests unitarios opcionales: solo para lógica pura (geometría/distancias, orden de rutas,
  parseo de importación).

## Seguridad

- **Catálogo común** = `places`, `guides`, `guide_audios`, `routes` con `user_id IS NULL` (rutas
  curadas) y sus `route_items`. Se lee sin filtro de usuario, pero siempre después de
  `requireUser()` (nada es público para anónimos).
- **Solo el worker y el importador escriben el catálogo** (`scripts/*`, credencial de admin de
  `.env.local`). La app no tiene funciones ni Server Actions que escriban `guides`, `guide_audios`
  o rutas curadas, ni que actualicen o borren `places`. Única excepción: registrar un lugar
  externo (POI de OSM o destacado de Wikipedia) con un `INSERT … ON CONFLICT DO NOTHING` en
  `places` al guardarlo.
- **Rol de la app en la DB:** en Vercel la app se conecta con `DATABASE_URL_APP` (rol `rumbo_app`,
  `drizzle/0008_app_role.sql`): `SELECT` en todo, `INSERT` en `places`, nada de escritura en
  `guides`/`guide_audios`, `INSERT`/`DELETE` en `user_places` y `content_requests`, y RLS en
  `routes`/`route_items` que impide escribir rutas curadas. **Toda tabla nueva que la app escriba
  necesita su `GRANT` explícito en la migración que la crea.** Scripts y migraciones usan el rol
  dueño (`DATABASE_URL_UNPOOLED`).
- **Datos personales** = `user_places`, `routes` con `user_id`, `trips`, `trip_items`, `visits`,
  `content_requests`. Todo acceso pasa por `src/server/*`, que **recibe el `userId` obtenido de
  `requireUser()`**, nunca del cliente (params, body, formData, cookies propias). **Toda query
  sobre datos personales filtra por `user_id`**.
- **Ownership check** en updates y deletes de datos personales (`where id = ? and user_id = ?`).
  Las rutas que referencia un viaje deben ser propias o curadas. Las que se anidan, propias.
  Cualquier lugar del catálogo es referenciable.
- Las solicitudes de otros usuarios solo se muestran como estado («ya solicitada»), sin identidad.
- **Sin SQL crudo con interpolación**: Drizzle o `sql` con parámetros.
- Secretos solo en variables de entorno; nada sensible en código ni en el cliente.
- La ubicación del usuario se usa solo en el cliente mientras sigue una ruta; no se guarda
  un rastro continuo en la DB salvo que una issue lo pida explícitamente. La coordenada del
  usuario nunca se envía ni se guarda; el bbox del viewport (p. ej. ~1 km alrededor del usuario
  tras centrar el mapa) sí se usa para consultar POIs (Overpass, Wikipedia, `matchOsmPlaces`) y
  no se persiste.

## Límites de capa gratuita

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

## Idioma

- Commits y títulos de PR: **inglés** (Conventional Commits).
- Descripciones de PR, issues y comentarios: **español**.
- UI de la app: **español** (es-CL).
