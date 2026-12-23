# B 修改说明

> 当前状态（2026-12-18 更新）：已完成工作台返工、独立日历专注视图、DAG 三场景级联、最小不可行子集诊断和 Petri 状态机视图。自动化测试用模拟网络响应验证接口契约；未连接真实热点后端时仍使用同结构本地降级。

## 修改目标

将原“通知转任务”首页升级为国赛演示工作台，重点解决首屏下一步、材料操作、DAG 卡点、Agent 轨迹、Copilot 跳转和语音输入展示。

## 修改文件

- `frontend/index.html`：更新标题、主题色和页面描述。
- `frontend/src/main.js`：切换为国赛工作台入口，开屏缩短到 420ms。
- `frontend/src/components/Workbench.js`：新增三栏工作台、交互和状态管理。
- `frontend/src/api2.ts`、`frontend/src/types.ts`：补齐 DAG 场景校验和 Petri 映射接口契约。
- `frontend/src/adapters/nationalApi.js`：按契约封装 URL、Matter、DAG、附件、Copilot 和 ASR 的请求与兜底。
- `frontend/src/adapters/nationalMatter.js`：后端 Matter 到工作台字段的适配。
- `frontend/src/adapters/dagLayout.js`：按节点数动态计算 DAG 布局。
- `frontend/src/guosaiMock.js`：新增考研报名主案例、DAG、材料、附件、Agent、Copilot 数据。
- `frontend/src/workbench.css`：新增工作台视觉、状态、响应式和可访问性样式。
- `frontend/scripts/test-workbench-layout.mjs`：覆盖工作台、日历专注页、三场景级联、还原和 Petri 七档浏览器验收。
- `frontend/tests/setup.js`、`frontend/vitest.config.js`：兼容 Node 26 下 jsdom 未初始化全局存储的问题。
- `frontend/docs/guosai/B_UI说明.md`：界面结构和截图说明。
- `frontend/docs/guosai/screenshots/`：21 张桌面、移动端、场景、Petri、多风格和日夜模式截图，可由 `npm run capture:workbench` 重新生成。

原有 `InputPanel`、`Calendar`、`TaskList`、`CheckForm`、`ModeCard` 等组件未删除，保留后端联调后的复用入口。

## 已实现

- 三栏工作台壳。
- 首屏“下一步”卡片，点击打开材料表并高亮。
- 考研报名主案例。
- SVG DAG，支持节点状态和点击详情。
- 材料表、附件 Tab 和模板下载。
- Agent 轨迹、待确认、日历。
- Copilot 快捷问题、面板跳转和字段高亮。
- URL 自动识别、网页预览和读取进度。
- 单轮语音输入：录音中、转写中、成功插入、失败恢复。
- 四套页面风格：经典、清晰专业、大气展示、高对比，支持本地记忆。
- 独立白天/夜间模式，支持与页面风格任意组合并持久化。
- 当前 DAG 节点、Agent 状态、下一步箭头和页面切换加入轻量动态。
- 顶部四个模块均为独立页面：工作台、我的任务、材料库、日历。
- 点击顶部“日历”进入独立专注视图：左右栏、浮动 Agent 和近期安排侧块隐藏，月历占满主区域。
- DAG 增加“居住证年限不足 / 本地社保不满一年 / 工作证明缺失”三个现场场景，调用 `/api/dag/check` 的 `scenario` 字段。
- 场景故障节点先变红，下游沿 `affected_paths` 级联阻断，边使用流动虚线；接口不可用时按相同字段生成本地降级结果。
- 故障源和所有下游节点都使用 `scenario_state=blocked`，并区分 `scenario_fault=true` 的“场景阻断”与下游“级联阻断”；本地降级与 A 的 `de304a4` 保持同一字段口径。
- DAG / Petri 交通灯统一为“绿色=已完成或可做、黄色=普通阻塞、红色=场景阻断”，场景外节点与边降透明度。
- 非考研主案例缺少“居住证 / 社保 / 工作证明”节点时，场景入口标记为不适用并给出明确提示，不调用场景兜底、不误标节点、不补反向边。
- 诊断栏展示 `infeasible_subset`、级联路径、原文依据、先补哪项和 `explanation`。
- 新增依赖图 / Petri 视图切换；Petri 使用 `/api/dag/petri` 的 places、transitions、arcs、marking，离线时按当前 DAG 生成同结构映射。
- 已按 C 侧契约补齐 URL 预览、URL 分析、附件、DAG、ASR、Copilot API 类型与请求函数。
- URL 预览和 Copilot 优先调用真实接口，接口不可用时自动回退本地 mock。
- 材料状态兼容 `prepared / pending / need_confirm / blocked`，DAG 状态兼容 `done / ready / blocked`。
- 已加入 A 侧 Matter adapter，将后端字段映射到工作台材料、附件、DAG、Agent 和下一步结构。
- 工作台摘要、材料数量、流程数量、截止时间和日历改为跟随当前 Matter，不再使用写死日期。
- DAG 空图、校验失败、附件空表和 Copilot 空结果均有独立状态；DAG 节点详情补充前置与后续步骤。
- 逾期状态统一使用灰色，不继续显示为红色紧急事项。
- Copilot 自由输入原样发送给 `/api/assistant`，未返回 `open_panel` 时不会自动切到材料 Tab。
- DAG 节点支持“标记该步骤完成 / 撤销完成”，完成状态、依赖节点、下一步和规则卡同步更新，并持久化到本地。
- 真实 DAG 以 `dag.nodes` 为主数据源，避免 `step_list` 与 `dag.nodes` 重复；节点覆盖不再出现 `0/0`。
- Agent 轨迹补齐 `validate_input / schema_validate / normalize` 中文名称。
- `/demo` 已加入 Vite 与 Nginx 代理，初始 mock 改为固定 demo 附件真实文件名和下载地址。
- 开始整理时同步判断 URL，不依赖 320ms 预览防抖。
- 空 Matter 显示独立空态，不再回填旧 mock 的摘要和下一步。
- 材料标记已准备后会重算下一步；可映射到 DAG 时同步节点状态。
- 初始 mock 的 10-25 历史节点置为已完成，避免默认出现“时序约束 2 个”。
- 工作台默认案例已切换为 A 提供的 `kaoyanMatterMock`，保留原手写 mock 作为兜底。
- URL 预览兼容 C 契约的 POST 和 A 分支当前的 GET 两种方法。
- 384px 单列布局和三档桌面布局。

## 验证结果

- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm run test`：74/74 通过，新增下游红色断言、真实 5 节点案例防误用、DAG 场景接口、诊断字段、Petri 映射、场景还原与视图切换测试。
- `npm run test:layout`：1920/1440/1083/1024/1000/760/390 七档均无横向滚动；同时验证日历专注模式、三场景级联、MIS 诊断、还原和 Petri 视图。
- `npm run build`：通过。
- `npm run capture:workbench`：21 张截图重新生成，包含 DAG 场景级联诊断与 Petri 状态机视图。
- 1920×1080、1440×900、1024×768、390×844：横向溢出均为 0。
- 页面运行期间 Console 错误为 0（本地 mock 演示环境）。
- 交互检查（本地 mock 演示环境走查结论，不等同真实后端联调通过）：
  - 下一步 → 材料表 → 高亮考研报名表：通过。
  - Copilot 下载报名表 → 附件 Tab → 高亮附件：通过。
  - DAG 点击网上确认节点 → 显示卡点：通过。
  - URL 输入 → 网页预览 → 读取按钮：通过。
  - 按住语音 → 松开转写 → 插入输入框：通过。
  - 待确认处理：2 项降为 1 项：通过。

## 联调待办

- 前端适配层已接入 `/api/url/preview`、`/api/analyze-url`、`/api/dag/check`、附件下载与解析、`/api/assistant` 和 `/api/asr`；自动化测试使用模拟网络响应，不等同于真实后端端到端通过。
- 工作台解析请求等待期间只显示连续加载状态，不再用定时器伪造阶段完成；ASR、附件下载和 Copilot 均调用对应接口。
- `/api/url/preview` 已按 C 的最终契约固定为 POST，前端不再自动回退 GET。
- A 的 `feat/national-ai` 当前为 `2ef92ed`；考研 Matter fixture 继续以 `cc61072` 的最终字段版本为准。
- 2026-12-02 已切换到 `origin/feat/national-integration fadc180`，该基线包含前端 `main 39aef86`，且没有回退 B 的工作台；B 的 8008 proxy 配置已提交到集成分支。
- C 当前 integration 临时联调地址为 `10.182.145.251:8008`，备用 `26.91.154.199:8008`。2026-12-02 从 B 的工作机访问两处 `/health` 均超时，因此尚未完成真实 URL → Matter → DAG → 附件 → Copilot → ASR 的端到端联调。
- `health=real` 只代表主大模型配置为 real；当前 `/api/asr` 使用 `ASR_MOCK_TRANSCRIPT`，截图、报告和答辩中不得写成“真实语音识别”。
- 热点或 Radmin 路由恢复、`/health` 返回 `status=ok` 后，再实际执行 `scripts/smoke_national_api.py`、前端工作台流程和真实联调截图。
