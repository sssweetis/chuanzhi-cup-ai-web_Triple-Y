# 不漏办 · Triple Y 工作台

> 面向考研报名、奖助学金、入职材料、政务办理等书面通知场景的 AI 办事清单助手。
> 把一条通知变成**下一步明确、材料可核对、依赖可校验、结论可追溯**的办事清单。

![Python](https://img.shields.io/badge/Python-3.10+-blue.svg)
![License](https://img.shields.io/badge/License-MIT-green.svg)
![Version](https://img.shields.io/badge/Version-National%20Final-625bd1.svg)
![CI](https://img.shields.io/badge/CI-passing-success.svg)

> **当前版本（2026-12-25 国赛版）**
> 基线：`main @ 03d56db`（包含国赛 DAG 场景、Petri 视图、链接解析、附件库、Copilot、国赛工作台与 2028 考研主案例）。
> 在线演示：<https://1732ff14.r22.cpolar.top/>（如临时入口不可用，可按本文档本地启动；演示视频与截图见 `docs/` 与 `frontend/docs/guosai/`）。
> 主案例：`2028年硕士研究生招生考试报名资格与报考点材料核对`，截止 `2027-12-08 17:00`。
> **口径说明**：`/health` 的 `mode=real` 表示主大模型使用真实 DeepSeek；当前 `/api/asr` 使用 `ASR_MOCK_TRANSCRIPT` 演示转写（mock），不是真实语音识别。

---

## 一、项目简介

### 1.1 解决什么问题

学生和职场人每天面对大量“通知”：考研报名、奖助学金、落户社保、入职材料、项目申报……
这些通知有三个共同痛点：

1. **信息散**：网页、附件、群消息、截图到处都有；
2. **材料多**：不知道要交什么、在哪下载、当前什么状态；
3. **容易漏**：步骤之间存在先后依赖和等待期，漏一步就可能全盘重来。

### 1.2 我们做了什么

「不漏办」把一条通知变成一张**可执行、可校验、可追溯**的办事清单：

```text
通知 / 链接 / 截图 PDF / 语音（ASR mock）
        ↓
结构化 Matter（标题、截止、材料、步骤、附件、原文）
        ↓
DAG 三规则校验（节点覆盖 + 依赖闭包 + 时序约束）
        ↓
场景级联 / 最小不可行子集 / Petri 状态机视图
        ↓
今天先做什么 + 材料清单 + 附件 + 原文依据
        ↓
Copilot 只读导航助手（在哪、为什么、下一步）
```

### 1.3 国赛核心亮点

1. **LLM + 确定性校验的神经符号式工作流**：大模型负责从通知中抽取结构化 Matter；DAG 规则引擎负责检查节点覆盖、依赖闭包、时序约束，输出可复现、可测试、可解释。
2. **现场场景级联与最小不可行子集**：内置“居住证年限不足 / 本地社保不满一年 / 工作证明缺失”三个现场场景，故障源与下游 5 个节点同时变红，诊断栏直接给出最小不可行子集、级联路径、原文依据和先补哪项。
3. **Petri 状态机视图**：依赖图可一键切换为 Petri 视图（库所 / 变迁 / 托肯），把“为什么卡住、为什么可做”讲到状态机层；主案例场景为 8 transitions / 4 tokens。
4. **全链路可演示**：URL 预览 → 真实 `analyze-url` → Matter → 附件下载/解析 → DAG 校验 → 场景级联 → Copilot；主案例真实缓存返回 9 项材料（6 项核心材料全部存在）/ 7 个节点。
5. **下一步优先的工作台**：三栏布局、红黄绿交通灯、诊断栏、四套风格、白天/夜间、1920/1083/390 响应式，真实交互而非静态原型。
6. **可测试、可交付**：smoke 18/18、后端 DAG 测试与回归、前端 75/75 单测、七档布局检查、CI、真实联调报告、23 张截图与彩排视频。

---

## 二、核心功能

| 模块 | 能力 | 状态 |
|---|---|---|
| 输入 | 粘贴文字 / 链接导入 / 截图或 PDF / 按住说话（ASR mock） | ✅ |
| 链接解析 | `/api/url/preview` 预览、发现附件；`/api/analyze-url` 生成 Matter；demo cache 稳定命中 | ✅ |
| 主案例 | 2028 考研报名，截止 2027-12-08 17:00，6 项核心材料，8 节点默认案例 | ✅ |
| 材料表 | 必填/选填/条件、状态、模板/附件、原文来源、标记已准备/撤销，联动下一步与 DAG | ✅ |
| DAG 三规则 | 节点覆盖、依赖闭包、时序约束；节点详情、步骤完成/撤销 | ✅ |
| 现场互动 | 三场景级联变红、诊断栏、最小不可行子集、还原流程、真实 5 节点案例防误用 | ✅ |
| Petri 视图 | `/api/dag/petri`，库所/变迁/托肯可视化，失败兜底明确 | ✅ |
| 附件 | 下载、预览、加入材料库、正文解析；失效附件显示“仅原链接” | ✅ |
| Copilot | `/api/assistant` 只读导航问答，材料/DAG/附件问题联动面板；失败回退本地导航 | ✅ |
| 语音 | `/api/asr` 转写接入与失败恢复；当前为 **ASR mock** | ✅（mock） |
| 工作台页面 | 工作台 / 我的任务 / 材料库 / 日历，下一步优先，四套风格与夜间模式 | ✅ |
| 保留能力 | 文字/截图/PDF 解析、OCR 兜底、RAG 材料追问、补充通知对比、导出、日期工具、会话隔离、限流、MCP stdio（后端能力保留） | ✅ 后端保留 |

> 说明：国赛主工作台聚焦“单通知 → Matter → DAG → 附件 → Copilot”全链路；省赛已有的 RAG 追问、补充通知对比、清单导出等后端接口继续保留，接口见 `docs/接口契约.md` 与 `/docs`。

---

## 三、系统架构

```text
浏览器（Vite + 原生 JS/TS 适配层）
  ├─ Workbench.js          国赛工作台：下一步、材料、DAG、诊断栏、Petri、Copilot
  ├─ nationalMatter.js     Matter → 工作台字段映射
  ├─ nationalApi.js        URL / DAG / 附件 / Copilot / ASR 请求适配
  ├─ dagLayout.js          按节点数动态分层布局
  └─ workbench.css         红黄绿状态、级联动画、诊断栏、响应式

FastAPI 后端（backend/）
  ├─ main.py               路由、demo 页面、analyze-url、demo cache
  ├─ service.py            Matter 抽取与规范化
  ├─ dag_checker.py        节点覆盖 / 依赖闭包 / 时序约束 / 级联 / Petri 映射
  ├─ dag_scenarios.py      三个预置现场场景
  ├─ demo_matter_cache.py  demo Matter 最小完整性校验与落盘缓存
  ├─ attachment_store.py   附件元数据与字节存储
  ├─ attachment_tools.py   下载 / 解析 / 映射
  ├─ assistant.py          Copilot 只读确定性回答
  ├─ url_preview.py        链接预览与安全校验
  └─ asr.py                语音转写（OpenAI-compatible，当前 demo 用 mock）

共享能力（src/）
  ├─ notification_extractor.py  Matter 数据模型与复杂度/结构校验
  ├─ mcp_server.py              最小 MCP stdio Server（可选工具集成）
  └─ test_*.py                  AI 加固 / 对比 / 日期 / OCR / MCP 测试
```

### 3.1 核心接口

| 接口 | 作用 |
|---|---|
| `GET /health` | 健康检查（`mode=real` 表示主大模型 real） |
| `POST /api/url/preview` | 网页预览、附件发现 |
| `POST /api/analyze-url` | 网页 → Matter（demo 缓存命中稳定） |
| `POST /api/analyze` / `analyze-image` / `analyze-pdf` | 文字 / 截图 / PDF → Matter |
| `POST /api/dag/check` | DAG 三规则校验 + 场景级联 |
| `GET /api/dag/scenarios` | 三个现场场景 |
| `POST /api/dag/petri` | DAG → Petri 状态机映射 |
| `GET /api/attachments/{id}` / `download` / `POST .../parse` | 附件元数据 / 下载 / 解析 |
| `POST /api/assistant` | Copilot 只读问答 |
| `POST /api/asr` | 语音转写（当前 mock） |
| 省赛保留接口 | `/api/ask`、`/api/compare`、`/api/prepare-list`、`/api/export`、`/api/evidence`、`/api/files`、`/api/tools/check-date` 等 |

---

## 四、快速开始

### 4.1 环境要求

- Python 3.10+
- Node.js 18+（Vite 5）
- 可选：Chrome / Edge（前端截图与布局检查）、ffmpeg（彩排视频）

### 4.2 后端启动

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# 编辑 .env：LLM_ENABLE_MOCK=0、LLM_API_KEY=...、LLM_BASE_URL=...、LLM_MODEL=deepseek-flash
python -m uvicorn main:app --host 0.0.0.0 --port 8008
```

健康检查：<http://127.0.0.1:8008/health>  
接口文档：<http://127.0.0.1:8008/docs>

> 不配置真实 Key 时可用 Mock 模式；演示主案例的日期与内容以 `.env` 和 `backend/fixtures/` 为准。密钥只放本地 `.env`，不要提交。

### 4.3 前端启动

```powershell
cd frontend
npm install
npm run dev
```

打开 <http://127.0.0.1:5173/>。Vite 默认将 `/api`、`/health`、`/demo` 代理到 `http://10.182.145.251:8008`；本机可临时设置：

```powershell
$env:VITE_PROXY_TARGET = "http://127.0.0.1:8008"
npm run dev
```

### 4.4 常用验证命令

```powershell
# 后端国赛 smoke（18 项）
python scripts/smoke_national_api.py --base http://127.0.0.1:8008

# A 侧 DAG / 场景测试
cd backend
python -m pytest test_dag_national.py test_dag_scenario.py -q

# 前端质量门禁
cd frontend
npm run ci
npm run test:layout
```

---

## 五、测试与验收结果

| 项目 | 结果 |
|---|---|
| 真实后端 smoke `scripts/smoke_national_api.py` | **18/18 PASS**（连续两轮；含 9 材料/6 核心材料、日期、DAG、三场景、Petri、附件、ASR mock、Copilot） |
| DAG 回归 | **30/30 PASS** |
| A 侧后端单测 | `test_dag_national.py` 13/13 + `test_dag_scenario.py` 6/6 |
| 前端单测 | **75/75 PASS** |
| 前端构建 / typecheck / lint | `npm run ci` 通过 |
| 七档布局检查 | 1920 / 1440 / 1083 / 1024 / 1000 / 760 / 390 均无横向溢出 |
| 真实浏览器彩排 | 三轮 × 三场景 = **9/9**；每次 5 个红色级联节点 + 诊断栏；Petri 8 transitions / 4 tokens；无降级横幅；控制台错误 0 |
| 真实联调截图 | 23 张（`frontend/docs/guosai/screenshots/`），含 1083/1920 场景与 Petri |
| 真实联调报告 | `frontend/docs/guosai/B_真实联调报告.json`（status=passed） |
| 彩排备份视频 | `frontend/docs/guosai/videos/B-三次真实彩排.mp4`（1920×1080 H.264，约 3 分 52 秒） |
| 在线入口 | 前端 `https://1732ff14.r22.cpolar.top/`；本地 `http://10.182.145.251:5173/` + `:8008` |
| CI | GitHub Actions `main #87` 成功 |

> ASR 为 mock，不是真实语音识别；`/health mode=real` 只代表主大模型为 real，答辩与截图中不得写成“真实语音识别”。

---

## 六、目录结构

```text
backend/                  FastAPI 后端、DAG/场景/Petri、附件、Copilot、ASR mock、fixtures
frontend/                 Vite 前端、国赛工作台、适配层、测试、国赛交付物 docs/guosai
src/                      共享抽取模型、MCP stdio server、AI 加固/RAG/对比/日期测试
scripts/                  smoke_national_api.py、构建/打包/部署/自检脚本
docs/                     技术文档、作品介绍、演示脚本、接口契约、国赛说明、pflow 技术验证
frontend/docs/guosai/     B 侧国赛说明、21+ 张截图、真实联调报告、彩排视频
```

### 关键文档

- 技术文档：`docs/技术文档.md` / `.html` / `.pdf`
- 作品介绍：`docs/作品介绍文档.md` / `.html` / `.pdf`
- 演示脚本：`docs/演示视频脚本.md`
- 国赛功能演示：`docs/功能演示-20261204.md`、`docs/最终验收报告-20261204.md`（2026-12-25 口径更新）
- 工作台 UI 说明：`frontend/docs/guosai/B_UI说明.md`
- 真实联调报告：`frontend/docs/guosai/B_真实联调报告.json`
- DAG 状态机说明：`docs/DAG状态机与最小不可行子集-说明.md`
- pflow 可行性验证：`docs/pflow-spike/评估结论.md`（仅验证材料，不接入主 UI）
- 环境变量：`docs/environment_variables.md`、`backend/.env.example`

---

## 七、边界与后续规划

- **ASR**：当前 `/api/asr` 为 mock 演示口径，真实语音识别作为后续接入项。
- **账号与协作**：当前按 `X-Session-Id` 做会话隔离，没有登录/多用户权限体系。
- **文档与 OCR**：重点支持清晰截图与文字型 PDF；扫描 PDF、手写体、复杂表格需人工确认或改用截图。
- **RAG**：当前为混合词法检索（非向量检索）；国赛主工作台聚焦单通知链路，RAG 追问/对比/导出后端保留并继续维护。
- **pflow**：仅做过离线技术验证（`docs/pflow-spike`），主 UI 使用自研 SVG + Petri 视图。
- **在线演示**：当前使用 cpolar 临时公网入口；评审期间需保持 5173/8008 与隧道在线，并以本地启动和演示视频作为兜底。

---

## 八、团队与许可

- 队伍：**Triple Y**（李丹阳 / 敬柯盈 / 方可圆）
- 仓库：<https://github.com/sssweetis/chuanzhi-cup-ai-web_Triple-Y>
- 许可证：MIT（见 `LICENSE`）

> 不漏办：把一条通知，变成一张不会漏的办事清单。
