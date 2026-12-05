#!/usr/bin/env python3
import json
import sys
from datetime import datetime

LABEL = sys.argv[1] if len(sys.argv) > 1 else "agent"
ROLE = LABEL.split(":")[0]
COLORS = {
    "engine": "\033[36m",
    "ui": "\033[35m",
    "qa": "\033[33m",
    "backup-agy": "\033[34m",
    "orchestrator": "\033[32m",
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
