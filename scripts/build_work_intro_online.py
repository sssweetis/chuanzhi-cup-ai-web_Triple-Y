# -*- coding: utf-8 -*-
"""生成作品介绍文档的单文件在线版 HTML（图片 base64 内嵌，方便上传在线文档/直接发送）。"""
import base64
import io
import mimetypes
import os
import re

import markdown

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "docs", "作品介绍文档.md")
OUT = os.path.join(ROOT, "docs", "作品介绍文档-在线版.html")

text = io.open(SRC, encoding="utf-8").read()
body = markdown.markdown(text, extensions=["tables", "fenced_code", "sane_lists"])


def inline_img(match):
    alt, rel = match.group(1), match.group(2)
    path = os.path.normpath(os.path.join(ROOT, "docs", rel))
    if not os.path.isfile(path):
        return match.group(0)
    mime = mimetypes.guess_type(path)[0] or "image/png"
    data = base64.b64encode(open(path, "rb").read()).decode("ascii")
    cls = ' class="drawer-shot"' if "drawer" in rel else ""
    return '<img alt="%s"%s src="data:%s;base64,%s">' % (alt, cls, mime, data)


body = re.sub(r'<img alt="([^"]*)" src="([^"]+)"\s*/?>', inline_img, body)

HTML = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>不漏办 · 作品介绍文档（Triple Y · 国赛最终版）</title>
<style>
@page { size: A4; margin: 16mm 15mm; }
body { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
       font-size: 15px; line-height: 1.75; color: #222; max-width: 900px; margin: 0 auto; padding: 28px 20px; }
h1 { font-size: 30px; text-align: center; margin: 0 0 18px; }
h2 { font-size: 22px; border-bottom: 1px solid #d5d5d5; padding-bottom: 6px; margin-top: 32px; }
h3 { font-size: 17px; margin-top: 22px; }
p { margin: 10px 0; text-align: justify; }
blockquote { border-left: 4px solid #625bd1; margin: 14px 0; padding: 10px 16px; color: #444; background: #f7f6ff; }
table { border-collapse: collapse; width: 100%; font-size: 13px; margin: 14px 0; }
th, td { border: 1px solid #cfcfcf; padding: 7px 9px; vertical-align: top; }
th { background: #f1f1f7; }
img { max-width: 100%; display: block; margin: 16px auto 6px; border: 1px solid #e5e5ee; border-radius: 8px; }
img.drawer-shot { width: 78%; max-height: none; }
code { background: #f2f4f7; padding: 2px 5px; border-radius: 3px; }
pre { background: #f6f8fa; border: 1px solid #e1e4e8; padding: 12px; overflow-x: auto; }
</style></head><body>
__BODY__
</body></html>
"""

io.open(OUT, "w", encoding="utf-8", newline="\n").write(HTML.replace("__BODY__", body))
print("已生成：", OUT, os.path.getsize(OUT))
