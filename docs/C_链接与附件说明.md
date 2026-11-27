# C 侧：链接与附件说明（国赛版）

> 更新时间：2026-11-27
> 分支：`feat/national-url`（不要直接覆盖 `main`）
> 目标：公开网页 → 正文 → 附件发现 → 受控下载 → 附件解析，保持后端薄而稳定。

## 1. 接口

### `POST /api/url/preview`

请求：

```json
{ "url": "https://example.edu/notice/123" }
```

成功响应：

```json
{
  "success": true,
  "data": {
    "url": "https://example.edu/notice/123",
    "final_url": "https://example.edu/notice/123",
    "title": "关于开展2026年度奖学金评审的通知",
    "site": "example.edu",
    "excerpt": "……",
    "fetched_at": "2026-11-27T12:00:00+08:00",
    "attachments": []
  },
  "error": null
}
```

预览阶段不会自动下载附件，只返回附件候选和受控下载地址。正文同时保留在 `text` 字段，供 `/api/analyze-url` 和本地调试使用。

### `POST /api/analyze-url`

```json
{
  "url": "https://example.edu/notice/123",
  "parse_attachments": true,
  "max_attachments": 5
}
```

返回 `matter / source_meta / attachments`。`source_meta.content_hash` 是正文（含已解析附件文本）的 SHA-256；Matter 仍复用 A 的统一抽取流程。

### 附件接口

```http
GET  /api/attachments/{attachment_id}
GET  /api/attachments/{attachment_id}/download
POST /api/attachments/{attachment_id}/parse
```

附件字段：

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

`download_url` 只返回受控相对路径；不把外部 URL 直接交给浏览器下载。

## 2. 给 B 的 Mock JSON

```json
{
  "success": true,
  "data": {
    "url": "https://example.edu/notice/123",
    "final_url": "https://example.edu/notice/123",
    "title": "奖学金申请通知",
    "site": "example.edu",
    "excerpt": "大一提交高中成绩单，大二及以上提交上一学年成绩单。",
    "fetched_at": "2026-11-27T12:00:00+08:00",
    "attachments": [
      {
        "attachment_id": "att_mock_1",
        "attachment_name": "报名表.docx",
        "attachment_type": "template",
        "attachment_url": "https://example.edu/files/报名表.docx",
        "download_url": "/api/attachments/att_mock_1/download",
        "source_page_url": "https://example.edu/notice/123",
        "anchor_text": "附件1：报名表",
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

- 只允许 `http/https`，拒绝 `file://`、`javascript:` 等协议。
- 解析 DNS 后拒绝回环、私网、链路本地、保留地址和云 metadata；重定向逐跳重新校验。
- 正文默认最大 2 MB；单附件默认最大 10 MB；单页最多 5 个附件。
- 请求超时默认 10 秒；重定向默认最多 3 次。
- 下载接口强制 `Content-Disposition: attachment`，不内联渲染外部 HTML。
- 文件名只作为展示和下载名，不使用外部路径；附件字节只存在进程内临时缓存，不写任意服务器路径。
- 不绕过登录、付费墙、验证码；遇到登录页或 HTML 伪装附件时标记失败。
- 抓取日志记录 URL、状态和时间，不记录 Cookie、Key 或完整敏感页面内容。

## 4. 错误码

| 错误码 | 说明 |
| --- | --- |
| `URL_EMPTY` | 未填写 URL |
| `URL_INVALID` | URL 格式错误 |
| `URL_SCHEME` | 不是 http/https |
| `URL_CREDENTIALS` | URL 带用户名/密码 |
| `URL_PORT` | 使用非 80/443 端口 |
| `URL_BLOCKED` | localhost / metadata 等禁止主机 |
| `URL_PRIVATE` | DNS 指向内网或保留地址 |
| `URL_DNS` | 域名无法解析 |
| `URL_TIMEOUT` | 抓取超时 |
| `URL_NETWORK` | 网络连接失败 |
| `URL_TOO_LARGE` | 正文超过 2 MB |
| `URL_UNSUPPORTED_CONTENT` | 不是 HTML/纯文本页面 |
| `URL_EMPTY_TEXT` | 页面没有可提取正文 |
| `URL_REDIRECT_LIMIT` | 重定向次数过多 |
| `URL_HTTP_ERROR` | 目标页面返回 4xx/5xx |
| `ATTACHMENT_NOT_FOUND` | 附件不存在或缓存过期 |
| `ATTACHMENT_TOO_LARGE` | 单附件超过 10 MB |
| `ATTACHMENT_INVALID_CONTENT` | 下载结果是网页等非附件内容 |
| `ATTACHMENT_UNSUPPORTED` | 暂不支持解析该附件类型 |
| `ATTACHMENT_PARSE_FAILED` | PDF/DOCX/XLSX 等解析失败 |

统一响应仍为 `{ success, data, error }`；前端应优先显示 `error.message`，记录 `request_id`。

## 5. 本地 demo 与测试

启动后端后访问：

```text
http://127.0.0.1:8000/demo/notice/奖学金申请
```

页面包含条件材料和 3 个虚构附件：

- `报名表.docx`
- `承诺书.pdf`
- `汇总表.xlsx`

测试命令：

```powershell
cd C:\Users\34683\Desktop\Triple_Y\backend
.\.venv\Scripts\python.exe smoke_test_url_preview.py
.\.venv\Scripts\python.exe smoke_test_attachments.py
```

当前测试覆盖：协议拒绝、loopback/私网/metadata 拒绝、异常端口拒绝、正文抽取、附件发现上限、DOCX/XLSX/PDF 本地解析和不存在附件。

## 6. 当前未完成 / 下一步

- 公开网页真实附件下载的更多站点兼容性测试（登录页、防盗链、404、超时、超大文件）。
- 解析结果与 A 的 Matter 合并后的来源字段（附件名/页码/URL）还需在联调中确认。
- 公网部署与 B 的最终 UI 联调属于后续里程碑；当前先冻结接口和本地 demo。
