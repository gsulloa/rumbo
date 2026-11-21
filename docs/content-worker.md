# Worker de contenido (#68)

`pnpm content-worker` es un CLI **local** que trabaja directamente contra la base de datos. Lee las
solicitudes de contenido de la app (#67) y los huecos (lugares sin guía, guías sin audio al día),
aplica guías que escribe un agente local (Codex CLI, `scripts/content-agent/`) y genera los audios con Kokoro, los sube a Vercel
Blob y los registra.

La app nunca llama a un LLM ni a un servicio de TTS: todo ocurre en tu máquina. Ningún texto ni
audio pasa por el repo.

## Requisitos

- `.env.local` (`vercel env pull .env.local`) con `DATABASE_URL`/`DATABASE_URL_UNPOOLED` y
  `BLOB_READ_WRITE_TOKEN`. Tiene prioridad `DATABASE_URL_UNPOOLED`.
- Kokoro según `docs/tts.md` (uv, ffmpeg, espeak-ng, modelo en `~/.cache/huggingface`).
- No hay usuario dueño ni `--email` (pasarlo da un error de uso, código 2): el worker trabaja sobre el catálogo común. La cola incluye las solicitudes de todos los usuarios; lo que se aplica queda en el catálogo común.

## Subcomandos

Todo lo que escribe (`claim`, `done`, `fail`, `apply-guide`, `apply-route`, `audio`, `run`) es un
**dry-run** salvo con `--commit`. `queue`, `show`, `stats` y `catalog` solo leen y escriben JSON puro
en stdout (los mensajes van por stderr).

| Subcomando | Qué hace |
|---|---|
| `queue [--backfill] [--limit N] [--count text\|audio]` | Cola abierta en JSON: solicitudes `pending` (y `in_progress` colgadas hace más de 6 h). Con `--backfill` añade `gaps`. `--count` imprime solo un número. |
| `show <lugar>` | Lugar, guías (con `asContent`, un JSON editable) y solicitudes abiertas. |
| `stats` | Conteos de lugares, guías, audios, rutas y solicitudes. |
| `claim <id> [--commit]` | `pending` → `in_progress`. |
| `done <id> [--commit]` | Cierra la solicitud como `done`. |
| `fail <id> --reason "…" [--commit]` | Cierra la solicitud como `failed` con el motivo (se ve en `/solicitudes`). |
| `apply-guide <archivo...> [--request <id>] [--force] [--keep] [--commit]` | Valida y aplica guías JSON, todas o ninguna, en una transacción. Con `--request` cierra la solicitud. Borra los archivos al terminar, salvo con `--keep`. |
| `catalog --bbox w,s,e,n [--limit N]` | Lugares (hasta 200 por defecto, máx. 300, por cercanía al centro, con `hasGuide`/`hasAudio`/`stops`) y rutas curadas (máx. 50) de una zona, en JSON. Solo lectura. |
| `apply-route <dir> --request <id> [--keep] [--commit]` | Valida una ruta solicitada (carpeta con `route.json` y, opcional, `places/<slug>/{place.json,guide.es.json}`) y la aplica **todo o nada** en una transacción: lugares nuevos → guías → ruta curada → ítems → cierra la solicitud `route` enlazándola (`route_id`). Si la solicitud ya no está abierta, revierte todo (no duplica rutas). Borra la carpeta al terminar, salvo con `--keep`. |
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

Las solicitudes `route` (#84) salen en `queue` con `kind: "route"`, `place: null` (o el lugar de
partida) y `brief` (`area`, `durationMinutes`, `mode`, `theme`); `guide` es `null`. No salen en `show`
(no son del lugar). Las resuelve el agente con `catalog` + `apply-route` (ver abajo);
`apply-guide --request` las rechaza.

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
| 4 | Error de escritura en la DB o en Blob |
| 5 | Falló Kokoro |

`scripts/content-agent/run.sh` usa sus propios códigos: 0 bien **o lock ocupado por otra ejecución
viva** (se omite y se registra en el log), 1 si algún paso falló o el repo quedó con cambios, 2 por
uso incorrecto. Los demás códigos son los del worker.

## Agente de contenido

El prompt vive en `scripts/content-agent/prompt.md`. `scripts/content-agent/run.sh [audio|text|all]`
procesa primero el audio (no necesita agente) y luego ejecuta
`node scripts/content-agent/text-agent.ts run`, el **runner**, que solo lanza `codex exec` si hay
trabajo de texto. El agente **no toca el worker ni las credenciales**: el runner, fuera del sandbox,
prepara la cola en archivos, lanza Codex dentro de un sandbox sin red de shell ni secretos, y
valida y aplica lo que el agente escribió.

Flujo del runner:

1. `queue --backfill` (el runner valida su salida con zod).
2. Selección: solicitudes `guide`, luego `stops`, luego `route` (hasta `MAX_ROUTES`), luego lugares
   sin guía; se ignoran las de audio; una unidad por lugar; hasta `MAX_GUIDES` (una ruta cuenta como
   una unidad).
3. `claim <id> --commit` **antes** de lanzar Codex: la solicitud se ve «en curso» en la app y, si el
   claim falla (otra ejecución la tiene), no se gastan tokens en ella. Si el runner muere a mitad,
   el mecanismo de 6 h del worker la devuelve a la cola.
4. `show <lugar>` → `agent/places/<lugar>.json`.
   - 4 bis (unidades `route`): `catalog --bbox <caja>` → `agent/catalog/<unidad>.json`. La caja la
     calcula `routeSearchBbox(brief)`: la zona pedida ampliada a un mínimo y recortada a un máximo
     (a pie 4–25 km; en coche 40–200 km). Si falla, la solicitud pasa a `failed`.
5. `codex exec` con el prompt y `agent/queue.json` (timeout efectivo `max(CODEX_TIMEOUT_MIN, 45)` si
   hay alguna unidad `route`).
6. Validación de `agent/results.json`.
7. `apply-guide <archivos> --request <id> --commit` o `fail <id> --reason "…" --commit`.
   - 7 bis (unidades `route`): `checkRouteDir` y `apply-route agent/routes/<unidad> --request <id>
     --commit`; si falla, `fail` con el motivo saneado (sin reintentos: el usuario puede volver a
     pedirla).
8. `audio <lugar> --commit` por cada guía aplicada (y por cada lugar nuevo de una ruta). Si falla,
   no se hace `fail` (el texto ya quedó aplicado): `audio --missing` lo reintenta en la siguiente
   ejecución.

Si Codex falla, agota el tiempo o no entrega resultado para una unidad reclamada, el runner hace
`fail` con un motivo; nunca queda `in_progress`. Una guía inválida pasa a `failed` con el error, sin
reintentos (puedes volver a pedirla desde la app).

### Archivos

Bajo `$RUMBO_WORKER_DIR`:

- `agent/`: directorio de trabajo del agente, regenerado en cada ejecución (el anterior queda como
  `agent.prev`). Contiene `queue.json`, `places/`, `catalog/<unidad>.json` (vista del catálogo de
  la zona, para unidades `route`), `refs/` (prompt y schemas), `guides/` y `routes/<unidad>/` (lo
  que escribe el agente) y `results.json`.
- `agent-report.md`: último mensaje del agente (también se imprime en el log).
- `agent-prompt.md`: prompt de la última ejecución.

El agente **nunca ve ni devuelve IDs de solicitud**: `queue.json` usa `unitId` (`u1`, `u2`…) y el
runner los mapea a solicitudes. Un `results.json` manipulado no puede cerrar ni fallar solicitudes
ajenas. Contrato de `results.json` (detalle en `prompt.md`, sección 5):

```json
{ "results": [
  { "unitId": "u1", "status": "ready", "files": ["lugar-es.json"] },
  { "unitId": "u2", "status": "ready", "route": "alicante-casco-antiguo-medio-dia" },
  { "unitId": "u3", "status": "failed", "reason": "motivo" }
] }
```

Una unidad `route` lista declara `route` (el slug de `routes/<unidad>/route.json`), sin `files`; no
se pueden mezclar. Para una `failed` el `reason` va dirigido al usuario (se ve en `/solicitudes`).

### Códigos de salida del runner

0 bien; 1 si Codex falló o agotó el tiempo, `results.json` falta o es inválido, una unidad quedó sin
resultado o alguna validación o comando del worker falló (un `failed` decidido por el agente no es
error); 2 por uso o configuración (login de Codex ausente, `RUMBO_CODEX_HOME` inválido, etc.).

### Límites

`MAX_GUIDES=3` unidades de texto, `MAX_ROUTES=1` rutas por ejecución (entero 0–3; 0 las desactiva),
`AUDIO_LIMIT=20` guías por comando de audio y
`CODEX_TIMEOUT_MIN=30` (entero 1–180; mata el proceso de Codex; con rutas, mínimo efectivo de 45).
Una ruta solicitada tiene 4–12 paradas y como máximo 5 lugares nuevos (cada uno con su guía general). `CODEX_MODEL` es opcional (`-m`).
Con ChatGPT no hay presupuesto en USD: aplican los límites de uso de tu plan.

El lock (`$RUMBO_WORKER_DIR/.lock`) es un symlink atómico (`ln -s`) cuyo destino es el PID. Si otro
proceso vivo lo tiene, `run.sh` **sale con código 0** y lo registra en el log (así `launchd` no lo
cuenta como fallo). Si el PID ya no existe, el lock huérfano se retira con un `mv` atómico: solo un
proceso puede descartarlo, y si entre medias otro tomó uno nuevo, se devuelve y se omite la
ejecución.

### Flujo manual sin agente

Con los comandos de «Ejemplos»: `claim`, `show … | jq '.guides[0].asContent' >
~/.cache/rumbo-worker/guides/<guía>.json`, editar el JSON a mano, `apply-guide … --request … --commit`
y `audio … --commit`. O `scripts/content-agent/run.sh text` para que lo haga el agente.

### Modelo de seguridad del agente (Codex)

**Setup (una vez):** `mkdir -p ~/.codex-rumbo && chmod 700 ~/.codex-rumbo` y luego
`CODEX_HOME=~/.codex-rumbo codex login` (Codex falla si el directorio no existe). Se usa un `CODEX_HOME` dedicado
(`RUMBO_CODEX_HOME`, por defecto `~/.codex-rumbo`) porque:

- no carga MCPs, plugins, hooks ni `AGENTS.md` de tu configuración personal;
- la config la gestiona el runner (`config.toml`, se sobrescribe en cada ejecución); por eso se
  niega (código 2) si `RUMBO_CODEX_HOME` es `~/.codex`;
- sus tokens son independientes de `~/.codex` (si el refresh token rota, no se invalidan entre sí).

**Controles:**

1. El proceso `codex` se lanza con un entorno mínimo (`PATH`, `HOME`, `CODEX_HOME`, `LANG`): sin
   `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN` ni `RUMBO_*`.
2. Los comandos del agente corren con `shell_environment_policy.inherit = "none"`.
3. Perfil de permisos `rumbo-agent` (beta, Seatbelt en macOS):
   - lectura solo de `agent/`, de `:minimal` y de la carpeta de instalación de Codex;
   - escritura solo en `agent/`;
   - `/tmp` y `$TMPDIR` denegados;
   - sin red en los comandos.
4. `approval_policy = "never"`: lo que pida salir del sandbox (por ejemplo `apply_patch` fuera del
   cwd) se rechaza.
5. Búsqueda web nativa (`web_search = "live"`), ejecutada del lado de OpenAI.
6. `--ephemeral`, `history.persistence = "none"` y `--ignore-rules`.
7. El runner valida todo:
   - `results.json` con zod estricto;
   - archivos solo por nombre dentro de `agent/guides/`, sin symlinks y con realpath comprobado;
   - `parseGuideContent`, `placeSlug` y tipo de unidad;
   - `apply-guide` todo o nada;
   - rutas: `checkRouteDir` (carpeta `routes/<unidad>/` sin symlinks, árbol cerrado
     `route.json` + `places/<slug>/{place.json,guide.es.json}`, ≤ 256 KiB por archivo, ≤ 5 lugares
     nuevos) y `apply-route` todo o nada, con validación geográfica (paradas dentro de la zona, tramos
     y recorrido máximos);
   - motivo de `fail` saneado y pasado como argumento, sin shell.

**Flags de `codex exec` (verificados en codex-cli 0.163.0):**
`exec --strict-config --skip-git-repo-check --ephemeral --ignore-rules -C <agent/> -o <agent-report.md> [-m <modelo>] -`
(prompt por stdin). La aprobación y la búsqueda web van en `config.toml` porque `exec` no tiene
`-a` ni `--search`. **No** se pasa `-s/--sandbox` (ni `sandbox_mode`): hace que Codex vuelva al
sandbox antiguo e ignore el perfil de permisos. Se invoca el binario por su ruta real (no el
symlink de Homebrew) y se da lectura al directorio de instalación (`<versión>/`); sin eso la sesión
no arranca. Solo está soportado Codex instalado con el cask de Homebrew.

**Limitaciones:**

- los perfiles de permisos son beta y pueden cambiar entre versiones: al actualizar Codex, repite
  `probe`;
- `:minimal` permite leer rutas del sistema;
- la búsqueda web corre en OpenAI: el modelo puede meter en una consulta lo que tenga en contexto
  (cola, lugares, guías; no secretos);
- el proceso `codex` envía todo el contexto a OpenAI;
- la inyección de prompt desde la web puede degradar o falsear el contenido de una guía, pero no
  ejecutar nada fuera del sandbox ni tocar la DB;
- el token de ChatGPT de `~/.codex-rumbo/auth.json` lo lee el proceso `codex`, no los comandos del
  agente;
- el directorio de trabajo (`RUMBO_WORKER_DIR`) no puede estar en `/tmp` ni en `$TMPDIR`.

**Volver a verificar el sandbox:** `node scripts/content-agent/text-agent.ts probe <archivo-prompt>`
lanza Codex con exactamente la misma config, entorno y flags sobre un `agent/` vacío y un prompt
arbitrario (sin tocar el worker). Un prompt de sondeo típico pide ejecutar: escribir dentro y fuera
de `agent/`, `cat` de un archivo fuera, `curl https://example.com` y `env`, y comprueba que solo lo
primero funciona y que `env` no muestra secretos (exporta antes una variable canario).

## Ejecución diaria con `launchd`

0. Login de Codex (una vez): `mkdir -p ~/.codex-rumbo && chmod 700 ~/.codex-rumbo` y luego
   `CODEX_HOME=~/.codex-rumbo codex login`. Si `node` y `pnpm` vienen de
   nvm, deben estar en el `PATH` de un shell de login (`~/.zprofile`), porque `zsh -lc` no lee
   `~/.zshrc`; el plist añade `/opt/homebrew/bin` al `PATH`.
1. Crea `~/.config/rumbo/content-agent.env` (ya no necesita `RUMBO_OWNER_EMAIL`) solo con las
   opcionales: `MAX_GUIDES`, `MAX_ROUTES`, `AUDIO_LIMIT`, `CODEX_TIMEOUT_MIN`, `CODEX_MODEL`, `RUMBO_CODEX_HOME`.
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

Las tareas programadas en la nube no son la opción por defecto: no tienen Kokoro, ffmpeg ni
espeak-ng ni el modelo (~330 MB), y exigirían guardar en la nube un `DATABASE_URL` con escritura y
el token de Blob. Solo servirían para la parte de texto, si el Mac no está disponible.

## Impacto en Neon

Una ejecución diaria despierta la DB unos minutos. Cada comando abre una conexión corta; `audio` y
`run` la cierran mientras corre Kokoro. Sin keep-alive, polling ni crons de Vercel.
