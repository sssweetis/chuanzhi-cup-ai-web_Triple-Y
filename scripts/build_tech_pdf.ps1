# 从 docs/*.md 生成可提交 HTML 和 PDF（技术文档 + 作品介绍文档）
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $Root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $Python)) { $Python = 'python' }

& $Python (Join-Path $PSScriptRoot 'build_tech_doc.py')
if ($LASTEXITCODE -ne 0) { throw '生成技术文档 HTML 失败' }

& $Python (Join-Path $PSScriptRoot 'build_work_intro.py')
if ($LASTEXITCODE -ne 0) { throw '生成作品介绍 HTML 失败' }

$Candidates = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)
$Browser = $Candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Browser) { throw '未找到 Chrome/Edge，无法自动生成 PDF' }

$Jobs = @(
  @{ Html = (Join-Path $Root 'docs\技术文档.html'); Pdf = (Join-Path $Root 'docs\技术文档.pdf'); Name = '技术文档' },
  @{ Html = (Join-Path $Root 'docs\作品介绍文档.html'); Pdf = (Join-Path $Root 'docs\作品介绍文档.pdf'); Name = '作品介绍文档' }
)

foreach ($Job in $Jobs) {
  $Profile = Join-Path $env:TEMP ('tripley_pdf_profile_' + [guid]::NewGuid().ToString('N'))
  $FileUrl = 'file:///' + ($Job.Html -replace '\\', '/')
  & $Browser --headless=new --disable-gpu --no-sandbox --allow-file-access-from-files --user-data-dir="$Profile" --no-pdf-header-footer --print-to-pdf="$($Job.Pdf)" $FileUrl 2>$null
  if (-not (Test-Path $Job.Pdf)) { throw ($Job.Name + ' PDF 未生成') }
  $Item = Get-Item $Job.Pdf
  Write-Host ("{0} PDF 已生成：{1}（{2:N0} KB）" -f $Job.Name, $Item.FullName, ($Item.Length / 1KB))
  Remove-Item -Recurse -Force $Profile -ErrorAction SilentlyContinue
}
