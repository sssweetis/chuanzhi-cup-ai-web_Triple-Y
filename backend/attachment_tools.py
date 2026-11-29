# -*- coding: utf-8 -*-
"""附件下载与解析工具：受控下载、文件类型识别、文本/Matter 提取。"""
from __future__ import annotations

import hashlib
import os
import re
import zipfile
from io import BytesIO
from typing import Optional, Tuple
from xml.etree import ElementTree

import attachment_store
from pdf_analyzer import extract_pdf_text
from url_preview import ATTACHMENT_TYPES, URLPreviewError, fetch_public_bytes

ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
TEXT_EXTS = {".txt", ".md", ".csv"}


class AttachmentToolError(Exception):
    def __init__(self, code: str, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


def _mime_for(record: dict, remote_mime: str) -> str:
    ext = os.path.splitext(str(record.get("attachment_name") or ""))[1].lower()
    if ext in ATTACHMENT_TYPES:
        return ATTACHMENT_TYPES[ext]
    return remote_mime or "application/octet-stream"


def _decode_text(body: bytes) -> str:
    for codec in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return body.decode(codec)
        except UnicodeDecodeError:
            continue
    return body.decode("utf-8", errors="replace")


def _docx_text(body: bytes) -> str:
    try:
        with zipfile.ZipFile(BytesIO(body)) as zf:
            xml = zf.read("word/document.xml")
        root = ElementTree.fromstring(xml)
        texts = []
        for node in root.iter():
            if node.tag.endswith("}t") and node.text:
                texts.append(node.text)
            elif node.tag.endswith("}tab"):
                texts.append("\t")
            elif node.tag.endswith("}br"):
                texts.append("\n")
        return "\n".join(texts).strip()
    except Exception as exc:
        raise AttachmentToolError("ATTACHMENT_PARSE_FAILED", "DOCX 读取失败：%s" % type(exc).__name__) from exc


def _xlsx_text(body: bytes) -> str:
    try:
        with zipfile.ZipFile(BytesIO(body)) as zf:
            xml = zf.read("xl/worksheets/sheet1.xml")
        root = ElementTree.fromstring(xml)
        rows = []
        for row in root.iter():
            if not row.tag.endswith("}row"):
                continue
            cells = []
            for cell in row:
                if not cell.tag.endswith("}c"):
                    continue
                texts = [node.text or "" for node in cell.iter() if node.tag.endswith("}t")]
                cells.append("".join(texts))
            if cells:
                rows.append("\t".join(cells))
        return "\n".join(rows).strip()
    except Exception as exc:
        raise AttachmentToolError("ATTACHMENT_PARSE_FAILED", "XLSX 读取失败：%s" % type(exc).__name__) from exc


def _public(record: dict) -> dict:
    return {k: v for k, v in record.items() if not k.startswith("_")}


def fetch_attachment(attachment_id: str, session_id: str = "default"):
    record = attachment_store.get_record(attachment_id, session_id)
    if not record:
        raise AttachmentToolError("ATTACHMENT_NOT_FOUND", "附件不存在或已过期")
    content = attachment_store.get_content(attachment_id, session_id)
    if record.get("fetch_status") == "downloaded" and content is not None:
        return _public(record), content
    try:
        body, remote_mime, final_url = fetch_public_bytes(record["attachment_url"], ATTACHMENT_MAX_BYTES)
    except URLPreviewError as exc:
        status = "blocked" if exc.code in {"URL_PRIVATE", "URL_BLOCKED", "URL_SCHEME", "URL_PORT"} else (
            "too_large" if "TOO_LARGE" in exc.code else "failed")
        attachment_store.update(attachment_id, session_id=session_id, fetch_status=status, download_url="", error=exc.message)
        raise AttachmentToolError(exc.code, exc.message, retryable=exc.retryable) from exc
    if len(body) > ATTACHMENT_MAX_BYTES:
        attachment_store.update(attachment_id, session_id=session_id, fetch_status="too_large", download_url="", error="附件超过 10 MB 限制")
        raise AttachmentToolError("ATTACHMENT_TOO_LARGE", "附件超过 10 MB 限制")
    mime = _mime_for(record, remote_mime)
    if mime in {"text/html", "application/xhtml+xml"}:
        attachment_store.update(attachment_id, session_id=session_id, fetch_status="failed", download_url="", error="下载结果是网页而不是附件")
        raise AttachmentToolError("ATTACHMENT_INVALID_CONTENT", "下载结果是网页而不是附件")
    digest = hashlib.sha256(body).hexdigest()
    updated = attachment_store.set_content(attachment_id, body, mime, digest, final_url, session_id=session_id)
    if not updated:
        raise AttachmentToolError("ATTACHMENT_NOT_FOUND", "附件记录不存在")
    return updated, body


def download_attachment(attachment_id: str, session_id: str = "default"):
    record, body = fetch_attachment(attachment_id, session_id)
    return record, body


def parse_attachment(attachment_id: str, session_id: str = "default"):
    record, body = fetch_attachment(attachment_id, session_id)
    name = str(record.get("attachment_name") or "attachment")
    ext = os.path.splitext(name)[1].lower()
    try:
        if ext == ".pdf":
            text, _meta, err = extract_pdf_text(body)
            if err:
                raise AttachmentToolError("ATTACHMENT_PARSE_FAILED", err)
        elif ext == ".docx":
            text = _docx_text(body)
        elif ext == ".xlsx":
            text = _xlsx_text(body)
        elif ext in TEXT_EXTS:
            text = _decode_text(body)
        elif ext in {".jpg", ".jpeg", ".png", ".webp"}:
            from image_analyzer import analyze_image_bytes
            matter, err = analyze_image_bytes(body, name, record.get("mime") or "image/jpeg")
            if err:
                raise AttachmentToolError("ATTACHMENT_PARSE_FAILED", err)
            attachment_store.update(attachment_id, session_id=session_id, parse_status="parsed", error=None, parsed_text="")
            return {"attachment": _public(attachment_store.get_record(attachment_id) or record), "text": "", "matter": matter}
        else:
            attachment_store.update(attachment_id, parse_status="unsupported", error="暂不支持解析该附件类型")
            raise AttachmentToolError("ATTACHMENT_UNSUPPORTED", "暂不支持解析该附件类型")
        text = (text or "").strip()
        if not text:
            raise AttachmentToolError("ATTACHMENT_EMPTY", "附件没有可提取的文字")
        attachment_store.update(attachment_id, session_id=session_id, parse_status="parsed", error=None, parsed_text=text)
        return {"attachment": _public(attachment_store.get_record(attachment_id) or record), "text": text, "matter": None}
    except AttachmentToolError as exc:
        attachment_store.update(attachment_id, session_id=session_id, parse_status="failed", error=exc.message)
        raise
    except Exception as exc:
        attachment_store.update(attachment_id, session_id=session_id, parse_status="failed", error="附件解析失败：%s" % type(exc).__name__)
        raise AttachmentToolError("ATTACHMENT_PARSE_FAILED", "附件解析失败，请重试", retryable=True) from exc