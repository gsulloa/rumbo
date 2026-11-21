# Formato de contenido (RB-2)

Contrato del JSON de lugares, audioguías y rutas. Lo produce el agente de contenido
(`scripts/content-agent/prompt.md`) y lo aplica `pnpm content-worker apply-guide` (guías sueltas), o lo
importa en bloque `pnpm content-import --dir <carpeta>`. Los schemas viven en `src/lib/content/` (zod puro,
sin DB ni Node). El repo no contiene contenido: la DB es la única fuente.

## Estructura de una carpeta de importación (`content-import --dir`)

```text
<dir>/
  places/<slug>/place.json        # lugar (obligatorio)
  places/<slug>/guide.es.json     # audioguía en español (opcional)
  places/<slug>/audio-long.mp3    # opcional; no se commitea
  places/<slug>/audio-short.mp3   # opcional; no se commitea
  places/<slug>/stops/<punto>/guide.es.json  # punto interno con guía propia (opcional, #53)
  places/<slug>/stops/<punto>/audio-long.mp3 # opcional; no se commitea
  routes/<slug>.json              # ruta
```

Con el worker, cada guía es un archivo suelto en `$RUMBO_WORKER_DIR/guides/`; el slug (`<lugar>-es` o
`<lugar>-<punto>-es`) y `stop` determinan si es guía general o punto.

Los objetos son **estrictos**: una clave desconocida es un error (atrapa typos como
`estimatedVisitMinute`). Todos los archivos llevan `"schemaVersion": 1`.

## Reglas generales

- `slug`: kebab-case (`^[a-z0-9]+(-[a-z0-9]+)*$`, máx. 80). **Nunca se renombra**: es el ID estable;
  RB-3 hace upsert por slug, y renombrar crea otro lugar y deja huérfanas visitas y rutas.
- Slug de guía por convención `<placeSlug>-es` (p. ej. `catedral-de-valencia-es`). Debe ser único y solo
  puede haber una guía **general** por `(placeSlug, language)` (los puntos internos no cuentan).
- Coordenadas WGS84 en grados decimales (`lat` primero, 6 decimales). `0,0` está prohibido.
- `osm` sirve para enlazar con un lugar ya agregado desde «Explorar todo».
- `wikidata` sirve para enlazar con un lugar guardado desde un destacado de Wikipedia.
- Carpeta y slug deben coincidir (`places/<slug>/place.json`, `routes/<slug>.json`, y el `placeSlug` de
  la guía con su carpeta).

## Lugar (`place.json`)

| Campo | Tipo | Obligatorio | Regla | Columna RB-1 |
|---|---|---|---|---|
| `schemaVersion` | `1` | sí | literal | — |
| `slug` | string | sí | kebab-case | `places.slug` |
| `name` | string | sí | 1–120 | `places.name` |
| `summary` | string | sí | 1–200 | `places.summary` |
| `location.lat` / `location.lng` | number | sí | lat −90..90, lng −180..180, no `0,0` | `places.lat` / `places.lng` |
| `address` | string | no | 1–200 | `places.address` |
| `city` | string | sí | 1–80 | `places.city` |
| `country` | string | sí | ISO 3166-1 alfa-2 en mayúsculas | `places.country` |
| `categories` | string[] | sí | ≥ 1, sin repetidos, lista cerrada | `places.categories` |
| `estimatedVisitMinutes` | int | sí | 5–240 (la DB admite 1–600) | `places.estimated_visit_minutes` |
| `photos` | `{url, credit, license}[]` | no | `url` https | `places.photos` |
| `sources` | `{title, url, accessedAt, license?}[]` | sí | ≥ 1, `url` https, `accessedAt` AAAA-MM-DD | `places.sources` |
| `osm` | `{type, id}` | no | `type` node/way/relation, `id` entero > 0 | `places.osm_type` / `places.osm_id` |
| `wikidata` | `string` | no | `^Q[1-9][0-9]*$` (p. ej. `Q1192737`) | `places.wikidata_id` |

Categorías permitidas: `iglesia`, `museo`, `plaza`, `edificio-historico`, `mirador`, `parque`,
`mercado`, `monumento`, `barrio`, `puerta-muralla`, `puente`, `sinagoga`, `mezquita`.

## Audioguía (`guide.es.json`)

| Campo | Tipo | Obligatorio | Regla | Columna RB-1 |
|---|---|---|---|---|
| `schemaVersion` | `1` | sí | literal | — |
| `slug` | string | sí | kebab-case, único | `guides.slug` |
| `placeSlug` | string | sí | debe existir un lugar con ese slug | `guides.place_id` (RB-3 resuelve) |
| `stop` | `{ order }` | solo en `stops/` | `order` entero 1–99, único por `(placeSlug, language)`; **obligatorio** en `stops/<punto>/` y **prohibido** en la guía general | `guides.stop_position` |
| `language` | `"es"` | sí | literal | `guides.language` |
| `title` | string | sí | 1–120 | `guides.title` |
| `summary` | string | sí | 1–280 | `guides.summary` |
| `body` | string | sí | 200–8000 caracteres, markdown simple: `##`/`###`, párrafos, `**negrita**`, `*cursiva*`, listas `-`/`1.`, enlaces `[texto](https://…)` y citas `>`. Sin HTML (se descarta) ni imágenes | `guides.body` |
| `script.long` | string | sí | 250–700 palabras (objetivo 300–550); texto plano sin markdown (se lee por TTS), párrafos separados por línea en blanco | `guides.script_long` |
| `script.short` | string | no | 80–250 palabras (objetivo 45–90 s); texto plano sin markdown (se lee por TTS), párrafos separados por línea en blanco | `guides.script_short` |
| `audio.long` / `audio.short` | literal | no | exactamente `"audio-long.mp3"` / `"audio-short.mp3"` | filas de `guide_audios` |
| `contentVersion` | int | sí | ≥ 1 | `guides.content_version` |
| `sources` | igual que lugar | sí | ≥ 1 | `guides.sources` |
| `metadata` | `{generatedBy, generatedAt}` | sí | `generatedAt` ISO 8601 con zona | solo en el JSON |

La ficha del lugar renderiza `body` como markdown en el servidor; el guion del reproductor se muestra tal cual (texto plano).

`audio` apunta a archivos de la carpeta de la guía (la del lugar o la del punto). URL, bytes, duración y sha256 los calcula RB-3.

### Puntos internos (`stops/<punto>/guide.es.json`, #53)

Un sitio grande puede tener partes con guía propia (p. ej. la Sala de Contratación de la Lonja). Cada punto es una guía adicional del mismo lugar; el sitio sigue siendo una sola parada en rutas y viajes. Reglas:

- El slug es `<placeSlug>-<punto>-<idioma>` (p. ej. `lonja-de-la-seda-torre-y-capilla-es`), con `<punto>` igual al nombre de la carpeta.
- `script.long` de 120–450 palabras (objetivo 200–350), sin `script.short`; solo `audio.long` (`audio-long.mp3` en la carpeta del punto).
- Los órdenes (`stop.order`) no se repiten dentro de un lugar e idioma. El `title` del punto es el que se muestra.
- La guía general no lleva `stop`. Un punto sin audio declarado se muestra como «Audio pendiente».
- Los puntos no tienen coordenadas en este corte.

## Ruta (`routes/<slug>.json`)

| Campo | Tipo | Obligatorio | Regla | Columna RB-1 |
|---|---|---|---|---|
| `schemaVersion` | `1` | sí | literal | — |
| `slug` | string | sí | kebab-case | `routes.slug` |
| `name` | string | sí | 1–120 | `routes.name` |
| `description` | string | no | 1–500 | `routes.description` |
| `items` | array | sí | ≥ 1 ítem | `route_items` |

Cada ítem es `{ "place": "<slug>" }` o `{ "route": "<slug>" }` (exactamente uno). El orden del array es
`position`. Reglas: sin ítems duplicados, **un solo nivel de anidamiento** (un ítem `route` apunta a una
ruta que no contiene rutas) y sin ciclos (incluida la autorreferencia).

## Versionado

- Sube `contentVersion` (+1) cuando cambia `script` (lo que se oye) y regenera el audio.
- Cambios solo de `body`, `summary` o fuentes pueden mantenerlo.
- `contentHash` = sha256 (hex) del JSON canónico de la guía sin `audio` (claves ordenadas; incluye por tanto `title`, `sources` y `metadata`); detecta
  cualquier cambio de texto.

## Qué hace la importación (RB-3)

- Lugar nuevo: insert. Lugar existente (mismo slug): update de campos, `id` intacto.
- Guía con `contentHash` distinto: update de texto. El choque `invalid` (dos guías del mismo lugar e idioma) es solo entre guías generales; los puntos internos conviven con ella.
- `contentVersion` mayor y MP3 presentes en la carpeta de importación: sube audio y reemplaza `guide_audios`.
- Ruta: upsert por slug y reemplazo de ítems.
- **Nunca borra** lugares, guías, rutas ni visitas (archivo eliminado ≠ borrado).
- Dry-run por defecto; `--commit` para escribir.
- `adopt`: si el slug no existe pero `osm` o `wikidata` coincide con un lugar importado desde OSM o Wikipedia, se actualiza ese
  lugar (conserva su `id`) y pasa a `curated`.
- `stale`: una guía con `contentVersion` menor que la de la DB bloquea la importación (`--force` la permite).
- `missing`: audio declarado sin archivo: aviso; el texto se importa igual.
- Uso completo en [content-import.md](./content-import.md).

## Ruta solicitada (carpeta del agente, #85)

El agente de contenido resuelve las solicitudes `route` escribiendo, dentro de su sandbox
(`agent/routes/<unitId>/`), una carpeta con el mismo formato que `content-import`, pero **cerrada**:

```text
routes/<unitId>/route.json                    # parseRouteContent; solo ítems { "place": … }
routes/<unitId>/places/<slug>/place.json      # lugar NUEVO (parsePlaceContent)
routes/<unitId>/places/<slug>/guide.es.json   # su guía general (parseGuideContent), obligatoria
```

`pnpm content-worker apply-route <carpeta> --request <id> [--commit]` la valida y la aplica todo o
nada. Reglas (`planRouteApply`; reúne todos los errores):

- 4–12 paradas, sin repetidas, todas `{ "place": … }` (una ruta solicitada no contiene otras rutas);
  `description` obligatoria; el slug de la ruta no existe como ruta curada.
- Lugares nuevos: ≤ 5; el slug no existe en el catálogo ni coincide su `osm`/`wikidata` con un lugar
  existente (el error cita el slug existente para referenciarlo); cada uno se usa en la ruta.
- Guía de cada lugar nuevo: `placeSlug` = su lugar, general (sin `stop`), slug `<slug>-es`, que no
  exista.
- Todo ítem resuelve a un lugar del catálogo o a un lugar nuevo.
- Geografía (`routeGeometryProblems`): paradas dentro de la zona de búsqueda de la solicitud
  (+ 0,5 km); tramos ≤ 3 km a pie o ≤ 100 km en coche; recorrido total ≤ 15 km a pie o ≤ 400 km en
  coche. La duración no se valida.
- Modo coche: la ruta se crea con `walking_speed_kmh = 30` para que la estimación de minutos de la
  app sea razonable.

## Validar a mano

`pnpm content-worker apply-guide <archivo.json>` (dry-run) valida una guía contra el schema y contra la
DB. `pnpm content-import --dir <carpeta>` (dry-run) valida una carpeta completa. Los errores
salen como `archivo › campo: mensaje`.
