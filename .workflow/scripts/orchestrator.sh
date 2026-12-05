#!/usr/bin/env bash
set -uo pipefail
export PATH="/home/pj/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export TZ="Asia/Seoul"
export PYTHONUNBUFFERED=1

MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
RUNTIME="${MAIN_REPO}/.workflow-runtime"
LOG_FILE="${RUNTIME}/logs/orchestrator.log"
DEPLOY_LOG="${RUNTIME}/logs/deployments.log"
ROLES=("engine" "ui" "qa")
MAX_FIX_RETRIES=3

mkdir -p "${RUNTIME}/status" "${RUNTIME}/logs" "${RUNTIME}/handoffs" "${RUNTIME}/artifacts"
cd "$MAIN_REPO"

print_dashboard() {
  echo ""
  echo -e "\033[1;32m==================== ORCHESTRATOR :: $(date '+%H:%M:%S KST') ====================\033[0m"
  echo -e "Main HEAD : $(git rev-parse --short HEAD) ($(git log -1 --pretty=%s))"
  for r in "${ROLES[@]}"; do
    local sf="${RUNTIME}/status/${r}.json"
    local qcnt dcnt fcnt
    qcnt=$(find "${RUNTIME}/queue/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    dcnt=$(find "${RUNTIME}/done/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    fcnt=$(find "${RUNTIME}/failed/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    if [ -f "$sf" ]; then
      python3 - "$sf" "$qcnt" "$dcnt" "$fcnt" <<'__PY__'
import json, sys
d = json.load(open(sys.argv[1]))
q, dn, fl = sys.argv[2], sys.argv[3], sys.argv[4]
print(f"  [{d['role']:6s}] state={d['state']:7s} | commit={d['commit']} | Q:{q} D:{dn} F:{fl} | {d['task']} ({d['note'][:55]})")
__PY__
    else
      echo "  [$r] initializing..."
    fi
  done
  echo -e "\033[1;32m========================================================================\033[0m"
}

run_integration_gate() {
  cd "$MAIN_REPO"
  local out_file="/tmp/orchestrator-verify.log"
  : > "$out_file"

  echo "[$(date +%H:%M:%S)] [orchestrator] 🧪 Gate 1/3: npm run typecheck"
  npm run typecheck >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }

  echo "[$(date +%H:%M:%S)] [orchestrator] 🧪 Gate 2/3: npm run build"
  npm run build >> "$out_file" 2>&1 || { tail -n 60 "$out_file"; return 1; }

  if [ -f "$MAIN_REPO/tests/e2e-smoke.mjs" ]; then
    echo "[$(date +%H:%M:%S)] [orchestrator] 🧪 Gate 3/3: Playwright E2E Smoke"
    setsid env PORT=3099 npm run start > /tmp/orch-next-server.log 2>&1 &
    local srv_pid=$!
    local ready=0
    for _ in $(seq 1 30); do
      if curl -sf http://127.0.0.1:3099 > /dev/null 2>&1; then ready=1; break; fi
      sleep 1
    done
    if [ "$ready" -ne 1 ]; then
      kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
      echo "Production server failed on 3099" >> "$out_file"
      tail -n 30 /tmp/orch-next-server.log >> "$out_file"
      tail -n 60 "$out_file"
      return 1
    fi
    local pw_rc=0
    NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3099 node "$MAIN_REPO/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || pw_rc=$?
    kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
    wait "$srv_pid" 2>/dev/null || true
    if [ "$pw_rc" -ne 0 ]; then
      tail -n 60 "$out_file"
      return 1
    fi
  else
    echo "[$(date +%H:%M:%S)] [orchestrator] ℹ️ Gate 3/3 skipped (tests/e2e-smoke.mjs not merged yet)"
  fi
  return 0
}

repair_integration() {
  local err_msg="$1"
  for attempt in $(seq 1 "$MAX_FIX_RETRIES"); do
    local fix_model="sonnet" fix_effort="high"
    if [ "$attempt" -eq 2 ]; then fix_model="opus"; fix_effort="high"; fi
    if [ "$attempt" -ge 3 ]; then fix_model="opus"; fix_effort="xhigh"; fi
    echo "[$(date +%H:%M:%S)] [orchestrator] 🛠️ Auto-repair ${attempt}/${MAX_FIX_RETRIES} (model=${fix_model}, effort=${fix_effort})"
    claude -p \
      --model "$fix_model" \
      --effort "$fix_effort" \
      --permission-mode bypassPermissions \
      --no-session-persistence \
      --output-format stream-json \
      --verbose \
      --disable-slash-commands \
      --no-chrome \
      --add-dir "$RUNTIME" \
      "You are the CommonGround Integration Orchestrator on main branch (${MAIN_REPO}). Fix the merge conflict or build/E2E integration error below cleanly without dropping features from engine, ui, or qa. After fixing, ensure git has no conflict markers and npm run typecheck && npm run build succeed.

Error output:
\`\`\`
${err_msg}
\`\`\`" \
      2>&1 | tee -a "$LOG_FILE" | python3 "$MAIN_REPO/.workflow/scripts/stream-pretty.py" "orchestrator"

    if [ -n "$(git status --porcelain)" ]; then
      git add -A
      git commit -m "fix(integration): resolve merge/gate failure (attempt ${attempt})" >/dev/null 2>&1 || true
    fi

    if err_msg="$(run_integration_gate 2>&1)"; then
      echo "[$(date +%H:%M:%S)] [orchestrator] ✅ Integration repair SUCCEEDED!"
      return 0
    fi
  done
  return 1
}

echo -e "\033[1;32mStarting CommonGround Agent Orchestrator (pj-x99-pr9)\033[0m"
echo "Auto-merge + Gate (typecheck + build + Playwright) + Auto git push origin main"
echo "Enqueue helper: .workflow/scripts/enqueue.sh <engine|ui|qa> <slug> <prompt|file> [easy|medium|hard|critical]"

TICK=0
while true; do
  MERGED_ANY=0

  for role in "${ROLES[@]}"; do
    sf="${RUNTIME}/status/${role}.json"
    [ -f "$sf" ] || continue
    state="$(jq -r '.state // ""' "$sf" 2>/dev/null || true)"
    [ "$state" = "done" ] || continue

    branch="agent/${role}"
    git rev-parse --verify "$branch" >/dev/null 2>&1 || continue

    if git merge-base --is-ancestor "$branch" main 2>/dev/null; then
      continue
    fi

    echo ""
    echo "[$(date +%H:%M:%S)] [orchestrator] 🔀 Merging verified branch ${branch} into main..."
    cd "$MAIN_REPO"
    if ! git merge --no-ff "$branch" -m "merge(${role}): integrate verified ${branch} work" 2>&1; then
      echo "[$(date +%H:%M:%S)] [orchestrator] ⚠️ Merge conflict on ${branch} — invoking adaptive conflict resolver..."
      CONFLICT_FILES="$(git diff --name-only --diff-filter=U)"
      if ! repair_integration "Git merge conflict while merging ${branch}: ${CONFLICT_FILES}"; then
        echo "[$(date +%H:%M:%S)] [orchestrator] 🚨 Conflict resolution failed; aborting merge for ${branch}"
        git merge --abort 2>/dev/null || true
        continue
      fi
    fi
    MERGED_ANY=1
  done

  if [ "$MERGED_ANY" -eq 1 ]; then
    echo "[$(date +%H:%M:%S)] [orchestrator] 🚦 Running full integration gate on main..."
    GATE_OUT=""
    if GATE_OUT="$(run_integration_gate 2>&1)"; then
      echo "[$(date +%H:%M:%S)] [orchestrator] ✅ ALL GATES PASSED! Pushing origin/main (triggers GitHub→Vercel deploy)..."
      if git push origin main 2>&1 | tee -a "$LOG_FILE"; then
        SHA="$(git rev-parse --short HEAD)"
        echo "[$(date '+%Y-%m-%d %H:%M:%S KST')] PUSHED main @ ${SHA}" >> "$DEPLOY_LOG"
        echo "[$(date +%H:%M:%S)] [orchestrator] 🚀 PUSHED origin/main @ ${SHA}!"
      else
        echo "[$(date +%H:%M:%S)] [orchestrator] ⚠️ git push failed — check credentials/network"
      fi
    else
      echo "[$(date +%H:%M:%S)] [orchestrator] ❌ Integration gate failed! Triggering auto-repair..."
      if repair_integration "$GATE_OUT"; then
        if git push origin main 2>&1 | tee -a "$LOG_FILE"; then
          SHA="$(git rev-parse --short HEAD)"
          echo "[$(date '+%Y-%m-%d %H:%M:%S KST')] PUSHED (after repair) main @ ${SHA}" >> "$DEPLOY_LOG"
          echo "[$(date +%H:%M:%S)] [orchestrator] 🚀 Repaired & PUSHED origin/main @ ${SHA}!"
        fi
      else
        echo "[$(date +%H:%M:%S)] [orchestrator] 🚨 Integration gate still failing after ${MAX_FIX_RETRIES} attempts. Holding push."
      fi
    fi
    print_dashboard
    TICK=0
  fi

  if [ $((TICK % 6)) -eq 0 ]; then
    print_dashboard
  fi
  TICK=$((TICK + 1))
  sleep 5
done
