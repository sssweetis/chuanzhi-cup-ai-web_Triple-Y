# -*- coding: utf-8 -*-
"""国赛后端联调 smoke test（无需第三方依赖）。

用法：
    python scripts/smoke_national_api.py
    python scripts/smoke_national_api.py --base http://127.0.0.1:8000 --skip-asr
    python scripts/smoke_national_api.py --session web-smoke  # 测附件会话隔离

前置：
    cd backend
    python -m uvicorn main:app --host 0.0.0.0 --port 8000
    # 若没有真实 ASR：设置 ASR_MOCK_TRANSCRIPT=请帮我看看这个考研报名通知
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid


SESSION_ID = "default"


def call(method: str, base: str, path: str, body=None, headers=None, raw=False):
    url = base.rstrip("/") + path
    data = None
    hdrs = {"Accept": "application/json", "X-Session-Id": SESSION_ID}
    if body is not None:
        if isinstance(body, (dict, list)):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        else:
            data = body
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            payload = resp.read()
            if raw:
                return resp.status, payload, dict(resp.headers)
            return resp.status, json.loads(payload.decode("utf-8") or "{}"), dict(resp.headers)
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        try:
            obj = json.loads(payload.decode("utf-8") or "{}")
        except Exception:
            obj = {"raw": payload.decode("utf-8", errors="replace")}
        return exc.code, obj, dict(exc.headers)


def check(name: str, ok: bool, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)) if detail else ""))
    return ok


def multipart_audio(raw: bytes, filename="voice.wav"):
    boundary = "----tripley" + uuid.uuid4().hex
    ctype = mimetypes.guess_type(filename)[0] or "audio/wav"
    body = b""
    body += ("--%s\r\n" % boundary).encode()
    body += ('Content-Disposition: form-data; name="audio"; filename="%s"\r\n' % filename).encode()
    body += ("Content-Type: %s\r\n\r\n" % ctype).encode()
    body += raw + b"\r\n"
    body += ("--%s--\r\n" % boundary).encode()
    return body, "multipart/form-data; boundary=%s" % boundary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--demo-url", default=None, help="默认使用本地 /demo/notice/考研报名")
    parser.add_argument("--skip-asr", action="store_true")
    parser.add_argument("--session", default="default", help="X-Session-Id；测试附件会话隔离时可用 web-smoke")
    args = parser.parse_args()
    global SESSION_ID
    SESSION_ID = args.session
    base = args.base.rstrip("/")
    demo_url = args.demo_url or (base + "/demo/notice/" + urllib.parse.quote("考研报名"))
    results = []

    status, health, _ = call("GET", base, "/health")
    results.append(check("health", status == 200 and health.get("status") == "ok", health))

    # C 最终契约：POST /api/url/preview；GET 只作调试兼容
    status, preview, _ = call("POST", base, "/api/url/preview", {"url": demo_url})
    preview_data = (preview or {}).get("data") or {}
    results.append(check("url preview", status == 200 and preview.get("success") is True, preview_data.get("title")))
    results.append(check("url preview attachments", int(preview_data.get("attachment_count") or len(preview_data.get("attachments") or [])) >= 1,
                         preview_data.get("attachment_count")))

    status, analyzed, _ = call("POST", base, "/api/analyze-url",
                               {"url": demo_url, "parse_attachments": True, "max_attachments": 3})
    analyze_data = (analyzed or {}).get("data") or {}
    matter = analyze_data.get("matter") or {}
    results.append(check("analyze-url", status == 200 and analyzed.get("success") is True and bool(matter), matter.get("title")))
    results.append(check("analyze-url trace", bool(analyze_data.get("trace") or matter.get("workflow_trace"))))
    results.append(check("analyze-url dag", bool((matter.get("dag") or {}).get("nodes"))))

    status, dag, _ = call("POST", base, "/api/dag/check",
                          {"matter": matter, "done_node_ids": []})
    dag_data = (dag or {}).get("data") or {}
    results.append(check("dag check", status == 200 and dag.get("success") is True and "nodes" in dag_data and "edges" in dag_data,
                         dag_data.get("violations")))

    attachments = analyze_data.get("attachments") or preview_data.get("attachments") or []
    if attachments:
        att = attachments[0]
        aid = att.get("attachment_id")
        status, meta, _ = call("GET", base, "/api/attachments/" + urllib.parse.quote(str(aid), safe=""))
        meta_data = (meta or {}).get("data") or {}
        results.append(check("attachment meta", status == 200 and meta.get("success") is True, meta_data.get("attachment_name")))
        status, body, headers = call("GET", base, "/api/attachments/" + urllib.parse.quote(str(aid), safe="") + "/download", raw=True)
        results.append(check("attachment download", status == 200 and len(body) > 0, "%s bytes" % len(body)))
        status, parsed, _ = call("POST", base, "/api/attachments/" + urllib.parse.quote(str(aid), safe="") + "/parse", {})
        results.append(check("attachment parse", status == 200 and parsed.get("success") is True, (parsed.get("data") or {}).get("attachment", {}).get("parse_status")))

    if not args.skip_asr:
        body, ctype = multipart_audio(b"demo-audio")
        status, asr, _ = call("POST", base, "/api/asr", body, {"Content-Type": ctype})
        asr_data = (asr or {}).get("data") or {}
        results.append(check("asr", status == 200 and asr.get("success") is True and bool(asr_data.get("transcript")),
                             asr_data.get("transcript") or asr.get("error")))

    status, assistant, _ = call("POST", base, "/api/assistant", {
        "question": "材料表在哪里？",
        "context": {"page": "matter", "matter": matter, "selected_material_id": "", "attachments": attachments, "done_node_ids": []},
    })
    assistant_data = (assistant or {}).get("data") or {}
    results.append(check("assistant", status == 200 and assistant.get("success") is True and bool(assistant_data.get("answer")),
                         assistant_data.get("answer")))

    print("\n%d/%d passed" % (sum(1 for r in results if r), len(results)))
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
