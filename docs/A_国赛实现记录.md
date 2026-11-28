# A 侧国赛实现记录（截至 2026-11-28）

> 分支：`feat/national-ai`（基于 C 的 `origin/feat/national-url`，未覆盖 main）  
> 目标优先级：**DAG 三规则 → 公开网页链接 → Copilot → 语音**。  
> 说明：前端 B 尚未接入；以下为 A 侧后端能力。

## 已完成

### 1. DAG 三规则（最高优先级）

文件：

- `backend/dag_checker.py`（替换 C 的适配器，HTTP 签名不变）
- `backend/fixtures/kaoyan_dag.json`（考研报名案例）
- `backend/dag_demo.py`（正常/漏节点/漏前置/时序演示）
- `backend/test_dag_national.py`（11 项规则/属性/遗漏注入测试）
- `backend/smoke_test_dag.py`（C 原 5 项兼容测试）

规则：

- `node_coverage`：必办节点必须存在于图，并且出现在完成/计划完成集合；
- `dependency_closure`：完成 v 前，pred(v) 必须完成；缺失依赖/环也报；
- `temporal_constraint`：`not_before`、`due_at`、边上 `min_wait_seconds`；
- 输出新增 `nodes / edges`，供 B 画 DAG 图；
- `next_action` 由规则计算，不由模型随口给；
- 属性测试：随机 DAG、按拓扑前缀完成、漏掉一个节点必须报错；
- 遗漏注入：删掉“网上确认”节点，检查器报 `node_coverage`。

### 2. 公开网页链接

C 已实现：

- `/api/url/preview`
- `/api/analyze-url`
- `/api/attachments/{id}` / download / parse
- 考研本地 demo 页 + 3 个附件

A 补：

- `attach_dag(matter)`：任何解析结果都补 `matter["dag"]`；
- `_ensure_sources` 现在会调用 `attach_dag`；
- `attachment_mapping.py`：把网页附件映射到材料，补 `template_attachment_id` / `attachment.material_id`；
- `/api/analyze-url` 返回的 Matter 现在带附件和 DAG。

### 3. Copilot

文件：

- `backend/assistant.py`
- `backend/smoke_test_assistant.py`（6 项测试）
- `backend/main.py` 新增 `POST /api/assistant`

能力：

- 产品问题检索（`docs/*.md` / README）；
- “材料表在哪” → `open_panel(materials)`；
- “下一步” → 调 DAG 检查器，返回 next_action；
- “为什么缺成绩单” → 读当前 Matter 的材料状态/条件；
- “报名表怎么下载” → `open_attachment`；
- 默认只读；不修改数据；不知道就说不知道。

### 4. 语音

C 已实现 `/api/asr`（OpenAI-compatible + `ASR_MOCK_TRANSCRIPT`）。  
A 侧暂不新增语音接口；B 负责录音 UI，转写文本进入现有 `/api/analyze` 管道。  
真实 provider/Key/model 仍待确认；演示先用 mock，前端保留文字兜底。

## 测试

```text
python test_dag_national.py           11/11
python smoke_test_dag.py               5/5
python smoke_test_attachment_mapping.py 2/2
python smoke_test_assistant.py         6/6
python -m compileall -q backend
```

## 未完成 / 交给 B

- 工作台 V2；
- 首屏下一步卡/DAG 图；
- 材料表/附件 Tab；
- Copilot 面板与 `open_panel` / `highlight_field`；
- 麦克风录音 + `/api/asr`；
- 1920×1080 截图与演示走查。

## 给 C 的 DAG 契约

最终函数签名保持：

```python
check_dag(matter: dict, done_node_ids: list[str], now: datetime | None = None) -> dict
```

HTTP 不变；返回新增 `nodes` / `edges`，B 用于画图。C 可直接用 A 的 `backend/dag_checker.py` 替换适配器。

节点字段：

```json
{
  "node_id": "n1",
  "title": "网上报名",
  "required": true,
  "order": 2,
  "dependencies": [{"from": "n0", "min_wait_seconds": 0}],
  "not_before": "2026-09-01T00:00:00+08:00",
  "due_at": "2026-10-25T22:00:00+08:00",
  "completed_at": null,
  "source_ref": {"quote": "..."}
}
```

## 追加（显式 DAG / Copilot 润色）

- Matter 新增可选 dag 字段，prompt 已要求复杂通知输出显式 DAG；ttach_dag 作为兜底从 step_list 构建。
- Copilot 默认确定性回答；设置 COPILOT_LLM_POLISH=1 且配置 LLM_API_KEY 后，可用真实模型基于产品文档片段润色，失败自动回退。
- 新增 	est_matter_dag_roundtrip，DAG 字段可正确往返。
