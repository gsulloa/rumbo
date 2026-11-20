# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["kokoro>=0.9.4", "soundfile>=0.12", "numpy"]
# ///
"""Genera los audios de las audioguías con Kokoro-82M (local, offline).

Lee content/places/<slug>/guide.es.json y los puntos internos
content/places/<slug>/stops/<punto>/guide.es.json (#53) y escribe audio-long.mp3 y audio-short.mp3
(mono, 24 kHz, 64 kbps) junto a cada guía (los puntos solo tienen guion largo), que luego sube
`pnpm content-import`. Los MP3 no se commitean.

Uso (desde la raíz del repo):
    pnpm tts:kokoro
    pnpm tts:kokoro --only torres-de-quart --force
    pnpm tts:kokoro --only lonja-de-la-seda      # la guía general y sus 5 puntos internos
    pnpm tts:kokoro --voice em_alex --variant short --out-dir /tmp/rumbo-tts-samples/em_alex
"""

import os

# Debe fijarse antes de importar torch (operadores de torch sin soporte en MPS).
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
for _var, _path in (
    ("PHONEMIZER_ESPEAK_LIBRARY", "/opt/homebrew/lib/libespeak-ng.dylib"),
    ("PHONEMIZER_ESPEAK_PATH", "/opt/homebrew/bin/espeak-ng"),
):
    if os.path.exists(_path):
        os.environ.setdefault(_var, _path)

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

MODEL_REPO = "hexgrad/Kokoro-82M"
LANG_CODE = "e"
SAMPLE_RATE = 24000
# Súbelo si cambian los parámetros de ffmpeg o el silencio (invalida los sidecars).
PIPELINE_VERSION = 1
PARAGRAPH_PAUSE_S = 0.5
LEAD_SILENCE_S = 0.2

# Sustituciones de pronunciación (palabra completa, distingue mayúsculas) que se aplican
# solo al texto que se sintetiza; el JSON del guion no cambia.
RESPELL: dict[str, str] = {
    # espeak-ng lee estos apellidos con fonética española errónea (comprobado con
    # `espeak-ng -v es -q -x`): c suave, "ch" final o "ci" italiano.
    "Moncey": "Monsé",
    "Domènech": "Doménec",
    "Goerlich": "Goerlik",
    "Colalucci": "Colalutchi",
    # Topónimos y nombres valencianos de los guiones de la Comunitat Valenciana: espeak-ng
    # los lee con fonética española errónea (x como «s» o «j», «ch» final como «tx»).
    "Xàtiva": "Chátiva",
    "Xàbia": "Chábia",
    "Elx": "Elch",
    "Ifach": "Ifac",
    "Jaume": "Yáume",
    "Uixó": "Uichó",
}

FFMPEG_ARGS = [
    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
    "-ac", "1",
    "-ar", "24000",
    "-codec:a", "libmp3lame",
    "-b:a", "64k",
    "-id3v2_version", "3",
]

VARIANTS = ("long", "short")


def find_guides(content_dir: Path, only: str | None) -> list[tuple[str, Path]]:
    """Devuelve (etiqueta, ruta_guide) ordenados: la guía general de cada lugar y sus puntos internos.

    La etiqueta es el lugar o "<lugar>/<punto>". `only` acepta un lugar (su guía general y todos sus
    puntos), la guía general (-es) o el slug de un punto interno (<lugar>-<punto>-es).
    """
    places = content_dir / "places"
    found: list[tuple[str, Path]] = []
    for g in places.glob("*/guide.es.json"):
        found.append((g.parent.name, g))
    for g in places.glob("*/stops/*/guide.es.json"):
        found.append((f"{g.parent.parent.parent.name}/{g.parent.name}", g))
    found.sort()
    if not only:
        return found
    base = only[:-3] if only.endswith("-es") else only
    selected: list[tuple[str, Path]] = []
    for label, path in found:
        place = label.split("/")[0]
        slug = json.loads(path.read_text("utf-8")).get("slug")
        if place == only or slug == only or label.replace("/", "-") == base or (
            "/" not in label and place == base
        ):
            selected.append((label, path))
    if not selected:
        raise FileNotFoundError(f"no existe la guía o el lugar {only}")
    return selected


def prepare_text(text: str) -> str:
    text = text.replace("\r\n", "\n")
    for ch in "«»“”‘’":
        text = text.replace(ch, "")
    text = text.replace("—", ", ").replace("–", ", ")
    for key, value in RESPELL.items():
        text = re.sub(r"\b" + re.escape(key) + r"\b", value, text)
    # Colapsa espacios sin tocar los saltos de línea.
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    return text.strip()


def paragraphs(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]


def input_hash(text: str, voice: str, speed: float) -> str:
    payload = {
        "text": text,
        "voice": voice,
        "speed": speed,
        "model": MODEL_REPO,
        "lang": LANG_CODE,
        "pipeline": PIPELINE_VERSION,
    }
    blob = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def is_up_to_date(mp3: Path, sidecar: Path, h: str) -> bool:
    if not (mp3.is_file() and sidecar.is_file()):
        return False
    try:
        return json.loads(sidecar.read_text("utf-8")).get("inputHash") == h
    except (OSError, ValueError):
        return False


def synthesize(pipeline, text: str, voice: str, speed: float):
    import numpy as np

    chunks = [np.zeros(int(SAMPLE_RATE * LEAD_SILENCE_S), np.float32)]
    pause = np.zeros(int(SAMPLE_RATE * PARAGRAPH_PAUSE_S), np.float32)
    parts = paragraphs(text)
    for i, paragraph in enumerate(parts):
        for _, _, audio in pipeline(paragraph, voice=voice, speed=speed):
            if audio is None:
                print("aviso: un fragmento no produjo audio", file=sys.stderr)
                continue
            if hasattr(audio, "cpu"):
                chunks.append(audio.detach().cpu().numpy().astype(np.float32))
            else:
                chunks.append(np.asarray(audio, dtype=np.float32))
        if i < len(parts) - 1:
            chunks.append(pause)
    if len(chunks) <= 1:
        raise RuntimeError("la síntesis no produjo audio")
    return np.concatenate(chunks)


def encode_mp3(wav: Path, mp3_tmp: Path, title: str) -> None:
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(wav),
            *FFMPEG_ARGS,
            "-metadata", f"title={title}",
            "-metadata", "artist=Rumbo",
            str(mp3_tmp),
        ],
        check=True,
    )


def probe_duration(mp3: Path) -> float:
    out = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=nw=1:nk=1", str(mp3),
        ],
        check=True, capture_output=True, text=True,
    ).stdout.strip()
    return float(out)


def fmt_duration(seconds: float) -> str:
    total = int(round(seconds))
    return f"{total // 60}:{total % 60:02d}"


def fmt_mb(n_bytes: float) -> str:
    return f"{n_bytes / 1_000_000:.2f}".replace(".", ",")


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Genera audios de audioguías con Kokoro-82M.")
    ap.add_argument("--dir", default="content", help="Carpeta de contenido (por defecto: content)")
    ap.add_argument("--only", help="Un lugar (torres-de-quart; con sus puntos internos), su guía (torres-de-quart-es) o un punto (lonja-de-la-seda-torre-y-capilla-es)")
    ap.add_argument("--variant", choices=["long", "short", "all"], default="all",
                    help="Qué guiones generar (por defecto: all)")
    ap.add_argument("--voice", default="ef_dora", help="Voz de Kokoro (por defecto: ef_dora)")
    ap.add_argument("--speed", type=float, default=1.0, help="Velocidad entre 0.5 y 2.0 (por defecto: 1.0)")
    ap.add_argument("--device", choices=["cpu", "mps"], default="cpu",
                    help="Dispositivo de torch (por defecto: cpu)")
    ap.add_argument("--force", action="store_true", help="Regenera aunque el hash coincida")
    ap.add_argument("--out-dir", help="Escribe en <out-dir>/<lugar>/ en vez de la carpeta del lugar")
    args = ap.parse_args()
    if not 0.5 <= args.speed <= 2.0:
        ap.error("--speed debe estar entre 0.5 y 2.0")
    return args


def main() -> int:
    args = parse_args()

    if not Path("scripts/tts/kokoro_generate.py").is_file():
        print("error: ejecuta este script desde la raíz del repo (pnpm tts:kokoro)", file=sys.stderr)
        return 2
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        print("error: faltan ffmpeg/ffprobe (brew install ffmpeg)", file=sys.stderr)
        return 2
    content_dir = Path(args.dir)
    if not content_dir.is_dir():
        print(f"error: no existe la carpeta {content_dir}", file=sys.stderr)
        return 2
    if not args.voice.startswith(("ef_", "em_")):
        print(f"aviso: la voz {args.voice} no parece española (ef_/em_)", file=sys.stderr)

    try:
        guides = find_guides(content_dir, args.only)
    except FileNotFoundError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2

    variants = VARIANTS if args.variant == "all" else (args.variant,)
    out_root = Path(args.out_dir) if args.out_dir else None
    pipeline = None
    rows: list[tuple[str, str, str, float | None, int | None, float | None]] = []
    failed = False

    for place_slug, guide_path in guides:
        guide = json.loads(guide_path.read_text("utf-8"))
        script = guide.get("script", {})
        declared = guide.get("audio") or {}
        target_dir = (out_root / place_slug) if out_root else guide_path.parent
        for variant in variants:
            if variant not in script:
                rows.append((place_slug, variant, "sin guion", None, None, None))
                continue
            if variant not in declared:
                print(f"aviso: {place_slug} no declara audio.{variant}; content-import lo ignorará",
                      file=sys.stderr)
            mp3 = target_dir / f"audio-{variant}.mp3"
            sidecar = mp3.with_suffix(".tts.json")
            text = prepare_text(script[variant])
            h = input_hash(text, args.voice, args.speed)
            if not args.force and is_up_to_date(mp3, sidecar, h):
                rows.append((place_slug, variant, "saltado", probe_duration(mp3), mp3.stat().st_size, None))
                continue

            target_dir.mkdir(parents=True, exist_ok=True)
            tmp_dir = Path(tempfile.mkdtemp(dir=target_dir, suffix=".tmp"))
            try:
                if pipeline is None:
                    from kokoro import KPipeline  # import tardío: --help rápido

                    pipeline = KPipeline(lang_code=LANG_CODE, repo_id=MODEL_REPO, device=args.device)
                import soundfile

                print(f"generando {place_slug} ({variant})…", file=sys.stderr)
                t0 = time.perf_counter()
                audio = synthesize(pipeline, text, args.voice, args.speed)
                wav = tmp_dir / "out.wav"
                soundfile.write(str(wav), audio, SAMPLE_RATE)
                elapsed = time.perf_counter() - t0
                out_mp3 = tmp_dir / "out.mp3"
                encode_mp3(wav, out_mp3, f"{guide.get('title', place_slug)} ({variant})")
                os.replace(out_mp3, mp3)
                duration = probe_duration(mp3)
                size = mp3.stat().st_size
                sidecar.write_text(
                    json.dumps(
                        {
                            "inputHash": h,
                            "voice": args.voice,
                            "speed": args.speed,
                            "model": MODEL_REPO,
                            "pipeline": PIPELINE_VERSION,
                            "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                            "durationSeconds": round(duration, 2),
                            "bytes": size,
                        },
                        indent=2,
                    ) + "\n",
                    "utf-8",
                )
                rows.append((place_slug, variant, "generado", duration, size, elapsed))
            except Exception as e:  # noqa: BLE001 - seguimos con las demás guías
                failed = True
                rows.append((place_slug, variant, f"error: {e}", None, None, None))
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

    print("| lugar | variante | estado | duración | tamaño | tiempo |")
    print("|---|---|---|---|---|---|")
    total_s = 0.0
    total_b = 0
    for place, variant, status, dur, size, took in rows:
        total_s += dur or 0.0
        total_b += size or 0
        print(
            f"| {place} | {variant} | {status} | "
            f"{fmt_duration(dur) if dur is not None else ''} | "
            f"{fmt_mb(size) + ' MB' if size is not None else ''} | "
            f"{f'{took:.1f} s' if took is not None else ''} |"
        )
    print(f"| **total** | | | {fmt_duration(total_s)} | {fmt_mb(total_b)} MB | |")
    print(f"\nVoz: {args.voice} · velocidad: {args.speed} · dispositivo: {args.device}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
