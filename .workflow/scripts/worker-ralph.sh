#!/usr/bin/env bash
set -uo pipefail
export PATH="/home/pj/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export TZ="Asia/Seoul"
export PYTHONUNBUFFERED=1

ROLE="${1:?Usage: worker-ralph.sh <engine|ui|qa|backup-agy>}"
MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
RUNTIME="${MAIN_REPO}/.workflow-runtime"
QUEUE_DIR="${RUNTIME}/queue/${ROLE}"
DONE_DIR="${RUNTIME}/done/${ROLE}"
FAIL_DIR="${RUNTIME}/failed/${ROLE}"
LOG_FILE="${RUNTIME}/logs/${ROLE}.log"
STATUS_FILE="${RUNTIME}/status/${ROLE}.json"
ROLE_PROMPT="${MAIN_REPO}/.workflow/roles/${ROLE}.md"
MAX_RETRIES=3

read -r WT_DIR BRANCH OWNED_REGEX DEFAULT_PROV < <(python3 -c '
import json, sys
r = json.load(open(sys.argv[1]))["roles"][sys.argv[2]]
print(r["worktree"], r["branch"], r["owned_regex"], r["default_provider"])
' "$MAIN_REPO/.workflow/harness.json" "$ROLE")

mkdir -p "$QUEUE_DIR" "$DONE_DIR" "$FAIL_DIR" "${RUNTIME}/handoffs" "${RUNTIME}/logs" "${RUNTIME}/status" "${RUNTIME}/artifacts"

write_status() {
  local state="$1" task="$2" attempt="$3" provider="$4" model="$5" effort="$6" note="$7"
  local sha
  sha="$(git -C "$WT_DIR" rev-parse --short HEAD 2>/dev/null || echo none)"
  python3 -c '
import json, sys
from datetime import datetime
path, role, state, task, attempt, provider, model, effort, sha, note = sys.argv[1:]
data = {
    "role": role, "state": state, "task": task, "attempt": int(attempt),
    "provider": provider, "model": model, "effort": effort, "commit": sha,
    "note": note[:240], "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S KST"),
}
open(path, "w").write(json.dumps(data, ensure_ascii=False, indent=2))
' "$STATUS_FILE" "$ROLE" "$state" "$task" "$attempt" "$provider" "$model" "$effort" "$sha" "$note"
}

check_ownership() {
  local bad=""
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    local f="${line:3}"
    f="${f##* -> }"
    if ! [[ "$f" =~ $OWNED_REGEX ]]; then
      bad+="$f"$'\n'
    fi
  done < <(git -C "$WT_DIR" status --porcelain)
  if [ -n "$bad" ]; then
    echo "FORBIDDEN_PATHS_MODIFIED (role=${ROLE}):"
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
    echo "Revert forbidden files and edit ONLY owned paths." >> "$out_file"
    cat "$out_file"
    return 1
  fi

  if [ "$ROLE" = "github" ]; then
    return 0
  elif [ "$ROLE" = "qa" ]; then
    npm run typecheck >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }
    if [ -f "$WT_DIR/tests/e2e-smoke.mjs" ]; then
      node --check "$WT_DIR/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }
      npm run build >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }
      setsid env PORT=3098 npm run start > /tmp/qa-next-server.log 2>&1 &
      local srv_pid=$!
      local ready=0
      for _ in $(seq 1 30); do
        if curl -sf http://127.0.0.1:3098 > /dev/null 2>&1; then ready=1; break; fi
        sleep 1
      done
      if [ "$ready" -ne 1 ]; then
        kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
        tail -n 30 /tmp/qa-next-server.log >> "$out_file"
        tail -n 45 "$out_file"
        return 1
      fi
      local pw_rc=0
      NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3098 node "$WT_DIR/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || pw_rc=$?
      kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
      wait "$srv_pid" 2>/dev/null || true
      [ "$pw_rc" -ne 0 ] && { tail -n 45 "$out_file"; return 1; }
    fi
    return 0
  else
    npm run typecheck >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }
    npm run build >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }
    return 0
  fi
}

echo -e "\033[1m==============================================================\033[0m"
echo -e "\033[1m  CommonGround Harness Worker v2 :: ${ROLE} (primary=${DEFAULT_PROV}, failover=agy)\033[0m"
echo -e "  Worktree : ${WT_DIR} (${BRANCH})"
echo -e "  Queue    : ${QUEUE_DIR}"
echo -e "\033[1m==============================================================\033[0m"
read -r INIT_PROV INIT_MODEL INIT_EFFORT _ _ _ < <(python3 "$MAIN_REPO/.workflow/scripts/router.py" "$ROLE" "" 1)
write_status "idle" "none" 0 "$INIT_PROV" "$INIT_MODEL" "$INIT_EFFORT" "Ready (${INIT_PROV}:${INIT_MODEL}/${INIT_EFFORT})"

LAST_IDLE_LOG=0
while true; do
  NEXT_TASK="$(find "$QUEUE_DIR" -maxdepth 1 -type f -name '*.md' | sort | head -n 1 || true)"
  if [ -z "$NEXT_TASK" ]; then
    NOW=$(date +%s)
    if [ $((NOW - LAST_IDLE_LOG)) -ge 45 ]; then
      echo "[$(date +%H:%M:%S)] [${ROLE}] 💤 IDLE (${INIT_PROV}:${INIT_MODEL}/${INIT_EFFORT} · failover=agy) — queue/${ROLE}/"
      LAST_IDLE_LOG=$NOW
    fi
    sleep 5
    continue
  fi

  TASK_NAME="$(basename "$NEXT_TASK")"
  echo ""
  echo "[$(date +%H:%M:%S)] [${ROLE}] 📋 Picked up task: ${TASK_NAME}"

  cd "$WT_DIR"
  if [ -z "$(git status --porcelain)" ]; then
    git merge --no-edit main >/dev/null 2>&1 || git merge --abort >/dev/null 2>&1 || true
  fi

  TASK_BODY="$(cat "$NEXT_TASK")"
  CTX_MAP=""
  [ -f "${RUNTIME}/context-map.txt" ] && CTX_MAP="$(head -n 85 "${RUNTIME}/context-map.txt")"

  PEER_HANDOFFS=""
  for hf in "${RUNTIME}/handoffs/"*.md; do
    [ -f "$hf" ] || continue
    [ "$(basename "$hf")" = "${ROLE}.md" ] && continue
    PEER_HANDOFFS+=$'\n'"--- Peer Handoff: $(basename "$hf") ---"$'\n'"$(head -n 25 "$hf")"$'\n'
  done

  LAST_ERR=""
  SUCCEEDED=0

  for ATTEMPT in $(seq 1 "$MAX_RETRIES"); do
    read -r SEL_PROV SEL_MODEL SEL_EFFORT SEL_DIFF FB_MODEL FB_EFFORT < <(python3 "$MAIN_REPO/.workflow/scripts/router.py" "$ROLE" "$NEXT_TASK" "$ATTEMPT")
    write_status "running" "$TASK_NAME" "$ATTEMPT" "$SEL_PROV" "$SEL_MODEL" "$SEL_EFFORT" "Ralph ${ATTEMPT}/${MAX_RETRIES} (diff=${SEL_DIFF})"
    echo "[$(date +%H:%M:%S)] [${ROLE}] 🔁 Attempt ${ATTEMPT}/${MAX_RETRIES} | provider=${SEL_PROV} | diff=${SEL_DIFF} | model=${SEL_MODEL} | effort=${SEL_EFFORT}"

    PROMPT_TMP="/tmp/prompt-${ROLE}-$$.md"
    {
      echo "Execute this scoped task inside your worktree (${WT_DIR}). Strictly stay inside your owned paths and read only relevant folder-local CLAUDE.md contracts."
      echo ""
      echo "## Task (${TASK_NAME})"
      echo "${TASK_BODY}"
      if [ -n "$CTX_MAP" ]; then
        echo ""
        echo "## Repo Context Map (avoid full-tree scans)"
        echo '```text'
        echo "${CTX_MAP}"
        echo '```'
      fi
      if [ -n "$PEER_HANDOFFS" ]; then
        echo ""
        echo "## Compact Peer Handoffs (read-only)"
        echo "${PEER_HANDOFFS}"
      fi
      if [ -n "$LAST_ERR" ]; then
        echo ""
        echo "## Previous Verification Error (FIX THIS)"
        echo '```text'
        echo "${LAST_ERR}"
        echo '```'
      fi
    } > "$PROMPT_TMP"

    PROV_RC=0
    "$MAIN_REPO/.workflow/scripts/run-provider.sh" \
      "$ROLE" "$SEL_PROV" "$SEL_MODEL" "$SEL_EFFORT" "$FB_MODEL" "$FB_EFFORT" \
      "$ROLE_PROMPT" "$PROMPT_TMP" "$LOG_FILE" || PROV_RC=$?
    rm -f "$PROMPT_TMP"

    if [ "$PROV_RC" -ne 0 ]; then
      LAST_ERR="Provider invocation exited with status ${PROV_RC}. Check ${LOG_FILE} tail."
      echo "[$(date +%H:%M:%S)] [${ROLE}] ❌ Provider failed (rc=${PROV_RC}) on attempt ${ATTEMPT}"
      continue
    fi

    echo "[$(date +%H:%M:%S)] [${ROLE}] 🧪 Running verification gate..."
    if VERIFY_OUT="$(run_verify 2>&1)"; then
      echo "[$(date +%H:%M:%S)] [${ROLE}] ✅ Verification PASSED on attempt ${ATTEMPT}!"
      SUCCEEDED=1
      break
    else
      LAST_ERR="$VERIFY_OUT"
      echo "[$(date +%H:%M:%S)] [${ROLE}] ❌ Verification FAILED on attempt ${ATTEMPT}:"
      echo "$LAST_ERR" | tail -n 18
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
    write_status "done" "$TASK_NAME" "$ATTEMPT" "$SEL_PROV" "$SEL_MODEL" "$SEL_EFFORT" "Verified & committed ($SHA)"
    echo "[$(date +%H:%M:%S)] [${ROLE}] 🎉 Committed on ${BRANCH} (${SHA}). Ready for orchestrator merge."
  else
    mv "$NEXT_TASK" "$FAIL_DIR/$TASK_NAME"
    write_status "failed" "$TASK_NAME" "$MAX_RETRIES" "$SEL_PROV" "$SEL_MODEL" "$SEL_EFFORT" "Failed after ${MAX_RETRIES} attempts"
    echo "[$(date +%H:%M:%S)] [${ROLE}] 🚨 Failed after ${MAX_RETRIES} attempts → failed/${ROLE}/"
  fi
  LAST_IDLE_LOG=0
done
