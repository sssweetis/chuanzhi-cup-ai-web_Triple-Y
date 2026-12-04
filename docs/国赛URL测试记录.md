# 国赛链接预览测试记录（C 侧）

> 运行命令：`backend\.venv\Scripts\python.exe backend\smoke_test_url_preview.py`
> 目标：10 条 URL 测试均有明确成功或可读失败结果，不出现 500 裸奔。

| # | 输入/场景 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | `https://example.com` | 成功 | 返回 `Example Domain`、`example.com`、`fetched_at` |
| 2 | 无附件公开页 | 成功 | `attachments=[]`，正文可返回 |
| 3 | HTML 含多个附件链接 | 成功 | 只保留前 5 个附件候选 |
| 4 | `http://localhost/health` | `URL_BLOCKED` | 禁止 localhost |
| 5 | `http://127.0.0.1/health` | `URL_BLOCKED` | 禁止回环地址 |
| 6 | `http://10.0.0.1/notice` | `URL_BLOCKED` | 禁止私网 |
| 7 | `http://169.254.169.254/latest/meta-data` | `URL_BLOCKED` | 禁止云 metadata |
| 8 | `file:///C:/secret.txt` | `URL_INVALID` | 只允许 http/https |
| 9 | `javascript:alert(1)` | `URL_INVALID` | 拒绝脚本协议 |
| 10 | `https://example.com:8080/notice` | `URL_INVALID` | 只允许 80/443 |

## 待补测

- 公开站点 404
- 重定向到内网
- 公网超时
- 真实附件下载 404/防盗链
- 真实 PDF/DOCX 附件解析（本地 demo 解析已通过，公网样本待补）

## 当前自动化结果

```text
smoke_test_url_preview.py: 10/10
smoke_test_attachments.py: 4/4
```
