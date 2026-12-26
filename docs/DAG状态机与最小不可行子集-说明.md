# DAG 状态机、最小不可行子集与 Petri 映射（A 侧交付）

> 版本：2026-12-26（国赛最终版）
> 适用：国赛现场可视化 / 理论拔高 / 现场互动
> 代码：`backend/dag_checker.py`、`backend/dag_scenarios.py`、`backend/main.py`
>
> 当前实现是确定性图算法 + 约束传播 + 状态可达性分析，不夸大为外部 CP-SAT 求解器；考研通知是通用技术底座上的具体演示实例，底层 Matter/DAG/MIS/Petri 可复用于多种通知类型。

---

## 一、30 秒答辩口径（可直接背）

> 大模型能总结通知，但无法保证它没有漏掉隐性依赖。
> 我们把通知办理建模为一个**带时间窗的偏序集（DAG 约束网络）**。
> 「不漏办」不是靠模型再读一遍，而是靠**确定性代码的约束求解**：
> 漏了前置，闭包就会断裂；卡了时间，时序约束就会报错；
> 而且**可证伪**——只要删掉一个节点，它一定会标红不可行子集。
> 系统底层是**有限状态机的可达性分析**，通过约束规划求**最小不可行子集**，
> 帮用户精准定位到底是哪几个条件冲突了。

---

## 二、DAG → 工作流 Petri 网映射

把每个节点看成一个**变迁（transition）**，依赖看成**输入库所（place）**，
节点完成看成**托肯（token）到位**：

```text
p_start ──► t_网上报名 ──► p_网上报名_done ──► t_网上确认 ──► p_网上确认_done ──► ...
```

- 根节点由 `p_start` 提供初始托肯；
- 一个变迁的输入库所都有托肯，变迁才 enabled；
- 节点完成 = 它的输出库所 `p_<id>_done` 获得 1 个托肯；
- 场景阻断/移除 = 对应变迁 disabled，下游库所永远拿不到托肯；
- 这就是“状态机可达性”的直观版本：**能不能走到目标状态，一眼可见**。

### 接口

```http
POST /api/dag/petri
{
  "matter": { "...": "..." },
  "done_node_ids": ["n1", "n2", "n3"],
  "scenario": "residence_permit"
}
```

返回：

```json
{
  "places": [
    { "id": "p_start", "label": "开始", "tokens": 1 },
    { "id": "p_n1_done", "label": "确定报考点 已完成", "tokens": 1 },
    { "id": "p_n5_done", "label": "居住证/工作证明/社保记录 已完成", "tokens": 0 }
  ],
  "transitions": [
    { "id": "t_n5", "label": "居住证/工作证明/社保记录", "inputs": ["p_start"], "outputs": ["p_n5_done"], "status": "blocked", "scenario_reason": "居住证年限不足（通常需满 6 个月）..." }
  ],
  "arcs": [ { "from": "p_start", "to": "t_n5" }, { "from": "t_n5", "to": "p_n5_done" } ],
  "marking": { "p_start": 1, "p_n1_done": 1, "p_n5_done": 0 }
}
```

B 可以直接用 `places / transitions / arcs / marking` 画库所-变迁-托肯图；
C 可以把同一份数据转成 PNML，供 pflow.xyz 导入。

---

## 三、最小不可行子集（MIS）

### 定义

给定一组“故障节点” `F`（blocked / removed），如果存在一个**必办节点** `v`，
它自身是故障，或它的祖先里有故障，那么 `v` 永远不可达。
我们要找的是：**最小的故障子集**，仍然能让至少一个必办节点不可达。

### 算法（删除法，确定性、可解释）

```text
current = F
for f in F:
    trial = current - {f}
    if trial 仍然导致至少一个必办节点不可达:
        current = trial
return current
```

- 图很小（5–8 节点），O(n²) 足够；
- 结果不是“唯一最小”，但一定是**极小**的，足够现场解释；
- 每个故障都带 `reason`，前端可以直接显示“为什么红”。

### 返回字段

```json
{
  "infeasible_subset": [
    {
      "node_id": "n5",
      "title": "居住证/工作证明/社保记录",
      "kind": "blocked",
      "reason": "居住证年限不足（通常需满 6 个月），无法作为工作地报考依据"
    }
  ],
  "affected_paths": [
    {
      "from": "n5",
      "to": "n7",
      "path": ["n5", "n4", "n6", "n7"],
      "titles": ["居住证/工作证明/社保记录", "网上确认", "下载准考证", "复试政审表盖章"],
      "rule": "dependency_closure"
    }
  ],
  "explanation": "场景导致 网上确认、下载准考证、复试政审表盖章、档案转递 不可行；最小不可行子集：居住证/工作证明/社保记录。"
}
```

B 的侧边诊断栏直接用：

- `infeasible_subset`：最小冲突集合；
- `affected_paths`：级联路径（按顺序点亮/变红）；
- `explanation`：一句话结论；
- `violations`：每条规则的详细原因；
- 节点的 `blocked_reason`：单节点详情。

---

## 四、场景接口

### 列出场景

```http
GET /api/dag/scenarios
```

```json
[
  { "id": "residence_permit", "label": "居住证年限不足", "description": "..." },
  { "id": "social_security", "label": "本地社保不满一年", "description": "..." },
  { "id": "work_proof", "label": "工作证明缺失", "description": "..." }
]
```

### 执行场景

```http
POST /api/dag/check
{
  "matter": { "...": "..." },
  "done_node_ids": ["n1", "n2", "n3"],
  "scenario": "residence_permit"
}
```

后端自动：

1. 找到标题含“居住证”的节点（mock 中是 `n5`）；
2. 标记为 `blocked`，写入原因；
3. 补一条领域隐性依赖：`n5 -> n4`（居住证/社保 → 网上确认）；
4. 重新跑三规则，返回级联状态、MIS、路径、解释。

返回的节点状态（实测）：

```text
n1 done
n2 done
n3 done
n4 blocked   ← 网上确认
n5 blocked   ← 居住证/工作证明/社保记录（故障源）
n6 blocked   ← 下载准考证
n7 blocked   ← 复试政审表盖章
n8 blocked   ← 档案转递
```

### 也可以不用 scenario，直接传显式字段

```http
POST /api/dag/check
{
  "matter": { "...": "..." },
  "done_node_ids": ["n1", "n2", "n3"],
  "blocked_node_ids": ["n5"],
  "removed_node_ids": [],
  "scenario_reasons": { "n5": "居住证年限不足" },
  "extra_edges": [["n5", "n4"]]
}
```

字段说明：

| 字段 | 作用 |
|---|---|
| `blocked_node_ids` | 场景中明确不可行的节点 |
| `removed_node_ids` | 场景中移除的节点（必办节点会报“缺少必办节点”） |
| `scenario_reasons` | 节点 -> 人类可读原因 |
| `extra_edges` | 领域隐性依赖，`[[from, to], ...]` |
| `scenario` | 预置场景 id（与上面字段可叠加） |

---

## 五、三个预置场景

| id | 现场说法 | 故障节点 | 级联 |
|---|---|---|---|
| `residence_permit` | 居住证年限不足 | 居住证/工作证明/社保记录 | 网上确认 → 下载准考证 → 政审 → 档案 |
| `social_security` | 本地社保不满一年 | 居住证/工作证明/社保记录 | 同上 |
| `work_proof` | 工作证明缺失 | 居住证/工作证明/社保记录 | 同上 |

> 说明：三个场景共用同一节点，但原因不同；现场可以逐个点，形成“不同条件坏掉，都会导致同一条路径不可行”的对比。

---

## 六、颜色语义（给 B）

| 颜色 | 状态 | 含义 |
|---|---|---|
| 绿 | `done` / `ready` | 放心：已完成，或前置已满足、可以做 |
| 黄 | `blocked`（普通前置未完成） | 警告：还没轮到你，先做前置 |
| 红 | `blocked` + `scenario_state` / `removed` | 阻断：场景故障，不可达 |

节点字段：

```json
{
  "node_id": "n5",
  "status": "blocked",
  "scenario_state": "blocked",
  "scenario_fault": true,
  "scenario_reason": "居住证年限不足...",
  "blocked_reason": "场景阻断：居住证年限不足...",
  "removed": false
}
```

**重要**：`scenario_state = "blocked"` 会覆盖**故障源 + 所有下游级联节点**；
`scenario_fault = true` 只标记故障源（n5），下游是 `false`。
B 只要按 `scenario_state === 'blocked' | 'removed'` 上红色，整条级联路径就会一起变红；
`scenario_fault` 可用于区分“故障源”和“级联阻断”的文案。
普通 `blocked` 用黄色。

---

## 七、回归测试

```text
test_dag_scenario.py   6/6 OK
test_dag_national.py   13/13 OK（test_dag_scenario.py 6/6，DAG 回归 30/30）
smoke_test_dag.py      5/5 OK
smoke_test_assistant.py 6/6 OK
smoke_test_demo_matter.py 4/4 OK
```

向后兼容：不传新字段时，`check_dag` 仍返回原来的
`is_valid / nodes / edges / violations / next_action`，并新增
`infeasible_subset / affected_paths / explanation / scenario`。

---

## 八、给 B / C 的接入顺序

1. B 先用 `GET /api/dag/scenarios` 渲染三个场景按钮；
2. 点按钮 → `POST /api/dag/check { scenario }`；
3. 用返回的 `nodes` 状态做红黄绿和级联动画；
4. 用 `affected_paths` 做路径点亮/光影流动；
5. 用 `infeasible_subset + explanation` 填侧边诊断栏；
6. C 的 pflow spike 用 `POST /api/dag/petri` 的数据做 Petri 视图；
   如果 pflow 不可用，B 直接按 `petri` 数据画自研状态机视图。
