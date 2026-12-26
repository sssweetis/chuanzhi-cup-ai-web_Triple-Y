# B 修改说明

> 当前状态（2026-12-26 更新）：国赛工作台已完成；省赛材料追问、通知对比、导出清单和日期核对四组能力已接回新工作台高级工具抽屉，并完成新正式公网页面真实接口验收。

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
- `frontend/docs/guosai/screenshots/`：27 张桌面、移动端、1083/1920 场景、Petri、高级工具、多风格和日夜模式截图；常规页由 `npm run capture:workbench` 生成，真实场景图由 `npm run verify:live` 与 `npm run verify:provincial` 生成。
- 高级工具抽屉：右侧抽屉 680px，390 全屏，四 Tab 均独立加载、错误/空态/加载态完整，支持按钮、遮罩和 Esc 关闭及焦点返回。
- 材料追问：文件上传、`data.items` 列表、删除、示例材料、带证据回答、来源渲染和材料外拒答。
- 通知对比：原/补充通知输入、示例填充、差异类型、受影响待办和人工确认渲染。
- 导出清单：严格先保存再导出，CSV 固定下载 `tasks.csv`，Markdown 固定下载 `tasks.md`，JSON 错误不会伪装成下载。
- 日期核对：默认取当前 Matter 截止日，展示星期、剩余天数、节假日、建议日期和人工确认。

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
- 主案例已与 A 的 `7f3f50c` 统一为“2028年硕士研究生招生考试报名资格与报考点材料核对”，主截止 `2027-12-08 17:00`，节点日期同步到 2027-10-25、2027-11-01、2027-12-08、2027-12-15。
- “试用考研案例”与进行中事项卡片会完整恢复默认主案例：清除真实解析结果、链接预览、场景与 Petri 状态，恢复 6 项材料、8 个流程节点、2/6 已准备和默认 Copilot，同时保留按 matter id 记录的已准备/已完成状态。
- Vite proxy 支持 `VITE_PROXY_TARGET` 临时覆盖，默认目标仍为 C 的局域网站点。
- URL 预览兼容 C 契约的 POST 和 A 分支当前的 GET 两种方法。
- 384px 单列布局和三档桌面布局。

## 验证结果

- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm run test`：83/83 通过，新增高级工具抽屉、四组接口参数/结果/错误与恢复主案例回归。
- `npm run test:layout`：1920/1440/1083/1024/1000/760/390 七档均无横向滚动；同时验证日历专注模式、三场景级联、MIS 诊断、还原和 Petri 视图。
- `npm run build`：通过。
- `npm run verify:provincial`：通过，在正式公网 `https://9f7a99.r3.cpolar.cn/` 完成材料内回答与来源、材料外拒答、两版通知差异、CSV/Markdown 保存导出、日期核对，Console 错误 0。
- `npm run capture:workbench`：21 张常规截图重新生成；真实联调另外生成 1083/1920 四张场景与 Petri 截图。
- 1920×1080、1440×900、1024×768、390×844：横向溢出均为 0。
- 页面运行期间 Console 错误为 0。
- 交互检查（本地 mock 演示环境走查结论，不等同真实后端联调通过）：
  - 下一步 → 材料表 → 高亮考研报名表：通过。
  - Copilot 下载报名表 → 附件 Tab → 高亮附件：通过。
  - DAG 点击网上确认节点 → 显示卡点：通过。
  - URL 输入 → 网页预览 → 读取按钮：通过。
  - 按住语音 → 松开转写 → 插入输入框：通过。
  - 待确认处理：2 项降为 1 项：通过。
- `npm run verify:live`：通过，在 C 的最新正式公网页面直接验证。
  - 真实 `/api/analyze-url` 返回“2028年硕士研究生招生考试报名通知”、9 项材料和 7 个节点；材料表实际渲染 9 项，6 项核心材料全部存在。点击“试用考研案例”后无需刷新恢复 6 项材料、8 个 DAG 节点，真实接口与链接状态清除。
  - 恢复后 8 个节点、三个现场场景均可用，选中节点恢复为 `n3`。
  - `/api/dag/check`：n4/n5/n6/n7/n8 均为 `scenario_state=blocked`；n5 `scenario_fault=true`，n4/n6/n7/n8 为 `false`。
  - `/api/dag/petri`：9 places、8 transitions、18 arcs。
  - 三轮彩排、每轮三个场景：9/9 通过。
  - 每次均 5 个级联节点为红色、诊断栏可见、无本地降级横幅、无横向溢出。
  - 真实截图：`screenshots/20-dag-scenario-1920.png`、`screenshots/21-petri-view-1920.png`、`screenshots/22-dag-scenario-1083.png`、`screenshots/23-petri-view-1083.png`。
  - 备份视频：`videos/B-三次真实彩排.mp4`，1920×1080、H.264、约 3 分 52 秒。
- C 侧复核：正式 5173 已部署 `9fc9811`，8008 与 cpolar 正常；C 网络完成三场景和 Petri 走查，无降级横幅、控制台错误为 0。

## 真实联调结果与边界

- 前端适配层已接入 `/api/url/preview`、`/api/analyze-url`、`/api/dag/check`、附件下载与解析、`/api/assistant` 和 `/api/asr`。
- 工作台解析请求等待期间只显示连续加载状态，不再用定时器伪造阶段完成；ASR、附件下载和 Copilot 均调用对应接口。
- `/api/url/preview` 已按 C 的最终契约固定为 POST，前端不再自动回退 GET。
- `health=real` 只代表主大模型配置为 real；当前 `/api/asr` 使用 `ASR_MOCK_TRANSCRIPT`，截图、报告和答辩中不得写成“真实语音识别”。
- 真实 DAG 场景与 Petri 链路已通过；其他材料、附件、Copilot 链路继续使用既有自动化契约测试和现场走查，不把 DAG 联调结果扩大成所有接口都已人工验收。
