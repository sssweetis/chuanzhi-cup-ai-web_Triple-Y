# 国赛任务书 C｜方可圆（后端 / 链接抓取 / 附件 / 安全 / 联调）

> 项目：不漏办｜Triple Y
> 时间：2026-11-27 起，最终 DDL：2026-12-20，按此倒排
> 你的角色：**国赛版后端与链接/附件能力负责人**。
> 官方评分导向：AI 技术深度 35%、创新性 25%、前端工程质量 10%、实用性 10%、用户体验 10%、社会价值 10%。
> 官方特别说明：**作品以前端 Web 应用为主要呈现形态，后端仅作为 AI 能力接入层，不作为重点考察对象。**
> 所以你的目标不是“把后端做复杂”，而是：**薄、稳、安全地支撑前端的链接导入、附件下载和 AI 能力**。不要做账号体系、微服务、复杂数据库。

---

## 一、先明确：国赛版后端要达到什么效果

### 必须达到的 6 个效果

1. **粘贴一个公开网页链接，能出结果**
   - 输入 URL 后，能提取正文；
   - 能发现页面附件；
   - 能返回标题、来源、抓取时间；
   - 失败有明确原因，不白屏。

2. **附件能下载**
   - 至少支持 PDF / DOCX / XLSX / TXT / MD / CSV / 图片；
   - 下载走受控接口，不把外部 URL 直接抛给浏览器；
   - 文件名、类型、大小正确；
   - 失败时保留原网页链接。

3. **附件能解析**
   - PDF / DOCX / TXT 至少一种能解析进 Matter；
   - 解析失败时说明原因，提示改用截图/PDF；
   - 不把扫描版 PDF 当文字型 PDF 硬解析。

4. **安全边界清楚**
   - 拒绝内网 IP、localhost、云元数据地址；
   - 拒绝 `file://`、`javascript:` 等协议；
   - 限制重定向、超时、正文大小、附件数量/大小；
   - 不绕过登录、付费墙、验证码；
   - 不执行附件，不渲染外部 HTML。

5. **测试可复现**
   - 至少 10 条 URL 测试：正常公开页、无附件页、附件多、登录页、404、超时、超大文件、私网地址、重定向、附件失效；
   - 每个失败都有可读错误码；
   - 本地 demo 页面断网也能跑。

6. **和 B/A 的契约稳定**
   - 按约定字段返回，不随意改名；
   - 先用 mock 让 B 开发，联调时一次接通；
   - 不把 Key、Cookie、服务器信息返回给前端。

### 量化验收目标

- 正常公开页：15 秒内返回正文 + 附件列表；
- 附件下载：3 个附件全部可下载，文件名/类型正确；
- 10 条 URL 测试全部有明确结果（成功或可读失败），不能 500 裸奔；
- SSRF 测试全部拒绝；
- 单附件默认上限 10MB，单页最多 5 个附件；
- 所有接口统一 `{success, data, error}`；
- 不出现 `.env`、Key、密码、服务器绝对路径。

---

## 二、接口契约（先冻结，B 用 mock）

### 1. 预览网页

```http
POST /api/url/preview
Content-Type: application/json

{ "url": "https://example.edu/notice/123" }
```

返回：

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

### 2. 解析网页 + 附件

```http
POST /api/analyze-url
Content-Type: application/json

{
  "url": "https://example.edu/notice/123",
  "parse_attachments": true,
  "max_attachments": 5
}
```

返回：

```json
{
  "success": true,
  "data": {
    "matter": { "...Matter JSON..." },
    "source_meta": {
      "url": "https://example.edu/notice/123",
      "title": "……",
      "fetched_at": "2026-11-27T12:00:00+08:00",
      "content_hash": "sha256…"
    },
    "attachments": []
  },
  "error": null
}
```

### 3. 附件元数据 / 下载 / 解析

```http
GET  /api/attachments/{attachment_id}
GET  /api/attachments/{attachment_id}/download
POST /api/attachments/{attachment_id}/parse
```

附件字段至少：

```json
{
  "attachment_id": "att_1",
  "attachment_name": "报名表.docx",
  "attachment_type": "template",
  "attachment_url": "https://example.edu/...",
  "download_url": "/api/attachments/att_1/download",
  "source_page_url": "https://example.edu/notice/123",
  "anchor_text": "附件1：报名表",
  "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "size": 24576,
  "sha256": "…",
  "fetch_status": "downloaded",
  "parse_status": "parsed",
  "is_template": true,
  "material_id": "mat_1",
  "error": null
}
```

状态枚举：

- `fetch_status`: `pending / downloaded / failed / blocked / too_large`
- `parse_status`: `not_started / parsed / failed / unsupported`

> 不要返回 `file://`、内网地址、带 Cookie 的 URL；`download_url` 只用受控相对路径。

---

## 三、详细任务拆解

### P0-1 URL 抓取与正文提取

**做什么**

- 用 `httpx` 或 `requests` 抓取公开网页；
- 支持重定向，但最多 3 次，每次重新校验目标；
- 提取标题、正文、站点、抓取时间、内容 hash；
- 正文提取优先用 `trafilatura`；不可用时用 `BeautifulSoup` + 简单正文规则；
- 正文去导航、去广告、去脚本；
- 失败分类：`URL_INVALID / URL_BLOCKED / FETCH_TIMEOUT / FETCH_HTTP_ERROR / CONTENT_EMPTY / TOO_LARGE`。

**达到什么效果**

- B 粘贴一个学院官网通知链接，15 秒内能看到标题和正文；
- 失败时前端能显示“需要登录/链接失效/超时”，而不是只有“解析失败”。

### P0-2 附件发现与下载

**做什么**

- 从 `<a href>`、`download` 属性提取附件；
- 用 `urljoin` 处理相对路径；
- 从 `Content-Disposition` / URL / anchor text 推断文件名；
- 只保留允许类型：PDF、DOCX、XLSX、TXT、MD、CSV、图片；
- 单页最多 5 个附件，单附件 10MB；
- 下载到 `backend/data/attachments/`，记录 `sha256`；
- 提供受控下载接口，设置 `Content-Disposition: attachment`；
- 下载失败保留原链接 + 错误原因。

**达到什么效果**

- 页面有 3 个附件，B 的材料表和附件 Tab 能全部显示；
- 点击下载能拿到真实文件；
- 防盗链/跨域/失效时，用户仍能“打开原网页”。

### P0-3 附件解析

**做什么**

- PDF：复用现有 `pdf_analyzer`；
- DOCX：用 `python-docx` 提取段落/表格文字；
- TXT/MD/CSV：直接读取；
- 图片：可复用 OCR 或提示改用截图；
- 解析结果交给 A 的统一抽取流程，不另起一套 Matter；
- 解析失败返回 `parse_status=failed` + 原因；
- 附件正文和正文一起进入 Matter 时，保留来源（附件名/页码/URL）。

**达到什么效果**

- 报名表.docx 能被解析出字段；
- 承诺书.pdf 能拿到文字；
- 扫描 PDF 不会假装成功。

### P0-4 安全与合规（必须做，答辩会问）

**做什么**

- URL 协议白名单：只允许 `http/https`；
- DNS 解析后检查 IP：
  - 拒绝 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7`；
  - 拒绝云元数据地址（169.254.169.254 等）；
- 重定向逐跳校验；
- 超时 10–15s；
- 正文最大 2MB，附件最大 10MB，附件数最多 5；
- 拒绝 HTML 内联渲染，下载接口强制附件；
- 文件名清洗，不允许路径穿越；
- 不绕过登录、付费墙、验证码；
- 抓取记录写日志（URL、时间、状态），不记录敏感内容；
- 限流，避免被当成代理/爬虫。

**达到什么效果**

- 用 `127.0.0.1`、`10.0.0.1`、`file://`、`javascript:` 测试都被拒绝；
- 重定向到内网也被拒绝；
- 答辩时能说清楚“我们不是任意 URL 代理”。

### P0-5 本地演示页 + 测试

**做什么**

- 提供 `/demo/notice/奖学金申请` 页面：
  - 正文含“大一/大二不同成绩单”条件；
  - 3 个附件：报名表.docx、承诺书.pdf、汇总表.xlsx；
- 页面静态托管，断网也能演示；
- 写 `smoke_test_url.py`、`smoke_test_attachments.py`；
- 至少 10 条 URL 测试 + 附件下载/解析测试；
- 错误码与前端提示对应。

**达到什么效果**

- 国赛现场网络不稳，仍能完整演示“链接 → 附件 → 材料”；
- 测试可以一条命令复现，答辩时能展示。

### P1-1 公网演示与部署（有时间再做）

- 现有 Docker/Render 配置检查；
- `/health` 返回 `mode=real`；
- 公网地址可访问，限制上传/抓取；
- 如果来不及，不阻塞，本地演示页优先。

### P1-2 附件版本与内容 hash（可选）

- 记录 `sha256`、抓取时间、来源 URL；
- 同名附件不同 hash 时提示“版本可能不同”；
- 为后续“补充通知 + 附件更新”留接口。

---

## 四、和 B/A 的协作

- **和 A**：Matter 字段、附件字段、错误码以 A 的契约为准；不要自己另起 JSON 结构。
- **和 B**：B 先用 mock 开发；你接口好了再切换；B 需要 `download_url`、`fetch_status`、`parse_status`。
- **不要等 B**：接口先返回 mock/真实数据，B 可以并行。
- **不要等全部完成才联调**：先通 `/api/url/preview`，再通附件，再通解析。

---

## 五、交付物

1. 后端代码（分支 `feat/national-url`，不要直接覆盖 main）；
2. 新增/修改接口：
   - `/api/url/preview`
   - `/api/analyze-url`
   - `/api/attachments/{id}`
   - `/api/attachments/{id}/download`
   - `/api/attachments/{id}/parse`
3. 测试脚本：
   - `smoke_test_url.py`
   - `smoke_test_attachments.py`
   - 10 条 URL 测试记录
4. `C_链接与附件说明.md`：
   - 接口、字段、错误码
   - 安全限制
   - 测试结果
   - 哪些没做
5. `demo/notice/奖学金申请` 本地演示页 + 3 个附件
6. 给 B 的 mock JSON 示例（放在 `C_链接与附件说明.md` 里）

---

## 六、时间与协作

| 时间 | 目标 |
|---|---|
| 11/28 | 冻结接口契约；本地 demo 页骨架 |
| 11/30 | `/api/url/preview` 可返回标题/正文/附件列表 |
| 12/02 | 附件下载 + 1 个 PDF/DOCX 解析 |
| 12/05 | 安全限制 + 10 条测试 |
| 12/08 | 错误码/状态对齐，给 B 提供 mock/真实接口 |
| 12/10 | 和 B 第一次联调；后端接口冻结 |
| 12/12 | 本地 demo 页完整走通；公网部署如来得及 |
| 12/14 | 和 A/B 全链路联调 |
| 12/16 | 最终测试记录、错误码清单 |
| 12/18 | 最终检查，停止改接口 |
| 12/20 | 国赛材料提交 |

每天 15 分钟同步；接口变更必须提前在群里说，不允许悄悄改名。

## 七、不要做

- 不要做账号体系、多人协作、复杂数据库、微服务。
- 不要做任意 URL 代理；这是安全风险，不是亮点。
- 不要绕过登录/付费墙/验证码。
- 不要把外部网页 HTML 直接渲染到前端。
- 不要把 API Key、Cookie、服务器密码、绝对路径返回或写进日志。
- 不要为了“看起来复杂”加不必要的中间件；官方明确后端不是重点。
- 不要用 AI 生成自己讲不清的代码；官方明确要求能解释所有代码逻辑。
