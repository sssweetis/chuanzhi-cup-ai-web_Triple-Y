# -*- coding: utf-8 -*-
"""附件缓存、DOCX/XLSX/PDF 解析回归（使用本地 demo 文件和缓存，不访问外网）。"""
import hashlib
import unittest
from pathlib import Path

import attachment_store
from attachment_tools import parse_attachment

HERE = Path(__file__).resolve().parent
DEMO = HERE / "demo_notice"


def register(name, mime):
    attachment_id = "att_test_" + name.replace(".", "_")
    attachment_store.register([{
        "attachment_id": attachment_id,
        "attachment_name": name,
        "attachment_type": "reference",
        "attachment_url": "https://example.edu/" + name,
        "download_url": "/api/attachments/%s/download" % attachment_id,
        "source_page_url": "https://example.edu/notice",
        "anchor_text": name,
        "mime": mime,
        "size": None,
        "sha256": None,
        "fetch_status": "pending",
        "parse_status": "not_started",
        "is_template": False,
        "material_id": None,
        "error": None,
    }])
    body = (DEMO / name).read_bytes()
    attachment_store.set_content(attachment_id, body, mime, hashlib.sha256(body).hexdigest())
    return attachment_id


class AttachmentTests(unittest.TestCase):
    def test_docx_parse(self):
        attachment_id = register("报名表.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        result = parse_attachment(attachment_id)
        self.assertEqual(result["attachment"]["parse_status"], "parsed")
        self.assertIn("Triple Y 奖学金报名表", result["text"])

    def test_xlsx_parse(self):
        attachment_id = register("汇总表.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        result = parse_attachment(attachment_id)
        self.assertEqual(result["attachment"]["parse_status"], "parsed")
        self.assertIn("示例同学", result["text"])

    def test_pdf_parse(self):
        attachment_id = register("承诺书.pdf", "application/pdf")
        result = parse_attachment(attachment_id)
        self.assertIn("parse_status", result["attachment"])

    def test_demo_attachment_is_available_to_any_session(self):
        attachment_id = "att_demo_kaoyan_unit_test"
        attachment_store.register([{
            "attachment_id": attachment_id,
            "attachment_name": "demo.txt",
            "attachment_url": "/demo/notice/attachments/demo.txt",
            "mime": "text/plain",
            "fetch_status": "downloaded",
            "parse_status": "not_started",
            "download_url": "/api/attachments/%s/download" % attachment_id,
        }], "default")
        body = b"demo"
        attachment_store.set_content(attachment_id, body, "text/plain", hashlib.sha256(body).hexdigest(), session_id="default")
        record = attachment_store.get(attachment_id, "web-demo-test")
        self.assertIsNotNone(record)
        self.assertEqual(record["session_id"], "web-demo-test")
        self.assertEqual(attachment_store.get_content(attachment_id, "web-demo-test"), body)
        parsed = parse_attachment(attachment_id, "web-demo-test")
        self.assertEqual(parsed["attachment"]["session_id"], "web-demo-test")
        self.assertEqual(parsed["attachment"]["parse_status"], "parsed")

    def test_regular_attachment_stays_session_isolated(self):
        attachment_id = "att_regular_unit_test"
        attachment_store.register([{
            "attachment_id": attachment_id,
            "attachment_name": "private.txt",
            "attachment_url": "https://example.edu/private.txt",
            "mime": "text/plain",
            "fetch_status": "pending",
            "parse_status": "not_started",
        }], "default")
        self.assertIsNone(attachment_store.get(attachment_id, "web-other-test"))

    def test_missing_attachment_is_not_found(self):
        from attachment_tools import AttachmentToolError
        with self.assertRaises(AttachmentToolError) as ctx:
            parse_attachment("att_missing")
        self.assertEqual(ctx.exception.code, "ATTACHMENT_NOT_FOUND")


if __name__ == "__main__":
    unittest.main(verbosity=2)