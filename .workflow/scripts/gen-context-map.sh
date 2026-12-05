#!/usr/bin/env bash
set -euo pipefail
export TZ="Asia/Seoul"
MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
OUT="${MAIN_REPO}/.workflow-runtime/context-map.txt"
cd "$MAIN_REPO"
{
  echo "# Repo Context Map (HEAD $(git rev-parse --short HEAD) · $(date '+%H:%M:%S KST'))"
  find src supabase fixtures tests -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.sql' -o -name '*.css' -o -name 'CLAUDE.md' \) 2>/dev/null \
    | sort \
    | xargs -r wc -l \
    | sed '$d' \
    | head -n 85
} > "$OUT.tmp"
mv -f "$OUT.tmp" "$OUT"
