# -*- coding: utf-8 -*-
"""国赛现场互动场景：把“某个条件坏了”映射成 DAG 的阻断 + 隐性依赖。

现场演示只需要传 scenario id，后端自动：
1. 找到对应节点（如“居住证/工作证明/社保记录”）；
2. 把它标记为阻断，并写入人类可读原因；
3. 补一条领域隐性依赖（如 居住证/社保 -> 网上确认），让级联真实发生。

这样“删掉/改坏一个关键条件 -> 后续节点被标红”的效果，不依赖模型，
是确定性代码算出来的。
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple


SCENARIOS: List[dict] = [
    {
        "id": "residence_permit",
        "label": "居住证年限不足",
        "description": "居住证未满要求年限，工作地报考资格不成立，网上确认及后续节点被阻断",
        "keywords": ["居住证"],
        "reason": "居住证年限不足（通常需满 6 个月），无法作为工作地报考依据",
        "cascade_keyword": "网上确认",
    },
    {
        "id": "social_security",
        "label": "本地社保不满一年",
        "description": "本地社保未满一年，工作地报考资格不成立，后续节点被阻断",
        "keywords": ["社保"],
        "reason": "本地社保未满一年，工作地报考资格不成立",
        "cascade_keyword": "网上确认",
    },
    {
        "id": "work_proof",
        "label": "工作证明缺失",
        "description": "工作证明缺失，无法证明工作地报考资格，后续节点被阻断",
        "keywords": ["工作证明"],
        "reason": "工作证明缺失，无法证明工作地报考资格",
        "cascade_keyword": "网上确认",
    },
]


def list_scenarios() -> List[dict]:
    return [
        {"id": item["id"], "label": item["label"], "description": item["description"]}
        for item in SCENARIOS
    ]


def _node_id(node: dict, index: int = 0) -> str:
    return str(node.get("node_id") or node.get("step_id") or node.get("id") or "node_%d" % (index + 1))


def _iter_nodes(matter: dict) -> List[dict]:
    if not isinstance(matter, dict):
        return []
    dag = matter.get("dag")
    if isinstance(dag, dict) and isinstance(dag.get("nodes"), list):
        return [n for n in dag["nodes"] if isinstance(n, dict)]
    steps = matter.get("step_list")
    if isinstance(steps, list):
        return [n for n in steps if isinstance(n, dict)]
    return []


def _title(node: dict) -> str:
    return str(node.get("title") or node.get("step_title") or node.get("action") or node.get("name") or "")


def _find_by_keywords(matter: dict, keywords: List[str]) -> Tuple[Optional[str], Optional[str]]:
    for index, node in enumerate(_iter_nodes(matter)):
        title = _title(node)
        if any(keyword in title for keyword in keywords):
            return _node_id(node, index), title
    return None, None


def _find_by_keyword(matter: dict, keyword: str) -> Tuple[Optional[str], Optional[str]]:
    for index, node in enumerate(_iter_nodes(matter)):
        title = _title(node)
        if keyword and keyword in title:
            return _node_id(node, index), title
    return None, None


def resolve_scenario(matter: dict, scenario_id: str) -> dict:
    """把 scenario id 解析成 check_dag 需要的 blocked/removed/reasons/extra_edges。"""
    spec = next((item for item in SCENARIOS if item["id"] == scenario_id), None)
    if not spec:
        return {"error": "未知场景：%s" % scenario_id, "scenario_id": scenario_id}

    fault_id, fault_title = _find_by_keywords(matter, spec["keywords"])
    if not fault_id:
        return {
            "error": "当前 Matter 没有找到“%s”对应的节点" % spec["label"],
            "scenario_id": scenario_id,
        }

    target_id, target_title = _find_by_keyword(matter, spec.get("cascade_keyword") or "")
    extra_edges = []
    if target_id and target_id != fault_id:
        # 领域隐性依赖：工作地报考时，居住证/社保/工作证明是网上确认的前置
        extra_edges = [[fault_id, target_id]]

    return {
        "id": spec["id"],
        "label": spec["label"],
        "description": spec["description"],
        "blocked_node_ids": [fault_id],
        "removed_node_ids": [],
        "reasons": {fault_id: spec["reason"]},
        "extra_edges": extra_edges,
        "fault_id": fault_id,
        "fault_title": fault_title,
        "target_id": target_id,
        "target_title": target_title,
    }
