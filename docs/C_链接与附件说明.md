# C 侧：链接、附件、DAG 与 ASR 说明（国赛版）

> 更新时间：2026-12-26（国赛最终版；公网前端 `https://6b096305.r22.cpolar.top/`，后端 `https://37137720.r22.cpolar.top/`）
> 分支：`feat/national-url`
> 最终候选版：2026-12-03 23:59
> 目标：薄、稳、安全地支撑前端的链接导入、附件下载、DAG 校验和单轮语音输入。

## 1. 已实现接口

### 1.1 `POST /api/url/preview`

请求：

```json
{ "url": "https://example.edu/notice/123" }
```

成功返回：

```json
{
  "success": true,
  "data": {
    "url": "https://example.edu/notice/123",
    "final_url": "https://example.edu/notice/123",
    "title": "通知标题",
    "site": "example.edu",
    "excerpt": "正文摘要",
    "fetched_at": "2026-11-28T12:00:00+08:00",
    "attachments": []
  },
  "error": null
}
```

正文完整内容另在 `text` 字段返回，供 `/api/analyze-url` 和本地调试使用。预览不会自动下载附件。

### 1.2 `POST /api/analyze-url`

请求：

```json
{
  "url": "https://example.edu/notice/123",
  "parse_attachments": true,
  "max_attachments": 5
}
```

返回 `matter / source_meta / attachments / trace`。`source_meta` 包含 `url / title / fetched_at / content_hash`；本地 demo 还会返回 `demo_cache` 和 `demo_attempts`。

### 1.3 附件

```http
GET  /api/attachments/{attachment_id}
GET  /api/attachments/{attachment_id}/download
POST /api/attachments/{attachment_id}/parse
```

附件字段至少包含：

```json
{
  "attachment_id": "att_abc123",
  "attachment_name": "报名表.docx",
  "attachment_type": "template",
  "attachment_url": "https://example.edu/files/报名表.docx",
  "download_url": "/api/attachments/att_abc123/download",
  "source_page_url": "https://example.edu/notice/123",
  "anchor_text": "附件1：报名表",
  "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "size": 24576,
  "sha256": "…",
  "fetch_status": "downloaded",
  "parse_status": "parsed",
  "is_template": true,
  "material_id": null,
  "error": null
}
```

`fetch_status`: `pending / downloaded / failed / blocked / too_large`
`parse_status`: `not_started / parsed / failed / unsupported`

`download_url` 只返回受控相对路径，不把外部 URL 直接交给浏览器下载。

### 1.4 `POST /api/dag/check`

请求：

```json
{
  "matter": { "dag": { "nodes": [] } },
  "done_node_ids": ["n1"]
}
```

返回 `is_valid / nodes / edges / violations / next_action`，规则包括 `node_coverage`、`dependency_closure`、`temporal_constraint`。签名为 `check_dag(matter, done_node_ids, now=None)`；`nodes / edges` 供前端画图。node_coverage 检查 required 节点未完成，temporal 支持 `not_before / due_at / min_wait_seconds`。`backend/dag_checker.py` 已合并 A 的正式实现。

### 1.5 `POST /api/asr`

```http
Content-Type: multipart/form-data
field: audio
```

成功返回：

```json
{"success": true, "data": {"transcript": "请帮我看看这个考研报名通知"}, "error": null}
```

音频不落盘、不记录原文。支持 WAV / MP3 / M4A / WebM / OGG，单文件 ≤10MB。未配置 `ASR_API_KEY` 时返回 `ASR_NOT_CONFIGURED`；12/3 演示设置 `ASR_MOCK_TRANSCRIPT`，前端保留“改用文字”兜底。接口保持 OpenAI-compatible，不写死 Key。

### 1.6 `POST /api/assistant`

请求 `{ "question": "...", "context": {...} }`。只读 Copilot 返回 `answer / citations / actions / found / suggested_questions`，不修改 Matter 或任务数据。

## 2. 给 B 的 Mock JSON

```json
{
  "success": true,
  "data": {
    "url": "https://example.edu/notice/123",
    "final_url": "https://example.edu/notice/123",
    "title": "考研报名通知",
    "site": "example.edu",
    "excerpt": "网上报名后依次完成网上确认、准考证、复试政审和档案转递。",
    "fetched_at": "2026-11-28T12:00:00+08:00",
    "attachments": [
      {
        "attachment_id": "att_mock_1",
        "attachment_name": "报考点对照表.docx",
        "attachment_type": "template",
        "attachment_url": "https://example.edu/files/报考点对照表.docx",
        "download_url": "/api/attachments/att_mock_1/download",
        "source_page_url": "https://example.edu/notice/123",
        "anchor_text": "附件1：报考点对照表",
        "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "size": 24576,
        "sha256": null,
        "fetch_status": "pending",
        "parse_status": "not_started",
        "is_template": true,
        "material_id": null,
        "error": null
      }
    ]
  },
  "error": null
}
```

## 3. 安全限制

- 只允许 `http/https`；拒绝 `file://`、`javascript:`。
- 仅当 `DEMO_ALLOW_LOCAL=1` 时，额外放行 `DEMO_ALLOWED_HOSTS` 中的精确 host 和 `/demo/notice/*` 页面；生产环境必须为 `0`。
- DNS 解析后拒绝回环、私网、链路本地、保留地址和云 metadata；重定向逐跳校验。
- 正文最大 2MB；单附件最大 10MB；单页最多 5 个附件；超时默认 10 秒、重定向最多 3 次。
- 下载接口强制 `Content-Disposition: attachment`，不内联渲染外部 HTML。
- 文件名清洗，不允许路径穿越；附件字节落在 `backend/data/attachments/`，不暴露服务器绝对路径。
- 不绕过登录、付费墙、验证码；不记录 Key、Cookie 或音频原文。
- 单轮 ASR，不做实时电话、不保存录音。

## 4. 错误码

| 错误码 | 说明 |
| --- | --- |
| `URL_INVALID` | URL 格式、协议、端口或 DNS 不合法 |
| `URL_BLOCKED` | localhost、内网、保留地址、云 metadata |
| `FETCH_TIMEOUT` | 抓取网页超时 |
| `FETCH_HTTP_ERROR` | 目标页面 4xx/5xx 或重定向异常 |
| `CONTENT_EMPTY` | 页面没有可提取正文或内容类型不支持 |
| `TOO_LARGE` | 正文超过 2MB |
| `ATTACHMENT_NOT_FOUND` | 附件不存在或过期 |
| `ATTACHMENT_TOO_LARGE` | 单附件超过 10MB |
| `ATTACHMENT_INVALID_CONTENT` | 下载结果是网页而不是附件 |
| `ATTACHMENT_UNSUPPORTED` | 暂不支持解析该附件类型 |
| `ATTACHMENT_PARSE_FAILED` | PDF/DOCX/XLSX 等解析失败 |
| `DEMO_MATTER_INCOMPLETE` | demo Matter 未达到最小材料、DAG 或步骤数量，已拦截薄结果 |
| `DEMO_MATTER_FAILED` | demo Matter 重试后仍未生成 |
| `DAG_MATTER_REQUIRED` | 未提供 Matter |
| `DAG_CHECK_FAILED` | DAG 校验异常 |
| `ASR_NOT_CONFIGURED` | 未配置语音识别服务 |
| `ASR_UNSUPPORTED` | 音频格式不支持 |
| `ASR_TIMEOUT` | 语音识别超时 |
| `ASR_FAILED` | 语音识别失败 |
| `ASR_EMPTY` | 没有识别到语音内容 |
| `ASR_TOO_LARGE` | 音频超过 10MB |

## 5. 本地 demo

本地 demo 需要在后端进程中设置：

```powershell
$env:DEMO_ALLOW_LOCAL = "1"
$env:ASR_MOCK_TRANSCRIPT = "请帮我看看这个考研报名通知"
```

启动后端后访问：

```text
http://127.0.0.1:8000/demo/notice/考研报名
```

页面包含依赖链：网上报名 → 网上确认 → 准考证 → 复试政审 → 档案转递，以及 3 个虚构附件：

- `报考点对照表.docx`
- `网上确认材料清单.pdf`
- `政审表模板.xlsx`

断网也可访问。附件链接全部是本地受控路径。

### Demo Matter 稳定性

`/api/analyze-url` 对 `DEMO_ALLOWED_HOSTS` 中的 `/demo/notice/*` 启用额外稳定性策略：

- 默认最多尝试 3 次，使用 `DEMO_ANALYZE_MAX_ATTEMPTS` 配置；
- 最小完整性要求：材料不少于 6、DAG 节点不少于 8、步骤不少于 5；
- 只有通过完整性校验的 Matter 才写入 `backend/data/demo_matter_cache.json`；
- 缓存键由 demo 路径和正文内容哈希组成，host 或临时 IP 改变不会让页面内容失效；
- 后续请求命中缓存时返回 `source_meta.demo_cache=hit`，避免同一 demo 在答辩时出现材料数量漂移；
- 重试后仍为薄 Matter 时返回 `DEMO_MATTER_INCOMPLETE`，不会把 3 材料/5 节点的不完整结果交给前端；
- 缓存仅用于本地 demo，不改变普通 URL 的 AI 调用和 SSRF 规则。

## 6. 测试结果

```text
smoke_test_url_preview.py: 13/13
Demo Matter / analyze-url 稳定性测试: 25/25（国赛版真实缓存：9 项材料 / 7 节点 / 6 项核心材料齐全）
smoke_test_attachments.py: 6/6
smoke_test_dag.py: 5/5
test_dag_national.py: 13/13
smoke_test_attachment_mapping.py: 2/2
smoke_test_assistant.py: 6/6
smoke_test_asr.py: 4/4
scripts/smoke_national_api.py: 18/18（连续两轮；DAG 回归 30/30）
scripts/smoke_provincial_tools.py: 12/12（8008 / 5173 / cpolar 连续两轮）
```

已覆盖：URL 协议/私网/metadata 拒绝、正文与附件发现、DOCX/XLSX/PDF 本地解析、DAG 12 类正式规则、附件↔材料映射、Copilot 只读回答、ASR mock/格式/空音频/大小限制，以及省赛文件上传/RAG问答/双通知对比/先保存后导出/日期核对。

## 7. 当前未完成

- 真实公网站点的附件 404、防盗链、重定向和超时兼容性还需补测。
- 12/3 演示使用 `ASR_MOCK_TRANSCRIPT`；真实 ASR provider/Key/model 等 A 确认后再接。
- A 的 DAG 已合并；后续只按 A 的反馈补站点/样例兼容性。
- 与 B 的真实前端联调、最终页面和 12/03 接口冻结待完成。
## 8. 国赛联调补充（12/1–12/2）

### URL / Matter / DAG 最终字段

- `/api/url/preview.data` 额外包含 `domain / updated_at / attachment_count / requires_login`；`updated_at` 目前等于 `fetched_at`，前端不得标成“页面更新时间”。
- `/api/analyze-url.data` 包含 `trace`，与 Matter 的 `workflow_trace` 一致。
- DAG 节点同时提供 `node_id/id` 和 `blocked_reason/blockedReason`，边同时提供 `from/to` 与 `source/target`，便于前端画图。
- `/api/asr.data` 成功包含 `transcript / language / status`。

### 附件会话隔离

附件记录按 `session_id + attachment_id` 存储；元数据、下载、解析都按请求头 `X-Session-Id` 过滤，普通附件跨会话返回 `ATTACHMENT_NOT_FOUND`。固定 demo 附件在访问时会只复制到当前会话：

```text
att_demo_kaoyan_point      报考点对照表.docx
att_demo_kaoyan_confirm    网上确认材料清单.pdf
att_demo_kaoyan_politics   政审表模板.xlsx
```

### 下载失败

下载失败返回原始错误信封；元数据中保留 `attachment_url`，将 `download_url` 置空，并设置 `fetch_status=failed/only_link`。前端显示“仅原链接”，不得显示“已下载”。

### SSRF 边界

当前实现会在发起请求前解析并校验公网 IP，且重定向逐跳校验；但这仍不是完整的 DNS rebinding 防护。技术文档和答辩口径应写成“拒绝内网/metadata、限制重定向和内容大小”，不要宣称“绝对杜绝所有 SSRF”。

### 已知限制

- `requires_login` 目前默认 `false`，还没有真正登录页检测。
- 独立 `/api/attachments/preview` 未提供；预览阶段先使用 `/api/url/preview` 返回的 `download_url`。
- 13 条 URL 单元测试已通过；真实公开站点 404/重定向/防盗链仍需补测。
- DOCX 复杂表格、合并单元格解析有限，不能宣称所有 Word 文件都能解析。
