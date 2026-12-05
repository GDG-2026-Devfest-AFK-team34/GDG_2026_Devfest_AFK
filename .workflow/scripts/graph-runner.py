#!/usr/bin/env python3
"""
CommonGround Graph-Engineering DAG Orchestrator
Modeled after run-scoped execution graphs (.workflow-runtime/graph/runs/<run-id>/).
Watches DAG node dependencies, dispatches ready nodes into role queues with model/effort/provider
frontmatter, waits for Orchestrator merge into main, and unlocks downstream nodes automatically.
"""
import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime

MAIN_REPO = "/home/pj/dev/GDG_2026_Devfest_AFK"
RUNTIME = f"{MAIN_REPO}/.workflow-runtime"
GRAPH_FILE = sys.argv[1] if len(sys.argv) > 1 else f"{MAIN_REPO}/.workflow/graph/backend-mcp-dag.json"

def now_kst():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S KST")

def git_short_head():
    return subprocess.check_output(["git", "-C", MAIN_REPO, "rev-parse", "--short", "HEAD"], text=True).strip()

def branch_merged_into_main(branch):
    rc = subprocess.run(
        ["git", "-C", MAIN_REPO, "merge-base", "--is-ancestor", branch, "main"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    ).returncode
    return rc == 0

def main():
    os.environ["TZ"] = "Asia/Seoul"
    spec = json.load(open(GRAPH_FILE, encoding="utf-8"))
    run_id = sys.argv[2] if len(sys.argv) > 2 else f"{spec['graph_id']}-{git_short_head()}"
    run_dir = f"{RUNTIME}/graph/runs/{run_id}"
    os.makedirs(run_dir, exist_ok=True)
    state_file = f"{run_dir}/run-state.json"

    if os.path.exists(state_file):
        state = json.load(open(state_file, encoding="utf-8"))
    else:
        state = {
            "run_id": run_id,
            "graph_id": spec["graph_id"],
            "started_at": now_kst(),
            "nodes": {
                n["id"]: {
                    "id": n["id"],
                    "title": n["title"],
                    "role": n["role"],
                    "difficulty": n["difficulty"],
                    "provider": n.get("provider", "auto"),
                    "depends_on": n.get("depends_on", []),
                    "task_file": n["task_file"],
                    "queue_name": None,
                    "status": "pending",
                    "dispatched_at": None,
                    "completed_at": None,
                    "merge_required": n.get("merge_required", True),
                }
                for n in spec["nodes"]
            },
        }

    def save():
        tmp = state_file + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=2, ensure_ascii=False)
        os.replace(tmp, state_file)

    def render():
        print("\033[1;36m" + "=" * 72 + "\033[0m")
        print(f"\033[1;36m  GRAPH RUNNER :: {run_id}  ({now_kst()})\033[0m")
        print(f"  main HEAD: {git_short_head()}  |  run_dir: .workflow-runtime/graph/runs/{run_id}")
        print("\033[1;36m" + "-" * 72 + "\033[0m")
        icons = {"pending": "⏳", "dispatched": "🚀", "merging": "🔀", "done": "✅", "failed": "❌"}
        for n in spec["nodes"]:
            ns = state["nodes"][n["id"]]
            deps = ",".join(ns["depends_on"]) or "-"
            ic = icons.get(ns["status"], "•")
            print(f"  {ic} [{ns['id']:3s}] {ns['status']:10s} | {ns['role']:10s} ({ns['difficulty']:6s}/{ns['provider']:4s}) | deps:[{deps:6s}] | {ns['title']}")
        print("\033[1;36m" + "=" * 72 + "\033[0m", flush=True)

    save()
    render()
    tick = 0

    while True:
        changed = False
        nodes = state["nodes"]

        # 1. Check dispatched/merging nodes
        for nid, ns in nodes.items():
            role = ns["role"]
            qname = ns["queue_name"]
            if ns["status"] == "dispatched" and qname:
                done_path = f"{RUNTIME}/done/{role}/{qname}"
                fail_path = f"{RUNTIME}/failed/{role}/{qname}"
                if os.path.exists(done_path):
                    ns["status"] = "merging" if ns["merge_required"] else "done"
                    if ns["status"] == "done":
                        ns["completed_at"] = now_kst()
                    changed = True
                elif os.path.exists(fail_path):
                    ns["status"] = "failed"
                    ns["completed_at"] = now_kst()
                    changed = True
            if ns["status"] == "merging":
                branch = f"agent/{role}"
                if branch_merged_into_main(branch):
                    ns["status"] = "done"
                    ns["completed_at"] = now_kst()
                    with open(f"{run_dir}/{nid}.done.json", "w", encoding="utf-8") as f:
                        json.dump({"node": nid, "main_head": git_short_head(), "completed_at": ns["completed_at"]}, f, indent=2)
                    changed = True

        # 2. Dispatch ready pending nodes whose dependencies are ALL done
        for n in spec["nodes"]:
            ns = nodes[n["id"]]
            if ns["status"] != "pending":
                continue
            deps = ns["depends_on"]
            if all(nodes[d]["status"] == "done" for d in deps):
                role = ns["role"]
                src_task = f"{MAIN_REPO}/{ns['task_file']}"
                qname = f"dag-{run_id[:12]}-{n['id'].lower()}-{os.path.basename(src_task)}"
                dst = f"{RUNTIME}/queue/{role}/{qname}"
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                body = open(src_task, encoding="utf-8").read()
                fm = f"---\ndifficulty: {ns['difficulty']}\nprovider: {ns['provider']}\n---\n\n"
                with open(dst, "w", encoding="utf-8") as f:
                    f.write(fm + body)
                ns["queue_name"] = qname
                ns["status"] = "dispatched"
                ns["dispatched_at"] = now_kst()
                changed = True
                print(f"[{datetime.now().strftime('%H:%M:%S')}] [graph] 🚀 Dispatched {n['id']} → queue/{role}/{qname}", flush=True)

        if changed:
            save()
            render()
            tick = 0

        if all(ns["status"] == "done" for ns in nodes.values()):
            print(f"\n\033[1;32m🎉 GRAPH RUN {run_id} COMPLETE — ALL {len(nodes)} NODES PASSED & INTEGRATED!\033[0m", flush=True)
            break
        if any(ns["status"] == "failed" for ns in nodes.values()):
            failed_ids = [k for k, v in nodes.items() if v["status"] == "failed"]
            print(f"\n\033[1;31m🚨 GRAPH RUN {run_id} BLOCKED — failed nodes: {failed_ids}\033[0m", flush=True)

        if tick > 0 and tick % 12 == 0:
            render()
        tick += 1
        time.sleep(5)

if __name__ == "__main__":
    main()
