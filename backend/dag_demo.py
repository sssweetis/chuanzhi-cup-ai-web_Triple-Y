# -*- coding: utf-8 -*-
"""DAG 演示：正常、漏节点、漏前置、时序错误、遗漏注入。

用法：
    python dag_demo.py
    python dag_demo.py --case missing_node
"""
from __future__ import annotations

import argparse
import copy
import json
from datetime import datetime, timezone
from pathlib import Path

from dag_checker import check_dag

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "kaoyan_dag.json"
NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)


def load():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def cases():
    base = load()
    required = list(base["dag"]["required_node_ids"])
    all_done = list(required)

    missing_node = copy.deepcopy(base)
    missing_node["dag"]["nodes"] = [n for n in missing_node["dag"]["nodes"] if n["node_id"] != "n4"]

    missing_dep = copy.deepcopy(base)
    # 未完成网上报名 n2，却完成网上确认 n4
    done_missing_dep = ["n1", "n3", "n4"]

    temporal = copy.deepcopy(base)
    for n in temporal["dag"]["nodes"]:
        if n["node_id"] == "n5":
            n["not_before"] = "2027-01-01T00:00:00+08:00"

    return {
        "all_pass": (base, all_done),
        "missing_node": (missing_node, all_done),
        "missing_dependency": (base, done_missing_dep),
        "temporal": (temporal, all_done),
    }


def print_result(name, result):
    print("\n==", name, "==")
    print("is_valid:", result["is_valid"])
    print("next_action:", json.dumps(result.get("next_action"), ensure_ascii=False))
    if result["violations"]:
        print("violations:")
        for v in result["violations"]:
            print(" -", v.get("rule"), v.get("node_id"), v.get("message"))
    else:
        print("violations: none")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", choices=["all", "all_pass", "missing_node", "missing_dependency", "temporal"], default="all")
    args = parser.parse_args()
    data = cases()
    names = list(data) if args.case == "all" else [args.case]
    for name in names:
        matter, done = data[name]
        print_result(name, check_dag(matter, done, now=NOW))


if __name__ == "__main__":
    main()
