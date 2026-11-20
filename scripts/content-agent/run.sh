#!/usr/bin/env bash
# Uso: scripts/content-agent/run.sh [audio|text|all]   (por defecto: all)
# audio: solicitudes de audio + guías sin audio (sin agente). text: agente Claude Code solo si hay trabajo.
set -euo pipefail
MODE="${1:-all}"
case "$MODE" in audio|text|all) ;; *) echo "Uso: $0 [audio|text|all]" >&2; exit 2 ;; esac
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO"
CONFIG="${RUMBO_AGENT_CONFIG:-$HOME/.config/rumbo/content-agent.env}"
# shellcheck source=/dev/null
if [ -f "$CONFIG" ]; then set -a; . "$CONFIG"; set +a; fi
: "${RUMBO_OWNER_EMAIL:?Define RUMBO_OWNER_EMAIL en $CONFIG}"
export RUMBO_OWNER_EMAIL
export RUMBO_WORKER_DIR="${RUMBO_WORKER_DIR:-$HOME/.cache/rumbo-worker}"
mkdir -p "$RUMBO_WORKER_DIR/guides"
LOCK="$RUMBO_WORKER_DIR/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  OLD_PID="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "Otra ejecución en curso (pid $OLD_PID, $LOCK)" >&2
    exit 3
  fi
  echo "aviso: se descarta el lock huérfano ($LOCK, pid ${OLD_PID:-desconocido})" >&2
  rm -rf "$LOCK"
  mkdir "$LOCK" || { echo "No se pudo tomar el lock $LOCK" >&2; exit 3; }
fi
echo "$$" > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "== $(date -u +%FT%TZ) content-agent $MODE (rama $BRANCH) =="
[ "$BRANCH" = "main" ] || echo "aviso: el worker corre desde la rama $BRANCH, no desde main"
status=0
if [ "$MODE" != "text" ]; then
  pnpm -s content-worker run --commit --limit "${AUDIO_LIMIT:-20}" || status=$?
  pnpm -s content-worker audio --missing --commit --limit "${AUDIO_LIMIT:-20}" || status=$?
fi
if [ "$MODE" != "audio" ]; then
  pending="$(pnpm -s content-worker queue --backfill --count text)" || { status=$?; pending=0; }
  if [ "${pending:-0}" -gt 0 ]; then
    claude -p "$(cat .claude/prompts/content-agent.md)

Parámetros de esta ejecución: MAX_GUIDES=${MAX_GUIDES:-3}. RUMBO_WORKER_DIR=$RUMBO_WORKER_DIR. Fecha: $(date +%F)." \
      --permission-mode dontAsk \
      --allowedTools "Bash(pnpm content-worker *),Bash(pnpm -s content-worker *),Read,Write(/$RUMBO_WORKER_DIR/**),Edit(/$RUMBO_WORKER_DIR/**),WebSearch,WebFetch" \
      --disallowedTools "Read(./.env*),Read(**/.env*),Read(/$CONFIG),Read(~/.config/**),Read(~/.ssh/**),Read(~/.aws/**),Read(~/.gnupg/**),Edit(./.env*),Edit(~/.config/**),Write(./.env*),Write(~/.config/**),Bash(cat *),Bash(env),Bash(printenv *),Bash(printenv)" \
      --add-dir "$RUMBO_WORKER_DIR" \
      --max-budget-usd "${MAX_BUDGET_USD:-5}" \
      ${CLAUDE_MODEL:+--model "$CLAUDE_MODEL"} || status=$?
  else
    echo "Sin trabajo de texto: no se invoca a claude."
  fi
fi
if [ -n "$(git status --porcelain)" ]; then echo "aviso: el repo quedó con cambios; revisa git status" >&2; status=1; fi
echo "== fin (código $status) =="
exit $status
