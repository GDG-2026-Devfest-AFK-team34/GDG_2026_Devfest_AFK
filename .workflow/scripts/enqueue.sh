#!/usr/bin/env bash
set -euo pipefail
ROLE="${1:?Usage: enqueue.sh <engine|ui|qa|backup-agy> <slug> <prompt-or-file> [difficulty] [provider:auto|claude|agy] [model] [effort]}"
SLUG="${2:?Missing slug}"
INPUT="${3:?Missing prompt or file}"
DIFFICULTY="${4:-}"
PROVIDER="${5:-}"
MODEL="${6:-}"
EFFORT="${7:-}"
QUEUE_DIR="/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/queue/${ROLE}"
mkdir -p "$QUEUE_DIR"
STAMP="$(date +%H%M%S)"
TARGET="${QUEUE_DIR}/${STAMP}-${SLUG}.md"
{
  if [ -n "$DIFFICULTY" ] || [ -n "$PROVIDER" ] || [ -n "$MODEL" ] || [ -n "$EFFORT" ]; then
    echo "---"
    [ -n "$DIFFICULTY" ] && echo "difficulty: ${DIFFICULTY}"
    [ -n "$PROVIDER" ] && echo "provider: ${PROVIDER}"
    [ -n "$MODEL" ] && echo "model: ${MODEL}"
    [ -n "$EFFORT" ] && echo "effort: ${EFFORT}"
    echo "---"
    echo ""
  fi
  if [ -f "$INPUT" ]; then cat "$INPUT"; else printf "%s\n" "$INPUT"; fi
} > "$TARGET"
echo "Enqueued: $TARGET (role=$ROLE diff=${DIFFICULTY:-default} provider=${PROVIDER:-auto})"
