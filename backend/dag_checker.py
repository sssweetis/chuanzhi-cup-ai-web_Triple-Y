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


def _apply_extra_edges(nodes: List[dict], extra_edges) -> None:
    """把场景/领域隐性依赖合并进节点依赖。支持 [[from,to], ...] 或 [{from,to}]。"""
    if not extra_edges:
        return
    by_id = {n["node_id"]: n for n in nodes}
    for edge in _as_list(extra_edges):
        if isinstance(edge, dict):
            src = edge.get("from") or edge.get("source")
            dst = edge.get("to") or edge.get("target")
        elif isinstance(edge, (list, tuple)) and len(edge) >= 2:
            src, dst = edge[0], edge[1]
        else:
            continue
        src, dst = str(src or ""), str(dst or "")
        if not src or not dst or src not in by_id or dst not in by_id:
            continue
        node = by_id[dst]
        if any(_dep_id(dep) == src for dep in node.get("dependencies", [])):
            continue
        node["dependencies"].append({
            "from": src,
            "to": dst,
            "type": "finish_to_start",
            "min_wait_seconds": 0,
            "min_wait_minutes": None,
            "label": "隐性依赖（场景）",
        })


def _fault_reason(node: dict, done: Set[str], node_map: Dict[str, dict],
                  blocked: Set[str], removed: Set[str], reasons: Dict[str, str]) -> str:
    """带场景阻断/移除的阻塞原因，优先级高于普通前置未完成。"""
    nid = node["node_id"]
    if nid in removed:
        return "场景移除：%s" % (reasons.get(nid) or "节点被移除")
    if nid in blocked:
        return "场景阻断：%s" % (reasons.get(nid) or "节点被阻断")
    for dep in node.get("dependencies", []):
        dep_id = _dep_id(dep)
        if not dep_id:
            continue
        if dep_id in removed:
            return "前置被移除：%s（%s）" % (
                node_map.get(dep_id, {}).get("title") or dep_id,
                reasons.get(dep_id) or "已移除",
            )
        if dep_id in blocked:
            return "前置被阻断：%s（%s）" % (
                node_map.get(dep_id, {}).get("title") or dep_id,
                reasons.get(dep_id) or "已阻断",
            )
        if dep_id in node_map and dep_id not in done:
            return "前置未完成：%s" % (node_map[dep_id].get("title") or dep_id)
    return ""


def _ancestors(node_id: str, node_map: Dict[str, dict]) -> Set[str]:
    seen: Set[str] = set()
    stack = [_dep_id(dep) for dep in node_map.get(node_id, {}).get("dependencies", [])]
    while stack:
        dep_id = stack.pop()
        if not dep_id or dep_id in seen or dep_id not in node_map:
            continue
        seen.add(dep_id)
        stack.extend(_dep_id(dep) for dep in node_map[dep_id].get("dependencies", []))
    return seen


def _dependents_map(nodes: List[dict]) -> Dict[str, List[str]]:
    dependents: Dict[str, List[str]] = {}
    for node in nodes:
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if dep_id:
                dependents.setdefault(dep_id, []).append(node["node_id"])
    return dependents


def _shortest_path(src: str, dst: str, dependents: Dict[str, List[str]]) -> List[str]:
    if src == dst:
        return [src]
    queue = [[src]]
    seen = {src}
    while queue:
        path = queue.pop(0)
        for nxt in dependents.get(path[-1], []):
            if nxt in seen:
                continue
            new_path = path + [nxt]
            if nxt == dst:
                return new_path
            seen.add(nxt)
            queue.append(new_path)
    return []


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
    return {"required_node_ids": required_ids, "nodes": nodes, "edges": edges}


def attach_dag(matter: dict) -> dict:
    """给 Matter 补上 dag 字段；已有 dag 不覆盖。"""
    if isinstance(matter, dict) and not isinstance(matter.get("dag"), dict):
        matter["dag"] = build_dag(matter)
    return matter


def check_dag(matter: dict, done_node_ids: Iterable[str], now: Optional[datetime] = None,
              blocked_node_ids: Optional[Iterable[str]] = None,
              removed_node_ids: Optional[Iterable[str]] = None,
              reasons: Optional[Dict[str, str]] = None,
              extra_edges=None) -> dict:
    """校验 DAG，并返回前端可直接画图的节点/边。

    在原有三规则基础上增加“场景”能力：
    - blocked_node_ids：场景中明确不可行的节点（如居住证年限不足）；
    - removed_node_ids：场景中被移除的节点；
    - reasons：节点 -> 人类可读原因；
    - extra_edges：场景/领域隐性依赖（如 居住证/社保 -> 网上确认）。

    额外返回：
    - infeasible_subset：最小不可行子集（删除法最小化）；
    - affected_paths：从故障节点到被阻断必办节点的路径；
    - explanation：一句可直接展示给用户的解释。
    """
    nodes, required_ids = _extract_graph(matter or {})
    _apply_extra_edges(nodes, extra_edges)
    node_map = {n["node_id"]: n for n in nodes}
    done = {str(x).strip() for x in (done_node_ids or []) if str(x).strip()}
    blocked = {str(x).strip() for x in (blocked_node_ids or []) if str(x).strip()} & set(node_map)
    removed = {str(x).strip() for x in (removed_node_ids or []) if str(x).strip()} & set(node_map)
    reasons = {str(k): str(v) for k, v in (reasons or {}).items()}
    faults = blocked | removed
    # 场景节点不能同时算已完成
    done = done - faults
    now = now or datetime.now(timezone.utc)

    # 每个节点受哪个场景故障影响：用于把“前置被阻断”写清楚
    fault_roots: Dict[str, str] = {}
    for node in nodes:
        nid = node["node_id"]
        roots = [f for f in faults if f == nid or f in _ancestors(nid, node_map)]
        if roots:
            root = sorted(roots)[0]
            fault_roots[nid] = reasons.get(root) or ("场景移除" if root in removed else "场景阻断")

    violations: List[dict] = []
    seen = set()

    def add(rule: str, node_id: str, message: str, severity: str = "error", **extra) -> None:
        key = (rule, str(node_id), message)
        if key in seen:
            return
        seen.add(key)
        item = {"rule": rule, "node_id": str(node_id), "message": message, "severity": severity}
        item.update(extra)
        violations.append(item)

    # 规则 1：节点覆盖
    for raw_id in required_ids:
        nid = str(raw_id)
        if nid in removed:
            add(RULE_COVERAGE, nid, "缺少必办节点：%s（场景移除：%s）" % (
                node_map.get(nid, {}).get("title") or nid, reasons.get(nid) or "已移除"))
        elif nid in blocked:
            add(RULE_COVERAGE, nid, "必办节点被阻断：%s（%s）" % (
                node_map.get(nid, {}).get("title") or nid, reasons.get(nid) or "已阻断"))
        elif nid not in node_map:
            add(RULE_COVERAGE, nid, "缺少必办节点：%s" % nid)
        elif nid not in done:
            if nid in fault_roots:
                add(RULE_COVERAGE, nid, "必办节点被阻断：%s（%s）" % (
                    node_map[nid].get("title") or nid, fault_roots[nid]))
            else:
                add(RULE_COVERAGE, nid, "必办节点尚未完成：%s" % (node_map[nid].get("title") or nid))

    # 规则 2：依赖闭包
    for node in nodes:
        nid = node["node_id"]
        for dep in node.get("dependencies", []):
            dep_id = _dep_id(dep)
            if not dep_id:
                continue
            if dep_id not in node_map:
                add(RULE_CLOSURE, nid, "依赖节点不存在：%s" % dep_id)
            elif nid in done and dep_id not in done:
                if dep_id in removed:
                    add(RULE_CLOSURE, nid, "已完成后置，但前置被移除：%s（%s）" % (
                        node_map[dep_id].get("title") or dep_id,
                        fault_roots.get(dep_id) or reasons.get(dep_id) or "已移除"))
                elif dep_id in blocked:
                    add(RULE_CLOSURE, nid, "已完成后置，但前置被阻断：%s（%s）" % (
                        node_map[dep_id].get("title") or dep_id,
                        fault_roots.get(dep_id) or reasons.get(dep_id) or "已阻断"))
                else:
                    add(RULE_CLOSURE, nid, "前置未完成：%s" % (node_map[dep_id].get("title") or dep_id))
            elif nid not in done and (dep_id in removed or dep_id in blocked):
                add(RULE_CLOSURE, nid, "前置被阻断：%s（%s）" % (
                    node_map[dep_id].get("title") or dep_id,
                    fault_roots.get(dep_id) or reasons.get(dep_id) or ("已移除" if dep_id in removed else "已阻断")))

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
        add(RULE_CLOSURE, nid, "检测到循环依赖")

    # 规则 3：时序约束
    for node in nodes:
        nid = node["node_id"]
        not_before = _timestamp(node.get("not_before"))
        due_at = _timestamp(node.get("due_at"))
        completed_at = _timestamp(node.get("completed_at"))

        if nid in done and not_before and now < not_before:
            add(RULE_TEMPORAL, nid, "尚未到达允许办理时间：%s" % node.get("not_before"))
        if nid in done and due_at and completed_at and completed_at > due_at:
            add(RULE_TEMPORAL, nid, "完成时间已超过截止时间：%s" % node.get("due_at"))
        if nid not in done and due_at and now > due_at:
            add(RULE_TEMPORAL, nid, "已过截止时间仍未完成：%s" % node.get("due_at"))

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
                    add(RULE_TEMPORAL, nid, "未满足最短等待期：需等待 %d 分钟" % (wait // 60))

    # 节点状态 + edges
    out_nodes: List[dict] = []
    edges: List[dict] = []
    for node in nodes:
        nid = node["node_id"]
        is_done = nid in done
        if is_done:
            status, reason = "done", ""
        elif nid in removed or nid in blocked:
            status, reason = "blocked", _fault_reason(node, done, node_map, blocked, removed, reasons)
        else:
            reason = _fault_reason(node, done, node_map, blocked, removed, reasons)
            status = "blocked" if reason else "ready"
        out = {k: v for k, v in node.items() if k != "dependencies"}
        out["status"] = status
        out["blocked_reason"] = reason
        out["id"] = nid
        out["blockedReason"] = reason
        # 场景影响范围包含“故障源 + 下游级联节点”：
        # 下游也要标成 scenario_state=blocked，前端才能把整条级联路径标红。
        in_fault_scope = nid in fault_roots
        out["scenario_state"] = "removed" if nid in removed else ("blocked" if in_fault_scope else "")
        out["scenario_reason"] = fault_roots.get(nid, "")
        out["scenario_fault"] = nid in removed or nid in blocked
        out["removed"] = nid in removed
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

    # 最小不可行子集（删除法）
    def is_infeasible(fault_set: Set[str]) -> bool:
        for node in nodes:
            nid = node["node_id"]
            if nid in done:
                continue
            if not node.get("required", True):
                continue
            if nid in fault_set or (_ancestors(nid, node_map) & fault_set):
                return True
        return False

    minimal: Set[str] = set()
    if faults and is_infeasible(faults):
        minimal = set(faults)
        for fault_id in sorted(faults):
            trial = minimal - {fault_id}
            if is_infeasible(trial):
                minimal = trial

    infeasible_subset = []
    for fault_id in sorted(minimal):
        infeasible_subset.append({
            "node_id": fault_id,
            "title": node_map.get(fault_id, {}).get("title") or fault_id,
            "kind": "removed" if fault_id in removed else "blocked",
            "reason": reasons.get(fault_id) or ("场景移除" if fault_id in removed else "场景阻断"),
        })

    # 受影响路径
    dependents = _dependents_map(nodes)
    blocked_targets: List[str] = []
    for node in nodes:
        nid = node["node_id"]
        if nid in done or not node.get("required", True):
            continue
        if nid in minimal or (_ancestors(nid, node_map) & minimal):
            blocked_targets.append(nid)

    affected_paths = []
    seen_paths = set()
    for fault_id in sorted(minimal):
        for target in blocked_targets:
            if fault_id == target:
                continue
            path = _shortest_path(fault_id, target, dependents)
            if not path:
                continue
            key = (fault_id, target)
            if key in seen_paths:
                continue
            seen_paths.add(key)
            affected_paths.append({
                "from": fault_id,
                "to": target,
                "path": path,
                "titles": [node_map.get(x, {}).get("title") or x for x in path],
                "rule": RULE_COVERAGE if fault_id == target else RULE_CLOSURE,
            })

    explanation = ""
    if minimal:
        downstream = [target for target in blocked_targets if target not in minimal]
        target_pool = downstream or blocked_targets
        target_titles = []
        for target in target_pool:
            title = node_map.get(target, {}).get("title") or target
            if title not in target_titles:
                target_titles.append(title)
        fault_titles = [node_map.get(f, {}).get("title") or f for f in sorted(minimal)]
        explanation = "场景导致 %s 不可行；最小不可行子集：%s。" % (
            "、".join(target_titles[:4]) or "后续节点",
            "、".join(fault_titles),
        )

    # 下一步
    candidates = [n for n in out_nodes if n["node_id"] not in done and n.get("required", True)]
    ready = [n for n in candidates if n["status"] == "ready"]
    pool = ready or candidates
    pool.sort(key=lambda n: (n.get("order", 9999), n["node_id"]))
    next_action = None
    if pool:
        n = pool[0]
        next_action = {
            "node_id": n["node_id"],
            "title": "先完成%s" % (n.get("title") or n["node_id"]),
            "reason": n.get("blocked_reason") or "前置已完成，可以开始",
            "status": n["status"],
            "source_ref": n.get("source_ref") or {},
        }

    return {
        "is_valid": not violations,
        "nodes": out_nodes,
        "edges": edges,
        "violations": violations,
        "next_action": next_action,
        "infeasible_subset": infeasible_subset,
        "affected_paths": affected_paths[:8],
        "explanation": explanation,
        "scenario": {"blocked": sorted(blocked), "removed": sorted(removed)},
    }


def build_petri_net(matter: dict, done_node_ids: Iterable[str], *,
                    blocked_node_ids: Optional[Iterable[str]] = None,
                    removed_node_ids: Optional[Iterable[str]] = None,
                    extra_edges=None,
                    reasons: Optional[Dict[str, str]] = None) -> dict:
    """把 DAG 映射成工作流 Petri 网（库所/变迁/弧/托肯），供前端做状态机可视化。

    映射：
    - 每个节点 = 一个变迁 t_<id>；
    - 依赖 = 输入库所 p_<dep>_done；
    - 每个节点完成 = 输出库所 p_<id>_done 获得托肯；
    - 无依赖的根节点由 p_start 提供托肯。
    """
    nodes, required_ids = _extract_graph(matter or {})
    _apply_extra_edges(nodes, extra_edges)
    node_map = {n["node_id"]: n for n in nodes}
    done = {str(x).strip() for x in (done_node_ids or []) if str(x).strip()}
    blocked = {str(x).strip() for x in (blocked_node_ids or []) if str(x).strip()} & set(node_map)
    removed = {str(x).strip() for x in (removed_node_ids or []) if str(x).strip()} & set(node_map)
    reasons = {str(k): str(v) for k, v in (reasons or {}).items()}
    done = done - blocked - removed

    places: List[dict] = [{"id": "p_start", "label": "开始", "tokens": 1}]
    transitions: List[dict] = []
    arcs: List[dict] = []

    for node in nodes:
        nid = node["node_id"]
        title = node.get("title") or nid
        out_place = "p_%s_done" % nid
        places.append({
            "id": out_place,
            "label": "%s 已完成" % title,
            "tokens": 1 if nid in done else 0,
        })
        deps = [_dep_id(dep) for dep in node.get("dependencies", []) if _dep_id(dep)]
        inputs = ["p_%s_done" % dep for dep in deps if dep in node_map] or ["p_start"]
        if nid in removed:
            status = "removed"
        elif nid in blocked:
            status = "blocked"
        elif nid in done:
            status = "done"
        elif all(dep in done for dep in deps):
            status = "ready"
        else:
            status = "blocked"
        transitions.append({
            "id": "t_%s" % nid,
            "label": title,
            "inputs": inputs,
            "outputs": [out_place],
            "required": bool(node.get("required", True)),
            "status": status,
            "scenario_reason": reasons.get(nid, ""),
        })
        for place in inputs:
            arcs.append({"from": place, "to": "t_%s" % nid})
        arcs.append({"from": "t_%s" % nid, "to": out_place})

    marking = {p["id"]: p["tokens"] for p in places}
    return {
        "places": places,
        "transitions": transitions,
        "arcs": arcs,
        "marking": marking,
        "required_node_ids": [str(x) for x in required_ids],
    }
