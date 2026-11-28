# -*- coding: utf-8 -*-
"""产品 Copilot：只读、可定位、可解释。

它和执行 Agent 分开：
- Agent 负责抓网页、下附件、解析、写任务；
- Copilot 只回答“这是什么、在哪、为什么、下一步”，最多给出跳转/高亮动作。

本模块先提供确定性兜底：不依赖 API Key 也能回答产品导览、当前材料、下一步
和文档检索问题；有真实模型时可在此基础上再加自然语言润色。
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from dag_checker import check_dag

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DOC_DIR = PROJECT_ROOT / "docs"
README = PROJECT_ROOT / "README.md"
MAX_QUESTION = 500

_DOC_CACHE: Optional[List[dict]] = None


def _norm(text: str) -> str:
    text = str(text or "").lower()
    return re.sub(r"[\s，。；：、！？,.!?;:（）()\[\]【】《》“”\"'`]+", "", text)


def _bigrams(text: str) -> set:
    s = _norm(text)
    return {s[i:i + 2] for i in range(len(s) - 1)} if len(s) > 1 else ({s} if s else set())


def _score(query: str, text: str) -> float:
    q, t = _norm(query), _norm(text)
    if not q or not t:
        return 0.0
    bg = _bigrams(q)
    score = sum(1 for g in bg if g in t) / max(len(bg), 1)
    if q in t:
        score += 0.6
    return score


def _load_docs() -> List[dict]:
    global _DOC_CACHE
    if _DOC_CACHE is not None:
        return _DOC_CACHE
    files: List[Path] = []
    if DOC_DIR.exists():
        files.extend(sorted(DOC_DIR.glob("*.md")))
    if README.exists():
        files.append(README)
    chunks: List[dict] = []
    for path in files:
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        # 以空行分段；保留小标题作为引用标题
        for block in re.split(r"\n\s*\n", text):
            block = block.strip()
            if len(block) < 40:
                continue
            title = ""
            for line in block.splitlines():
                if line.lstrip().startswith("#"):
                    title = line.lstrip("# ").strip()
                    break
            chunks.append({
                "path": path.relative_to(PROJECT_ROOT).as_posix(),
                "title": title,
                "text": block[:1600],
            })
    _DOC_CACHE = chunks
    return chunks


def search_docs(question: str, top_k: int = 3) -> List[dict]:
    if not _norm(question):
        return []
    scored = []
    for chunk in _load_docs():
        score = _score(question, chunk["text"] + " " + chunk.get("title", ""))
        if score > 0:
            scored.append((score, chunk))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [chunk for _, chunk in scored[:max(1, min(top_k, 5))]]


def _materials(matter: dict) -> List[dict]:
    return [m for m in (matter or {}).get("materials") or [] if isinstance(m, dict)]


def _attachments(matter: dict, context: dict) -> List[dict]:
    items = (matter or {}).get("attachments") or context.get("attachments") or []
    return [a for a in items if isinstance(a, dict)]


def _find_material(question: str, matter: dict) -> Optional[dict]:
    q = _norm(question)
    for mat in _materials(matter):
        name = str(mat.get("material_name") or "")
        n = _norm(name)
        if n and (n in q or any(part and part in q for part in n.split("("))):
            return mat
    return None


def _action(panel: str, kind: str = "open_panel", field_id: str = "", label: str = "") -> dict:
    result = {"type": kind, "panel": panel}
    if field_id:
        result["id"] = field_id
    if label:
        result["label"] = label
    return result



def _polish_with_llm(question: str, base_answer: str, citations: list) -> str:
    """可选的真实模型润色；默认关闭，避免无 Key/高延迟影响演示。

    开启方式：COPILOT_LLM_POLISH=1，且已配置 LLM_API_KEY。
    模型只能基于 citations 做改写；失败/空结果回退确定性回答。
    """
    if (os.getenv("COPILOT_LLM_POLISH") or "0").strip() != "1":
        return base_answer
    try:
        from service import _get_extractor, _call_chat
        evidence = "\n\n".join(
            f"[{i + 1}] {c.get('path')} | {c.get('title')}\n{c.get('snippet')}"
            for i, c in enumerate(citations)
        )
        prompt = f"""你是「不漏办」的产品 Copilot。只能依据下面的产品文档片段回答，不要编造未实现的功能。
如果证据不足，明确说“当前文档没有说明”，并建议用户打开对应页面。

用户问题：{question}

产品文档片段：
{evidence or '（无）'}

请用简洁中文回答，必要时列出 1-3 个操作建议。不要输出 Markdown 表格。"""
        extractor = _get_extractor()
        text = _call_chat(
            llm=extractor.llm,
            prompt_text=prompt,
            system_content="你是严谨的产品导览助手，只基于给定证据回答。",
            use_stream=False,
            json_mode=False,
        )
        text = (text or "").strip()
        return text or base_answer
    except Exception:
        return base_answer

def _doc_answer(question: str) -> dict:
    hits = search_docs(question, 3)
    if not hits:
        return {
            "answer": "我在当前产品文档里暂时没有找到这条说明。你可以问我“材料在哪”“为什么缺材料”“下一步做什么”，或者直接打开材料/附件 Tab 查看。",
            "citations": [],
            "actions": [],
            "found": False,
            "suggested_questions": ["材料表在哪里？", "下一步先做什么？", "这个通知还缺什么？"],
        }
    lines = ["我找到了这些相关说明："]
    citations = []
    for i, hit in enumerate(hits, 1):
        snippet = re.sub(r"\s+", " ", hit["text"]).strip()
        lines.append(f"{i}. {snippet[:220]}")
        citations.append({"path": hit["path"], "title": hit.get("title") or "", "snippet": snippet[:300]})
    base_answer = "\n".join(lines)
    return {
        "answer": _polish_with_llm(question, base_answer, citations),
        "citations": citations,
        "actions": [],
        "found": True,
        "suggested_questions": ["材料表在哪里？", "下一步先做什么？"],
    }


def _next_action_answer(matter: dict, context: dict) -> dict:
    if not matter:
        return {
            "answer": "请先打开一个事项或解析一条通知，我才能根据 DAG 告诉你下一步。",
            "citations": [],
            "actions": [_action("input", "open_panel", label="去输入")],
            "found": True,
            "suggested_questions": ["怎么导入网页链接？"],
        }
    result = check_dag(matter, context.get("done_node_ids") or [])
    next_action = result.get("next_action")
    if next_action:
        reason = next_action.get("reason") or "它当前没有阻塞"
        return {
            "answer": f"下一步建议：{next_action.get('title')}。\n原因：{reason}",
            "citations": [],
            "actions": [_action("dag", "highlight_field", next_action.get("node_id", ""), next_action.get("title", ""))],
            "found": True,
            "suggested_questions": ["为什么现在做这个？", "材料表在哪里？"],
        }
    if result.get("violations"):
        messages = "；".join(v.get("message", "") for v in result["violations"][:3])
        return {
            "answer": f"当前还有检查项未通过：{messages}",
            "citations": [],
            "actions": [_action("dag", "open_panel")],
            "found": True,
            "suggested_questions": ["哪里被阻塞了？"],
        }
    return {
        "answer": "当前 DAG 没有发现阻塞项；如果材料都已准备，可以进入提交/等待审核。",
        "citations": [],
        "actions": [],
        "found": True,
        "suggested_questions": ["怎么导出清单？"],
    }


def answer(question: str, context: Optional[dict] = None) -> dict:
    """确定性 Copilot 回答；不修改任何数据。"""
    question = (question or "").strip()[:MAX_QUESTION]
    context = context or {}
    matter = context.get("matter") if isinstance(context.get("matter"), dict) else {}
    if not question:
        return {
            "answer": "你可以问我：材料表在哪里、为什么缺材料、下一步做什么、附件怎么下载。",
            "citations": [],
            "actions": [],
            "found": False,
            "suggested_questions": ["材料表在哪里？", "下一步先做什么？"],
        }

    q = _norm(question)

    # 1. 找入口 / 找材料 / 找附件
    if any(k in q for k in ("材料表", "材料在哪", "哪里看材料", "材料页", "材料清单")):
        return {
            "answer": "材料在事项详情的“材料”Tab。我帮你打开，并高亮当前材料。",
            "citations": [],
            "actions": [_action("materials", "open_panel"),
                        _action("materials", "highlight_field", context.get("selected_material_id", ""))],
            "found": True,
            "suggested_questions": ["为什么缺材料？", "下一步先做什么？"],
        }
    if any(k in q for k in ("附件在哪", "附件怎么下载", "下载附件", "模板在哪", "下载模板", "怎么下载", "下载文件")) and "清单" not in q:
        atts = _attachments(matter, context)
        if atts:
            first = atts[0]
            return {
                "answer": f"附件在“附件”Tab，共 {len(atts)} 个。比如 {first.get('attachment_name') or '第一个附件'} 可以直接下载。",
                "citations": [],
                "actions": [_action("attachments", "open_panel"),
                            _action("attachments", "open_attachment", str(first.get("attachment_id") or ""), first.get("attachment_name") or "下载")],
                "found": True,
                "suggested_questions": ["这个附件解析了吗？"],
            }
        return {
            "answer": "当前事项还没有发现附件。你可以先粘贴网页链接，或上传截图/PDF。",
            "citations": [],
            "actions": [_action("attachments", "open_panel")],
            "found": True,
            "suggested_questions": ["怎么导入网页链接？"],
        }

    # 2. 为什么缺 / 缺什么
    if any(k in q for k in ("为什么缺", "缺什么", "缺少", "还缺", "缺材料", "缺项")):
        if matter:
            missing = [m for m in _materials(matter) if str(m.get("status") or "") in {"pending", "missing"}]
            need = [m for m in _materials(matter) if str(m.get("status") or "") == "need_confirm"]
            if missing or need:
                parts = []
                if missing:
                    parts.append("未准备：" + "、".join(str(m.get("material_name") or "") for m in missing[:5]))
                if need:
                    parts.append("需确认：" + "、".join(str(m.get("material_name") or "") for m in need[:5]))
                return {
                    "answer": "当前还缺/需要确认：" + "；".join(parts) + "。可以点材料行查看出处或标记已准备。",
                    "citations": [],
                    "actions": [_action("materials", "open_panel")],
                    "found": True,
                    "suggested_questions": ["为什么需要这项材料？"],
                }
            return {
                "answer": "当前材料表里没有标记为缺少/待确认的项；如果有条件材料，先确认年级等条件。",
                "citations": [],
                "actions": [_action("materials", "open_panel")],
                "found": True,
                "suggested_questions": ["怎么确认条件材料？"],
            }
        return _doc_answer(question)

    # 3. 下一步 / 卡在哪
    if any(k in q for k in ("下一步", "先做", "卡在", "阻塞", "先办", "该做什么")):
        return _next_action_answer(matter, context)

    # 4. 当前事项解释
    mat = _find_material(question, matter)
    if mat:
        name = mat.get("material_name") or "这项材料"
        status = mat.get("status") or "pending"
        condition = mat.get("condition")
        extra = f"适用条件是：{condition}。" if condition else ""
        return {
            "answer": f"{name} 当前状态是 {status}。{extra}你可以查看它的原文出处，或在材料表里标记已准备。",
            "citations": [],
            "actions": [_action("materials", "highlight_field", str(mat.get("material_id") or ""), str(name))],
            "found": True,
            "suggested_questions": ["查看原文出处", "下一步先做什么？"],
        }

    # 5. 导出 / 使用说明 / 部署等产品问题
    if any(k in q for k in ("导出", "csv", "markdown", "清单下载")):
        return {
            "answer": "在任务清单右上角可以下载清单；服务端会导出 CSV（UTF-8 BOM）或 Markdown。",
            "citations": [],
            "actions": [_action("tasks", "open_panel", label="打开任务清单")],
            "found": True,
            "suggested_questions": ["怎么查看任务清单？"],
        }
    if any(k in q for k in ("部署", "启动", "安装", "怎么运行", "环境变量")):
        return _doc_answer("部署 环境变量 启动 Docker Render README")

    # 6. 产品文档检索兜底
    return _doc_answer(question)
