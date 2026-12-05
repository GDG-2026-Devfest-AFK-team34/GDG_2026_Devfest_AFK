#!/usr/bin/env python3
"""Resolve Claude CLI --model and --effort from role, task difficulty, frontmatter, and retry attempt."""
import re
import sys

ROLE = sys.argv[1] if len(sys.argv) > 1 else "engine"
TASK_FILE = sys.argv[2] if len(sys.argv) > 2 else ""
ATTEMPT = int(sys.argv[3]) if len(sys.argv) > 3 else 1

# Role default difficulties when not explicitly declared in task frontmatter
ROLE_DEFAULT_DIFF = {
    "engine": "hard",
    "ui": "medium",
    "qa": "medium",
    "orchestrator": "hard",
    "scout": "easy",
    "docs": "easy",
}

# Difficulty -> (model, effort) for attempt 1
DIFF_TABLE = {
    "easy":     ("haiku",  "low"),
    "medium":   ("sonnet", "medium"),
    "hard":     ("opus",   "high"),
    "critical": ("opus",   "xhigh"),
}

# Escalation ladder on Ralph retries (attempt 2, 3)
ESCALATE = {
    ("haiku",  "low"):    ("sonnet", "medium"),
    ("sonnet", "low"):    ("sonnet", "medium"),
    ("sonnet", "medium"): ("sonnet", "high"),
    ("sonnet", "high"):   ("opus",   "high"),
    ("opus",   "medium"): ("opus",   "high"),
    ("opus",   "high"):   ("opus",   "xhigh"),
    ("opus",   "xhigh"):  ("opus",   "xhigh"),
}

fm_model = ""
fm_effort = ""
fm_diff = ""

if TASK_FILE:
    try:
        text = open(TASK_FILE, encoding="utf-8").read()
        m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
        if m:
            for line in m.group(1).splitlines():
                kv = re.match(r"^\s*([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$", line)
                if not kv:
                    continue
                k, v = kv.group(1).lower(), kv.group(2).strip().strip("\"'").lower()
                if k == "model":
                    fm_model = v
                elif k == "effort":
                    fm_effort = v
                elif k == "difficulty":
                    fm_diff = v
    except FileNotFoundError:
        pass

diff = fm_diff if fm_diff in DIFF_TABLE else ROLE_DEFAULT_DIFF.get(ROLE, "medium")
model, effort = DIFF_TABLE[diff]

if fm_model:
    model = fm_model
if fm_effort:
    effort = fm_effort

# Escalate automatically on retry attempts (attempt >= 2)
for _ in range(max(0, ATTEMPT - 1)):
    model, effort = ESCALATE.get((model, effort), (model, effort))

print(f"{model} {effort} {diff}")
