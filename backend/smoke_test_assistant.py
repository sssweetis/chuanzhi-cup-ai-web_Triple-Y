# -*- coding: utf-8 -*-
"""Copilot 确定性回答测试（不依赖 FastAPI / API Key）。"""
import json
import unittest
from pathlib import Path

from assistant import answer

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "kaoyan_dag.json"


class AssistantTests(unittest.TestCase):
    def setUp(self):
        self.matter = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.matter["materials"] = [
            {"material_id": "mat_1", "material_name": "报名表", "material_type": "required", "status": "pending"},
            {"material_id": "mat_2", "material_name": "成绩单", "material_type": "required", "status": "need_confirm", "condition": "大一/大二"},
        ]
        self.context = {
            "page": "matter",
            "matter": self.matter,
            "done_node_ids": ["n1", "n2", "n3"],
            "selected_material_id": "mat_1",
            "attachments": [
                {"attachment_id": "att_1", "attachment_name": "报考点对照表.docx"}
            ],
        }

    def test_where_materials(self):
        result = answer("材料表在哪里？", self.context)
        self.assertTrue(result["found"])
        self.assertIn("材料", result["answer"])
        self.assertTrue(any(a["type"] == "open_panel" and a["panel"] == "materials" for a in result["actions"]))

    def test_next_action(self):
        result = answer("下一步先做什么？", self.context)
        self.assertTrue(result["found"])
        self.assertIn("下一步", result["answer"])
        self.assertTrue(result["actions"])

    def test_missing(self):
        result = answer("为什么缺成绩单？", self.context)
        self.assertTrue(result["found"])
        self.assertIn("成绩单", result["answer"])

    def test_attachment(self):
        result = answer("报名表怎么下载？", self.context)
        self.assertTrue(result["found"])
        self.assertIn("附件", result["answer"])
        self.assertTrue(any(a["type"] == "open_attachment" for a in result["actions"]))

    def test_docs(self):
        result = answer("这个项目怎么部署？", self.context)
        self.assertTrue(result["found"])
        self.assertTrue(result["citations"])

    def test_empty(self):
        result = answer("", self.context)
        self.assertFalse(result["found"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
