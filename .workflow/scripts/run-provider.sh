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

claude -p \
  --model "$MODEL" \
  --effort "$EFFORT" \
  --autocompact auto \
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

LIMIT_HIT=0
if [ "$CLAUDE_RC" -ne 0 ] || grep -qiE '"is_error"\s*:\s*true' "$TURN_OUT" 2>/dev/null; then
  if grep -qiE 'rate[_ -]?limit|usage[_ -]?limit|hit your limit|weekly limit|5-hour limit|quota exceeded|too many requests|overloaded_error|credit balance|http 429|status 429' "$TURN_OUT" 2>/dev/null; then
    LIMIT_HIT=1
  fi
fi
rm -f "$TURN_OUT"

THRASH_HIT=0
if [ "$LIMIT_HIT" -eq 0 ] && [ "$CLAUDE_RC" -ne 0 ]; then
  THRASH_HIT=1
fi
if [ "$LIMIT_HIT" -eq 1 ]; then
  python3 -c 'import sys, time; open(sys.argv[1], "w").write(str(int(time.time() + 600)))' "$COOLDOWN_FILE"
  echo -e "\033[1;33m[$(date +%H:%M:%S)] [${ROLE}] ⚡ Claude limit hit → 10m cooldown + FAILOVER to agy (${FB_MODEL}/${FB_EFFORT})\033[0m" | tee -a "$LOG_FILE"
  run_agy "$FB_MODEL" "$FB_EFFORT"
  exit $?
fi

if [ "$THRASH_HIT" -eq 1 ]; then
  echo -e "\033[1;33m[$(date +%H:%M:%S)] [${ROLE}] 🔁 Claude turn error (non-quota) → single-turn fallback to agy (${FB_MODEL}/${FB_EFFORT})\033[0m" | tee -a "$LOG_FILE"
  run_agy "$FB_MODEL" "$FB_EFFORT"
  exit $?
fi

exit "$CLAUDE_RC"
