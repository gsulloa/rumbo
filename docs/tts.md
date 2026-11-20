# Audio local con TTS (RB-2)

Los MP3 se generan en tu máquina a partir de `script.long` / `script.short` y los sube el importador
(RB-3). No se commitean (`.gitignore`). Por defecto usamos Kokoro-82M; Piper es el respaldo.

## Kokoro-82M (por defecto)

Licencia Apache-2.0. Voces españolas: `ef_dora` (F, por defecto), `em_alex` y `em_santa` (M). El soporte de
idiomas distintos del inglés es más limitado (conversión de texto a fonemas con espeak-ng), así que
escucha el resultado.

### Requisitos (macOS)

```bash
brew install espeak-ng ffmpeg
```

- `uv` se resuelve con asdf: el repo trae `.tool-versions` (`uv 0.8.22`), así que `uv` funciona sin variables.
- El script declara sus dependencias de Python (PEP 723: `kokoro`, `soundfile`, `numpy`); `uv run` las instala
  en un entorno aislado la primera vez (torch pesa varios cientos de MB).
- La primera síntesis descarga el modelo (~330 MB) a `~/.cache/huggingface`.

### Uso

El flujo normal es `pnpm content-worker audio` (genera, sube y registra; ver `docs/content-worker.md`).
El modo carpeta de abajo queda para pruebas y muestras de voces.

Desde la raíz del repo:

```bash
pnpm tts:kokoro                                   # las 12 guías, long y short
pnpm tts:kokoro --only torres-de-quart --force    # una guía, regenerando
pnpm tts:kokoro --only lonja-de-la-seda           # la guía general y sus 5 puntos internos (#53)
pnpm tts:kokoro --voice em_alex --variant short --only torres-de-quart --out-dir /tmp/rumbo-tts-samples/em_alex
```

| Flag | Por defecto | Efecto |
|---|---|---|
| `--dir` | `content` | Carpeta de contenido |
| `--only <slug>` | todas | Un lugar con sus puntos internos (`lonja-de-la-seda`), su guía general (`lonja-de-la-seda-es`) o un punto (`lonja-de-la-seda-torre-y-capilla-es`) |
| `--variant {long,short,all}` | `all` | Qué guiones generar |
| `--voice` | `ef_dora` | Voz de Kokoro (avisa si no empieza por `ef_`/`em_`) |
| `--speed` | `1.0` | Velocidad, entre 0.5 y 2.0 |
| `--device {cpu,mps}` | `cpu` | Dispositivo de torch |
| `--force` | no | Regenera aunque el hash coincida |
| `--out-dir <ruta>` | — | Escribe en `<ruta>/<lugar>/` (o `<ruta>/<lugar>/<punto>/`) en vez de la carpeta de la guía (muestras de voces) |

El script sintetiza párrafo a párrafo (0,5 s de pausa entre ellos), codifica con ffmpeg
(`loudnorm=I=-16:TP=-1.5:LRA=11`, mono, 24 kHz, MP3 a 64 kbps) y termina con una tabla de duración,
tamaño y tiempo. Los MP3 de un punto interno se escriben en `stops/<punto>/` (solo `audio-long.mp3`: los puntos no llevan guion corto). Tras generarlos hay que declarar `"audio": { "long": "audio-long.mp3" }` en la guía del punto y reimportar. Código de salida: 0 todo bien, 1 si falló alguna guía, 2 error de uso.

### Modo manifiesto (worker)

`pnpm content-worker audio` ejecuta Kokoro con un manifiesto en vez de leer `content/`:

```bash
uv run scripts/tts/kokoro_generate.py --manifest m.json --report r.json [--voice ef_dora] [--device cpu]
```

Entrada (`m.json`; `out` absoluto y terminado en `.mp3`):

```json
{ "items": [ { "id": "plaza-redonda-es/long", "title": "…", "text": "…", "out": "/ruta/larga.mp3" } ] }
```

Reporte (`r.json`), un elemento por ítem; si uno falla, los demás siguen:

```json
{ "voice": "ef_dora", "speed": 1.0, "device": "cpu", "model": "hexgrad/Kokoro-82M", "pipelineVersion": 1,
  "items": [ { "id": "…", "status": "generated", "durationSeconds": 118.0, "bytes": 944733 },
             { "id": "…", "status": "error", "error": "…" } ] }
```

Es incompatible con `--dir`, `--only`, `--out-dir`, `--variant` y `--force`. No escribe sidecars: la
idempotencia la da la DB (`content_version` y sha256). Código de salida: 0 todo bien, 1 si falló un
ítem, 2 manifiesto inválido o error de uso. La voz, `RESPELL`, ffmpeg y `PIPELINE_VERSION` son los mismos
que en el modo carpeta.

### Idempotencia

Cada audio lleva un sidecar `audio-<variante>.tts.json` (ignorado por git) con el hash de entrada:
texto ya preparado, voz, velocidad, modelo, idioma y `PIPELINE_VERSION`. Si el hash coincide, el audio
sale como `saltado`. Sube `PIPELINE_VERSION` en `scripts/tts/kokoro_generate.py` si cambias los parámetros
de ffmpeg o el silencio.

### Pronunciación

El diccionario `RESPELL` del script reescribe palabras solo en el texto que se sintetiza (el JSON no cambia).
Para comprobar un nombre con la misma G2P que usa Kokoro:

```bash
espeak-ng -v es -q -x "Moncey"
```

Entradas actuales y por qué: `Moncey` (se leía con c suave, «monzei») → `Monsé`; `Domènech` (terminaba en «ch»
y con acento mal puesto) → `Doménec`; `Goerlich` (terminaba en «ch») → `Goerlik`; `Colalucci` (se leía
como «colaluzi», no como italiano) → `Colalutchi`; `Xàtiva` (se leía «sátiva») → `Chátiva`; `Xàbia`
(se leía «sábia») → `Chábia`; `Elx` (se leía «elks») → `Elch`; `Ifach` (terminaba en «ch») → `Ifac`; `Jaume`
(se leía con «j» española) → `Yáume`; `Uixó` (se leía «uiksó») → `Uichó`. Los guiones además usan las formas castellanas
(«Lonja», «Guardia»).

### Resultados medidos

Generado el 2026-11-19 en un MacBook con Apple Silicon: voz `ef_dora`, velocidad 1.0, `cpu`.

| lugar | variante | duración | tamaño |
|---|---|---|---|
| basilica-de-los-desamparados | long | 2:46 | 1,33 MB |
| basilica-de-los-desamparados | short | 0:53 | 0,42 MB |
| catedral-de-valencia | long | 2:51 | 1,37 MB |
| catedral-de-valencia | short | 0:53 | 0,43 MB |
| iglesia-de-san-nicolas | long | 2:52 | 1,38 MB |
| iglesia-de-san-nicolas | short | 0:55 | 0,44 MB |
| lonja-de-la-seda | long | 2:52 | 1,38 MB |
| lonja-de-la-seda | short | 0:52 | 0,42 MB |
| mercado-central | long | 2:34 | 1,23 MB |
| mercado-central | short | 0:47 | 0,37 MB |
| palacio-marques-de-dos-aguas | long | 2:45 | 1,32 MB |
| palacio-marques-de-dos-aguas | short | 0:51 | 0,41 MB |
| plaza-de-la-virgen | long | 2:44 | 1,31 MB |
| plaza-de-la-virgen | short | 0:49 | 0,40 MB |
| plaza-del-ayuntamiento | long | 2:48 | 1,35 MB |
| plaza-del-ayuntamiento | short | 0:53 | 0,42 MB |
| plaza-redonda | long | 1:57 | 0,94 MB |
| plaza-redonda | short | 0:46 | 0,36 MB |
| puente-de-la-trinidad | long | 2:52 | 1,37 MB |
| puente-de-la-trinidad | short | 0:55 | 0,44 MB |
| torres-de-quart | long | 2:43 | 1,31 MB |
| torres-de-quart | short | 0:51 | 0,41 MB |
| torres-de-serranos | long | 2:42 | 1,30 MB |
| torres-de-serranos | short | 0:51 | 0,41 MB |
| **total** | | **42:40** | **20,50 MB** |

- Total: 24 audios, 42 min 40 s, 20,50 MB (≈ 0,48 MB/min, como se esperaba).
- Generación completa desde cero: unos 5 min 25 s en `cpu` (cada audio tarda 5-20 s; el `long` de 2:36 tardó
  17 s, unas 9 veces más rápido que el tiempo real). La primera ejecución añade la instalación de dependencias
  y la descarga del modelo.
- `cpu` frente a `mps` (`torres-de-serranos`, long, 2:36 de audio): `cpu` 17,2 s, `mps` 19,3 s con la misma
  duración. `mps` no es más rápido con un modelo tan pequeño, así que `cpu` sigue por defecto; `--device mps`
  funciona si quieres probarlo.
- Ritmo real de Kokoro con `ef_dora`: ≈ 2,9 palabras por segundo (un guion de 480 palabras dura ≈ 2:45). Para
  guiones de 3-4 minutos hacen falta ≈ 520-700 palabras (límite del schema: 700; límite del seed: 550).

### Problemas encontrados

- `espeak-ng` hay que instalarlo con brew; con eso Kokoro no necesitó variables de `PHONEMIZER_*` (el script
  las fija solo si existen los archivos de Homebrew).
- `uv` por asdf falla con «No version is set» si el directorio no fija versión: de ahí `.tool-versions`.
- Avisos de torch (`dropout`, `weight_norm`, redirects en macOS) y de Hugging Face (peticiones sin token): son
  inofensivos.
- Nombres propios: ver «Pronunciación». Los nombres valencianos o catalanes (Quart, Pere, Geperudeta, Seu) salen
  con fonética española aproximada; conviene escucharlos. `Geperudeta` suena con «j» española.
- Los guiones más cortos quedan por debajo de los 2:45 previstos: `plaza-redonda` (1:57) tiene pocos hechos
  verificables y `mercado-central` (2:34) no se estiró para no añadir datos sin confirmar.
- Los MP3 locales rompían los tests (`seed.test.ts` y `load.test.ts` asumían que no había audio). Ahora el
  seed solo mira los archivos versionados por git y `load.test.ts` copia el lugar sin MP3.

### Voces evaluadas

- `ef_dora` (por defecto): voz usada en todos los audios del seed.
- `em_alex`: muestras de `torres-de-quart` y `lonja-de-la-seda` (short) en `/tmp/rumbo-tts-samples/em_alex/`.
- `em_santa`: no evaluada.
- `ef_dora` a velocidad 0.9: muestra de `torres-de-quart` en `/tmp/rumbo-tts-samples/ef_dora-0.9/`
  (0:54 frente a 0:51).

### Referencia de parámetros ffmpeg

Los usa el script; si conviertes un WAV a mano:

```bash
ffmpeg -y -i in.wav -af loudnorm=I=-16:TP=-1.5:LRA=11 -ac 1 -ar 24000 -codec:a libmp3lame -b:a 64k out.mp3
```

## Piper (respaldo)

Ojo con la licencia: la Piper mantenida hoy (`piper-tts`, repo `OHF-Voice/piper1-gpl`) es GPL-3.0; la
antigua `rhasspy/piper` (MIT) está archivada. Usarla localmente para generar audio no impone la licencia
sobre el audio ni sobre la app. Revisa la licencia de cada voz en su ficha antes de publicar.

```bash
pip install piper-tts
python3 -m piper.download_voices es_ES-davefx-medium --data-dir ~/.piper-voices   # o es_MX-claude-high
jq -r '.script.long' content/places/<slug>/guide.es.json > /tmp/long.txt
python3 -m piper --data-dir ~/.piper-voices -m es_ES-davefx-medium -f /tmp/<slug>-long.wav --input-file /tmp/long.txt
```

Luego el mismo `ffmpeg` de arriba.

## Tamaño esperado

64 kbps mono ≈ 0,48 MB/min. Medido en el seed de Valencia: un `long` de 2-3 min pesa ≈ 0,9-1,4 MB y un
`short` de ≈ 50 s pesa ≈ 0,4 MB (24 audios: 20,50 MB).

```bash
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 content/places/<slug>/audio-long.mp3
ls -lh content/places/<slug>/
```

## Nombres que espera RB-3

Exactamente `audio-long.mp3` y `audio-short.mp3` en la carpeta de la guía (la del lugar o `stops/<punto>/`), y la guía declarando
`"audio": { "long": "audio-long.mp3", "short": "audio-short.mp3" }` (`short` opcional). Si regeneras el
audio por un cambio de guion, sube `contentVersion`. Los MP3/WAV están en `.gitignore`.
