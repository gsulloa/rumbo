# Importación de contenido (`pnpm content-import`)

CLI local que lee `content/` (formato en [content-format.md](./content-format.md)), lo valida con los
schemas de RB-2, calcula un plan y, con `--commit`, sube los MP3 a Vercel Blob y hace upsert en la DB
en el orden lugares → guías → rutas. Por defecto es un **dry-run**: no escribe nada.

## Flujo completo

1. Generar el contenido con ChatGPT usando la plantilla de [content-prompt.md](./content-prompt.md) y
   dejar los archivos en `content/places/<slug>/` (`place.json`, `guide.es.json`) y `content/routes/`.
2. `pnpm test` valida todo `content/` (errores como `archivo › campo: mensaje`).
3. Generar el audio con `pnpm tts:kokoro` ([tts.md](./tts.md)): `audio-long.mp3` y, opcional, `audio-short.mp3` en la
   carpeta del lugar. Declararlos en la guía: `"audio": { "long": "audio-long.mp3" }`.
   Los puntos internos de un sitio (#53) van en `content/places/<slug>/stops/<punto>/guide.es.json`; el
   importador los lee y su audio (`audio-long.mp3`) vive en la carpeta del punto. Un punto renombrado deja
   su guía antigua como huérfana con el mismo orden: el importador nunca borra, y el desempate al leer es
   por título.
4. Revisar el plan: `pnpm content-import --email <yo>`.
5. Escribir: `pnpm content-import --email <yo> --commit`.

Requiere `DATABASE_URL` (o `DATABASE_URL_UNPOOLED`, que tiene prioridad) en el entorno o en
`.env.local` (`vercel env pull .env.local`), y `BLOB_READ_WRITE_TOKEN` solo si hay audios por subir.
El usuario dueño de los datos se resuelve por `--email` en `neon_auth."user"` (debe haber iniciado
sesión una vez en la app). Nunca se lee un `userId` del contenido.

## Flags

| Flag | Efecto |
|---|---|
| `--email <email>` | Usuario dueño de los datos (obligatorio) |
| `--dir <ruta>` | Carpeta de contenido (por defecto `content`) |
| `--only <slug>` | Solo ese lugar, guía o ruta y sus dependencias (lugar: él y sus guías; guía: ella y su lugar; ruta: ella, rutas hijas, sus lugares y sus guías). Con `--only` no se listan huérfanos |
| `--commit` | Escribe en la DB y sube audios |
| `--skip-audio` | No lee ni sube MP3 (solo texto) |
| `--skip-routes` | No importa rutas |
| `--force` | Permite actualizar guías `stale` |
| `-h`, `--help` | Ayuda |

## Acciones del plan

| Recurso | Acción | Significado |
|---|---|---|
| lugar / guía / ruta | `create` | No existe en la DB (por slug) |
| | `update` | Existe y algún campo difiere (la columna `cambios` los lista); el `id` no cambia |
| | `unchanged` | Idéntico; no se escribe |
| lugar | `adopt` | El slug no existe, pero el `osm` o el `wikidata` coincide con un lugar `origin = 'osm'` o `'wikipedia'` del usuario: se actualiza ese lugar (slug nuevo, `origin = 'curated'`) conservando su `id` |
| guía | `stale` | `contentVersion` menor que el de la DB; bloquea (ver `--force`) |
| cualquiera | `invalid` | Conflicto: osm o wikidata ya usado por otro lugar curado, guía general duplicada para el lugar (también si una guía existente pasa a un lugar que ya tiene guía general en ese idioma; los puntos internos no chocan), o depende de un recurso inválido |

Audio, por guía y variante (`long`/`short`), solo si la guía declara `audio.<variante>`:

| Acción | Significado |
|---|---|
| `upload` | MP3 nuevo o con sha256 distinto al de `guide_audios`: se sube a Blob (`audio/<slug-guía>/<variante>-<sha8>.mp3`) |
| `reuse` | Mismo sha256 que en la DB: no se sube ni escribe nada |
| `missing` | Declarado pero el archivo no existe: aviso, no bloquea (se importa el texto) |

La validación es **todo o nada**: si el contenido es inválido, o algún recurso queda `invalid`/`stale`,
no se escribe nada (ni con `--commit`).

## Códigos de salida

| Código | Significado |
|---|---|
| 0 | Correcto (dry-run o commit) |
| 1 | Contenido inválido, `stale` o conflicto de plan |
| 2 | Argumentos o configuración (falta `DATABASE_URL`, falta `BLOB_READ_WRITE_TOKEN` con audios por subir, `--only` desconocido) |
| 3 | No existe el usuario con ese email |
| 4 | Error al escribir (DB o Blob) durante `--commit` |

Cada recurso se escribe en una transacción. Ante el primer error de escritura la corrida se detiene,
se imprime qué se escribió y cuál falló (código 4); volver a ejecutar es idempotente.

## Actualizar contenido

- **Lugar:** editar `place.json` y mantener el mismo `slug`. **Nunca renombrar un slug**: crearía otro
  lugar y dejaría huérfanas visitas y rutas.
- **Guía:** editar el texto. Si cambia el guion (`script`), subir `contentVersion` y regenerar el MP3.
  Cambios solo de `body`, `summary` o fuentes pueden mantener la versión (el `contentHash` los detecta).
- **`stale`:** el `contentVersion` del archivo es menor al de la DB (probablemente un archivo antiguo).
  Si es intencional, `--force` lo actualiza.

## Sin token de Blob

Mientras no exista `BLOB_READ_WRITE_TOKEN`, usa `--skip-audio` para importar solo texto. Sin esa flag,
un `--commit` con audios por subir termina con código 2 antes de escribir nada.

## Verificación local con Docker

```bash
C=rumbo-pg-$RANDOM; P=55433
docker run --rm -d --name $C -e POSTGRES_PASSWORD=pg -p $P:5432 postgres:17-alpine
until docker exec $C pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
docker exec -i $C psql -U postgres -v ON_ERROR_STOP=1 < scripts/db/local-neon-auth-stub.sql
docker exec -i $C psql -U postgres -c "alter table neon_auth.\"user\" add column if not exists email text; update neon_auth.\"user\" set email='yo@example.com' where id='00000000-0000-4000-8000-000000000001'"
# Exporta las dos: drizzle.config.ts y el CLI cargan .env.local y DATABASE_URL_UNPOOLED tiene
# prioridad, así que sin ella tocarías la base real.
export DATABASE_URL="postgres://postgres:pg@localhost:$P/postgres"
export DATABASE_URL_UNPOOLED="$DATABASE_URL"
pnpm db:migrate                                       # aplica todas las migraciones
pnpm content-import --email yo@example.com            # dry-run
pnpm content-import --email yo@example.com --commit   # escribe
docker rm -f $C
```

## Qué no hace

- No borra lugares, guías, rutas ni audios (los que están en la DB y no en `content/` solo se listan).
- No importa viajes ni visitas.
- No limpia blobs antiguos que queden sin referencia al regenerar un audio.
