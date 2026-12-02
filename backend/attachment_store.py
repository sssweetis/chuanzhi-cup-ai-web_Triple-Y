# -*- coding: utf-8 -*-
"""附件元数据与字节缓存。使用 backend/data/attachments 的轻量 JSON + 文件存储。"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from pathlib import Path
from threading import RLock
from typing import Dict, List

ROOT = Path(__file__).resolve().parent
ATTACHMENT_DIR = Path(os.getenv("ATTACHMENT_DIR", str(ROOT / "data" / "attachments")))
INDEX_FILE = ATTACHMENT_DIR / "index.json"
_LOCK = RLock()
_RECORDS: Dict[str, dict] = {}
_PRIVATE_KEYS = {"_content"}
_SAFE_ID = re.compile(r"^att_[A-Za-z0-9_]+")
ATTACHMENT_DIR.mkdir(parents=True, exist_ok=True)


def _key(session_id: str, attachment_id: str) -> str:
    return "%s:%s" % (session_id or "default", attachment_id)


def _load():
    if not INDEX_FILE.is_file():
        return
    try:
        data = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            for key, value in data.items():
                if isinstance(value, dict):
                    _RECORDS[str(key)] = value
    except Exception:
        _RECORDS.clear()


def _persist():
    tmp = INDEX_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(_RECORDS, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, INDEX_FILE)


def _public(record: dict) -> dict:
    return {k: v for k, v in record.items() if k not in _PRIVATE_KEYS}


def _content_path(session_id: str, attachment_id: str) -> Path:
    if not _SAFE_ID.match(attachment_id):
        raise ValueError("invalid attachment id")
    return ATTACHMENT_DIR / ((session_id or "default") + "__" + attachment_id + ".bin")


def register(items: List[dict], session_id: str = "default") -> List[dict]:
    session_id = session_id or "default"
    with _LOCK:
        for item in items or []:
            attachment_id = str(item.get("attachment_id") or "").strip()
            if not attachment_id or not _SAFE_ID.match(attachment_id):
                continue
            key = _key(session_id, attachment_id)
            if key not in _RECORDS:
                record = dict(item)
                record["session_id"] = session_id
                _RECORDS[key] = record
        _persist()
        result = []
        for item in items or []:
            key = _key(session_id, item.get("attachment_id", ""))
            if key in _RECORDS:
                result.append(_public(_RECORDS[key]))
        return result


def _ensure_demo_session_locked(session_id: str) -> None:
    """Copy only fixed demo attachments into the caller session."""
    session_id = session_id or "default"
    if session_id == "default":
        return
    changed = False
    for key, source in list(_RECORDS.items()):
        if not key.startswith("default:att_demo_kaoyan_"):
            continue
        attachment_id = str(source.get("attachment_id") or key.split(":", 1)[1])
        target_key = _key(session_id, attachment_id)
        if target_key not in _RECORDS:
            cloned = dict(source)
            cloned["session_id"] = session_id
            _RECORDS[target_key] = cloned
            changed = True
        source_path = _content_path("default", attachment_id)
        target_path = _content_path(session_id, attachment_id)
        if source_path.is_file() and not target_path.is_file():
            shutil.copyfile(source_path, target_path)
    if changed:
        _persist()


def ensure_demo_session(session_id: str = "default") -> None:
    with _LOCK:
        _ensure_demo_session_locked(session_id)


def get(attachment_id: str, session_id: str = "default"):
    with _LOCK:
        _ensure_demo_session_locked(session_id)
        record = _RECORDS.get(_key(session_id, attachment_id))
        return _public(record) if record else None


def get_record(attachment_id: str, session_id: str = "default"):
    with _LOCK:
        _ensure_demo_session_locked(session_id)
        record = _RECORDS.get(_key(session_id, attachment_id))
        return dict(record) if record else None


def update(attachment_id: str, session_id: str = "default", **fields):
    with _LOCK:
        key = _key(session_id, attachment_id)
        record = _RECORDS.get(key)
        if not record:
            return None
        record.update(fields)
        _persist()
        return _public(record)


def set_content(attachment_id: str, content: bytes, mime: str, sha256: str, final_url: str = "", session_id: str = "default"):
    with _LOCK:
        key = _key(session_id, attachment_id)
        record = _RECORDS.get(key)
        if not record:
            return None
        path = _content_path(session_id, attachment_id)
        path.write_bytes(content)
        record.update({
            "mime": mime,
            "size": len(content),
            "sha256": sha256,
            "fetch_status": "downloaded",
            "error": None,
        })
        if final_url:
            record["final_url"] = final_url
        _persist()
        return _public(record)


def get_content(attachment_id: str, session_id: str = "default"):
    with _LOCK:
        _ensure_demo_session_locked(session_id)
        path = _content_path(session_id, attachment_id)
        return path.read_bytes() if path.is_file() else None


def seed_demo(items):
    """Register fixed demo attachments and copy them per session on access."""
    for item in items or []:
        attachment_id = str(item.get("attachment_id") or "")
        path = Path(item.get("local_path") or "")
        if not attachment_id or not path.is_file():
            continue
        data = {k: v for k, v in item.items() if k != "local_path"}
        if not get_record(attachment_id, "default"):
            register([data], "default")
        body = path.read_bytes()
        set_content(attachment_id, body, data.get("mime") or "application/octet-stream",
                    hashlib.sha256(body).hexdigest(), session_id="default")
        update(attachment_id, session_id="default", parse_status="not_started", error=None)


_load()
