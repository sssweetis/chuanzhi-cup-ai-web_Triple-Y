# -*- coding: utf-8 -*-
"""Analyze-url retry and cache behavior for local demo pages."""
import copy
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

import demo_matter_cache as cache
import main


class DemoAnalyzeStabilityTests(unittest.TestCase):
    def fixture(self):
        path=Path(__file__).with_name('fixtures')/'kaoyan_matter_mock.json'
        return json.loads(path.read_text(encoding='utf-8'))

    def request(self):
        return Request({'type':'http','method':'POST','path':'/api/analyze-url','headers':[], 'query_string':b'', 'server':('127.0.0.1',8000), 'client':('127.0.0.1',12345), 'scheme':'http'})

    def page(self, url):
        return {
            'url': url,
            'final_url': url,
            'title': 'demo notice',
            'text': 'demo notification text',
            'fetched_at': '2026-12-04T12:00:00+08:00',
            'attachments': [],
        }

    def test_thin_first_result_retries_then_cache_hit(self):
        url='http://127.0.0.1:8000/demo/notice/test'
        thin=self.fixture()
        thin['materials']=thin['materials'][:3]
        thin['step_list']=thin['step_list'][:4]
        thin['dag']['nodes']=thin['dag']['nodes'][:5]
        valid=self.fixture()
        responses=[
            {'success':True,'data':copy.deepcopy(thin),'error':None},
            {'success':True,'data':copy.deepcopy(valid),'error':None},
        ]
        calls=[]
        def fake_analyze(_text):
            calls.append(1)
            return responses.pop(0)

        with tempfile.TemporaryDirectory() as tmp:
            old=cache._CACHE_FILE
            cache._CACHE_FILE=Path(tmp)/'cache.json'
            try:
                with patch.dict(os.environ, {
                    'DEMO_ALLOW_LOCAL':'1',
                    'DEMO_ALLOWED_HOSTS':'127.0.0.1',
                    'PORT':'8000',
                    'DEMO_ANALYZE_MAX_ATTEMPTS':'3',
                    'DEMO_MIN_MATERIALS':'6',
                    'DEMO_MIN_DAG_NODES':'8',
                    'DEMO_MIN_STEPS':'5',
                    'DEMO_MATTER_CACHE_ENABLED':'1',
                }, clear=False), patch.object(main, 'preview_url', side_effect=lambda u: self.page(u)), patch.object(main, '_analyze_with_fallback', side_effect=fake_analyze):
                    first=main.analyze_url(main.AnalyzeUrlRequest(url=url, parse_attachments=False, max_attachments=0), self.request())
                    self.assertTrue(first['success'])
                    self.assertEqual(first['data']['source_meta']['demo_attempts'], 2)
                    self.assertEqual(first['data']['source_meta']['demo_cache'], 'miss_saved')
                    second=main.analyze_url(main.AnalyzeUrlRequest(url=url, parse_attachments=False, max_attachments=0), self.request())
                    self.assertTrue(second['success'])
                    self.assertEqual(second['data']['source_meta']['demo_cache'], 'hit')
                    self.assertEqual(len(calls), 2)
            finally:
                cache._CACHE_FILE=old


if __name__ == '__main__':
    unittest.main(verbosity=2)
