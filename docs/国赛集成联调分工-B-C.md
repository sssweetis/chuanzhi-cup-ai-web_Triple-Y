# 国赛 integration 分支联调分工（B / C 共同完成）

> 目标：把 B 的 `main` 前端和 C 的 `feat/national-url` 后端收口到一条可联调、可验收的 integration 分支。  
> 当前基线：
> - B：`origin/main` `39aef86`（含 nested/flat URL Matter 修复）
> - C：`origin/feat/national-url` `8dcc5d0`
> - 集成分支：`origin/feat/national-integration` `fadc180`
> - A：`origin/feat/national-ai` `5408e1a`
> - 测试环境：C 临时内网服务；主模型 `mode=real`，但 **ASR 仍是 ASR_MOCK_TRANSCRIPT**，不是真实语音识别；未做真实页面 E2E 前不得写“真实联调成功”

---

## 一、分工总览

| 角色 | 负责 | 交付 |
|---|---|---|
| **C（主操作）** | 建 integration 分支、合后端、起服务、跑 smoke | 分支 + `/health` + 12/12 输出 |
| **B（主验证）** | 拉 integration、确认 `/health`、前端 E2E、测试/截图 | E2E 记录 + 截图 + npm 结果 |
| **A（验收）** | 看字段/契约、跑 smoke、确认没有 mock 冒充真实 | 验收结论 |

原则：

- **C 负责后端分支和启动，不负责改 B 的前端。**
- **B 负责前端 E2E，不改后端接口来迁就旧 mock。**
- **A 不再新增字段；只做验收和必要的回归测试。**
- **不要在 E2E 通过前直接合 main。**

---

## 二、C 的第一段任务（约 30–60 分钟）

### 1. 建 integration 分支

```bash
git fetch origin
git checkout -b feat/national-integration origin/main
git merge --no-ff origin/feat/national-url
```

我在临时 worktree 试过，这次 merge 没有冲突。  
但仍然要检查：

```bash
git diff --name-only origin/main..HEAD -- frontend
```

**必须为空**。  
如果出现 frontend 删除/修改，恢复 main 的前端：

```bash
git checkout origin/main -- frontend
```

不要为了合后端，把 B 的最新工作台删掉。

### 2. 确认分支内容

```bash
git diff --stat origin/main..HEAD
```

预期只有：

- `backend/`
- `docs/`
- `scripts/smoke_national_api.py`
- `.github/`
- `README`/接口契约等文档

不应该有前端页面被回退。

### 3. 启动后端

C 使用自己的临时环境：

```powershell
$env:DEMO_ALLOW_LOCAL="1"
$env:PORT="8008"
$env:LLM_ENABLE_MOCK="1"
$env:ASR_MOCK_TRANSCRIPT="请帮我看看这个考研报名通知"
cd backend
python -m uvicorn main:app --host 0.0.0.0 --port 8008
```

**必须确认：**

```text
http://10.182.145.251:8008/health
http://26.91.154.199:8008/health
```

返回：

```json
{"status":"ok","mode":"mock"}
```

### 4. 跑 A 的 smoke

在仓库根目录：

```bash
python scripts/smoke_national_api.py --base http://127.0.0.1:8008 --session web-smoke
```

目标：

```text
12/12 passed
```

其中必须包含：

- URL preview
- analyze-url
- trace
- DAG
- 附件 metadata/download/parse
- ASR mock
- assistant

### 5. C 的交付

- `feat/national-integration` 已 push；
- `origin/main..HEAD -- frontend` 为空；
- `/health` 在临时网络可访问；
- 12/12 输出截图或粘贴结果；
- commit hash 发给 B/A。

---

## 三、B 的第二段任务（约 1–2 小时）

### 1. 拉 integration 分支

```bash
git fetch origin
git checkout feat/national-integration
git log -1 --oneline
```

不要继续在旧 `main` 或旧 mock 上验收。

### 2. 先确认网络

先打开：

```text
http://10.182.145.251:8008/health
```

备用：

```text
http://26.91.154.199:8008
```

确认：

- `status=ok`
- `mode=mock`

如果打不开，先确认和 C 在同一热点/Radmin 网络，把 Network 报错发 C；不要直接改后端地址。

### 3. 启动前端

如果 C 的后端在另一台机器，把 `frontend/vite.config.js` 的 proxy target 改成：

```text
http://10.182.145.251:8008
```

如果同机：

```text
http://127.0.0.1:8008
```

然后：

```bash
cd frontend
npm ci
npm run dev
```

### 4. 真实 E2E 必测 6 条

1. URL 输入 → preview 显示真实标题/域名/附件数；
2. 点击读取 → analyze-url 返回真实 Matter，不是 fallback；
3. 材料 Tab 显示真实材料，能下载模板；
4. DAG 显示 8 节点、状态、卡点；
5. Copilot 问“材料在哪/下一步”→ 能打开/高亮；
6. 语音录音 → `/api/asr` mock → transcript 插入输入框。

再测一条失败路径：

- 输入一个不可访问 URL → 页面显示可读错误和“改用截图/PDF”，不白屏。

### 5. B 的交付

- E2E 通过的录屏或截图；
- `npm run test` 输出；
- `npm run build` 输出；
- 1920×1080 真实联调截图（不再用 mock 截图）；
- 失败时给 C：接口路径、HTTP 状态、`request_id`、Network 响应体。

---

## 四、联调责任边界

### B 不要做

- 不要因为 C 的后端字段不同，就改回旧 mock 字段；
- 不要把 fallback 当成 E2E 成功；
- 不要在 E2E 未通过时把截图标成“真实联调”；
- 不要直接改 C 的 URL 安全策略。

### C 不要做

- 不要为了让 B 通过而放开生产 SSRF 防护；
- 不要删除 B 的 frontend；
- 不要把 mock 环境写成“公网部署/真实模型验收”；
- 不要改 B 的 URL adapter。

### A 只做

- 核对 `POST /api/url/preview`、`GET` 仅调试；
- 核对 DAG 别名/next_action；
- 跑 smoke；
- 确认 integration 分支没有把前端回退。

---

## 五、验收门槛（全部满足才能冻结合并）

- [ ] `origin/main..HEAD -- frontend` 为空；
- [ ] C 的 `/health` B 能打开，`mode=mock`；
- [ ] `scripts/smoke_national_api.py` 12/12；
- [ ] B 的 URL → Matter → DAG → 附件 → Copilot → ASR 全链路无 fallback；ASR 明确标为 mock；
- [ ] 失败 URL 有可读错误；
- [ ] `npm run test` 和 `npm run build` 通过；
- [ ] 真实联调截图 1920×1080；
- [ ] 文档明确“mock 环境，不是公网/真实模型”；
- [ ] A 验收通过后才合 main。

---

## 六、建议时间

| 时间 | 事项 | 负责人 |
|---|---|---|
| 今天 | 建 integration 分支、合后端、起 8008 | C |
| 建好后 30 分钟内 | 确认 `/health`、拉分支、启动前端 | B |
| 之后 1–2 小时 | 跑 6 条 E2E、失败路径、截图 | B |
| 出问题 | B 给 request_id/响应；C 只修后端 | B/C |
| E2E 通过后 | A 跑 smoke、检查字段、确认无 mock 冒充 | A |
| 最后 | 合 main / 冻结 | C + B |

---

## 七、一句话

**C 把后端合进 `feat/national-integration` 并起 8008；B 先打开 `/health`，再用真实接口走完 6 条链路；A 验收后合 main。**
