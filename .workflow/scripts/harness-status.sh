#!/usr/bin/env bash
set -euo pipefail
export TZ="Asia/Seoul"
MAIN="/home/pj/dev/GDG_2026_Devfest_AFK"
echo "=== CommonGround Harness v2 Status ($(date '+%H:%M:%S KST')) ==="
git -C "$MAIN" worktree list
echo "--- Routing Matrix (Attempt 1) ---"
for r in engine ui qa backup-agy orchestrator; do
  printf "  %-12s -> %s\n" "$r" "$(python3 "$MAIN/.workflow/scripts/router.py" "$r" "" 1)"
done
echo "--- Context Map ---"
"$MAIN/.workflow/scripts/gen-context-map.sh"
wc -l "$MAIN/.workflow-runtime/context-map.txt"
echo "--- Worker Status ---"
for sf in "$MAIN/.workflow-runtime/status/"*.json; do
  [ -f "$sf" ] && jq -c '{role,state,provider,model,effort,commit,task,updated_at}' "$sf"
done
