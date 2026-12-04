# -*- coding: utf-8 -*-
"""DAG 校验 5 类用例。"""
import unittest

from dag_checker import check_dag


def matter(nodes, required=None):
    return {"dag": {"nodes": nodes, "required_node_ids": required or [n["node_id"] for n in nodes]}}


class DagTests(unittest.TestCase):
    def test_all_pass(self):
        m = matter([
            {"node_id": "n1", "title": "网上报名", "dependencies": []},
            {"node_id": "n2", "title": "网上确认", "dependencies": ["n1"]},
        ])
        result = check_dag(m, ["n1", "n2"])
        self.assertTrue(result["is_valid"])
        self.assertEqual(result["violations"], [])

    def test_missing_node(self):
        m = matter([{"node_id": "n1", "title": "网上报名", "dependencies": []}], ["n1", "n2"])
        result = check_dag(m, ["n1"])
        self.assertIn("node_coverage", [v["rule"] for v in result["violations"]])

    def test_missing_dependency(self):
        m = matter([
            {"node_id": "n1", "title": "网上报名", "dependencies": []},
            {"node_id": "n2", "title": "网上确认", "dependencies": ["n1"]},
        ])
        result = check_dag(m, ["n2"])
        self.assertIn("dependency_closure", [v["rule"] for v in result["violations"]])

    def test_temporal_constraint(self):
        m = matter([{"node_id": "n1", "title": "居住登记", "dependencies": [], "not_before": "2099-01-01T00:00:00+08:00"}])
        result = check_dag(m, ["n1"])
        self.assertIn("temporal_constraint", [v["rule"] for v in result["violations"]])

    def test_cycle_dependency(self):
        m = matter([
            {"node_id": "n1", "title": "A", "dependencies": ["n2"]},
            {"node_id": "n2", "title": "B", "dependencies": ["n1"]},
        ])
        result = check_dag(m, [])
        self.assertIn("dependency_closure", [v["rule"] for v in result["violations"]])


if __name__ == "__main__":
    unittest.main(verbosity=2)