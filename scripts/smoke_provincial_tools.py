# -*- coding: utf-8 -*-
"""Provincial-tool regression smoke for preserved 10/30 APIs.

This script is intentionally separate from smoke_national_api.py so the
national 18/18 suite remains stable. It requires a running backend and uses
an isolated X-Session-Id for every run.
"""
from __future__ import annotations

import argparse
import copy
import json
import mimetypes
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

SESSION_ID = ""


def call(method: str, base: str, path: str, body=None, headers=None, raw=False, timeout=120):
    url = base.rstrip("/") + path
    hdrs = {"X-Session-Id": SESSION_ID}
    if headers:
        hdrs.update(headers)
    if body is not None and isinstance(body, (dict, list)):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    elif body is not None:
        data = body
    else:
        data = None
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = resp.read()
            result = payload if raw else json.loads(payload.decode("utf-8") or "{}")
            return resp.status, result, {k.lower(): v for k, v in resp.headers.items()}
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        try:
            result = payload if raw else json.loads(payload.decode("utf-8") or "{}")
        except Exception:
            result = payload
        return exc.code, result, {k.lower(): v for k, v in exc.headers.items()}


def check(name: str, ok: bool, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)) if detail else ""))
    return ok


def multipart_file(field: str, filename: str, content: bytes):
    boundary = "----tripley-provincial-" + uuid.uuid4().hex
    mime = mimetypes.guess_type(filename)[0] or "application/octet-stream"
    body = b""
    body += ("--%s\r\n" % boundary).encode("ascii")
    body += ('Content-Disposition: form-data; name="%s"; filename="%s"\r\n' % (field, filename)).encode("utf-8")
    body += ("Content-Type: %s\r\n\r\n" % mime).encode("ascii")
    body += content + b"\r\n"
    body += ("--%s--\r\n" % boundary).encode("ascii")
    return body, "multipart/form-data; boundary=%s" % boundary


def main():
    global SESSION_ID
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8008")
    parser.add_argument("--session", default="")
    args = parser.parse_args()
    SESSION_ID = args.session or ("provincial-smoke-" + uuid.uuid4().hex[:10])
    base = args.base
    results = []

    status, health, _ = call("GET", base, "/health")
    results.append(check("health", status == 200 and health.get("status") == "ok", health.get("mode")))

    # The current export endpoint must explain the save-first precondition.
    status, before_export, headers = call("GET", base, "/api/export", raw=True)
    try:
        before_obj = json.loads(before_export.decode("utf-8"))
    except Exception:
        before_obj = {}
    before_error = before_obj.get("error") or {}
    results.append(check(
        "export requires saved prepare-list",
        status == 200 and before_obj.get("success") is False
        and isinstance(before_error, dict) and bool(before_error.get("code")),
        before_obj,
    ))

    text = "\u8003\u7814\u62a5\u540d\u901a\u77e5\uff1a\u62a5\u540d\u622a\u6b62\u65f6\u95f4\u4e3a2027\u5e7412\u67088\u65e517:00\u3002\u9700\u8981\u51c6\u5907\u8eab\u4efd\u8bc1\u6b63\u53cd\u9762\u3001\u5b66\u5386\u8bc1\u660e\u548c\u8fd1\u671f\u8bc1\u4ef6\u7167\u3002".encode("utf-8")
    body, ctype = multipart_file("file", "provincial-smoke.txt", text)
    status, upload, _ = call("POST", base, "/api/files", body, {"Content-Type": ctype})
    upload_data = (upload or {}).get("data") or {}
    file_id = str(upload_data.get("file_id") or "")
    results.append(check(
        "files upload",
        status == 200 and upload.get("success") is True and bool(file_id)
        and int(upload_data.get("chunk_count") or 0) >= 1,
        {"file_id": file_id, "chunk_count": upload_data.get("chunk_count")},
    ))

    status, files, _ = call("GET", base, "/api/files")
    items = ((files or {}).get("data") or {}).get("items") or []
    results.append(check(
        "files list data.items",
        status == 200 and files.get("success") is True
        and any(item.get("file_id") == file_id for item in items if isinstance(item, dict)),
        {"count": len(items), "shape": "data.items"},
    ))

    status, inside, _ = call("POST", base, "/api/ask", {
        "question": "\u62a5\u540d\u622a\u6b62\u65f6\u95f4\u662f\u4ec0\u4e48\u65f6\u5019\uff1f",
        "file_ids": [file_id],
    })
    inside_data = (inside or {}).get("data") or {}
    results.append(check(
        "ask with evidence",
        status == 200 and inside.get("success") is True
        and bool(str(inside_data.get("answer") or "").strip())
        and inside_data.get("found_evidence") is True
        and bool(inside_data.get("sources"))
        and bool(inside_data.get("evidence_chunks")),
        {"mode": inside_data.get("mode"), "sources": len(inside_data.get("sources") or []),
         "evidence_chunks": len(inside_data.get("evidence_chunks") or [])},
    ))

    status, outside, _ = call("POST", base, "/api/ask", {
        "question": "\u98df\u5802\u51e0\u70b9\u5f00\u95e8\uff1f",
        "file_ids": [file_id],
    })
    outside_data = (outside or {}).get("data") or {}
    outside_answer = str(outside_data.get("answer") or "")
    refused = any(token in outside_answer for token in ("\u6ca1\u6709\u627e\u5230", "\u672a\u627e\u5230", "\u65e0\u6cd5\u56de\u7b54", "\u6ca1\u6709\u76f8\u5173"))
    results.append(check(
        "ask refuses unsupported question",
        status == 200 and outside.get("success") is True
        and outside_data.get("found_evidence") is not True
        and not (outside_data.get("sources") or [])
        and refused,
        {"mode": outside_data.get("mode"), "answer": outside_answer[:80]},
    ))

    fixture_path = Path(__file__).resolve().parent.parent / "backend" / "fixtures" / "kaoyan_matter_mock.json"
    left_matter = json.loads(fixture_path.read_text(encoding="utf-8"))
    right_matter = copy.deepcopy(left_matter)
    right_matter["deadline"]["due_at"] = "2027-12-20T17:00:00+08:00"
    right_matter["materials"].append({
        "material_id": "mat_smoke_medical",
        "material_name": "\u4f53\u68c0\u62a5\u544a",
        "material_type": "required",
        "required": True,
        "status": "pending",
        "source_ref": {"quote": "\u65b0\u589e\u4f53\u68c0\u62a5\u544a"},
    })
    status, compared, _ = call("POST", base, "/api/compare", {
        "left": {"filename": "original.txt", "matter": left_matter},
        "right": {"filename": "supplement.txt", "matter": right_matter},
    })
    compared_data = (compared or {}).get("data") or {}
    diff = compared_data.get("diff") or {}
    changes = diff.get("changes") or []
    change_text = " ".join(str(item.get("text") or "") for item in changes if isinstance(item, dict))
    results.append(check(
        "compare diff",
        status == 200 and compared.get("success") is True
        and diff.get("has_difference") is True
        and bool((diff.get("deadline") or {}).get("changed"))
        and bool((diff.get("materials") or {}).get("changed"))
        and "\u622a\u6b62\u65f6\u95f4" in change_text and "\u65b0\u589e\u6750\u6599" in change_text
        and bool(diff.get("affected_todos")),
        {"changes": changes, "affected_todos": diff.get("affected_todos") or []},
    ))

    matter_id = "smoke-provincial-" + uuid.uuid4().hex[:8]
    status, saved, _ = call("POST", base, "/api/prepare-list/save", {
        "matter_id": matter_id,
        "title": left_matter.get("title"),
        "todo_list": left_matter.get("todo_list") or [],
        "checked_material_ids": [],
    })
    saved_data = (saved or {}).get("data") or {}
    results.append(check(
        "prepare-list save",
        status == 200 and saved.get("success") is True
        and bool(saved_data.get("version")) and bool(saved_data.get("saved_at")),
        {"matter_id": matter_id, "version": saved_data.get("version")},
    ))

    status, csv_body, csv_headers = call("GET", base, "/api/export", raw=True)
    csv_text = csv_body.decode("utf-8-sig", errors="replace") if isinstance(csv_body, bytes) else ""
    results.append(check(
        "export CSV after save",
        status == 200 and csv_headers.get("content-type", "").startswith("text/csv")
        and isinstance(csv_body, bytes) and csv_body.startswith(b"\xef\xbb\xbf")
        and "\u5e8f\u53f7" in csv_text and "\u4e0b\u8f7d\u5e76\u586b\u5199\u8003\u7814\u62a5\u540d\u8868" in csv_text,
        {"content_type": csv_headers.get("content-type"), "bytes": len(csv_body) if isinstance(csv_body, bytes) else 0},
    ))

    status, md_body, md_headers = call("GET", base, "/api/prepare-list/" + urllib.parse.quote(matter_id, safe="") + "/export?format=md", raw=True)
    md_text = md_body.decode("utf-8", errors="replace") if isinstance(md_body, bytes) else ""
    results.append(check(
        "prepare-list Markdown export",
        status == 200 and md_headers.get("content-type", "").startswith("text/markdown")
        and md_text.startswith("#") and "\u4e0b\u8f7d\u5e76\u586b\u5199\u8003\u7814\u62a5\u540d\u8868" in md_text,
        {"content_type": md_headers.get("content-type"), "bytes": len(md_body) if isinstance(md_body, bytes) else 0},
    ))

    status, date_result, _ = call("POST", base, "/api/tools/check-date", {"date": "2027-12-08"})
    date_data = (date_result or {}).get("data") or {}
    results.append(check(
        "check-date valid",
        status == 200 and date_result.get("success") is True
        and date_data.get("weekday") == "\u5468\u4e09"
        and isinstance(date_data.get("days_left"), int)
        and bool(date_data.get("suggestion"))
        and bool(date_data.get("recommended_date")),
        {"weekday": date_data.get("weekday"), "days_left": date_data.get("days_left"),
         "recommended_date": date_data.get("recommended_date")},
    ))

    status, bad_date, _ = call("POST", base, "/api/tools/check-date", {"date": "not-a-date"})
    bad_error = (bad_date or {}).get("error") or {}
    results.append(check(
        "check-date invalid envelope",
        status == 200 and bad_date.get("success") is False
        and isinstance(bad_error, dict) and bool(bad_error.get("code")) and bool(bad_error.get("message")),
        bad_error,
    ))

    print("\n%d/%d passed (session=%s)" % (sum(1 for result in results if result), len(results), SESSION_ID))
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
