# Worker de contenido (#68)

`pnpm content-worker` es un CLI **local** que trabaja directamente contra la base de datos. Lee las
solicitudes de contenido de la app (#67) y los huecos (lugares sin guía, guías sin audio al día),
aplica guías que escribe un agente Claude Code y genera los audios con Kokoro, los sube a Vercel
Blob y los registra.

La app nunca llama a un LLM ni a un servicio de TTS: todo ocurre en tu máquina. Ningún texto ni
audio pasa por el repo.

## Requisitos

- `.env.local` (`vercel env pull .env.local`) con `DATABASE_URL`/`DATABASE_URL_UNPOOLED` y
  `BLOB_READ_WRITE_TOKEN`. Tiene prioridad `DATABASE_URL_UNPOOLED`.
- Kokoro según `docs/tts.md` (uv, ffmpeg, espeak-ng, modelo en `~/.cache/huggingface`).
- `RUMBO_OWNER_EMAIL` (o `--email`): el email del usuario dueño de los datos.

## Subcomandos

Todo lo que escribe (`claim`, `done`, `fail`, `apply-guide`, `audio`, `run`) es un **dry-run** salvo
con `--commit`. `queue`, `show` y `stats` solo leen y escriben JSON puro en stdout (los mensajes
van por stderr).

| Subcomando | Qué hace |
|---|---|
| `queue [--backfill] [--limit N] [--count text\|audio]` | Cola abierta en JSON: solicitudes `pending` (y `in_progress` colgadas hace más de 6 h). Con `--backfill` añade `gaps`. `--count` imprime solo un número. |
| `show <lugar>` | Lugar, guías (con `asContent`, un JSON editable) y solicitudes abiertas. |
| `stats` | Conteos de lugares, guías, audios, rutas y solicitudes. |
| `claim <id> [--commit]` | `pending` → `in_progress`. |
| `done <id> [--commit]` | Cierra la solicitud como `done`. |
| `fail <id> --reason "…" [--commit]` | Cierra la solicitud como `failed` con el motivo (se ve en `/solicitudes`). |
| `apply-guide <archivo...> [--request <id>] [--force] [--keep] [--commit]` | Valida y aplica guías JSON, todas o ninguna, en una transacción. Con `--request` cierra la solicitud. Borra los archivos al terminar, salvo con `--keep`. |
| `audio <guía\|lugar>` / `--missing` / `--request <id>` | Genera con Kokoro, sube a Blob y registra. Sin `--commit` muestra el plan y la duración estimada. `--preview-dir <ruta>` genera los MP3 sin tocar la DB ni Blob. |
| `run [--limit N]` | Procesa las solicitudes de audio abiertas (las reclama, genera, sube y cierra). |

Ejemplos:

```bash
pnpm -s content-worker stats | jq .
pnpm -s content-worker queue --backfill | jq '.requests[] | {id, kind, place: .place.slug}'
pnpm content-worker claim <id> --commit
pnpm -s content-worker show plaza-redonda | jq '.guides[0].asContent' > ~/.cache/rumbo-worker/guides/plaza-redonda-es.json
pnpm content-worker apply-guide ~/.cache/rumbo-worker/guides/plaza-redonda-es.json --request <id> --commit
pnpm content-worker audio plaza-redonda --commit
pnpm content-worker audio plaza-redonda-es --preview-dir /tmp/rumbo-preview   # solo escucha, sin DB
pnpm content-worker run --commit
```

Si `show` entrega un `asContent` sin cambios, `apply-guide` lo marca `unchanged` aunque `metadata`
sea distinta: solo cambia el hash, no el contenido.

## Formato de `queue`

```json
{
  "generatedAt": "…",
  "requests": [
    {
      "id": "…", "kind": "guide", "status": "pending", "note": "…",
      "createdAt": "…", "claimedAt": null, "guideId": null,
      "place": { "slug": "…", "name": "…", "city": "…", "country": "…", "lat": 0, "lng": 0,
                 "origin": "curated", "categories": ["…"], "wikidataId": "…", "osm": null },
      "guide": null
    }
  ],
  "gaps": {
    "placesWithoutGuide": [ { "slug": "…", "name": "…" } ],
    "guidesNeedingAudio": [ { "slug": "…", "placeSlug": "…", "title": "…", "stopPosition": null,
                              "contentVersion": 1, "missing": ["long", "short"] } ]
  }
}
```

`placesWithoutGuide` solo incluye lugares `curated` y `wikipedia`: los `osm` (cafés, tiendas…) solo
entran con una solicitud explícita.

## Directorio de trabajo

`RUMBO_WORKER_DIR` (por defecto `~/.cache/rumbo-worker`). El worker **se niega** a usar un
directorio dentro del repo y a leer guías desde archivos del repo (código 2).

- `guides/`: los JSON que escribe el agente. `apply-guide --commit` los borra al terminar bien.
- `tts/<runId>/`: MP3 temporales; se borran siempre al terminar (salvo con `--preview-dir`).

## Audio al día y `contentVersion`

Una guía tiene el audio al día cuando existe `guide_audios` de esa variante con
`content_version >= guides.content_version`. La variante `long` siempre se exige; la `short` solo
si la guía es general y tiene `script.short`. Es el mismo criterio que usa la ficha (#67).

Cambiar `script.long` o `script.short` exige subir `contentVersion`; `apply-guide` rechaza el
cambio si no. Así el audio viejo queda desactualizado de forma detectable. Al registrar un audio
la transacción bloquea la guía y comprueba `content_hash`: si el guion cambió mientras corría
Kokoro, no se registra un audio de un guion viejo.

### `--force` y blobs huérfanos

Kokoro no es determinista byte a byte: regenerar un audio con `audio --force` produce un MP3
distinto (otro `sha256`) y por tanto un **blob nuevo** en Vercel Blob; el blob anterior queda
huérfano (no se borra). `reused` solo aparece cuando el MP3 regenerado tiene exactamente el mismo
`sha256` que el registrado. El encode usa `-fflags +bitexact` y `-map_metadata -1` para evitar
diferencias triviales (versión de ffmpeg, metadatos), pero la síntesis puede variar igualmente.

## Códigos de salida

| Código | Significado |
|---|---|
| 0 | Bien |
| 1 | Contenido inválido, `stale` o solicitud incompatible |
| 2 | Uso o configuración (incluye falta de `BLOB_READ_WRITE_TOKEN` con `--commit`) |
| 3 | No existe el usuario |
| 4 | Error de escritura en la DB o en Blob |
| 5 | Falló Kokoro |

`scripts/content-agent/run.sh` usa sus propios códigos: 0 bien **o lock ocupado por otra ejecución
viva** (se omite y se registra en el log), 1 si algún paso falló o el repo quedó con cambios, 2 por
uso incorrecto. Los demás códigos son los del worker.

## Agente de contenido

El prompt vive en `.claude/prompts/content-agent.md`. Para lanzarlo a mano:

- `claude` interactivo en la raíz del repo y «Sigue .claude/prompts/content-agent.md»; o
- `scripts/content-agent/run.sh text`.

`scripts/content-agent/run.sh [audio|text|all]` procesa primero el audio (no necesita agente) y
solo llama a `claude -p` si hay trabajo de texto. Límites por ejecución: `MAX_GUIDES=3` unidades
de texto, `AUDIO_LIMIT=20` guías por comando de audio y `--max-budget-usd ${MAX_BUDGET_USD:-5}`.
El lock (`$RUMBO_WORKER_DIR/.lock`) es un symlink atómico (`ln -s`) cuyo destino es el PID. Si otro
proceso vivo lo tiene, `run.sh` **sale con código 0** y lo registra en el log (así `launchd` no lo
cuenta como fallo). Si el PID ya no existe, el lock huérfano se retira con un `mv` atómico: solo un
proceso puede descartarlo, y si entre medias otro tomó uno nuevo, se devuelve y se omite la
ejecución.

### Permisos del agente (allowlist estricta)

`claude -p` corre con `--permission-mode dontAsk` (todo lo no permitido se deniega sin preguntar),
`--setting-sources ""` (ignora los settings de usuario y del repo, que permiten `Bash(pnpm:*)`,
`curl`, etc.) y `--tools` con solo `Bash,Read,Write,Edit,Glob,Grep,WebSearch,WebFetch` (sin subagentes ni MCP; las reglas
`Edit(...)` cubren también `Write`). Reglas (`--allowedTools`):

- `Read`/`Edit`/`Glob`/`Grep` solo en `//$RUMBO_WORKER_DIR/**` (la doble barra es ruta absoluta),
  más `Read` de `.claude/prompts/**` del repo.
- `Bash(pnpm content-worker *)` y `Bash(pnpm -s content-worker *)`; nada más.
- `WebSearch` y `WebFetch` (necesarios para investigar), sin ninguna ruta secreta accesible.

`--disallowedTools` añade lecturas de `.env*`, `~/.ssh`, `~/.config`, `~/.netrc`, `~/.npmrc`,
`~/.claude*`, `~/.aws` y `.vercel/` del repo, y escritura de `.env*`.

**Control real sobre Bash: el hook `scripts/content-agent/bash-guard.mjs`.** Los patrones
`Bash(...)` no bastan: Claude Code divide los comandos compuestos (`;`, `&&`, `|`, saltos de línea)
y evalúa cada subcomando, y auto-permite comandos de solo lectura (`ls`, `cat`) en el cwd. Por eso
`run.sh` genera un settings temporal con un hook `PreToolUse` (matcher `Bash`), pasado con
`--settings` (que se aplica aunque `--setting-sources ""` ignore los demás settings). El hook lee
`tool_input.command` y lo rechaza (exit 2) salvo que cumpla exactamente
`^pnpm( -s)? content-worker( ARG)*$`, donde `ARG` es una palabra de `[A-Za-z0-9_./:@=,+-]` o un
texto entre comillas dobles (p. ej. `--reason "motivo"`) sin `$`, `` ` ``, `\`, `!`, `"` ni saltos
de línea, y sin segmentos `..`. Lo demás (`ls`, `cat`, `;`, `&&`, `|`, `$(...)`) queda denegado.

Limitaciones conocidas: es una defensa en capas, no un sandbox. `WebFetch` sigue pudiendo enviar a
internet lo que el agente tenga en contexto (guías, resultados de `queue`/`show`), y los
argumentos de `pnpm content-worker` los interpreta el worker: `apply-guide` solo exige que el
archivo esté fuera del repo, no dentro de `RUMBO_WORKER_DIR`. La inyección desde la web se mitiga
además con el prompt (contenido web = dato). Con el hook, el agente tampoco puede usar `ls`/`cat`
(ni siquiera de solo lectura): para inspeccionar archivos usa `Read`/`Glob`/`Grep` dentro del
directorio de trabajo. Al cambiar estas reglas, pruébalas con el `claude` real (flag
`--max-budget-usd` bajo) y un `pnpm` falso en el `PATH`.

## Ejecución diaria con `launchd`

1. Crea `~/.config/rumbo/content-agent.env` con `RUMBO_OWNER_EMAIL=…` y, opcionalmente,
   `MAX_GUIDES`, `AUDIO_LIMIT`, `MAX_BUDGET_USD`, `CLAUDE_MODEL`.
2. Instala el plist (reemplaza `__REPO__` y `__HOME__`):

   ```bash
   sed -e "s#__REPO__#$PWD#g" -e "s#__HOME__#$HOME#g" \
     scripts/content-agent/com.rumbo.content-agent.plist.example \
     > ~/Library/LaunchAgents/com.rumbo.content-agent.plist
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.rumbo.content-agent.plist
   ```

3. Probar ya: `launchctl kickstart -k gui/$(id -u)/com.rumbo.content-agent`.
4. Log: `tail -f ~/Library/Logs/rumbo-content-agent.log`.
5. Desinstalar: `launchctl bootout gui/$(id -u)/com.rumbo.content-agent`.

Corre una vez al día (09:30; si el Mac estaba dormido, `launchd` lo ejecuta al despertar).
Recomendación: un checkout dedicado en `main`, no un worktree de desarrollo.

## Alternativa en la nube

Las rutinas programadas de Claude Code no son la opción por defecto: no tienen Kokoro, ffmpeg ni
espeak-ng ni el modelo (~330 MB), y exigirían guardar en la nube un `DATABASE_URL` con escritura y
el token de Blob. Solo servirían para la parte de texto, si el Mac no está disponible.

## Impacto en Neon

Una ejecución diaria despierta la DB unos minutos. Cada comando abre una conexión corta; `audio` y
`run` la cierran mientras corre Kokoro. Sin keep-alive, polling ni crons de Vercel.
