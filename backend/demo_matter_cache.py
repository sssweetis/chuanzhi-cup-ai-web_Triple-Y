# -*- coding: utf-8 -*-
"""Validation and cache helpers for deterministic local demo Matter results."""
from __future__ import annotations

import copy
import hashlib
import json
import logging
import os
import threading
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional, Tuple

logger = logging.getLogger("demo_matter_cache")
_ROOT = Path(__file__).resolve().parent
_CACHE_FILE = Path(os.getenv("DEMO_MATTER_CACHE_FILE", str(_ROOT / "data" / "demo_matter_cache.json")))
_LOCK = threading.RLock()
_MAX_ENTRIES = 8


def _env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    raw = (os.getenv(name) or "").strip()
    try:
        value = int(raw) if raw else default
    except ValueError:
        value = default
    return max(minimum, min(maximum, value))


def demo_analyze_attempts() -> int:
    return _env_int("DEMO_ANALYZE_MAX_ATTEMPTS", 3, 1, 5)


def demo_minimums() -> Tuple[int, int, int]:
    # 真实模型对这条 demo 通知通常返回 3 个材料 / 5 个 DAG 节点 / 5 个步骤。
    # 阈值过高会把有效结果误判为“薄结果”，导致演示直接失败。
    # 如果后续模型稳定输出更丰富的结果，可通过环境变量调高。
    return (
        _env_int("DEMO_MIN_MATERIALS", 3, 1, 30),
        _env_int("DEMO_MIN_DAG_NODES", 5, 1, 50),
        _env_int("DEMO_MIN_STEPS", 5, 1, 30),
    )


def cache_enabled() -> bool:
    return (os.getenv("DEMO_MATTER_CACHE_ENABLED") or "1").strip() != "0"


def demo_cache_key(url: str, content: str) -> str:
    parsed = urllib.parse.urlsplit(url or "")
    stable_path = parsed.path or url or ""
    return hashlib.sha256((stable_path + "\n" + (content or "")).encode("utf-8")).hexdigest()


def validate_demo_matter(matter: dict, minimums: Optional[Tuple[int, int, int]] = None) -> Tuple[bool, list[str]]:
    minimums = minimums or demo_minimums()
    min_materials, min_nodes, min_steps = minimums
    issues: list[str] = []
    if not isinstance(matter, dict) or not matter:
        return False, ["matter is empty"]
    if not str(matter.get("title") or "").strip():
        issues.append("title is empty")
    if not isinstance(matter.get("deadline"), dict) or not matter["deadline"].get("due_at"):
        issues.append("deadline.due_at is missing")
    materials = matter.get("materials") if isinstance(matter.get("materials"), list) else []
    steps = matter.get("step_list") if isinstance(matter.get("step_list"), list) else []
    nodes = ((matter.get("dag") or {}).get("nodes") or []) if isinstance(matter.get("dag"), dict) else []
    if len(materials) < min_materials:
        issues.append("materials %d < %d" % (len(materials), min_materials))
    if len(nodes) < min_nodes:
        issues.append("dag nodes %d < %d" % (len(nodes), min_nodes))
    if len(steps) < min_steps:
        issues.append("steps %d < %d" % (len(steps), min_steps))
    return not issues, issues


def _read_cache() -> dict:
    if not _CACHE_FILE.is_file():
        return {"version": 1, "items": {}}
    try:
        data = json.loads(_CACHE_FILE.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("items"), dict):
            return data
    except Exception as exc:
        logger.warning("demo matter cache read failed: %s", type(exc).__name__)
    return {"version": 1, "items": {}}


def load_cached_matter(key: str) -> Optional[dict]:
    if not key or not cache_enabled():
        return None
    with _LOCK:
        item = _read_cache().get("items", {}).get(key)
        matter = item.get("matter") if isinstance(item, dict) else None
        return copy.deepcopy(matter) if isinstance(matter, dict) else None


def save_cached_matter(key: str, matter: dict, url: str = "") -> bool:
    if not key or not cache_enabled() or not isinstance(matter, dict):
        return False
    with _LOCK:
        data = _read_cache()
        items = data.setdefault("items", {})
        items[key] = {
            "matter": copy.deepcopy(matter),
            "url": url,
            "cached_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
        }
        if len(items) > _MAX_ENTRIES:
            keep = sorted(items.items(), key=lambda pair: pair[1].get("cached_at", ""), reverse=True)[:_MAX_ENTRIES]
            data["items"] = dict(keep)
        try:
            _CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
            tmp = _CACHE_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            os.replace(tmp, _CACHE_FILE)
            return True
        except Exception as exc:
            logger.warning("demo matter cache write failed: %s", type(exc).__name__)
            return False
