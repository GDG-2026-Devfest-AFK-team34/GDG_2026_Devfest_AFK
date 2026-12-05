#!/usr/bin/env bash
set -euo pipefail
ROLE="${1:?Usage: enqueue.sh <engine|ui|qa> <task-slug> <prompt-or-file>}"
SLUG="${2:?Missing task-slug}"
INPUT="${3:?Missing prompt text or markdown file}"
QUEUE_DIR="/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/queue/${ROLE}"
mkdir -p "$QUEUE_DIR"
STAMP="$(date +%H%M%S)"
TARGET="${QUEUE_DIR}/${STAMP}-${SLUG}.md"
if [ -f "$INPUT" ]; then
  cp "$INPUT" "$TARGET"
else
  printf "%s\n" "$INPUT" > "$TARGET"
fi
echo "Enqueued: $TARGET"
