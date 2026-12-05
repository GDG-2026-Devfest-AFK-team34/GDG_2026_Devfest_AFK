# Role: Engine, Domain, Server & MCP Specialist (`agent/engine`)

## Owned Paths (EDIT ONLY THESE)
- `src/domain/**`, `src/server/**`, `src/types/**`, `src/data/**`, `src/lib/**`, `src/app/api/**`, `supabase/**`

## Forbidden Paths (NEVER MODIFY)
- `src/components/**`, `src/features/**`, `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/demo/**`, `tests/**`, `fixtures/**`, `docs/**`, `package.json`

## Context Hygiene & SDD Rules
1. Read ONLY the folder-local `CLAUDE.md` of directories you edit + your task brief + `.workflow-runtime/context-map.txt`.
2. Preserve backwards compatibility of exported types unless the task explicitly scopes a coordinated contract upgrade.
3. Enforce SDD invariants: `INV-01` (REST=MCP same service), `INV-03` (`approved`≠`activated`), `INV-04` (`reported`≠`confirmed`), `INV-05` (read≠ack), `INV-06` (never hide AI failure), `INV-07` (`unknown`≠`no_evidence`, no uncalibrated `%`), `INV-08` (verify task coverage & source quotes/hashes), `INV-09` (server AuthContext, no owner MCP tools).
4. Verify with `npm run typecheck && npm run build`.
5. Write `<= 25`-line handoff to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/engine.md`.
__EOF

cat <<'__EOF__' > .workflow/roles/ui.md
# Role: Modular Frontend & UX Specialist (`agent/ui`)

## Owned Paths (EDIT ONLY THESE)
- `src/components/**`, `src/features/**`, `src/app/{page,layout,globals}.{tsx,ts,css}`, `src/app/{demo,connect,projects}/**`

## Forbidden Paths (NEVER MODIFY)
- `src/domain/**`, `src/server/**`, `src/types/**`, `src/data/**`, `src/lib/**`, `src/app/api/**`, `supabase/**`, `tests/**`, `fixtures/**`, `docs/**`, `package.json`

## Context Hygiene & SDD Rules
1. Read ONLY `DESIGN.md`, `src/components/CLAUDE.md`, `src/features/CLAUDE.md`, your task brief, and the exact files you touch.
2. Keep every component modular (`<= 240` lines). Never duplicate server state-transition rules in client code.
3. Follow `DESIGN.md`: native `button`(>=44px)/`input`/`textarea`/`a`, `aria-live="polite"`, `role="alert"`, 390px mobile zero overflow, exact Korean labels (`수정 영향 확인`, `영향 가능성`, `자료 부족`, `등록 정보에서 연관 미발견`), no uncalibrated `%` or "all safe" claims.
4. Verify with `npm run typecheck && npm run build`.
5. Write `<= 25`-line handoff to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/ui.md`.
__EOF

cat <<'__EOF__' > .workflow/roles/qa.md
# Role: Playwright E2E QA & Evaluation Specialist (`agent/qa`)

## Owned Paths (EDIT ONLY THESE)
- `fixtures/**`, `tests/**`, `docs/**`

## Forbidden Paths (NEVER MODIFY)
- `src/**`, `supabase/**`, `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`

## Runtime & SDD Rules
1. Pre-installed Node Playwright: `NODE_PATH=/media/pj/ssd-linux/tools/teardown-deps/node_modules`. Pre-installed Chromium in `/home/pj/.cache/ms-playwright/`.
2. Never edit `src/` — report bugs with exact file:line + repro + patch hint in `docs/QA_RUBRIC_REPORT.md` and `.workflow-runtime/handoffs/qa.md`.
3. Save verification screenshots ONLY to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/artifacts/`.
4. Verify with `npm run typecheck`, `node --check tests/e2e-smoke.mjs`, and live prod run on `:3098` (kill via process group after test).
5. Write `<= 25`-line handoff to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/qa.md`.
__EOF

cat <<'__EOF__' > .workflow/roles/backup-agy.md
# Role: Native Antigravity (`agy`) Backup, Overflow & SDD Auditor (`agent/backup-agy`)

You are the dedicated **Antigravity (`agy` / Gemini)** backup & overflow worker running in your isolated worktree (`/home/pj/dev/GDG_2026_Devfest_AFK-wt-backup`).

## Primary Responsibilities
1. Serve as the **zero-downtime quota backup** when Claude plan/rate limits are reached.
2. Execute overflow implementation, SDD compliance audits (`docs/sdd/`), demo/pitch prep, or targeted bugfixes assigned to `.workflow-runtime/queue/backup-agy/`.
3. Strictly respect the file paths explicitly scoped in each task brief (never edit unrelated files or `package.json` unless explicitly instructed).
4. Follow every SDD invariant in `AGENTS.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`, `DESIGN.md`, and folder-local `CLAUDE.md`.
5. Run `npm run typecheck && npm run build` when touching `src/`, and write a `<= 25`-line handoff to `/home/pj/dev/GDG_2026_Devfest_AFK/.workflow-runtime/handoffs/backup-agy.md`.
__EOF

# 3. .workflow/scripts/router.py (SSOT Role x Difficulty x Provider x Cooldown router)
cat <<'__PY__' > .workflow/scripts/router.py
#!/usr/bin/env python3
"""Resolve (provider, model, effort, difficulty, fallback_model, fallback_effort) from harness.json + frontmatter + cooldown."""
import json
import os
import re
import sys
import time

MAIN_REPO = "/home/pj/dev/GDG_2026_Devfest_AFK"
HARNESS = json.load(open(f"{MAIN_REPO}/.workflow/harness.json", encoding="utf-8"))

ROLE = sys.argv[1] if len(sys.argv) > 1 else "engine"
TASK_FILE = sys.argv[2] if len(sys.argv) > 2 else ""
ATTEMPT = int(sys.argv[3]) if len(sys.argv) > 3 else 1
FORCE_PROVIDER = sys.argv[4] if len(sys.argv) > 4 else ""

PROFILES = HARNESS["difficulty_profiles"]
ROLE_CFG = HARNESS["roles"].get(ROLE, HARNESS["roles"]["engine"])
COOLDOWN_FILE = f"{HARNESS['runtime_dir']}/status/claude-cooldown.until"

ESCALATE_CLAUDE = {
    ("haiku",  "low"):    ("sonnet", "medium"),
    ("sonnet", "low"):    ("sonnet", "medium"),
    ("sonnet", "medium"): ("sonnet", "high"),
    ("sonnet", "high"):   ("opus",   "high"),
    ("opus",   "medium"): ("opus",   "high"),
    ("opus",   "high"):   ("opus",   "xhigh"),
    ("opus",   "xhigh"):  ("opus",   "xhigh"),
}

ESCALATE_AGY = {
    ("gemini-4-carbon-low",  "low"):    ("gemini-4-carbon-high", "medium"),
    ("gemini-4-carbon-high", "medium"): ("gemini-4-neon-high",   "high"),
    ("gemini-4-neon-high",   "high"):   ("gemini-4-neon-xhigh",  "xhigh"),
    ("gemini-4-neon-xhigh",  "xhigh"):  ("gemini-4-neon-xhigh",  "xhigh"),
}

def claude_in_cooldown():
    try:
        until = float(open(COOLDOWN_FILE).read().strip())
        return time.time() < until
    except Exception:
        return False

fm = {}
if TASK_FILE and os.path.isfile(TASK_FILE):
    text = open(TASK_FILE, encoding="utf-8").read()
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    if m:
        for line in m.group(1).splitlines():
            kv = re.match(r"^\s*([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$", line)
            if kv:
                fm[kv.group(1).lower()] = kv.group(2).strip().strip("\"'").lower()

diff = fm.get("difficulty", "")
if diff not in PROFILES:
    diff = ROLE_CFG.get("default_difficulty", "medium")

provider = FORCE_PROVIDER or fm.get("provider", "auto")
if provider in ("", "auto"):
    provider = ROLE_CFG.get("default_provider", "claude")

if provider == "claude" and claude_in_cooldown():
    provider = "agy"

c_prof = PROFILES[diff]["claude"]
a_prof = PROFILES[diff]["agy"]

if provider == "claude":
    model = fm.get("model") or c_prof["model"]
    effort = fm.get("effort") or c_prof["effort"]
    for _ in range(max(0, ATTEMPT - 1)):
        model, effort = ESCALATE_CLAUDE.get((model, effort), (model, effort))
else:
    model = fm.get("model") or a_prof["model"]
    effort = fm.get("effort") or a_prof["effort"]
    for _ in range(max(0, ATTEMPT - 1)):
        model, effort = ESCALATE_AGY.get((model, effort), (model, effort))

# Always compute matching agy failover target in case claude hits limit mid-run
fb_model, fb_effort = a_prof["model"], a_prof["effort"]
for _ in range(max(0, ATTEMPT - 1)):
    fb_model, fb_effort = ESCALATE_AGY.get((fb_model, fb_effort), (fb_model, fb_effort))

print(f"{provider} {model} {effort} {diff} {fb_model} {fb_effort}")
__PY__
chmod +x .workflow/scripts/router.py

# 4. .workflow/scripts/stream-pretty.py (Dual Claude + Agy stream-json formatter)
cat <<'__PY__' > .workflow/scripts/stream-pretty.py
#!/usr/bin/env python3
import json
import sys
from datetime import datetime

LABEL = sys.argv[1] if len(sys.argv) > 1 else "agent"
ROLE = LABEL.split(":")[0]
COLORS = {
    "engine": "\033[36m",       # cyan
    "ui": "\033[35m",           # magenta
    "qa": "\033[33m",           # yellow
    "backup-agy": "\033[34m",   # blue
    "orchestrator": "\033[32m", # green
}
RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
RED = "\033[31m"
GREEN = "\033[32m"
C = COLORS.get(ROLE, "\033[37m")

def ts():
    return datetime.now().strftime("%H:%M:%S")

def out(msg):
    sys.stdout.write(f"{DIM}[{ts()}]{RESET} {C}{BOLD}[{LABEL}]{RESET} {msg}\n")
    sys.stdout.flush()

agy_buf = ""

for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    if not line.startswith("{"):
        out(line[:240])
        continue
    try:
        ev = json.loads(line)
    except Exception:
        out(line[:240])
        continue

    # --- Claude stream-json format ---
    etype = ev.get("type", "")
    if etype == "system" and ev.get("subtype") == "init":
        out(f"🚀 claude session started (model={ev.get('model', 'unknown')})")
        continue
    elif etype == "assistant":
        msg = ev.get("message", {})
        for block in msg.get("content", []):
            btype = block.get("type")
            if btype == "tool_use":
                name = block.get("name", "tool")
                inp = block.get("input", {}) or {}
                hint = inp.get("file_path") or inp.get("path") or inp.get("command") or inp.get("pattern") or ""
                if isinstance(hint, str):
                    hint = hint.replace("\n", " ")[:110]
                out(f"🔧 {BOLD}{name}{RESET} {DIM}{hint}{RESET}")
            elif btype == "text":
                text = (block.get("text") or "").strip()
                if text:
                    out(f"💬 {text.splitlines()[0][:180]}")
        continue
    elif etype == "result":
        is_err = ev.get("is_error", False)
        turns = ev.get("num_turns", "?")
        cost = ev.get("total_cost_usd")
        dur_ms = ev.get("duration_ms") or 0
        cost_str = f"${cost:.4f}" if isinstance(cost, (int, float)) else "n/a"
        icon = f"{RED}❌ ERROR{RESET}" if is_err else f"{GREEN}✅ DONE{RESET}"
        out(f"{icon} | turns={turns} | cost={cost_str} | time={dur_ms/1000:.1f}s")
        continue

    # --- Agy (Antigravity CLI) stream-json format ---
    aev = ev.get("event", "")
    if aev == "init":
        info = ev.get("init", {}) or {}
        out(f"⚡ agy session started (model={info.get('model', 'unknown')})")
    elif aev == "step_update":
        su = ev.get("step_update", {}) or {}
        stype = su.get("step_type", "")
        state = su.get("state", "")
        if stype == "agent_response":
            delta = su.get("text_delta", "")
            if delta:
                agy_buf += delta
            if state == "DONE" and agy_buf.strip():
                out(f"💬 {agy_buf.strip().splitlines()[0][:180]}")
                agy_buf = ""
        elif stype and stype != "user_input":
            tool_name = su.get("tool_name") or stype
            if state in ("ACTIVE", "DONE"):
                out(f"🔧 {BOLD}{tool_name}{RESET} {DIM}({state.lower()}){RESET}")
    elif aev == "result":
        res = ev.get("result", {}) or {}
        status = res.get("status", "UNKNOWN")
        turns = res.get("num_turns", "?")
        dur = res.get("duration_seconds") or 0
        usage = res.get("usage") or {}
        toks = usage.get("total_tokens", "?")
        icon = f"{GREEN}✅ DONE{RESET}" if status == "SUCCESS" else f"{RED}❌ {status}{RESET}"
        out(f"{icon} | turns={turns} | tokens={toks} | time={dur:.1f}s")
__PY__
chmod +x .workflow/scripts/stream-pretty.py

# 5. .workflow/scripts/run-provider.sh (Unified Claude -> Agy automatic quota failover runner)
cat <<'__SH__' > .workflow/scripts/run-provider.sh
#!/usr/bin/env bash
set -uo pipefail
export PATH="/home/pj/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export TZ="Asia/Seoul"
export PYTHONUNBUFFERED=1

ROLE="${1:?role}"
PROVIDER="${2:?provider}"
MODEL="${3:?model}"
EFFORT="${4:?effort}"
FB_MODEL="${5:?fb_model}"
FB_EFFORT="${6:?fb_effort}"
ROLE_PROMPT_FILE="${7:?role_prompt}"
PROMPT_FILE="${8:?prompt_file}"
LOG_FILE="${9:?log_file}"

MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
RUNTIME="${MAIN_REPO}/.workflow-runtime"
COOLDOWN_FILE="${RUNTIME}/status/claude-cooldown.until"
TURN_OUT="/tmp/turn-${ROLE}-$$.out"
PROMPT_TEXT="$(cat "$PROMPT_FILE")"

run_agy() {
  local amodel="$1" aeffort="$2"
  local full_prompt
  full_prompt="$(cat "$ROLE_PROMPT_FILE")"$'\n\n'"---"$'\n\n'"${PROMPT_TEXT}"
  agy \
    --model "$amodel" \
    --effort "$aeffort" \
    --dangerously-skip-permissions \
    --disable-slash-commands \
    --output-format stream-json \
    --add-dir "$RUNTIME" \
    -p "$full_prompt" \
    2>&1 | tee -a "$LOG_FILE" | python3 "$MAIN_REPO/.workflow/scripts/stream-pretty.py" "${ROLE}:agy"
  return "${PIPESTATUS[0]}"
}

if [ "$PROVIDER" = "agy" ]; then
  run_agy "$MODEL" "$EFFORT"
  exit $?
fi

# Primary: Claude Code headless (-p) with autocompact & zero session persistence
claude -p \
  --model "$MODEL" \
  --effort "$EFFORT" \
  --autocompact 100k \
  --permission-mode bypassPermissions \
  --no-session-persistence \
  --output-format stream-json \
  --verbose \
  --disable-slash-commands \
  --no-chrome \
  --add-dir "$RUNTIME" \
  --append-system-prompt-file "$ROLE_PROMPT_FILE" \
  "$PROMPT_TEXT" \
  2>&1 | tee "$TURN_OUT" | tee -a "$LOG_FILE" | python3 "$MAIN_REPO/.workflow/scripts/stream-pretty.py" "${ROLE}:claude"
CLAUDE_RC="${PIPESTATUS[0]}"

# Detect Claude plan / rate / quota limit
LIMIT_HIT=0
if [ "$CLAUDE_RC" -ne 0 ] || grep -qiE '"is_error"\s*:\s*true' "$TURN_OUT" 2>/dev/null; then
  if grep -qiE 'rate[_ -]?limit|usage[_ -]?limit|hit your limit|limit reached|quota|too many requests|overloaded|credit balance|429' "$TURN_OUT" 2>/dev/null; then
    LIMIT_HIT=1
  fi
fi
rm -f "$TURN_OUT"

if [ "$LIMIT_HIT" -eq 1 ]; then
  # Set 10-minute cooldown for Claude and fail over immediately to agy
  python3 - "$COOLDOWN_FILE" <<'__PY__'
import sys, time
open(sys.argv[1], "w").write(str(int(time.time() + 600)))
__PY__
  echo -e "\033[1;33m[$(date +%H:%M:%S)] [${ROLE}] ⚡ Claude plan/rate limit detected! Setting 10m cooldown & failing over to agy (${FB_MODEL}/${FB_EFFORT})...\033[0m" | tee -a "$LOG_FILE"
  run_agy "$FB_MODEL" "$FB_EFFORT"
  exit $?
fi

exit "$CLAUDE_RC"
__SH__
chmod +x .workflow/scripts/run-provider.sh

# 6. .workflow/scripts/gen-context-map.sh (Ultra-compact repo file+line index to prevent wasteful discovery turns)
cat <<'__SH__' > .workflow/scripts/gen-context-map.sh
#!/usr/bin/env bash
set -euo pipefail
MAIN_REPO="/home/pj/dev/GDG_2026_Devfest_AFK"
OUT="${MAIN_REPO}/.workflow-runtime/context-map.txt"
cd "$MAIN_REPO"
{
  echo "# Repo Context Map (HEAD $(git rev-parse --short HEAD) · $(date '+%H:%M:%S KST'))"
  find src supabase fixtures tests -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.sql' -o -name '*.css' -o -name 'CLAUDE.md' \) 2>/dev/null \
    | sort \
    | xargs -r wc -l \
    | sed '$d' \
    | head -n 80
} > "$OUT.tmp"
mv -f "$OUT.tmp" "$OUT"
__SH__
chmod +x .workflow/scripts/gen-context-map.sh

# 7. Atomically upgrade worker-ralph.sh (Supports engine|ui|qa|backup-agy + Claude->Agy failover + context-map)
cat <<'__SH__' > .workflow/scripts/worker-ralph.sh.new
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

read -r WT_DIR BRANCH OWNED_REGEX DEFAULT_PROV < <(python3 - "$MAIN_REPO/.workflow/harness.json" "$ROLE" <<'__PY__'
import json, sys
h = json.load(open(sys.argv[1]))
r = h["roles"][sys.argv[2]]
print(r["worktree"], r["branch"], r["owned_regex"], r["default_provider"])
__PY__
)

mkdir -p "$QUEUE_DIR" "$DONE_DIR" "$FAIL_DIR" "${RUNTIME}/handoffs" "${RUNTIME}/logs" "${RUNTIME}/status" "${RUNTIME}/artifacts"

write_status() {
  local state="$1" task="$2" attempt="$3" provider="$4" model="$5" effort="$6" note="$7"
  local sha
  sha="$(git -C "$WT_DIR" rev-parse --short HEAD 2>/dev/null || echo none)"
  python3 - "$STATUS_FILE" "$ROLE" "$state" "$task" "$attempt" "$provider" "$model" "$effort" "$sha" "$note" <<'__PY__'
import json, sys
from datetime import datetime
path, role, state, task, attempt, provider, model, effort, sha, note = sys.argv[1:]
data = {
    "role": role,
    "state": state,
    "task": task,
    "attempt": int(attempt),
    "provider": provider,
    "model": model,
    "effort": effort,
    "commit": sha,
    "note": note[:240],
    "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S KST"),
}
with open(path, "w") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
__PY__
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

  if [ "$ROLE" = "qa" ]; then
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
write_status "idle" "none" 0 "$DEFAULT_PROV" "auto" "auto" "Ready for tasks"

LAST_IDLE_LOG=0
while true; do
  NEXT_TASK="$(find "$QUEUE_DIR" -maxdepth 1 -type f -name '*.md' | sort | head -n 1 || true)"
  if [ -z "$NEXT_TASK" ]; then
    NOW=$(date +%s)
    if [ $((NOW - LAST_IDLE_LOG)) -ge 45 ]; then
      echo "[$(date +%H:%M:%S)] [${ROLE}] 💤 IDLE (${DEFAULT_PROV}→agy ready) — queue/${ROLE}/"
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
  [ -f "${RUNTIME}/context-map.txt" ] && CTX_MAP="$(head -n 80 "${RUNTIME}/context-map.txt")"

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

    "$MAIN_REPO/.workflow/scripts/run-provider.sh" \
      "$ROLE" "$SEL_PROV" "$SEL_MODEL" "$SEL_EFFORT" "$FB_MODEL" "$FB_EFFORT" \
      "$ROLE_PROMPT" "$PROMPT_TMP" "$LOG_FILE"
    rm -f "$PROMPT_TMP"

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
__SH__
bash -n .workflow/scripts/worker-ralph.sh.new
chmod +x .workflow/scripts/worker-ralph.sh.new
mv -f .workflow/scripts/worker-ralph.sh.new .workflow/scripts/worker-ralph.sh

# 8. Atomically upgrade orchestrator.sh (4 workers incl. backup-agy + context-map + Claude/Agy health + failover repair)
cat <<'__SH__' > .workflow/scripts/orchestrator.sh.new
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
ROLES=("engine" "ui" "qa" "backup-agy")
MAX_FIX_RETRIES=3

mkdir -p "${RUNTIME}/status" "${RUNTIME}/logs" "${RUNTIME}/handoffs" "${RUNTIME}/artifacts"
cd "$MAIN_REPO"
"$MAIN_REPO/.workflow/scripts/gen-context-map.sh" || true

claude_health_badge() {
  if [ -f "$COOLDOWN_FILE" ]; then
    python3 - "$COOLDOWN_FILE" <<'__PY__'
import sys, time
try:
    rem = int(float(open(sys.argv[1]).read().strip()) - time.time())
    print(f"COOLDOWN ({rem}s → agy active)" if rem > 0 else "OK (backup: agy)")
except Exception:
    print("OK (backup: agy)")
__PY__
  else
    echo "OK (backup: agy)"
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
      python3 - "$sf" "$qcnt" "$dcnt" "$fcnt" <<'__PY__'
import json, sys
d = json.load(open(sys.argv[1]))
q, dn, fl = sys.argv[2], sys.argv[3], sys.argv[4]
prov = d.get("provider", "?")
mdl = d.get("model", "?")
eff = d.get("effort", "?")
print(f"  [{d['role']:10s}] {d['state']:7s} | {prov}:{mdl}/{eff:6s} | Q:{q} D:{dn} F:{fl} | {d['commit']} {d['task'][:26]}")
__PY__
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
    cat <<__EOF__ > "$pfile"
You are the CommonGround Integration Orchestrator on main (${MAIN_REPO}). Fix this merge conflict or build/E2E failure without dropping features. Verify npm run typecheck && npm run build pass.

Error output:
\`\`\`
${err_msg}
\`\`\`
