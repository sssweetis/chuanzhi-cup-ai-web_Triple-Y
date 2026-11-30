# -*- coding: utf-8 -*-
"""国赛 DAG 校验器（A 侧正式实现）。

HTTP 契约保持不变：
    check_dag(matter, done_node_ids) -> {
        is_valid, nodes, edges, violations, next_action
    }

支持两种数据来源：
1. matter["dag"]：显式 DAG（推荐，可带 required_node_ids / edges / not_before / due_at）。
2. matter["step_list"]：兼容现有 Matter，自动把步骤转换为 DAG。

三条核心规则：
- node_coverage：必办节点必须全部出现在完成/计划完成集合；
- dependency_closure：完成 v 之前，pred(v) 必须完成；
- temporal_constraint：not_before、deadline、边上的最短等待期。

说明：检查器只能验证“给定 DAG + 完成集”的一致性，不能保证 LLM 抽取本身
没有漏掉原文里的节点；抽取漏项仍需要原文出处和人工确认兜底。
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, Iterable, List, Optional, Set, Tuple


RULE_COVERAGE = "node_coverage"
RULE_CLOSURE = "dependency_closure"
RULE_TEMPORAL = "temporal_constraint"


def _dep_id(dep) -> Optional[str]:
    if isinstance(dep, str):
        return dep
    if isinstance(dep, dict):
        return dep.get("node_id") or dep.get("step_id") or dep.get("id") or dep.get("from")
    return None


def _as_list(value) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _timestamp(value) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def _node_id(node: dict, index: int = 0) -> str:
    return str(node.get("node_id") or node.get("step_id") or node.get("id") or f"node_{index + 1}")


def _edge_from_dep(dep) -> dict:
    if isinstance(dep, dict):
        minutes = dep.get("min_wait_minutes")
        seconds = dep.get("min_wait_seconds")
        if minutes is not None:
            wait_seconds = int(float(minutes) * 60)
        else:
            wait_seconds = int(float(seconds)) if seconds is not None else 0
        return {
            "from": _dep_id(dep),
            "to": None,
            "type": dep.get("type") or dep.get("dependency_type") or "finish_to_start",
            "min_wait_seconds": wait_seconds,
            "min_wait_minutes": minutes,
            "label": dep.get("label") or dep.get("note") or "",
        }
    return {"from": str(dep) if dep else None, "to": None,
            "type": "finish_to_start", "min_wait_seconds": 0, "label": ""}


def _normalize_node(raw: dict, index: int) -> dict:
    node_id = _node_id(raw, index)
    deps = []
    for dep in _as_list(raw.get("dependencies") or raw.get("depends_on")):
        dep_id = _dep_id(dep)
        if dep_id:
            deps.append(_edge_from_dep(dep))
    return {
        "node_id": node_id,
        "title": raw.get("title") or raw.get("action") or raw.get("name") or node_id,
        "required": bool(raw.get("required", True)),
        "order": raw.get("order", index + 1),
        "status": raw.get("status") or "pending",
        "dependencies": deps,
        "not_before": raw.get("not_before") or raw.get("available_at"),
        "due_at": raw.get("due_at") or raw.get("deadline"),
        "completed_at": raw.get("completed_at") or raw.get("done_at"),
        "source_ref": raw.get("source_ref") or {},
        "blocked_reason": raw.get("blocked_reason") or "",
        "is_suggestion": bool(raw.get("is_suggestion", False)),
    }


def _build_from_step_list(matter: dict) -> Tuple[List[dict], List[str]]:
    raw_steps = []
    for step in _as_list((matter or {}).get("step_list")):
        if isinstance(step, dict):
            raw_steps.append(step)
    nodes = []
    for i, step in enumerate(raw_steps):
        # 建议步骤不进入“必办节点”，避免把模型补充当成原文要求
        if step.get("is_suggestion"):
            continue
        nodes.append(_normalize_node(step, i))
    required = [n["node_id"] for n in nodes if n.get("required", True)]
    return nodes, required


def _build_from_explicit_dag(dag: dict) -> Tuple[List[dict], List[str]]:
    raw_nodes = _as_list((dag or {}).get("nodes"))
    nodes = [_normalize_node(n, i) for i, n in enumerate(raw_nodes) if isinstance(n, dict)]

    # 显式 edges 也可以表达依赖；合并到节点的 dependencies 中
    by_id = {n["node_id"]: n for n in nodes}
    seen_edges = set()
    for node in nodes:
        for dep in node.get("dependencies", []):
            seen_edges.add((dep.get("from"), node["node_id"]))
    for edge in _as_list((dag or {}).get("edges")):
        if not isinstance(edge, dict):
            continue
        src = edge.get("from") or edge.get("source") or edge.get("parent")
        dst = edge.get("to") or edge.get("target") or edge.get("child")
        if not src or not dst or str(dst) not in by_id:
            continue
        key = (str(src), str(dst))
        if key in seen_edges:
            continue
        seen_edges.add(key)
        by_id[str(dst)]["dependencies"].append({
            "from": str(src),
            "to": str(dst),
            "type": edge.get("type") or "finish_to_start",
            "min_wait_seconds": edge.get("min_wait_seconds") or 0,
            "min_wait_minutes": edge.get("min_wait_minutes"),
            "label": edge.get("label") or edge.get("note") or "",
        })

    required_ids = [str(x) for x in _as_list(dag.get("required_node_ids"))]
    if not required_ids:
        required_ids = [n["node_id"] for n in nodes if n.get("required", True)]
    return nodes, required_ids


def _extract_graph(matter: dict) -> Tuple[List[dict], List[str]]:
    if isinstance(matter, dict) and isinstance(matter.get("dag"), dict):
        return _build_from_explicit_dag(matter["dag"])
    return _build_from_step_list(matter or {})


def _blocked_reason(node: dict, done: Set[str], node_map: Dict[str, dict]) -> str:
    for dep in node.get("dependencies", []):
        dep_id = _dep_id(dep)
        if not dep_id:
            continue
        if dep_id not in node_map:
            return f"前置节点不存在：{dep_id}"
        if dep_id not in done:
            return f"前置未完成：{node_map[dep_id].get('title') or dep_id}"
    return ""


def build_dag(matter: dict) -> dict:
    """把 Matter 转成可持久化到前端的 DAG 数据。

    优先保留显式 dag；没有时从 step_list 构建。
    注意：这里只做结构转换，不负责从原文“发现”节点；节点抽取仍由 LLM +
    原文出处负责。
    """
    nodes, required_ids = _extract_graph(matter or {})
    edges = []
    for node in nodes:
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if not dep_id:
                continue
            edges.append({
                "from": dep_id,
                "to": node["node_id"],
                "type": dep.get("type") or "finish_to_start",
                "min_wait_seconds": dep.get("min_wait_seconds") or 0,
                "min_wait_minutes": dep.get("min_wait_minutes"),
                "label": dep.get("label") or "",
            })
    # 给 /api/analyze-url 的 matter.dag 也补 B 已使用的兼容别名
    for node in nodes:
        node["id"] = node.get("node_id")
        node["blockedReason"] = node.get("blocked_reason") or ""
    for edge in edges:
        edge["source"] = edge.get("from")
        edge["target"] = edge.get("to")
    return {"required_node_ids": required_ids, "nodes": nodes, "edges": edges}


def attach_dag(matter: dict) -> dict:
    """给 Matter 补上 dag 字段；已有 dag 不覆盖。"""
    if isinstance(matter, dict) and not isinstance(matter.get("dag"), dict):
        matter["dag"] = build_dag(matter)
    return matter


def check_dag(matter: dict, done_node_ids: Iterable[str], now: Optional[datetime] = None) -> dict:
    """校验 DAG，并返回前端可直接画图的节点/边。

    参数:
        matter: 已解析的 Matter（含 dag 或 step_list）
        done_node_ids: 用户已完成/计划完成的节点 ID
        now: 可选，测试时注入当前时间；生产默认 UTC now
    """
    nodes, required_ids = _extract_graph(matter or {})
    node_map = {n["node_id"]: n for n in nodes}
    done = {str(x).strip() for x in (done_node_ids or []) if str(x).strip()}
    now = now or datetime.now(timezone.utc)

    violations: List[dict] = []

    # 规则 1：节点覆盖。required 节点必须存在于图，并且出现在完成/计划完成集中。
    for node_id in required_ids:
        nid = str(node_id)
        if nid not in node_map:
            violations.append({
                "rule": RULE_COVERAGE,
                "node_id": nid,
                "message": f"缺少必办节点：{nid}",
            })
        elif nid not in done:
            violations.append({
                "rule": RULE_COVERAGE,
                "node_id": nid,
                "message": f"必办节点尚未完成：{node_map[nid].get('title') or nid}",
            })

    # 规则 2：依赖闭包。完成节点 v 时，所有 pred(v) 必须已完成；缺失/环也在这里报。
    for node in nodes:
        nid = node["node_id"]
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if not dep_id:
                continue
            if dep_id not in node_map:
                violations.append({
                    "rule": RULE_CLOSURE,
                    "node_id": nid,
                    "message": f"依赖节点不存在：{dep_id}",
                })
            elif nid in done and dep_id not in done:
                violations.append({
                    "rule": RULE_CLOSURE,
                    "node_id": nid,
                    "message": f"前置未完成：{node_map[dep_id].get('title') or dep_id}",
                })

    # 环检测
    visiting: Set[str] = set()
    visited: Set[str] = set()
    cycle_nodes: Set[str] = set()

    def visit(nid: str) -> None:
        if nid in visiting:
            cycle_nodes.add(nid)
            return
        if nid in visited:
            return
        visiting.add(nid)
        for dep in node_map.get(nid, {}).get("dependencies", []):
            dep_id = _dep_id(dep)
            if dep_id and dep_id in node_map:
                visit(dep_id)
        visiting.remove(nid)
        visited.add(nid)

    for nid in node_map:
        visit(nid)
    for nid in sorted(cycle_nodes):
        violations.append({
            "rule": RULE_CLOSURE,
            "node_id": nid,
            "message": "检测到循环依赖",
        })

    # 规则 3：时序约束。
    for node in nodes:
        nid = node["node_id"]
        not_before = _timestamp(node.get("not_before"))
        due_at = _timestamp(node.get("due_at"))
        completed_at = _timestamp(node.get("completed_at"))

        if nid in done and not_before and now < not_before:
            violations.append({
                "rule": RULE_TEMPORAL,
                "node_id": nid,
                "message": f"尚未到达允许办理时间：{node.get('not_before')}",
            })
        if nid in done and due_at and completed_at and completed_at > due_at:
            violations.append({
                "rule": RULE_TEMPORAL,
                "node_id": nid,
                "message": f"完成时间已超过截止时间：{node.get('due_at')}",
            })
        if nid not in done and due_at and now > due_at:
            violations.append({
                "rule": RULE_TEMPORAL,
                "node_id": nid,
                "message": f"已过截止时间仍未完成：{node.get('due_at')}",
            })

        # 边上的最短等待期：node 完成时间 >= 前置完成时间 + wait
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if not dep_id or dep_id not in node_map:
                continue
            wait = dep.get("min_wait_seconds")
            if wait is None and dep.get("min_wait_minutes") is not None:
                wait = float(dep["min_wait_minutes"]) * 60
            if wait is None:
                wait = 0
            try:
                wait = int(float(wait))
            except (TypeError, ValueError):
                wait = 0
            if wait <= 0:
                continue
            dep_node = node_map[dep_id]
            dep_done_at = _timestamp(dep_node.get("completed_at"))
            if nid in done and completed_at and dep_done_at:
                delta = (completed_at - dep_done_at).total_seconds()
                if delta < wait:
                    violations.append({
                        "rule": RULE_TEMPORAL,
                        "node_id": nid,
                        "message": f"未满足最短等待期：需等待 {wait // 60} 分钟",
                    })

    # 补充：去重（同一节点/规则/原因可能出现多次）
    seen = set()
    unique_violations = []
    for v in violations:
        key = (v.get("rule"), v.get("node_id"), v.get("message"))
        if key not in seen:
            seen.add(key)
            unique_violations.append(v)

    # 节点状态 + 前端画图所需 edges
    out_nodes = []
    edges = []
    for node in nodes:
        nid = node["node_id"]
        is_done = nid in done
        reason = "" if is_done else _blocked_reason(node, done, node_map)
        status = "done" if is_done else ("blocked" if reason else "ready")
        out = {k: v for k, v in node.items() if k != "dependencies"}
        out["status"] = status
        out["blocked_reason"] = reason
        # B 当前 mock 使用 id/blockedReason 命名；后端同时给别名，减少前端改动
        out["id"] = nid
        out["blockedReason"] = reason
        out_nodes.append(out)
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if dep_id:
                edges.append({
                    "from": dep_id,
                    "to": nid,
                    "source": dep_id,
                    "target": nid,
                    "type": dep.get("type") or "finish_to_start",
                    "min_wait_seconds": dep.get("min_wait_seconds") or 0,
                    "min_wait_minutes": dep.get("min_wait_minutes"),
                    "label": dep.get("label") or "",
                })

    # 下一步：优先必办、未完成、前置已完成的节点；没有 ready 则返回第一个阻塞节点
    candidates = [n for n in out_nodes if n["node_id"] not in done and n.get("required", True)]
    ready = [n for n in candidates if n["status"] == "ready"]
    pool = ready or candidates
    pool.sort(key=lambda n: (n.get("order", 9999), n["node_id"]))
    next_action = None
    if pool:
        n = pool[0]
        next_action = {
            "node_id": n["node_id"],
            "title": f"先完成{n.get('title') or n['node_id']}",
            "reason": n.get("blocked_reason") or "前置已完成，可以开始",
            "status": n["status"],
            "source_ref": n.get("source_ref") or {},
        }

    return {
        "is_valid": not unique_violations,
        "nodes": out_nodes,
        "edges": edges,
        "violations": unique_violations,
        "next_action": next_action,
    }

