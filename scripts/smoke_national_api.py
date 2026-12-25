# -*- coding: utf-8 -*-
"""国赛后端联调 smoke test（无需第三方依赖）。

用法：
    python scripts/smoke_national_api.py
    python scripts/smoke_national_api.py --base http://127.0.0.1:8000 --skip-asr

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
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
import uuid


_SESSION_HEADERS = {}


def call(method: str, base: str, path: str, body=None, headers=None, raw=False):
    url = base.rstrip("/") + path
    data = None
    hdrs = {"Accept": "application/json", **_SESSION_HEADERS}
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
    parser.add_argument("--session", default="web-smoke", help="X-Session-Id used by all requests")
    args = parser.parse_args()
    _SESSION_HEADERS["X-Session-Id"] = args.session
    base = args.base.rstrip("/")
    demo_url = args.demo_url or (base + "/demo/notice/" + urllib.parse.quote("考研报名"))
    results = []

    status, health, _ = call("GET", base, "/health")
    results.append(check("health", status == 200 and health.get("status") == "ok", health))

    q = urllib.parse.quote(demo_url, safe="")
    status, preview, _ = call("GET", base, "/api/url/preview?url=" + q)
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

    material_names = [
        str(item.get("material_name") or item.get("name") or item.get("title") or "")
        for item in (matter.get("materials") or [])
        if isinstance(item, dict)
    ]
    material_text = " ".join(material_names)
    required_materials = {
        "registration_form": "\u8003\u7814\u62a5\u540d\u8868" in material_text,
        "student_status_report": "\u5b66\u7c4d\u5728\u7ebf\u9a8c\u8bc1\u62a5\u544a" in material_text,
        "id_front_back": "\u8eab\u4efd\u8bc1\u6b63\u53cd\u9762" in material_text,
        "recent_photo": "\u8fd1\u671f" in material_text and "\u8bc1\u4ef6\u7167" in material_text,
        "exam_site_confirmation_code": "\u62a5\u8003\u70b9\u786e\u8ba4\u7801" in material_text,
        "integrity_commitment": "\u8003\u751f\u8bda\u4fe1\u627f\u8bfa\u4e66" in material_text,
    }
    demo_cache = (analyze_data.get("source_meta") or {}).get("demo_cache")
    results.append(check(
        "analyze-url material completeness",
        len(material_names) >= 6 and all(required_materials.values()) and demo_cache != "thin_accepted",
        {"count": len(material_names), "required": required_materials, "demo_cache": demo_cache},
    ))

    deadline = (matter.get("deadline") or {}).get("due_at")
    title = str(matter.get("title") or "")
    results.append(check(
        "analyze-url demo date",
        "2028" in title and deadline == "2027-12-08T17:00:00+08:00",
        {"title": title, "due_at": deadline},
    ))

    status, dag, _ = call("POST", base, "/api/dag/check",
                          {"matter": matter, "done_node_ids": []})
    dag_data = (dag or {}).get("data") or {}
    results.append(check("dag check", status == 200 and dag.get("success") is True and "nodes" in dag_data and "edges" in dag_data,
                         dag_data.get("violations")))

    fixture_path = Path(__file__).resolve().parent.parent / "backend" / "fixtures" / "kaoyan_matter_mock.json"
    scenario_matter = json.loads(fixture_path.read_text(encoding="utf-8"))

    status, scenarios, _ = call("GET", base, "/api/dag/scenarios")
    scenario_items = (scenarios or {}).get("data") or []
    scenario_ids = {item.get("id") for item in scenario_items if isinstance(item, dict)}
    results.append(check("dag scenarios", status == 200 and scenarios.get("success") is True and len(scenario_items) == 3,
                         sorted(scenario_ids)))

    status, scenario_check, _ = call("POST", base, "/api/dag/check", {
        "matter": scenario_matter,
        "done_node_ids": ["n1", "n2", "n3"],
        "scenario": "residence_permit",
    })
    scenario_data = (scenario_check or {}).get("data") or {}
    scenario_nodes = {node.get("node_id"): node for node in scenario_data.get("nodes") or []}
    scenario_status = {node_id: node.get("status") for node_id, node in scenario_nodes.items()}
    scenario_states = {node_id: node.get("scenario_state") for node_id, node in scenario_nodes.items()}
    scenario_faults = {node_id: node.get("scenario_fault") for node_id, node in scenario_nodes.items()}
    mis_ids = [item.get("node_id") for item in scenario_data.get("infeasible_subset") or []]
    results.append(check(
        "scenario residence_permit",
        status == 200 and scenario_check.get("success") is True
        and scenario_status.get("n4") == "blocked"
        and scenario_status.get("n6") == "blocked"
        and scenario_status.get("n7") == "blocked"
        and mis_ids == ["n5"],
        {"statuses": scenario_status, "mis": mis_ids},
    ))

    results.append(check(
        "scenario cascade states",
        all(scenario_states.get(node_id) == "blocked" for node_id in ("n4", "n5", "n6", "n7", "n8"))
        and scenario_faults.get("n5") is True
        and scenario_faults.get("n4") is False
        and scenario_faults.get("n6") is False,
        {"states": scenario_states, "faults": scenario_faults},
    ))

    status, petri, _ = call("POST", base, "/api/dag/petri", {
        "matter": scenario_matter,
        "done_node_ids": ["n1", "n2", "n3"],
        "scenario": "residence_permit",
    })
    petri_data = (petri or {}).get("data") or {}
    marking = petri_data.get("marking") or {}
    results.append(check(
        "dag petri",
        status == 200 and petri.get("success") is True
        and len(petri_data.get("transitions") or []) == 8
        and marking.get("p_n1_done") == 1
        and marking.get("p_n5_done") == 0,
        {"transitions": len(petri_data.get("transitions") or []), "marking": marking},
    ))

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
