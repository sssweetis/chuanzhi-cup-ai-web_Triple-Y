# A 侧接口适配说明

> 当前状态（2026-12-02 复核）：字段适配与请求函数已按契约完成；integration 验收基线为 `fadc180`，B 的前端联调配置提交为 `1c2654b`。自动化测试使用模拟网络响应，B 尚未连真实后端做端到端验证。

## 来源

- 后端 AI 分支：`feat/national-ai`，当前远程为 `2ef92ed`
- 后端 URL 分支：`feat/national-url`，当前远程为 `8dcc5d0`
- 最终集成基线：`feat/national-integration`，当前为 `fadc180`，包含前端 `main 39aef86`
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

## URL 预览方法

- 最终正式接口为 `POST /api/url/preview`。
- 前端已移除 GET 自动回退，正式请求不再依赖 A 分支的旧 GET 实现。
- GET 如仍保留，仅由后端用于调试兼容，不作为前端正式契约。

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

## 联调前确认

- 正式 URL 预览方法已确定为 `POST /api/url/preview`，GET 仅保留后端调试兼容。
- ASR 当前使用 `ASR_MOCK_TRANSCRIPT`，不是真实语音识别；`health=real` 只代表主大模型配置。
- integration 临时后端端口为 `8008`；B 的工作机当前访问 `10.182.145.251:8008` 和 `26.91.154.199:8008` 仍超时。
- 只有在 B 实际跑完 URL → Matter → DAG → 附件 → Copilot → ASR mock 后，才能标记真实 E2E 通过。
