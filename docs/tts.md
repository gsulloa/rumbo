# Audio local con TTS (RB-2)

Los MP3 se generan en tu máquina a partir de `script.long` / `script.short` y los sube el importador
(RB-3). No se commitean (`.gitignore`). Por defecto usamos Kokoro-82M; Piper es el respaldo.

## Kokoro-82M (por defecto)

Licencia Apache-2.0. Voces españolas: `ef_dora` (F), `em_alex`, `em_santa` (M). El soporte de idiomas
distintos del inglés es más limitado (conversión de texto a fonemas), así que escucha el resultado.

Requisitos en macOS:

```bash
brew install espeak-ng ffmpeg jq
python3.12 -m venv ~/.venvs/kokoro && source ~/.venvs/kokoro/bin/activate
pip install "kokoro>=0.9.2" soundfile numpy
export PYTORCH_ENABLE_MPS_FALLBACK=1   # solo Apple Silicon
```

Script (guárdalo fuera del repo, p. ej. `~/bin/kokoro_tts.py`). Lee el texto de stdin y escribe un WAV:

```python
import sys
import numpy as np
import soundfile as sf
from kokoro import KPipeline

out = sys.argv[1]
text = sys.stdin.read()
pipeline = KPipeline(lang_code="e")
silence = np.zeros(int(24000 * 0.4), dtype=np.float32)  # ~0,4 s entre párrafos
chunks = []
for _, _, audio in pipeline(text, voice="ef_dora", speed=1.0, split_pattern=r"\n\s*\n"):
    chunks.extend([np.asarray(audio, dtype=np.float32), silence])
sf.write(out, np.concatenate(chunks), 24000)
```

Desde la guía (largo):

```bash
jq -r '.script.long' content/places/<slug>/guide.es.json | python kokoro_tts.py /tmp/<slug>-long.wav
ffmpeg -y -i /tmp/<slug>-long.wav -af loudnorm=I=-16:TP=-1.5:LRA=11 -ac 1 -ar 24000 -codec:a libmp3lame -b:a 64k content/places/<slug>/audio-long.mp3
```

Corto: igual con `.script.short` y salida `audio-short.mp3`.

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

64 kbps mono ≈ 0,48 MB/min: un guion largo de 2–4 min pesa ≈ 1–2 MB; uno corto ≈ 0,4–0,7 MB.

```bash
ffprobe -v error -show_entries format=duration,bit_rate -of default=nw=1 content/places/<slug>/audio-long.mp3
ls -lh content/places/<slug>/
```

## Nombres que espera RB-3

Exactamente `audio-long.mp3` y `audio-short.mp3` en la carpeta del lugar, y la guía declarando
`"audio": { "long": "audio-long.mp3", "short": "audio-short.mp3" }` (`short` opcional). Si regeneras el
audio por un cambio de guion, sube `contentVersion`. Los MP3/WAV están en `.gitignore`.
