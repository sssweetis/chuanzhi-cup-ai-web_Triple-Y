# -*- coding: utf-8 -*-
"""国赛现场场景：阻断级联 + 最小不可行子集 + Petri 映射的回归测试。"""
import json
import unittest
from pathlib import Path

from dag_checker import build_petri_net, check_dag
from dag_scenarios import list_scenarios, resolve_scenario


def fixture() -> dict:
    path = Path(__file__).with_name("fixtures") / "kaoyan_matter_mock.json"
    return json.loads(path.read_text(encoding="utf-8"))


class DagScenarioTests(unittest.TestCase):
    def setUp(self):
        self.matter = fixture()
        self.scenario = resolve_scenario(self.matter, "residence_permit")

    def test_scenario_resolves_fault_and_implicit_edge(self):
        self.assertEqual(self.scenario["fault_id"], "n5")
        self.assertEqual(self.scenario["target_id"], "n4")
        self.assertEqual(self.scenario["blocked_node_ids"], ["n5"])
        self.assertEqual(self.scenario["extra_edges"], [["n5", "n4"]])
        self.assertIn("居住证", self.scenario["reasons"]["n5"])

    def test_cascade_blocks_downstream(self):
        result = check_dag(
            self.matter,
            ["n1", "n2", "n3"],
            blocked_node_ids=self.scenario["blocked_node_ids"],
            extra_edges=self.scenario["extra_edges"],
            reasons=self.scenario["reasons"],
        )
        status = {node["node_id"]: node["status"] for node in result["nodes"]}
        nodes_by_id = {node["node_id"]: node for node in result["nodes"]}
        for node_id in ("n4", "n5", "n6", "n7", "n8"):
            self.assertEqual(status[node_id], "blocked", node_id)
            self.assertEqual(nodes_by_id[node_id]["scenario_state"], "blocked", node_id)
        # 故障源与下游级联节点都要标红；只有故障源 scenario_fault=true
        self.assertTrue(nodes_by_id["n5"]["scenario_fault"])
        for node_id in ("n4", "n6", "n7", "n8"):
            self.assertFalse(nodes_by_id[node_id]["scenario_fault"], node_id)
        self.assertEqual(result["infeasible_subset"][0]["node_id"], "n5")
        self.assertTrue(result["affected_paths"])
        self.assertTrue(any(path["to"] == "n7" for path in result["affected_paths"]))
        self.assertIn("最小不可行子集", result["explanation"])
        self.assertTrue(any("被阻断" in v["message"] for v in result["violations"]))

    def test_removed_node_reports_missing_required(self):
        result = check_dag(self.matter, ["n1", "n2", "n3"], removed_node_ids=["n5"])
        self.assertTrue(any("缺少必办节点" in v["message"] for v in result["violations"]))
        status = {node["node_id"]: node["status"] for node in result["nodes"]}
        self.assertEqual(status["n5"], "blocked")
        self.assertTrue(result["nodes"][4]["removed"])

    def test_backward_compatible_without_scenario(self):
        result = check_dag(self.matter, ["n1", "n2", "n3"])
        self.assertIn("nodes", result)
        self.assertIn("violations", result)
        self.assertIn("next_action", result)
        self.assertEqual(result["infeasible_subset"], [])
        self.assertEqual(result["scenario"]["blocked"], [])

    def test_petri_mapping_has_tokens_and_transitions(self):
        petri = build_petri_net(
            self.matter,
            ["n1", "n2", "n3"],
            blocked_node_ids=self.scenario["blocked_node_ids"],
            extra_edges=self.scenario["extra_edges"],
            reasons=self.scenario["reasons"],
        )
        self.assertEqual(len(petri["transitions"]), 8)
        self.assertEqual(petri["marking"]["p_n1_done"], 1)
        self.assertEqual(petri["marking"]["p_n5_done"], 0)
        status = {t["id"]: t["status"] for t in petri["transitions"]}
        self.assertEqual(status["t_n4"], "blocked")
        self.assertEqual(status["t_n5"], "blocked")

    def test_scenarios_are_listed(self):
        ids = {item["id"] for item in list_scenarios()}
        self.assertEqual(ids, {"residence_permit", "social_security", "work_proof"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
