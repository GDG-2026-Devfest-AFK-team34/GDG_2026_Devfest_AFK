#!/usr/bin/env bash
set -euo pipefail
ROLE="${1:?Usage: enqueue.sh <engine|ui|qa> <task-slug> <prompt-or-file> [difficulty:easy|medium|hard|critical] [model] [effort]}"
SLUG="${2:?Missing task-slug}"
INPUT="${3:?Missing prompt text or markdown file}"
DIFFICULTY="${4:-}"
MODEL="${5:-}"
EFFORT="${6:-}"
QUEUE_DIR="/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/queue/${ROLE}"
mkdir -p "$QUEUE_DIR"
STAMP="$(date +%H%M%S)"
TARGET="${QUEUE_DIR}/${STAMP}-${SLUG}.md"

{
  if [ -n "$DIFFICULTY" ] || [ -n "$MODEL" ] || [ -n "$EFFORT" ]; then
    echo "---"
    [ -n "$DIFFICULTY" ] && echo "difficulty: ${DIFFICULTY}"
    [ -n "$MODEL" ] && echo "model: ${MODEL}"
    [ -n "$EFFORT" ] && echo "effort: ${EFFORT}"
    echo "---"
    echo ""
  fi
  if [ -f "$INPUT" ]; then
    cat "$INPUT"
  else
    printf "%s\n" "$INPUT"
  fi
} > "$TARGET"
echo "Enqueued: $TARGET (role=$ROLE diff=${DIFFICULTY:-default} model=${MODEL:-auto} effort=${EFFORT:-auto})"
