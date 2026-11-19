#!/usr/bin/env bash
set -euo pipefail

mkdir -p public/fixtures/audio

# A: 90 s; un pitido por segundo; el tono sube cada 15 s (330, 440, 550, 660, 770, 880 Hz)
ffmpeg -hide_banner -loglevel error -y -f lavfi \
  -i "aevalsrc='0.35*sin(2*PI*(330+110*floor(t/15))*t)*lt(mod(t\,1)\,0.15)':s=44100:d=90" \
  -ac 1 -c:a libmp3lame -b:a 64k -metadata title="Rumbo prueba A" public/fixtures/audio/prueba-a.mp3
# B: 45 s; dos pitidos por segundo; tono distinto cada 15 s (523, 654, 785 Hz)
ffmpeg -hide_banner -loglevel error -y -f lavfi \
  -i "aevalsrc='0.35*sin(2*PI*(523+131*floor(t/15))*t)*lt(mod(t\,0.5)\,0.08)':s=44100:d=45" \
  -ac 1 -c:a libmp3lame -b:a 64k -metadata title="Rumbo prueba B" public/fixtures/audio/prueba-b.mp3
