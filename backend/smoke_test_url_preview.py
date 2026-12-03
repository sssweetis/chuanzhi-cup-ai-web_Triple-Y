# -*- coding: utf-8 -*-
"""URL 预览安全与正文抽取回归（无需外网）。"""
import os
import unittest
from unittest.mock import patch

from url_preview import URLPreviewError, _request_url, extract_page, validate_public_url


class UrlPreviewTests(unittest.TestCase):
    def assert_blocked(self, url, code):
        with self.assertRaises(URLPreviewError) as ctx:
            validate_public_url(url)
        self.assertEqual(ctx.exception.code, code)

    def test_empty_url(self):
        self.assert_blocked("", "URL_EMPTY")

    def test_file_scheme(self):
        self.assert_blocked("file:///C:/secret.txt", "URL_SCHEME")

    def test_javascript_scheme(self):
        self.assert_blocked("javascript:alert(1)", "URL_SCHEME")

    def test_localhost(self):
        self.assert_blocked("http://localhost/health", "URL_BLOCKED")

    def test_loopback_ip(self):
        self.assert_blocked("http://127.0.0.1/health", "URL_PRIVATE")

    def test_private_ip(self):
        self.assert_blocked("http://10.0.0.1/notice", "URL_PRIVATE")

    def test_cloud_metadata_ip(self):
        self.assert_blocked("http://169.254.169.254/latest/meta-data", "URL_PRIVATE")

    def test_unusual_port(self):
        self.assert_blocked("https://example.com:8080/notice", "URL_PORT")

    def test_demo_local_url_requires_flag(self):
        url = "http://127.0.0.1:8000/demo/notice/test"
        with patch.dict(os.environ, {"DEMO_ALLOW_LOCAL": "0", "PORT": "8000"}, clear=False):
            self.assert_blocked(url, "URL_PORT")
        with patch.dict(os.environ, {"DEMO_ALLOW_LOCAL": "1", "PORT": "8000"}, clear=False):
            parsed = validate_public_url(url)
            self.assertEqual(parsed.path, "/demo/notice/test")

    def test_demo_allowed_hosts_is_exact_and_demo_only(self):
        url = "http://10.182.145.251:8000/demo/notice/test"
        with patch.dict(os.environ, {
            "DEMO_ALLOW_LOCAL": "1",
            "DEMO_ALLOWED_HOSTS": "10.182.145.251",
            "PORT": "8000",
        }, clear=False):
            parsed = validate_public_url(url)
            self.assertEqual(parsed.hostname, "10.182.145.251")
        with patch.dict(os.environ, {
            "DEMO_ALLOW_LOCAL": "1",
            "DEMO_ALLOWED_HOSTS": "10.0.0.99",
            "PORT": "8000",
        }, clear=False):
            self.assert_blocked(url, "URL_PORT")

    def test_demo_local_flag_does_not_open_other_paths_or_ports(self):
        with patch.dict(os.environ, {"DEMO_ALLOW_LOCAL": "1", "PORT": "8000"}, clear=False):
            self.assert_blocked("http://127.0.0.1:8000/private", "URL_PORT")
            self.assert_blocked("http://127.0.0.1:8001/demo/notice/test", "URL_PORT")

    def test_request_url_percent_encodes_unicode(self):
        request_url = _request_url("http://127.0.0.1:8000/demo/notice/\u8003\u7814\u62a5\u540d?q=\u901a\u77e5")
        self.assertTrue(request_url.isascii())
        self.assertIn("%E8%80%83", request_url)

    def test_extracts_text_title_and_attachments(self):
        html = '''
        <html><head><title>奖学金通知</title><script>alert(1)</script></head>
        <body><h1>申请通知</h1><p>大一提交高中成绩单，大二提交上一学年成绩单。</p>
        <a href="/files/报名表.docx">附件1：报名表</a>
        <a href="/files/承诺书.pdf">承诺书</a>
        <a href="/files/照片.jpg">现场照片</a>
        </body></html>
        '''
        page = extract_page(html, "https://example.edu/notice/123")
        self.assertEqual(page["title"], "奖学金通知")
        self.assertIn("大一提交高中成绩单", page["text"])
        self.assertNotIn("alert", page["text"])
        self.assertEqual(len(page["attachments"]), 2)
        self.assertTrue(page["attachments"][0]["download_url"].startswith("/api/attachments/att_"))
        self.assertEqual(page["attachments"][0]["attachment_name"], "报名表.docx")

    def test_attachment_limit(self):
        links = "".join('<a href="/files/%d.pdf">附件%d</a>' % (i, i) for i in range(8))
        page = extract_page("<html><body>通知正文%s</body></html>" % links, "https://example.edu/notice")
        self.assertLessEqual(len(page["attachments"]), 5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
