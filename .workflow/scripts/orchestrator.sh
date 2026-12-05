#!/usr/bin/env bash
set -uo pipefail
export PATH="/home/pj/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export TZ="Asia/Seoul"
export PYTHONUNBUFFERED=1

MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
RUNTIME="${MAIN_REPO}/.workflow-runtime"
LOG_FILE="${RUNTIME}/logs/orchestrator.log"
DEPLOY_LOG="${RUNTIME}/logs/deployments.log"
COOLDOWN_FILE="${RUNTIME}/status/claude-cooldown.until"
ROLES=("engine" "ui" "qa" "backup-agy" "github")
MAX_FIX_RETRIES=3

mkdir -p "${RUNTIME}/status" "${RUNTIME}/logs" "${RUNTIME}/handoffs" "${RUNTIME}/artifacts"
cd "$MAIN_REPO"
"$MAIN_REPO/.workflow/scripts/gen-context-map.sh" || true

claude_health_badge() {
  if [ -f "$COOLDOWN_FILE" ]; then
    python3 -c '
import sys, time
try:
    rem = int(float(open(sys.argv[1]).read().strip()) - time.time())
    print(f"COOLDOWN ({rem}s → agy active)" if rem > 0 else "OK (failover: agy)")
except Exception:
    print("OK (failover: agy)")
' "$COOLDOWN_FILE"
  else
    echo "OK (failover: agy)"
  fi
}

print_dashboard() {
  echo ""
  echo -e "\033[1;32m================ ORCHESTRATOR v2 :: $(date '+%H:%M:%S KST') ================\033[0m"
  echo -e "Main HEAD : $(git rev-parse --short HEAD) ($(git log -1 --pretty=%s))"
  echo -e "Providers : claude=$(claude_health_badge) | agy=READY"
  for r in "${ROLES[@]}"; do
    local sf="${RUNTIME}/status/${r}.json"
    local qcnt dcnt fcnt
    qcnt=$(find "${RUNTIME}/queue/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    dcnt=$(find "${RUNTIME}/done/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    fcnt=$(find "${RUNTIME}/failed/${r}" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
    if [ -f "$sf" ]; then
      python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))
q, dn, fl = sys.argv[2], sys.argv[3], sys.argv[4]
prov, mdl, eff = d.get("provider","?"), d.get("model","?"), d.get("effort","?")
role, st, cm, tk = d.get("role","?"), d.get("state","?"), d.get("commit","?"), d.get("task","")[:24]; print(f"  [{role:10s}] {st:7s} | {prov}:{mdl}/{eff:6s} | Q:{q} D:{dn} F:{fl} | {cm} {tk}")
' "$sf" "$qcnt" "$dcnt" "$fcnt"
    else
      echo "  [$r] initializing..."
    fi
  done
  echo -e "\033[1;32m======================================================================\033[0m"
}

run_integration_gate() {
  cd "$MAIN_REPO"
  local out_file="/tmp/orchestrator-verify.log"
  : > "$out_file"

  echo "[$(date +%H:%M:%S)] [orchestrator] 🧪 Gate 1/3: npm run typecheck"
  npm run typecheck >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }

  echo "[$(date +%H:%M:%S)] [orchestrator] 🧪 Gate 2/3: npm run build"
  npm run build >> "$out_file" 2>&1 || { tail -n 45 "$out_file"; return 1; }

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
      tail -n 30 /tmp/orch-next-server.log >> "$out_file"
      tail -n 45 "$out_file"
      return 1
    fi
    local pw_rc=0
    NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules BASE_URL=http://127.0.0.1:3099 node "$MAIN_REPO/tests/e2e-smoke.mjs" >> "$out_file" 2>&1 || pw_rc=$?
    kill -- -"$srv_pid" 2>/dev/null || kill "$srv_pid" 2>/dev/null || true
    wait "$srv_pid" 2>/dev/null || true
    [ "$pw_rc" -ne 0 ] && { tail -n 45 "$out_file"; return 1; }
  fi
  return 0
}

repair_integration() {
  local err_msg="$1"
  for attempt in $(seq 1 "$MAX_FIX_RETRIES"); do
    read -r FIX_PROV FIX_MODEL FIX_EFFORT _ FB_MODEL FB_EFFORT < <(python3 "$MAIN_REPO/.workflow/scripts/router.py" "orchestrator" "" "$attempt")
    echo "[$(date +%H:%M:%S)] [orchestrator] 🛠️ Auto-repair ${attempt}/${MAX_FIX_RETRIES} (${FIX_PROV}:${FIX_MODEL}/${FIX_EFFORT})"
    local pfile="/tmp/orch-repair-$$.md"
    {
      echo "You are the CommonGround Integration Orchestrator on main (${MAIN_REPO}). Fix this merge conflict or build/E2E failure without dropping features. Verify npm run typecheck && npm run build pass."
      echo ""
      echo "Error output:"
      echo '```'
      echo "${err_msg}"
      echo '```'
    } > "$pfile"
    "$MAIN_REPO/.workflow/scripts/run-provider.sh" \
      "orchestrator" "$FIX_PROV" "$FIX_MODEL" "$FIX_EFFORT" "$FB_MODEL" "$FB_EFFORT" \
      "$MAIN_REPO/AGENTS.md" "$pfile" "$LOG_FILE"
    rm -f "$pfile"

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

echo -e "\033[1;32mStarting CommonGround Agent Orchestrator v2 (pj-x99-pr9 · Claude + Agy Failover)\033[0m"
echo "Enqueue: .workflow/scripts/enqueue.sh <engine|ui|qa|backup-agy> <slug> <prompt|file> [easy|medium|hard|critical] [auto|claude|agy]"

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
    git merge-base --is-ancestor "$branch" main 2>/dev/null && continue

    echo ""
    echo "[$(date +%H:%M:%S)] [orchestrator] 🔀 Merging verified branch ${branch} into main..."
    cd "$MAIN_REPO"
    if ! git merge --no-ff "$branch" -m "merge(${role}): integrate verified ${branch} work" 2>&1; then
      CONFLICT_FILES="$(git diff --name-only --diff-filter=U)"
      if ! repair_integration "Git merge conflict while merging ${branch}: ${CONFLICT_FILES}"; then
        git merge --abort 2>/dev/null || true
        continue
      fi
    fi
    MERGED_ANY=1
  done

  if [ "$MERGED_ANY" -eq 1 ]; then
    "$MAIN_REPO/.workflow/scripts/gen-context-map.sh" || true
    echo "[$(date +%H:%M:%S)] [orchestrator] 🚦 Running 3-stage integration gate..."
    GATE_OUT=""
    if GATE_OUT="$(run_integration_gate 2>&1)"; then
      git pull --rebase --autostash origin main 2>&1 | tee -a "$LOG_FILE" || true
      if git push origin main 2>&1 | tee -a "$LOG_FILE"; then
        SHA="$(git rev-parse --short HEAD)"
        echo "[$(date '+%Y-%m-%d %H:%M:%S KST')] PUSHED main @ ${SHA}" >> "$DEPLOY_LOG"
        echo "[$(date +%H:%M:%S)] [orchestrator] 🚀 ALL GATES PASSED & PUSHED origin/main @ ${SHA}!"
      fi
    else
      if repair_integration "$GATE_OUT"; then
        "$MAIN_REPO/.workflow/scripts/gen-context-map.sh" || true
        git pull --rebase --autostash origin main 2>&1 | tee -a "$LOG_FILE" || true
      if git push origin main 2>&1 | tee -a "$LOG_FILE"; then
          SHA="$(git rev-parse --short HEAD)"
          echo "[$(date '+%Y-%m-%d %H:%M:%S KST')] PUSHED (repaired) main @ ${SHA}" >> "$DEPLOY_LOG"
          echo "[$(date +%H:%M:%S)] [orchestrator] 🚀 Repaired & PUSHED origin/main @ ${SHA}!"
        fi
      else
        echo "[$(date +%H:%M:%S)] [orchestrator] 🚨 Integration gate failed after ${MAX_FIX_RETRIES} retries. Holding push."
      fi
    fi
    print_dashboard
    TICK=0
  fi

  [ $((TICK % 6)) -eq 0 ] && print_dashboard
  TICK=$((TICK + 1))
  sleep 5
done
