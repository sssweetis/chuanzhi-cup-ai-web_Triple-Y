# -*- coding: utf-8 -*-
"""临时附件元数据与字节缓存。国赛版只保存在进程内，不引入数据库。"""
from __future__ import annotations

from threading import RLock
from typing import Dict, List

_LOCK = RLock()
_RECORDS: Dict[str, dict] = {}
_PRIVATE_KEYS = {"_content"}


def _public(record: dict) -> dict:
    return {k: v for k, v in record.items() if k not in _PRIVATE_KEYS}


def register(items: List[dict]) -> List[dict]:
    with _LOCK:
        for item in items or []:
            attachment_id = str(item.get("attachment_id") or "").strip()
            if not attachment_id:
                continue
            if attachment_id not in _RECORDS:
                _RECORDS[attachment_id] = dict(item)
        return [_public(_RECORDS[item["attachment_id"]]) for item in (items or []) if item.get("attachment_id") in _RECORDS]


def get(attachment_id: str):
    with _LOCK:
        record = _RECORDS.get(attachment_id)
        return _public(record) if record else None


def get_record(attachment_id: str):
    with _LOCK:
        record = _RECORDS.get(attachment_id)
        return dict(record) if record else None


def update(attachment_id: str, **fields):
    with _LOCK:
        record = _RECORDS.get(attachment_id)
        if not record:
            return None
        record.update(fields)
        return _public(record)


def set_content(attachment_id: str, content: bytes, mime: str, sha256: str, final_url: str = ""):
    with _LOCK:
        record = _RECORDS.get(attachment_id)
        if not record:
            return None
        record.update({
            "_content": content,
            "mime": mime,
            "size": len(content),
            "sha256": sha256,
            "fetch_status": "downloaded",
            "error": None,
        })
        if final_url:
            record["final_url"] = final_url
        return _public(record)


def get_content(attachment_id: str):
    with _LOCK:
        record = _RECORDS.get(attachment_id)
        return record.get("_content") if record else None