#!/usr/bin/env python3
import json
import sys
from datetime import datetime

ROLE = sys.argv[1] if len(sys.argv) > 1 else "agent"
COLORS = {
    "engine": "\033[36m",       # cyan
    "ui": "\033[35m",           # magenta
    "qa": "\033[33m",           # yellow
    "orchestrator": "\033[32m", # green
}
RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
RED = "\033[31m"
GREEN = "\033[32m"
C = COLORS.get(ROLE, "\033[34m")

def ts():
    return datetime.now().strftime("%H:%M:%S")

def out(msg):
    sys.stdout.write(f"{DIM}[{ts()}]{RESET} {C}{BOLD}[{ROLE}]{RESET} {msg}\n")
    sys.stdout.flush()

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
        model = ev.get("model", "unknown")
        out(f"🚀 session started (model={model})")
    elif etype == "assistant":
        msg = ev.get("message", {})
        for block in msg.get("content", []):
            btype = block.get("type")
            if btype == "tool_use":
                name = block.get("name", "tool")
                inp = block.get("input", {}) or {}
                hint = (
                    inp.get("file_path")
                    or inp.get("path")
                    or inp.get("command")
                    or inp.get("pattern")
                    or ""
                )
                if isinstance(hint, str):
                    hint = hint.replace("\n", " ")[:110]
                out(f"🔧 {BOLD}{name}{RESET} {DIM}{hint}{RESET}")
            elif btype == "text":
                text = (block.get("text") or "").strip()
                if text:
                    first = text.splitlines()[0][:180]
                    out(f"💬 {first}")
    elif etype == "result":
        is_err = ev.get("is_error", False)
        turns = ev.get("num_turns", "?")
        cost = ev.get("total_cost_usd")
        dur_ms = ev.get("duration_ms") or 0
        cost_str = f"${cost:.4f}" if isinstance(cost, (int, float)) else "n/a"
        dur_s = f"{dur_ms/1000:.1f}s"
        icon = f"{RED}❌ ERROR{RESET}" if is_err else f"{GREEN}✅ DONE{RESET}"
        out(f"{icon} | turns={turns} | cost={cost_str} | time={dur_s}")
