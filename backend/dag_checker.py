# -*- coding: utf-8 -*-
"""国赛 DAG 校验适配层。A 提供正式规则时可替换本文件，HTTP 契约保持不变。"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable, List, Optional


def _dep_id(dep) -> Optional[str]:
    if isinstance(dep, str):
        return dep
    if isinstance(dep, dict):
        return dep.get("step_id") or dep.get("id") or dep.get("node_id")
    return None


def _nodes(matter: dict) -> List[dict]:
    dag = matter.get("dag") if isinstance(matter, dict) else None
    if isinstance(dag, dict) and isinstance(dag.get("nodes"), list):
        return [n for n in dag["nodes"] if isinstance(n, dict) and (n.get("node_id") or n.get("id"))]
    result = []
    for step in (matter or {}).get("step_list") or []:
        if not isinstance(step, dict):
            continue
        node_id = step.get("step_id") or step.get("id")
        if not node_id:
            continue
        deps = step.get("dependencies") or step.get("depends_on") or []
        result.append({
            "node_id": node_id,
            "title": step.get("title") or step.get("action") or node_id,
            "required": step.get("required", True),
            "dependencies": [_dep_id(d) for d in deps if _dep_id(d)],
            "order": step.get("order", len(result) + 1),
            "not_before": step.get("not_before"),
        })
    return result


def _timestamp(value) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def check_dag(matter: dict, done_node_ids: Iterable[str]) -> dict:
    """返回节点覆盖、依赖闭包、时序与循环依赖检查。"""
    nodes = _nodes(matter or {})
    node_map = {str(n.get("node_id") or n.get("id")): n for n in nodes}
    done = {str(x).strip() for x in (done_node_ids or []) if str(x).strip()}
    violations = []

    required_ids = []
    dag = (matter or {}).get("dag") if isinstance(matter, dict) else None
    if isinstance(dag, dict):
        required_ids = [str(x) for x in (dag.get("required_node_ids") or [])]
    for node_id in required_ids:
        if node_id not in node_map:
            violations.append({"rule": "node_coverage", "node_id": node_id,
                               "message": "缺少必办节点：%s" % node_id})

    for node_id, node in node_map.items():
        deps = [str(d) for d in node.get("dependencies", []) if d]
        for dep in deps:
            if dep not in node_map:
                violations.append({"rule": "dependency_closure", "node_id": node_id,
                                   "message": "依赖节点不存在：%s" % dep})
            elif node_id in done and dep not in done:
                violations.append({"rule": "dependency_closure", "node_id": node_id,
                                   "message": "前置未完成：%s" % dep})

        not_before = _timestamp(node.get("not_before"))
        if node_id in done and not_before and datetime.now(timezone.utc) < not_before:
            violations.append({"rule": "temporal_constraint", "node_id": node_id,
                               "message": "尚未到达允许办理时间：%s" % node.get("not_before")})

    visiting, visited, cycle_nodes = set(), set(), set()

    def visit(node_id: str):
        if node_id in visiting:
            cycle_nodes.add(node_id)
            return
        if node_id in visited:
            return
        visiting.add(node_id)
        for dep in node_map.get(node_id, {}).get("dependencies", []):
            dep = str(dep)
            if dep in node_map:
                visit(dep)
        visiting.remove(node_id)
        visited.add(node_id)

    for node_id in node_map:
        visit(node_id)
    if cycle_nodes:
        for node_id in sorted(cycle_nodes):
            violations.append({"rule": "dependency_closure", "node_id": node_id,
                               "message": "检测到循环依赖"})

    next_action = None
    candidates = [n for n in nodes if str(n.get("node_id") or n.get("id")) not in done and n.get("required", True)]
    candidates.sort(key=lambda n: (n.get("order", 9999), str(n.get("node_id") or "")))
    for node in candidates:
        node_id = str(node.get("node_id") or node.get("id"))
        deps = [str(d) for d in node.get("dependencies", []) if d]
        if all(dep in done and dep in node_map for dep in deps):
            next_action = {"node_id": node_id, "title": node.get("title") or node_id}
            break

    return {"is_valid": not violations, "violations": violations, "next_action": next_action}