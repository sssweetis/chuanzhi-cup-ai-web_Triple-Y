# 国赛任务书 C｜方可圆（后端 / 链接附件 / ASR / 安全 / 联调）

> 项目：不漏办｜Triple Y
> **最终候选版：2026-12-03 23:59**
> 12 月 4 日由 A 录制演示视频给路老师看；12 月 7 日前按老师意见修复并冻结。
> 你的角色：**国赛版后端与链接/附件/语音能力负责人**。
> 老师明确：这是应用服务型作品，**完成度和展示度优先**；后端是 AI 能力接入层，不是重点考察对象。
> 所以你的目标是：**薄、稳、安全地支撑前端的链接导入、附件下载、DAG 校验和语音输入**。不要做账号体系、微服务、复杂数据库。

---

## 一、这次后端要支撑的 6 个演示画面

1. **粘贴公开网页链接**
   - 提取正文；
   - 发现附件；
   - 返回标题、来源、抓取时间；
   - 失败有明确原因。

2. **附件下载**
   - 3 个附件能下载；
   - 文件名、类型、大小正确；
   - 失败保留原网页链接。

3. **附件解析**
   - 至少 PDF/DOCX/TXT 一种能进入 Matter；
   - 扫描 PDF 不假装成功。

4. **DAG 校验接口**
   - A 提供 `dag_checker` 逻辑，C 在 `main.py` 暴露 `/api/dag/check`；
   - 返回节点覆盖/依赖闭包/时序约束的检查结果；
   - 统一 `{success,data,error}`。

5. **语音输入**
   - 前端录音 → `/api/asr` → DeepSeek ASR → transcript；
   - 单轮语音，不做实时电话；
   - 失败/超时/格式错误有明确提示。

6. **本地演示页**
   - 考研报名/报考点材料核对；
   - 正文 + 3 个附件；
   - 断网也能演示。

---

## 二、12 月 3 日必须达到的效果

- 正常公开页：15 秒内返回正文 + 附件列表；
- 3 个附件全部可下载，文件名/类型正确；
- 至少 1 个 PDF/DOCX 解析成功；
- 10 条 URL 测试全部有明确结果（成功或可读失败），不能 500 裸奔；
- SSRF 测试全部拒绝；
- `/api/asr` 能接收 10–60 秒音频并返回文字；
- `/api/dag/check` 能返回 A 定义的三种规则结果；
- 所有接口统一 `{success,data,error}`；
- 不出现 `.env`、Key、密码、服务器绝对路径。

---

## 三、接口契约（先冻结）

### 链接

```http
POST /api/url/preview
POST /api/analyze-url
```

附件字段至少：

```json
{
  "attachment_id": "att_1",
  "attachment_name": "报名表.docx",
  "attachment_type": "template",
  "attachment_url": "https://...",
  "download_url": "/api/attachments/att_1/download",
  "source_page_url": "https://...",
  "anchor_text": "附件1：报名表",
  "mime": "application/...",
  "size": 24576,
  "sha256": "...",
  "fetch_status": "downloaded",
  "parse_status": "parsed",
  "is_template": true,
  "material_id": "mat_1",
  "error": null
}
```

状态：

- `fetch_status`: `pending / downloaded / failed / blocked / too_large`
- `parse_status`: `not_started / parsed / failed / unsupported`

### 附件

```http
GET  /api/attachments/{id}
GET  /api/attachments/{id}/download
POST /api/attachments/{id}/parse
```

### DAG

```http
POST /api/dag/check
```

请求：`{ "matter": {...}, "done_node_ids": [...] }`
返回：

```json
{
  "success": true,
  "data": {
    "is_valid": false,
    "violations": [
      {"rule": "node_coverage", "node_id": "n3", "message": "缺少必办节点：网上确认"},
      {"rule": "dependency_closure", "node_id": "n4", "message": "前置未完成：居住登记"},
      {"rule": "temporal_constraint", "node_id": "n5", "message": "居住登记未满 6 个月"}
    ],
    "next_action": {"node_id": "n1", "title": "先完成网上报名"}
  },
  "error": null
}
```

> DAG 算法由 A 写；C 负责接口、错误码、持久化/联调，不要自己另起一套规则。

### 语音

```http
POST /api/asr
Content-Type: multipart/form-data
field: audio
```

返回：

```json
{"success": true, "data": {"transcript": "请帮我看看这个考研报名通知"}, "error": null}
```

限制：10–60 秒、单文件 ≤10MB、只接受音频；不落盘、不记录原文；超时/格式错误可读。

---

## 四、P0 任务（12/3 前）

### P0-1 URL 抓取与正文提取

- `httpx` / `requests` 抓公开网页；
- 重定向最多 3 次，每跳校验；
- 正文提取优先 `trafilatura`，回退 `BeautifulSoup`；
- 提取标题、正文、站点、抓取时间、content hash；
- 错误分类：`URL_INVALID / URL_BLOCKED / FETCH_TIMEOUT / FETCH_HTTP_ERROR / CONTENT_EMPTY / TOO_LARGE`；
- 失败给前端可读原因。

### P0-2 附件发现/下载

- 从 `<a href>`、`download` 提取；
- `urljoin` 处理相对路径；
- 文件名从 `Content-Disposition` / URL / anchor text 推断；
- 类型白名单：PDF/DOCX/XLSX/TXT/MD/CSV/图片；
- 单页最多 5 个，单附件 10MB；
- 下载到 `backend/data/attachments/`，记录 sha256；
- 受控下载接口，`Content-Disposition: attachment`；
- 失败保留原链接。

### P0-3 附件解析

- PDF 复用现有 `pdf_analyzer`；
- DOCX 用 `python-docx`；
- TXT/MD/CSV 直接读；
- 图片可 OCR 或提示改用截图；
- 解析结果交给 A 的统一抽取；不另起 Matter；
- 解析失败返回 `parse_status=failed` + 原因。

### P0-4 DAG 接口

- A 提供 `dag_checker.py` 或函数；
- C 在 `main.py` 暴露 `/api/dag/check`；
- 统一错误码；
- 返回 `violations` + `next_action`；
- 用本地考研案例跑 5 个用例：
  - 全通过；
  - 漏节点；
  - 漏前置；
  - 时序不满足；
  - 循环依赖。

### P0-5 语音 ASR

- `/api/asr` 接收音频；
- 调 DeepSeek ASR（或老师指定接口）；
- 10–60 秒、≤10MB；
- 不落盘，不记录音频；
- 失败返回：`ASR_TIMEOUT / ASR_UNSUPPORTED / ASR_FAILED`；
- 前端可改用文字输入。

### P0-6 安全

- 只允许 http/https；
- 拒绝 127/8、10/8、172.16/12、192.168/16、169.254/16、::1、fc00::/7、云元数据地址；
- 重定向逐跳校验；
- 超时 10–15s；
- 正文 ≤2MB，附件 ≤10MB，附件 ≤5 个；
- 文件名清洗，防路径穿越；
- 不绕过登录/付费墙/验证码；
- 不把外部 HTML 直接渲染；
- 日志不记录 Key/Cookie/音频。

### P0-7 本地演示页 + 测试

- `/demo/notice/考研报名`：
  - 正文含“网上报名 → 网上确认 → 准考证 → 复试政审 → 档案转递”依赖；
  - 附件：报考点对照表、网上确认材料清单、政审表模板；
- `smoke_test_url.py`、`smoke_test_attachments.py`、`smoke_test_asr.py`；
- 10 条 URL 测试 + 3 个附件 + 1 个 ASR；
- 测试结果写进 `C_链接与附件说明.md`。

---

## 五、时间

| 时间 | C 的目标 |
|---|---|
| 11/28 | 确认契约；本地考研 demo 页骨架 |
| 11/29 | `/api/url/preview` 返回标题/正文/附件列表 |
| 11/30 | 附件下载 + PDF/DOCX 解析 |
| 12/01 | `/api/asr` + `/api/dag/check` 接口 |
| 12/02 | 安全限制 + 10 条测试 + 与 B 联调 |
| **12/03 23:59** | **接口冻结、测试记录、demo 页可演示** |
| 12/04 | 配合 A 录制演示视频 |
| 12/05–12/07 | 按老师意见修复，12/07 冻结 |

---

## 六、不要做

- 不要做账号体系、多人协作、复杂数据库、微服务。
- 不要做任意 URL 代理；这是安全风险，不是亮点。
- 不要绕过登录/付费墙/验证码。
- 不要把外部网页 HTML 直接渲染到前端。
- 不要把 API Key、Cookie、服务器密码、绝对路径返回或写进日志。
- 不要做豆包式实时电话；先做单轮语音输入。
- 不要用 AI 生成自己讲不清的代码；官方要求能解释所有代码逻辑。
