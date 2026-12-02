# B 修改说明

> 当前状态（2026-12-01 复核）：UI 完成；URL、Matter、DAG、附件、Copilot 和 ASR 的请求与字段映射已在适配层按 C 侧契约接好，并带加载、错误与兜底；但尚未完成真实后端端到端联调，后端不可达时回退 demo mock。截图仍是当前 UI 验收截图，不等同于真实后端联调成功截图。

## 修改目标

将原“通知转任务”首页升级为国赛演示工作台，重点解决首屏下一步、材料操作、DAG 卡点、Agent 轨迹、Copilot 跳转和语音输入展示。

## 修改文件

- `frontend/index.html`：更新标题、主题色和页面描述。
- `frontend/src/main.js`：切换为国赛工作台入口，开屏缩短到 420ms。
- `frontend/src/components/Workbench.js`：新增三栏工作台、交互和状态管理。
- `frontend/src/adapters/nationalApi.js`：按契约封装 URL、Matter、DAG、附件、Copilot 和 ASR 的请求与兜底。
- `frontend/src/adapters/nationalMatter.js`：后端 Matter 到工作台字段的适配。
- `frontend/src/adapters/dagLayout.js`：按节点数动态计算 DAG 布局。
- `frontend/src/guosaiMock.js`：新增考研报名主案例、DAG、材料、附件、Agent、Copilot 数据。
- `frontend/src/workbench.css`：新增工作台视觉、状态、响应式和可访问性样式。
- `frontend/docs/guosai/B_UI说明.md`：界面结构和截图说明。
- `frontend/docs/guosai/screenshots/`：19 张桌面、移动端、多风格和日夜模式截图，可由 `npm run capture:workbench` 重新生成。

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
- 已按 C 侧契约补齐 URL 预览、URL 分析、附件、DAG、ASR、Copilot API 类型与请求函数。
- URL 预览和 Copilot 优先调用真实接口，接口不可用时自动回退本地 mock。
- 材料状态兼容 `prepared / pending / need_confirm / blocked`，DAG 状态兼容 `done / ready / blocked`。
- 已加入 A 侧 Matter adapter，将后端字段映射到工作台材料、附件、DAG、Agent 和下一步结构。
- 工作台摘要、材料数量、流程数量、截止时间和日历改为跟随当前 Matter，不再使用写死日期。
- DAG 空图、校验失败、附件空表和 Copilot 空结果均有独立状态；DAG 节点详情补充前置与后续步骤。
- 逾期状态统一使用灰色，不继续显示为红色紧急事项。
- 工作台默认案例已切换为 A 提供的 `kaoyanMatterMock`，保留原手写 mock 作为兜底。
- URL 预览兼容 C 契约的 POST 和 A 分支当前的 GET 两种方法。
- 384px 单列布局和三档桌面布局。

## 验证结果

- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm run test`：59/59 通过，包含 Workbench、A 侧 Matter adapter、动态 DAG 和 C 侧 URL、附件、DAG、Copilot、ASR 契约测试。
- `npm run test:layout`：1920/1440/1024/390 四档均无横向滚动，首屏下一步可见，390px Agent 入口可见。
- `npm run build`：通过。
- `npm run capture:workbench`：19 张截图重新生成，尺寸与文件名已核对。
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
- A 已确认 `b8beef5` 只新增 smoke 脚本，`cc61072` 的考研 Matter fixture 就是最终字段版本。
- 2026-12-02 远程不存在 `feat/national-integration`。当前 `origin/feat/national-ai` 为 `2ef92ed`，`origin/feat/national-url` 为 `8dcc5d0`，后者尚未包含前者的最新提交；需要 A/C 先完成集成分支后再做 B 的真实 E2E。
- C 当前 integration 临时联调地址为 `10.182.145.251:8008`，备用 `26.91.154.199:8008`。2026-12-02 从 B 的工作机访问两处 `/health` 均超时，因此尚未完成真实 URL → Matter → DAG → 附件 → Copilot → ASR 的端到端联调。
- `health=real` 只代表主大模型配置为 real；当前 `/api/asr` 使用 `ASR_MOCK_TRANSCRIPT`，截图、报告和答辩中不得写成“真实语音识别”。
- 热点或 Radmin 路由恢复、`/health` 返回 `status=ok` 后，再实际执行 `scripts/smoke_national_api.py`、前端工作台流程和真实联调截图。
