# A 侧接口适配说明

> 当前状态（2026-12-01 复核）：字段适配与请求函数已按契约完成；自动化测试使用模拟网络响应，尚未连接真实后端做端到端验证。后端不可达时回退本地考研 mock，相关截图为 UI 验收截图。

## 来源

- 后端 AI 分支：`feat/national-ai`，当前远程最新为 `b8beef5`；该提交只新增 smoke 脚本，fixture 仍以 `cc61072` 为最终版
- 后端 URL 分支：`feat/national-url`，当前远程最新为 `af6bf25`；正式联调前仍需新建 `feat/national-integration` 并显式合并 A 分支
- 考研 Matter mock：`frontend/src/fixtures/kaoyanMatterMock.json`
- 映射实现：`frontend/src/adapters/nationalMatter.js`

## 已完成的字段适配

| 后端字段                                    | 工作台字段                            |
| ------------------------------------------- | ------------------------------------- |
| `material.material_id`                      | `material.id`                         |
| `material.material_name`                    | `material.name`                       |
| `material.material_type`                    | `material.type`                       |
| `material.template_attachment_id`           | 通过附件表映射为 `material.template`  |
| `material.source_ref.quote`                 | `material.source`                     |
| `done / ready / blocked`                    | `done / ready / blocked`，UI 兼容展示 |
| `node_id / id`                              | `dag.node.id`                         |
| `blocked_reason / blockedReason`            | `dag.node.blockedReason`              |
| `edges.from / source`                       | `dag.edges[from]`                     |
| `edges.to / target`                         | `dag.edges[to]`                       |
| `attachment.attachment_id`                  | `attachment.id`                       |
| `attachment.attachment_name`                | `attachment.name`                     |
| `mime / size / fetch_status / parse_status` | 附件展示与下载状态                    |
| `workflow_trace`                            | Agent 轨迹                            |
| `todo_list[0]`                              | 首屏“下一步”                          |

## URL 预览方法兼容

- C 侧当前契约写的是 `POST /api/url/preview`。
- A 侧分支当前实现写的是 `GET /api/url/preview?url=...`。
- 前端先按 C 契约发 POST；如果返回 404 或 405，再自动回退 GET。
- 建议 A/C 在 12 月 1 日前统一为一个方法，避免生产代理层出现差异。

## 运行时行为

- 工作台默认使用 A 的考研 Matter mock 渲染 6 项材料、3 个附件和 8 个 DAG 节点。
- URL 预览优先调用真实接口；接口不可用时回退本地预览。
- URL、文字和截图/PDF 解析使用真实请求；等待期间只显示连续加载状态，不再用定时器伪造阶段完成。
- 适配层已按契约封装 `/api/analyze-url`、`/api/analyze`、图片/PDF 分析、DAG、Copilot 和 ASR 请求；待真实后端联调验证。
- 附件下载通过带 `X-Session-Id` 的 Blob 请求完成，不再生成前端假文件。
- ASR 使用浏览器录音并上传 `audio` 字段；失败时显示“改用文字”。
- Copilot 优先调用 `/api/assistant`；接口不可用时回退本地动作映射。
- 附件解析调用 `/api/attachments/{id}/parse`，失败时保留当前材料状态。
- ASR 函数已按 `audio` 字段实现，真实 provider 未配置时继续显示“改用文字”兜底。

## 仍需 A/C 提供

- 一个可访问的后端测试地址。
- URL 预览 GET/POST 的最终统一结论。
- 真实附件 ID、下载链接和解析结果。
- 可用的 ASR provider 或确认 `ASR_MOCK_TRANSCRIPT`。
- 真实 DAG 校验结果与 Copilot actions 的端到端响应。
