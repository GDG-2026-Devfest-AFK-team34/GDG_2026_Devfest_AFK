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

fb_model, fb_effort = a_prof["model"], a_prof["effort"]
for _ in range(max(0, ATTEMPT - 1)):
    fb_model, fb_effort = ESCALATE_AGY.get((fb_model, fb_effort), (fb_model, fb_effort))

print(f"{provider} {model} {effort} {diff} {fb_model} {fb_effort}")
