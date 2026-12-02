# -*- coding: utf-8 -*-
"""把网页附件映射到“材料”，让材料行可以直接显示模板/下载。"""
from __future__ import annotations

import re
from typing import Dict, List


def _norm(text: str) -> str:
    text = str(text or "").lower()
    text = re.sub(r"[\s，。；：、！？,.!?;:（）()\[\]【】《》“”\"'`_\-—]+", "", text)
    return text


def _best_material(att_name: str, materials: List[dict]):
    a = _norm(att_name)
    if not a:
        return None
    best = None
    best_score = 0
    for mat in materials:
        m = _norm(mat.get("material_name") or "")
        if not m:
            continue
        score = 0
        if m in a or a in m:
            score = max(len(m), len(a))
        else:
            # 以材料名和附件名的最长公共片段做一个保守匹配
            common = 0
            for size in range(min(len(m), len(a)), 1, -1):
                if any(m[i:i + size] in a for i in range(0, len(m) - size + 1)):
                    common = size
                    break
            if common >= 3:
                score = common
        if score > best_score:
            best, best_score = mat, score
    return best


def map_attachments_to_materials(matter: dict, attachments: List[dict]) -> dict:
    """原地补充 matter["attachments"] 和 material.template_attachment_id。

    只做保守匹配：附件名包含材料名，或材料名包含附件名，或至少 3 字公共片段。
    不把“通知原文.pdf”硬塞成材料。
    """
    if not isinstance(matter, dict):
        return matter
    materials = [m for m in (matter.get("materials") or []) if isinstance(m, dict)]
    items = []
    for raw in attachments or []:
        if not isinstance(raw, dict):
            continue
        att = dict(raw)
        att.setdefault("is_template", False)
        mat = _best_material(att.get("attachment_name") or "", materials)
        if mat and mat.get("material_id"):
            att["material_id"] = mat["material_id"]
            att["is_template"] = True
            if not mat.get("template_attachment_id"):
                mat["template_attachment_id"] = att.get("attachment_id")
        items.append(att)
    matter["attachments"] = items
    return matter
