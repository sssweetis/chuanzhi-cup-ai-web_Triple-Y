# -*- coding: utf-8 -*-
"""附件 ↔ 材料映射测试。"""
import unittest

from attachment_mapping import map_attachments_to_materials


class AttachmentMappingTests(unittest.TestCase):
    def test_maps_template(self):
        matter = {"materials": [
            {"material_id": "m1", "material_name": "报考点对照表"},
            {"material_id": "m2", "material_name": "政审表"},
        ]}
        atts = [
            {"attachment_id": "a1", "attachment_name": "附件1：报考点对照表.docx"},
            {"attachment_id": "a2", "attachment_name": "附件3：政审表模板.xlsx"},
            {"attachment_id": "a3", "attachment_name": "通知原文.pdf"},
        ]
        result = map_attachments_to_materials(matter, atts)
        self.assertEqual(result["materials"][0]["template_attachment_id"], "a1")
        self.assertEqual(result["materials"][1]["template_attachment_id"], "a2")
        self.assertEqual(result["attachments"][0]["material_id"], "m1")
        self.assertTrue(result["attachments"][0]["is_template"])
        self.assertNotIn("material_id", result["attachments"][2])

    def test_no_false_match(self):
        matter = {"materials": [{"material_id": "m1", "material_name": "身份证复印件"}]}
        result = map_attachments_to_materials(matter, [{"attachment_id": "a1", "attachment_name": "通知原文.pdf"}])
        self.assertNotIn("material_id", result["attachments"][0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
