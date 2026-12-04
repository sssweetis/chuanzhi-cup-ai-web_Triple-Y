# -*- coding: utf-8 -*-
"""Demo Matter validation and cache regression tests."""
import json
import tempfile
import unittest
from pathlib import Path

import demo_matter_cache as cache


class DemoMatterTests(unittest.TestCase):
    def fixture(self):
        path=Path(__file__).with_name('fixtures')/'kaoyan_matter_mock.json'
        return json.loads(path.read_text(encoding='utf-8'))

    def test_full_fixture_passes_minimum_validation(self):
        ok, issues=cache.validate_demo_matter(self.fixture(), (6, 8, 5))
        self.assertTrue(ok, issues)

    def test_thin_matter_is_rejected(self):
        matter=self.fixture()
        matter['materials']=matter['materials'][:3]
        matter['step_list']=matter['step_list'][:4]
        matter['dag']['nodes']=matter['dag']['nodes'][:5]
        ok, issues=cache.validate_demo_matter(matter, (6, 8, 5))
        self.assertFalse(ok)
        self.assertTrue(any('materials' in issue for issue in issues))
        self.assertTrue(any('dag nodes' in issue for issue in issues))
        self.assertTrue(any('steps' in issue for issue in issues))

    def test_cache_roundtrip_uses_persistent_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            old=cache._CACHE_FILE
            cache._CACHE_FILE=Path(tmp)/'cache.json'
            try:
                matter=self.fixture()
                key='demo-key'
                self.assertTrue(cache.save_cached_matter(key, matter, 'http://127.0.0.1/demo/notice/test'))
                loaded=cache.load_cached_matter(key)
                self.assertEqual(loaded['title'], matter['title'])
                self.assertEqual(len(loaded['materials']), len(matter['materials']))
            finally:
                cache._CACHE_FILE=old

    def test_cache_key_ignores_host_but_tracks_path_and_content(self):
        a=cache.demo_cache_key('http://10.0.0.1:8008/demo/notice/kaoyan', 'body')
        b=cache.demo_cache_key('http://127.0.0.1:8008/demo/notice/kaoyan', 'body')
        c=cache.demo_cache_key('http://127.0.0.1:8008/demo/notice/kaoyan', 'body changed')
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)


if __name__ == '__main__':
    unittest.main(verbosity=2)
