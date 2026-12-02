# -*- coding: utf-8 -*-
"""A 侧 DAG 规则测试：覆盖节点覆盖、依赖闭包、时序、输出结构、属性/遗漏注入。"""
import copy
import json
import random
import unittest
from datetime import datetime, timezone
from pathlib import Path

from dag_checker import check_dag
from notification_extractor import Matter


HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "kaoyan_dag.json"


def load_matter():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def all_required_ids(matter):
    return list(matter["dag"]["required_node_ids"])


class DagRuleTests(unittest.TestCase):
    def test_fixture_all_done_is_valid(self):
        m = load_matter()
        result = check_dag(m, all_required_ids(m), now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertTrue(result["is_valid"], result["violations"])
        self.assertGreaterEqual(len(result["nodes"]), 8)
        self.assertGreaterEqual(len(result["edges"]), 6)
        self.assertIsNone(result["next_action"])

    def test_required_node_present_but_not_done(self):
        m = load_matter()
        result = check_dag(m, ["n1", "n2", "n3", "n4", "n5", "n6", "n7"], now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        rules = [v["rule"] for v in result["violations"]]
        self.assertIn("node_coverage", rules)
        self.assertFalse(result["is_valid"])

    def test_missing_required_node_in_graph(self):
        m = load_matter()
        m["dag"]["required_node_ids"].append("n_missing")
        result = check_dag(m, all_required_ids(m), now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertIn("node_coverage", [v["rule"] for v in result["violations"]])

    def test_dependency_closure(self):
        m = load_matter()
        # n4 需要 n2/n3；只完成 n2，不完成 n3
        result = check_dag(m, ["n1", "n2", "n4"], now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertIn("dependency_closure", [v["rule"] for v in result["violations"]])

    def test_cycle_dependency(self):
        m = {
            "dag": {
                "required_node_ids": ["a", "b"],
                "nodes": [
                    {"node_id": "a", "title": "A", "dependencies": ["b"]},
                    {"node_id": "b", "title": "B", "dependencies": ["a"]},
                ],
            }
        }
        result = check_dag(m, ["a", "b"], now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertIn("dependency_closure", [v["rule"] for v in result["violations"]])

    def test_not_before(self):
        m = load_matter()
        result = check_dag(m, ["n5"], now=datetime(2026, 10, 1, tzinfo=timezone.utc))
        self.assertIn("temporal_constraint", [v["rule"] for v in result["violations"]])

    def test_due_at_overdue(self):
        m = {
            "dag": {
                "required_node_ids": ["n1"],
                "nodes": [
                    {"node_id": "n1", "title": "截止动作", "due_at": "2026-01-01T00:00:00+08:00"}
                ],
            }
        }
        result = check_dag(m, [], now=datetime(2026, 2, 1, tzinfo=timezone.utc))
        self.assertIn("temporal_constraint", [v["rule"] for v in result["violations"]])

    def test_edge_min_wait(self):
        m = {
            "dag": {
                "required_node_ids": ["n1", "n2"],
                "nodes": [
                    {"node_id": "n1", "title": "居住登记", "completed_at": "2026-01-01T00:00:00+08:00"},
                    {
                        "node_id": "n2",
                        "title": "居住证",
                        "dependencies": [{"from": "n1", "min_wait_minutes": 60}],
                        "completed_at": "2026-01-01T00:30:00+08:00",
                    },
                ],
            }
        }
        result = check_dag(m, ["n1", "n2"], now=datetime(2026, 2, 1, tzinfo=timezone.utc))
        self.assertIn("temporal_constraint", [v["rule"] for v in result["violations"]])

    def test_step_list_fallback(self):
        m = {
            "step_list": [
                {"step_id": "s1", "title": "准备材料", "order": 1, "status": "pending"},
                {"step_id": "s2", "title": "提交材料", "order": 2, "status": "pending", "dependencies": ["s1"]},
            ]
        }
        result = check_dag(m, ["s1", "s2"], now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertTrue(result["is_valid"])
        self.assertEqual(result["next_action"], None)

    def test_property_prefix_done_is_valid(self):
        # 属性测试：按拓扑顺序生成随机 DAG，完成前缀应始终 valid；漏掉前缀中一个节点应能抓出。
        rng = random.Random(20261128)
        for _ in range(30):
            n = rng.randint(2, 8)
            nodes = []
            for i in range(n):
                deps = [f"n{j}" for j in range(i) if rng.random() < 0.35]
                nodes.append({"node_id": f"n{i}", "title": f"节点{i}", "dependencies": deps})
            m = {"dag": {"required_node_ids": [f"n{i}" for i in range(n)], "nodes": nodes}}
            done = [f"n{i}" for i in range(n)]
            result = check_dag(m, done, now=datetime(2026, 12, 1, tzinfo=timezone.utc))
            self.assertTrue(result["is_valid"], result["violations"])
            if n > 1:
                missing = done[:-1]
                result2 = check_dag(m, missing, now=datetime(2026, 12, 1, tzinfo=timezone.utc))
                self.assertFalse(result2["is_valid"])

    def test_matter_dag_roundtrip(self):
        matter = Matter.from_dict({
            "schema_version": "1.0",
            "id": "m1",
            "mode": "complex",
            "title": "DAG roundtrip",
            "status": "not_started",
            "dag": {"nodes": [{"node_id": "n1", "title": "A"}]},
        })
        self.assertIn("dag", matter.to_dict())
        self.assertEqual(matter.to_dict()["dag"]["nodes"][0]["node_id"], "n1")

    def test_attach_dag_exposes_ui_aliases(self):
        from dag_checker import attach_dag
        matter = {
            "step_list": [
                {"step_id": "s1", "title": "甲", "order": 1},
                {"step_id": "s2", "title": "乙", "order": 2, "dependencies": ["s1"]},
            ]
        }
        dag = attach_dag(matter)["dag"]
        self.assertEqual(dag["nodes"][0]["id"], "s1")
        self.assertEqual(dag["nodes"][0]["blockedReason"], "")
        self.assertEqual(dag["edges"][0]["source"], "s1")
        self.assertEqual(dag["edges"][0]["target"], "s2")

    def test_missing_injection_demo(self):
        m = load_matter()
        # 注入漏项：删掉“网上确认”，模拟模型漏抽
        m2 = copy.deepcopy(m)
        m2["dag"]["nodes"] = [n for n in m2["dag"]["nodes"] if n["node_id"] != "n4"]
        result = check_dag(m2, all_required_ids(m), now=datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertIn("node_coverage", [v["rule"] for v in result["violations"]])


if __name__ == "__main__":
    unittest.main(verbosity=2)

