# -*- coding: utf-8 -*-
"""公开网页链接预览：SSRF 防护、大小限制、正文抽取与附件发现。"""
from __future__ import annotations

import hashlib
import ipaddress
import os
import re
import socket
import ssl
from datetime import datetime, timedelta, timezone
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from typing import List, Optional, Tuple

MAX_URL_LENGTH = 2048
MAX_TEXT_CHARS = 200_000
MAX_ATTACHMENTS = 5
DEFAULT_MAX_BYTES = 2 * 1024 * 1024
DEFAULT_TIMEOUT = 10.0
DEFAULT_MAX_REDIRECTS = 3

ATTACHMENT_TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".zip": "application/zip",
    ".rar": "application/vnd.rar",
    ".7z": "application/x-7z-compressed",
}
BLOCKED_HOSTS = {"localhost", "metadata.google.internal", "metadata", "instance-data"}


class URLPreviewError(Exception):
    def __init__(self, code: str, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class _PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._ignored = 0
        self._in_title = False
        self._in_h1 = False
        self.title_parts: List[str] = []
        self.h1_parts: List[str] = []
        self.text_parts: List[str] = []
        self.links: List[Tuple[str, str]] = []
        self._anchor_href: Optional[str] = None
        self._anchor_parts: List[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        tag = tag.lower()
        attrs = dict(attrs)
        if tag in {"script", "style", "noscript", "template"}:
            self._ignored += 1
        elif tag == "title":
            self._in_title = True
        elif tag == "h1":
            self._in_h1 = True
        elif tag == "a" and attrs.get("href"):
            self._anchor_href = attrs["href"].strip()
            self._anchor_parts = []

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in {"script", "style", "noscript", "template"} and self._ignored:
            self._ignored -= 1
        elif tag == "title":
            self._in_title = False
        elif tag == "h1":
            self._in_h1 = False
        elif tag == "a" and self._anchor_href is not None:
            text = _clean_text(" ".join(self._anchor_parts))
            self.links.append((self._anchor_href, text))
            self._anchor_href = None
            self._anchor_parts = []

    def handle_data(self, data: str) -> None:
        if self._ignored:
            return
        text = _clean_text(data)
        if not text:
            return
        if self._in_title:
            self.title_parts.append(text)
        if self._in_h1:
            self.h1_parts.append(text)
        self.text_parts.append(text)
        if self._anchor_href is not None:
            self._anchor_parts.append(text)


def _clean_text(text: str) -> str:
    text = text.replace("\xa0", " ")
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def _env_number(name: str, default, cast):
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        value = cast(raw)
        return value if value > 0 else default
    except (TypeError, ValueError):
        return default


def _max_bytes() -> int:
    return _env_number("URL_PREVIEW_MAX_BYTES", DEFAULT_MAX_BYTES, int)


def _timeout() -> float:
    return _env_number("URL_PREVIEW_TIMEOUT", DEFAULT_TIMEOUT, float)


def _max_redirects() -> int:
    return _env_number("URL_PREVIEW_MAX_REDIRECTS", DEFAULT_MAX_REDIRECTS, int)


def _ssl_context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def _demo_local_allowed(parsed: urllib.parse.SplitResult) -> bool:
    """Allow only explicitly configured demo hosts and local demo paths."""
    if (os.getenv("DEMO_ALLOW_LOCAL") or "0").strip() != "1":
        return False
    if parsed.username or parsed.password:
        return False
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    configured_hosts = {
        item.strip().lower().rstrip(".")
        for item in (os.getenv("DEMO_ALLOWED_HOSTS") or "").split(",")
        if item.strip()
    }
    allowed_hosts = {"127.0.0.1", "localhost", "::1"} | configured_hosts
    try:
        port = parsed.port or 80
        expected_port = int((os.getenv("PORT") or "8000").strip())
    except ValueError:
        return False
    return (
        parsed.scheme.lower() == "http"
        and host in allowed_hosts
        and port == expected_port
        and (parsed.path or "").startswith("/demo/notice/")
    )


def is_allowed_demo_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlsplit((url or "").strip())
    except ValueError:
        return False
    return _demo_local_allowed(parsed)


def validate_public_url(url: str) -> urllib.parse.SplitResult:
    value = (url or "").strip()
    if not value:
        raise URLPreviewError("URL_EMPTY", "请填写公开网页地址")
    if len(value) > MAX_URL_LENGTH:
        raise URLPreviewError("URL_TOO_LONG", "网页地址过长，请使用不超过 2048 字符的链接")
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise URLPreviewError("URL_SCHEME", "只支持 http 或 https 公开网页")
    if parsed.username or parsed.password:
        raise URLPreviewError("URL_CREDENTIALS", "网页地址不能包含用户名或密码")
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        raise URLPreviewError("URL_INVALID", "网页地址缺少域名")
    if host in BLOCKED_HOSTS or host.endswith((".local", ".internal", ".localhost")):
        raise URLPreviewError("URL_BLOCKED", "该地址不是公开网页")
    try:
        port = parsed.port
    except ValueError as exc:
        raise URLPreviewError("URL_INVALID", "网页端口无效") from exc
    # Demo-only exception; production SSRF checks remain enabled.
    if _demo_local_allowed(parsed):
        return parsed
    if port not in (None, 80, 443):
        raise URLPreviewError("URL_PORT", "只支持公开网页的 80 或 443 端口")
    try:
        infos = socket.getaddrinfo(host, port or (443 if parsed.scheme.lower() == "https" else 80),
                                   type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise URLPreviewError("URL_DNS", "网页域名无法解析", retryable=True) from exc
    addresses = []
    for info in infos:
        raw_ip = str(info[4][0]).split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise URLPreviewError("URL_INVALID", "网页地址解析异常") from exc
        if not ip.is_global:
            raise URLPreviewError("URL_PRIVATE", "不允许访问内网、本机或保留地址")
        addresses.append(raw_ip)
    if not addresses:
        raise URLPreviewError("URL_DNS", "网页域名没有可用地址", retryable=True)
    return parsed


def _decode_body(body: bytes, charset: str) -> str:
    if not charset:
        match = re.search(br"<meta[^>]+charset=[\"']?([a-zA-Z0-9._-]+)", body[:4096], re.I)
        if match:
            charset = match.group(1).decode("ascii", errors="ignore")
    for codec in (charset, "utf-8", "gb18030"):
        if not codec:
            continue
        try:
            return body.decode(codec, errors="strict")
        except (LookupError, UnicodeDecodeError):
            continue
    return body.decode("utf-8", errors="replace")


def _filename_from_url(url: str, link_text: str = "") -> str:
    path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
    name = os.path.basename(path.rstrip("/"))
    if not name:
        name = _clean_text(link_text)[:80]
    return name or "attachment"


def _attachments(base_url: str, links: List[Tuple[str, str]]) -> List[dict]:
    result = []
    seen = set()
    for href, text in links:
        absolute = urllib.parse.urljoin(base_url, href)
        parsed = urllib.parse.urlsplit(absolute)
        if parsed.scheme.lower() not in {"http", "https"}:
            continue
        filename = _filename_from_url(absolute, text)
        ext = os.path.splitext(filename)[1].lower()
        is_attachment = ext in ATTACHMENT_TYPES or "download" in absolute.lower() or "附件" in text or "下载" in text
        if not is_attachment or absolute in seen:
            continue
        seen.add(absolute)
        attachment_id = "att_" + hashlib.sha256(absolute.encode("utf-8")).hexdigest()[:12]
        is_template = any(word in filename or word in text for word in ("报名", "申请", "模板", "登记"))
        result.append({
            "attachment_id": attachment_id,
            "attachment_name": filename,
            "attachment_type": "template" if is_template else "reference",
            "attachment_url": absolute,
            "download_url": "/api/attachments/%s/download" % attachment_id,
            "source_page_url": base_url,
            "anchor_text": text,
            "mime": ATTACHMENT_TYPES.get(ext, "application/octet-stream"),
            "size": None,
            "sha256": None,
            "fetch_status": "pending",
            "parse_status": "not_started",
            "is_template": is_template,
            "material_id": None,
            "error": None,
        })
        if len(result) >= MAX_ATTACHMENTS:
            break
    return result


def extract_page(html_text: str, base_url: str) -> dict:
    parser = _PageParser()
    parser.feed(html_text)
    parser.close()
    title = _clean_text(" ".join(parser.title_parts)) or _clean_text(" ".join(parser.h1_parts))
    text = _clean_text("\n".join(parser.text_parts))
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS].rstrip() + "\n[正文已截断]"
    attachments = _attachments(base_url, parser.links)
    return {"title": title, "text": text, "attachments": attachments}


def _request_url(url: str) -> str:
    """Percent-encode non-ASCII path/query before urllib builds the request."""
    parsed = urllib.parse.urlsplit(url)
    path = urllib.parse.quote(parsed.path, safe="/%:@!$&'()*+,;=-._~")
    query = urllib.parse.quote(parsed.query, safe="=&%:@!$'()*+,;/?-._~")
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, path, query, parsed.fragment))


def fetch_public_bytes(url: str, max_bytes: int = 10 * 1024 * 1024):
    """受控下载公开链接字节流，返回 (body, content_type, final_url)。"""
    validate_public_url(url)
    current = url.strip()
    opener = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=_ssl_context()))
    for redirect_count in range(_max_redirects() + 1):
        validate_public_url(current)
        request = urllib.request.Request(_request_url(current), headers={
            "User-Agent": "TripleY-URL-Preview/1.0 (+public-preview)",
            "Accept": "*/*",
        })
        try:
            response = opener.open(request, timeout=_timeout())
        except urllib.error.HTTPError as exc:
            location = exc.headers.get("Location")
            if 300 <= exc.code < 400 and location and redirect_count < _max_redirects():
                current = urllib.parse.urljoin(current, location)
                continue
            raise URLPreviewError("ATTACHMENT_HTTP_ERROR", "附件返回 HTTP %d" % exc.code,
                                  retryable=exc.code >= 500 or exc.code == 429) from exc
        except (urllib.error.URLError, socket.timeout, TimeoutError) as exc:
            code = "ATTACHMENT_TIMEOUT" if isinstance(exc, (socket.timeout, TimeoutError)) else "ATTACHMENT_NETWORK"
            raise URLPreviewError(code, "附件下载失败，请稍后重试", retryable=True) from exc
        with response:
            body = response.read(max_bytes + 1)
            if len(body) > max_bytes:
                raise URLPreviewError("ATTACHMENT_TOO_LARGE", "附件超过 %d KB 限制" % (max_bytes // 1024))
            return body, (response.headers.get_content_type() or "application/octet-stream").lower(), response.geturl() or current
    raise URLPreviewError("ATTACHMENT_REDIRECT_LIMIT", "附件重定向次数过多")


def preview_url(url: str) -> dict:
    validate_public_url(url)
    current = url.strip()
    opener = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=_ssl_context()))
    body = b""
    content_type = ""
    charset = ""
    final_url = current
    for redirect_count in range(_max_redirects() + 1):
        validate_public_url(current)
        request = urllib.request.Request(_request_url(current), headers={
            "User-Agent": "TripleY-URL-Preview/1.0 (+public-preview)",
            "Accept": "text/html, text/plain, application/xhtml+xml;q=0.9, */*;q=0.1",
        })
        try:
            response = opener.open(request, timeout=_timeout())
        except urllib.error.HTTPError as exc:
            location = exc.headers.get("Location")
            if 300 <= exc.code < 400 and location and redirect_count < _max_redirects():
                current = urllib.parse.urljoin(current, location)
                final_url = current
                continue
            raise URLPreviewError("URL_HTTP_ERROR", "网页返回 HTTP %d" % exc.code,
                                  retryable=exc.code >= 500 or exc.code == 429) from exc
        except (urllib.error.URLError, socket.timeout, TimeoutError) as exc:
            code = "URL_TIMEOUT" if isinstance(exc, (socket.timeout, TimeoutError)) else "URL_NETWORK"
            raise URLPreviewError(code, "网页连接失败，请稍后重试", retryable=True) from exc
        with response:
            content_type = (response.headers.get_content_type() or "").lower()
            charset = response.headers.get_content_charset() or ""
            try:
                content_length = int(response.headers.get("Content-Length") or 0)
            except ValueError:
                content_length = 0
            if content_length > _max_bytes():
                raise URLPreviewError("URL_TOO_LARGE", "网页内容超过 %d KB 限制" % (_max_bytes() // 1024))
            body = response.read(_max_bytes() + 1)
            final_url = response.geturl() or current
            break
    else:
        raise URLPreviewError("URL_REDIRECT_LIMIT", "网页重定向次数过多")

    if len(body) > _max_bytes():
        raise URLPreviewError("URL_TOO_LARGE", "网页内容超过 %d KB 限制" % (_max_bytes() // 1024))
    if not content_type:
        content_type = "text/html"
    if content_type not in {"text/html", "application/xhtml+xml", "text/plain"}:
        raise URLPreviewError("URL_UNSUPPORTED_CONTENT", "暂不支持该网页内容类型：%s" % content_type)

    decoded = _decode_body(body, charset)
    if content_type == "text/plain":
        page = {"title": "", "text": _clean_text(decoded), "attachments": []}
    else:
        page = extract_page(decoded, final_url)
    if not page["text"]:
        raise URLPreviewError("URL_EMPTY_TEXT", "网页没有可提取的正文")
    parsed_final = urllib.parse.urlsplit(final_url)
    text = page["text"]
    return {
        "url": url.strip(),
        "final_url": final_url,
        "title": page["title"],
        "site": parsed_final.hostname or "",
        "excerpt": text[:500],
        "text": text,
        "fetched_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
        "content_type": content_type,
        "bytes_read": len(body),
        "attachments": page["attachments"],
    }
