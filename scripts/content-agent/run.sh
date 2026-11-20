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
# Lock atómico: un symlink cuyo destino es el PID (ln -s falla si ya existe y nace con su contenido).
LOCK="$RUMBO_WORKER_DIR/.lock"
acquire_lock() {
  local old moved
  ln -s "$$" "$LOCK" 2>/dev/null && return 0
  old="$(readlink "$LOCK" 2>/dev/null || true)"
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then
    echo "Otra ejecución en curso (pid $old, $LOCK); se omite esta." >&2
    return 1
  fi
  # Lock huérfano: el rename es atómico, así que solo un proceso puede retirarlo.
  if mv "$LOCK" "$LOCK.stale.$$" 2>/dev/null; then
    moved="$(readlink "$LOCK.stale.$$" 2>/dev/null || true)"
    if [ "$moved" != "$old" ]; then
      # Entre la lectura y el rename otro proceso tomó un lock nuevo: se devuelve.
      ln -s "$moved" "$LOCK" 2>/dev/null || true
      rm -f "$LOCK.stale.$$"
      echo "Otra ejecución tomó el lock (pid $moved); se omite esta." >&2
      return 1
    fi
    rm -f "$LOCK.stale.$$"
    echo "aviso: se descarta el lock huérfano ($LOCK, pid ${old:-desconocido})" >&2
  fi
  ln -s "$$" "$LOCK" 2>/dev/null || { echo "Otra ejecución tomó el lock; se omite esta." >&2; return 1; }
}
# Contención = no es un fallo: sale 0 para que launchd no lo registre como error (ver docs).
acquire_lock || exit 0
# shellcheck disable=SC2329  # se invoca vía trap
release_lock() { [ "$(readlink "$LOCK" 2>/dev/null || true)" = "$$" ] && rm -f "$LOCK"; return 0; }
trap release_lock EXIT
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
    # Allowlist estricta (ver docs/content-worker.md). Con --permission-mode dontAsk todo lo que no
    # esté permitido se deniega sin preguntar. --setting-sources "" ignora los settings de usuario y
    # del proyecto (el del repo permite Bash(pnpm:*) y curl). --tools limita las herramientas
    # integradas; no hay Task, MCP ni NotebookEdit.
    W="$RUMBO_WORKER_DIR"
    ALLOWED="Bash(pnpm content-worker *),Bash(pnpm -s content-worker *),Read(/$W/**),Write(/$W/**),Edit(/$W/**),Glob(/$W/**),Grep(/$W/**),Read(/$REPO/.claude/prompts/**),WebSearch,WebFetch"
    # Defensa en profundidad (deny gana sobre allow): sin encadenar, redirigir ni sustituir comandos.
    DENIED="Bash(*;*),Bash(*&*),Bash(*|*),Bash(*>*),Bash(*<*),Bash(*\$*),Bash(*\`*),Bash(*..*),Read(**/.env*),Write(**/.env*),Edit(**/.env*),Read(~/.ssh/**),Read(~/.config/**),Read(~/.netrc),Read(~/.npmrc),Read(~/.claude*/**),Read(~/.aws/**),Read(/$REPO/.env*),Read(/$REPO/.vercel/**)"
    claude -p "$(cat .claude/prompts/content-agent.md)

Parámetros de esta ejecución: MAX_GUIDES=${MAX_GUIDES:-3}. RUMBO_WORKER_DIR=$RUMBO_WORKER_DIR. Fecha: $(date +%F)." \
      --permission-mode dontAsk \
      --setting-sources "" \
      --tools "Bash,Read,Write,Edit,Glob,Grep,WebSearch,WebFetch" \
      --allowedTools "$ALLOWED" \
      --disallowedTools "$DENIED" \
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
