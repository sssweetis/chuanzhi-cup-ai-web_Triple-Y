# -*- coding: utf-8 -*-
"""把 docs/技术文档.md 转成可打印的 HTML（浏览器 Ctrl+P → 另存为 PDF）"""
import io
import os

import markdown

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "docs", "技术文档.md")
OUT = os.path.join(ROOT, "docs", "技术文档.html")

text = io.open(SRC, encoding="utf-8").read()
body = markdown.markdown(text, extensions=["tables", "fenced_code", "sane_lists"])

HTML = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>不漏办 · Triple Y 工作台 技术文档</title>
<style>
  @page { size: A4; margin: 15mm 14mm; }
  body { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
         font-size: 10pt; line-height: 1.6; color: #222; max-width: 182mm; margin: 0 auto; padding: 6mm 0; }
  h1 { font-size: 21pt; text-align: center; margin: 0 0 5mm; letter-spacing: 1px; }
  h2 { font-size: 14pt; border-bottom: 1px solid #c9c9c9; padding-bottom: 1.5mm; margin-top: 7mm; page-break-after: avoid; }
  h3 { font-size: 12pt; margin-top: 5mm; page-break-after: avoid; }
  p { margin: 2mm 0; text-align: justify; }
  table { border-collapse: collapse; width: 100%; font-size: 8.8pt; margin: 2.5mm 0; page-break-inside: avoid; }
  th, td { border: 1px solid #b9b9b9; padding: 1.6mm 2mm; vertical-align: top; }
  th { background: #f2f2f2; }
  pre { background: #f6f8fa; border: 1px solid #e1e4e8; padding: 3mm; font-size: 9pt;
        white-space: pre-wrap; word-break: break-all; page-break-inside: avoid; }
  code { background: #f2f4f7; padding: .2mm 1mm; border-radius: 2px; }
  blockquote { border-left: 3px solid #999; margin: 3mm 0; padding: 1mm 0 1mm 4mm; color: #555; background: #fafafa; }
  ul, ol { padding-left: 6mm; }
  img[src*="drawer"] { width: 60%; max-height: none; }
  img { max-width: 100%; max-height: 95mm; display: block; margin: 3mm auto 1mm; }
  h1 + blockquote { text-align: center; }
  .toolbar { position: fixed; top: 10px; right: 10px; }
  .toolbar button { padding: 8px 14px; font-size: 13px; cursor: pointer; }
  @media print { .toolbar { display: none; } body { max-width: none; padding: 0; } }
</style>
</head>
<body>
<div class="toolbar"><button onclick="window.print()">打印 / 另存为 PDF</button></div>
__BODY__
</body>
</html>
"""

io.open(OUT, "w", encoding="utf-8", newline="\n").write(HTML.replace("__BODY__", body))
print("已生成：", OUT)
print("段落数：", len(body.split("\n")))