#!/usr/bin/env bash
set -uo pipefail
export PATH="/home/pj/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export TZ="Asia/Seoul"
export PYTHONUNBUFFERED=1

ROLE="${1:?Usage: worker-ralph.sh <engine|ui|qa>}"
MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
WT_DIR="/home/pj/dev/GDG_2026_Devfest_AFK-wt-${ROLE}"
RUNTIME="${MAIN_REPO}/.workflow-runtime"
QUEUE_DIR="${RUNTIME}/queue/${ROLE}"
DONE_DIR="${RUNTIME}/done/${ROLE}"
FAIL_DIR="${RUNTIME}/failed/${ROLE}"
LOG_FILE="${RUNTIME}/logs/${ROLE}.log"
STATUS_FILE="${RUNTIME}/status/${ROLE}.json"
ROLE_PROMPT="${MAIN_REPO}/.workflow/roles/${ROLE}.md"
MAX_RETRIES=3

mkdir -p "$QUEUE_DIR" "$DONE_DIR" "$FAIL_DIR" "${RUNTIME}/handoffs" "${RUNTIME}/logs" "${RUNTIME}/status" "${RUNTIME}/artifacts"

write_status() {
  local state="$1" task="$2" attempt="$3" note="$4"
  local sha
  sha="$(git -C "$WT_DIR" rev-parse --short HEAD 2>/dev/null || echo none)"
  python3 - "$STATUS_FILE" "$ROLE" "$state" "$task" "$attempt" "$sha" "$note" <<'__PY__'
import json, sys
from datetime import datetime
path, role, state, task, attempt, sha, note = sys.argv[1:]
data = {
    "role": role,
    "state": state,
    "task": task,
    "attempt": int(attempt),
    "commit": sha,
    "note": note[:300],
    "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S KST"),
}
with open(path, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
__PY__
}

check_ownership() {
  local bad=""
  local allowed_regex=""
  case "$ROLE" in
    engine) allowed_regex='^(src/types/|src/data/|src/lib/|src/app/api/)' ;;
    ui)     allowed_regex='^(src/components/|src/app/page\.tsx$|src/app/layout\.tsx$|src/app/globals\.css$)' ;;
    qa)     allowed_regex='^(tests/|docs/)' ;;
  esac
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    local f="${line:3}"
    f="${f##* -> }"
    if ! [[ "$f" =~ $allowed_regex ]]; then
      bad+="$f"$'\n'
    fi
  done < <(git -C "$WT_DIR" status --porcelain)
  if [ -n "$bad" ]; then
    echo "FORBIDDEN_PATHS_MODIFIED:"
    echo "$bad"
    return 1
  fi
  return 0
}

run_verify() {
  cd "$WT_DIR"
  local out_file="/tmp/verify-${ROLE}.log"
  : > "$out_file"

  if ! check_ownership >> "$out_file" 2>&1; then
    echo "Ownership check failed — revert forbidden files and edit ONLY owned paths." >> "$out_file"
    cat "$out_file"
    return 1
  fi

  if [ "$ROLE" = "qa" ]; then
    npm run typecheck >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }
    if [ -f "$WT_DIR/tests/e2e-smoke.mjs" ]; then
      node --check "$WT_DIR/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }
      npm run build >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }
      setsid env PORT=3098 npm run start > /tmp/qa-next-server.log 2>&1 &
      local srv_pid=$!
      local ready=0
      for _ in $(seq 1 30); do
        if curl -sf http://127.0.0.1:3098 > /dev/null 2>&1; then ready=1; break; fi
        sleep 1
      done
      if [ "$ready" -ne 1 ]; then
        kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
        echo "QA Next.js server failed to start on 3098:" >> "$out_file"
        tail -n 30 /tmp/qa-next-server.log >> "$out_file"
        tail -n 60 "$out_file"
        return 1
      fi
      local pw_rc=0
      NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node "$WT_DIR/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || pw_rc=$?
      kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
      wait "$srv_pid" 2>/dev/null || true
      if [ "$pw_rc" -ne 0 ]; then
        tail -n 60 "$out_file"
        return 1
      fi
    fi
    return 0
  else
    npm run typecheck >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }
    npm run build >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }
    return 0
  fi
}

echo -e "\033[1m==========================================================\033[0m"
echo -e "\033[1m  CommonGround Ralph Worker :: ${ROLE} (Role/Difficulty Adaptive)\033[0m"
echo -e "  Worktree : ${WT_DIR}"
echo -e "  Queue    : ${QUEUE_DIR}"
echo -e "\033[1m==========================================================\033[0m"
write_status "idle" "none" 0 "Waiting for queued tasks"

LAST_IDLE_LOG=0
while true; do
  NEXT_TASK="$(find "$QUEUE_DIR" -maxdepth 1 -type f -name '*.md' | sort | head -n 1 || true)"
  if [ -z "$NEXT_TASK" ]; then
    NOW=$(date +%s)
    if [ $((NOW - LAST_IDLE_LOG)) -ge 30 ]; then
      echo "[$(date +%H:%M:%S)] [$ROLE] 💤 IDLE — waiting for tasks in .workflow-runtime/queue/$ROLE/"
      LAST_IDLE_LOG=$NOW
    fi
    sleep 5
    continue
  fi

  TASK_NAME="$(basename "$NEXT_TASK")"
  echo ""
  echo "[$(date +%H:%M:%S)] [$ROLE] 📋 Picked up task: $TASK_NAME"

  cd "$WT_DIR"
  if [ -z "$(git status --porcelain)" ]; then
    git merge --no-edit main >/dev/null 2>&1 || git merge --abort >/dev/null 2>&1 || true
  fi

  TASK_BODY="$(cat "$NEXT_TASK")"
  PEER_HANDOFFS=""
  for hf in "${RUNTIME}/handoffs/"*.md; do
    [ -f "$hf" ] || continue
    [ "$(basename "$hf")" = "${ROLE}.md" ] && continue
    PEER_HANDOFFS+=$'\n'"--- Peer Handoff: $(basename "$hf") ---"$'\n'"$(head -n 30 "$hf")"$'\n'
  done

  LAST_ERR=""
  SUCCEEDED=0

  for ATTEMPT in $(seq 1 "$MAX_RETRIES"); do
    read -r SEL_MODEL SEL_EFFORT SEL_DIFF < <(python3 "$MAIN_REPO/.workflow/scripts/select-model.py" "$ROLE" "$NEXT_TASK" "$ATTEMPT")
    write_status "running" "$TASK_NAME" "$ATTEMPT" "Ralph ${ATTEMPT}/${MAX_RETRIES} (${SEL_MODEL}/${SEL_EFFORT}, diff=${SEL_DIFF})"
    echo "[$(date +%H:%M:%S)] [$ROLE] 🔁 Ralph Attempt ${ATTEMPT}/${MAX_RETRIES} | diff=${SEL_DIFF} | model=${SEL_MODEL} | effort=${SEL_EFFORT}"

    PROMPT="Execute this scoped task inside your worktree (${WT_DIR}). Follow your role ownership strictly.

## Current Task (${TASK_NAME})
${TASK_BODY}
"
    if [ -n "$PEER_HANDOFFS" ]; then
      PROMPT+="
## Compact Peer Handoffs (Read-only context)
${PEER_HANDOFFS}
"
    fi
    if [ -n "$LAST_ERR" ]; then
      PROMPT+="
## Previous Attempt Verification Failure (FIX THIS NOW)
\`\`\`
${LAST_ERR}
\`\`\`
"
    fi

    claude -p \
      --model "$SEL_MODEL" \
      --effort "$SEL_EFFORT" \
      --permission-mode bypassPermissions \
      --no-session-persistence \
      --output-format stream-json \
      --verbose \
      --disable-slash-commands \
      --no-chrome \
      --add-dir "$RUNTIME" \
      --append-system-prompt-file "$ROLE_PROMPT" \
      "$PROMPT" \
      2>&1 | tee -a "$LOG_FILE" | python3 "$MAIN_REPO/.workflow/scripts/stream-pretty.py" "$ROLE"

    echo "[$(date +%H:%M:%S)] [$ROLE] 🧪 Running verification gate..."
    if VERIFY_OUT="$(run_verify 2>&1)"; then
      echo "[$(date +%H:%M:%S)] [$ROLE] ✅ Verification PASSED on attempt ${ATTEMPT} (${SEL_MODEL}/${SEL_EFFORT})!"
      SUCCEEDED=1
      break
    else
      LAST_ERR="$VERIFY_OUT"
      echo "[$(date +%H:%M:%S)] [$ROLE] ❌ Verification FAILED on attempt ${ATTEMPT}:"
      echo "$LAST_ERR" | tail -n 20
    fi
  done

  if [ "$SUCCEEDED" -eq 1 ]; then
    cd "$WT_DIR"
    if [ -n "$(git status --porcelain)" ]; then
      git add -A
      git commit -m "feat(${ROLE}): ${TASK_NAME%.md}" >/dev/null 2>&1 || true
    fi
    mv "$NEXT_TASK" "$DONE_DIR/$TASK_NAME"
    SHA="$(git rev-parse --short HEAD)"
    write_status "done" "$TASK_NAME" "$ATTEMPT" "Verified & committed ($SHA)"
    echo "[$(date +%H:%M:%S)] [$ROLE] 🎉 Task complete & committed on agent/${ROLE} (${SHA}). Ready for orchestrator merge."
  else
    mv "$NEXT_TASK" "$FAIL_DIR/$TASK_NAME"
    write_status "failed" "$TASK_NAME" "$MAX_RETRIES" "Failed after ${MAX_RETRIES} attempts"
    echo "[$(date +%H:%M:%S)] [$ROLE] 🚨 Task failed after ${MAX_RETRIES} attempts. Moved to failed/${ROLE}/."
  fi
  LAST_IDLE_LOG=0
done
