import { spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const frontendUrl = (process.env.LIVE_FRONTEND_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
const outRoot = join(process.cwd(), 'docs/guosai')
const screenshotRoot = join(outRoot, 'screenshots')
const reportPath = join(outRoot, 'B_省赛工具真实联调报告.json')
const debugPort = 9353
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function firstExisting(paths) {
  for (const path of paths) {
    try {
      await access(path)
      return path
    } catch {
      // Try the next browser.
    }
  }
  return ''
}

const chromePath = await firstExisting(chromeCandidates)
if (!chromePath) throw new Error('Chrome or Edge not found')
await mkdir(screenshotRoot, { recursive: true })
const downloadRoot = await mkdtemp(join(tmpdir(), 'provincial-live-downloads-'))
const profile = await mkdtemp(join(tmpdir(), 'provincial-live-profile-'))
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function getTarget() {
  for (let index = 0; index < 100; index += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) =>
        response.json(),
      )
      const page = targets.find((item) => item.type === 'page')
      if (page) return page
    } catch {
      // Chrome is still starting.
    }
    await sleep(100)
  }
  throw new Error('Chrome DevTools target unavailable')
}

const target = await getTarget()
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

const pending = new Map()
const consoleErrors = []
let messageId = 0
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(
      message.params.exceptionDetails?.exception?.description ||
        message.params.exceptionDetails?.text ||
        'Runtime exception',
    )
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(
      message.params.args
        ?.map((item) => item.value || item.description || '')
        .join(' ') || 'console.error',
    )
  }
  if (!message.id) return
  const task = pending.get(message.id)
  if (!task) return
  pending.delete(message.id)
  if (message.error) task.reject(new Error(message.error.message))
  else task.resolve(message.result)
})

function send(method, params = {}) {
  const id = ++messageId
  socket.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  }
  return result.result.value
}

async function waitFor(expression, timeoutMs = 120_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await evaluate(`Boolean(${expression})`)) return
    await sleep(180)
  }
  throw new Error(`Timed out waiting for: ${expression}`)
}

async function click(selector) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) return false
    element.click()
    return true
  })()`)
  if (!clicked) throw new Error(`Element not found: ${selector}`)
}

async function screenshot(filename) {
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  })
  await writeFile(join(screenshotRoot, filename), Buffer.from(data, 'base64'))
}

async function waitForFile(filename, timeoutMs = 30_000) {
  const path = join(downloadRoot, filename)
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      await access(path)
      return path
    } catch {
      await sleep(150)
    }
  }
  throw new Error(`Downloaded file not found: ${filename}`)
}

const report = {
  started_at: new Date().toISOString(),
  frontend_url: frontendUrl,
  ask: {},
  compare: {},
  export: {},
  date: {},
  screenshots: [],
  console_errors: consoleErrors,
}

try {
  await Promise.all([send('Page.enable'), send('Runtime.enable')])
  await send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloadRoot,
    eventsEnabled: true,
  })
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.navigate', { url: `${frontendUrl}/` })
  await sleep(900)
  await evaluate(`sessionStorage.setItem('triple-y-splash-seen','1')`)
  await send('Page.navigate', { url: `${frontendUrl}/` })
  await waitFor(`document.querySelector('[data-open-tools]')`, 60_000)
  await click('[data-open-tools]')
  await waitFor(`document.querySelector('[data-ask-sample]')`)

  await click('[data-ask-sample]')
  await waitFor(`document.querySelector('.wb-uploaded-file')`, 120_000)
  let question = await evaluate(`document.querySelector('[data-ask-question]')`)
  await evaluate(`(() => {
    const input = document.querySelector('[data-ask-question]')
    input.value = '报名截止时间是什么时候？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('[data-ask-form]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })()`)
  await waitFor(`document.querySelector('.wb-answer-card.is-grounded')`, 120_000)
  report.ask.inside = await evaluate(`(() => ({
    answer: document.querySelector('.wb-answer-text')?.textContent || '',
    hasSources: Boolean(document.querySelector('.wb-answer-sources')),
    mode: document.querySelector('.wb-answer-head i')?.textContent || ''
  }))()`)
  if (!report.ask.inside.answer.includes('2027') || !report.ask.inside.hasSources) {
    throw new Error(`Grounded ask failed: ${JSON.stringify(report.ask.inside)}`)
  }
  await screenshot('24-advanced-ask-1920.png')
  report.screenshots.push('24-advanced-ask-1920.png')

  await evaluate(`(() => {
    const input = document.querySelector('[data-ask-question]')
    input.value = '食堂几点开门？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('[data-ask-form]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })()`)
  await waitFor(`document.querySelector('.wb-answer-card')`, 180_000)
  report.ask.outside = await evaluate(`(() => ({
    answer: document.querySelector('.wb-answer-text')?.textContent || '',
    rejected: Boolean(document.querySelector('.wb-answer-card.is-rejected')),
    label: document.querySelector('.wb-answer-head span')?.textContent || ''
  }))()`)
  if (
    !report.ask.outside.rejected &&
    !/未找到|没有找到|无法回答|没有相关/.test(report.ask.outside.answer)
  ) {
    throw new Error(`Unsupported question was not refused: ${JSON.stringify(report.ask.outside)}`)
  }

  await click('[data-delete-ask-file]')
  await waitFor(`!document.querySelector('.wb-uploaded-file')`, 30_000)

  await click('[data-tools-tab="compare"]')
  await waitFor(`document.querySelector('[data-compare-sample]')`)
  await click('[data-compare-sample]')
  await sleep(150)
  await click('[data-compare-submit]')
  await waitFor(`document.querySelector('.wb-diff-result')`, 120_000)
  report.compare = await evaluate(`(() => ({
    changes: document.querySelector('.wb-change-list')?.textContent || '',
    affected: document.querySelector('.wb-affected-list')?.textContent || '',
    confirmation: document.querySelector('.wb-confirm-note')?.textContent || ''
  }))()`)
  if (!report.compare.changes.includes('截止时间') || !report.compare.changes.includes('新增')) {
    throw new Error(`Compare result missing expected changes: ${JSON.stringify(report.compare)}`)
  }
  await screenshot('25-advanced-compare-1920.png')
  report.screenshots.push('25-advanced-compare-1920.png')

  await click('[data-tools-tab="export"]')
  await waitFor(`document.querySelector('[data-export-format="csv"]')`)
  await click('[data-export-format="csv"]')
  const csvPath = await waitForFile('tasks.csv')
  const csvText = await readFile(csvPath, 'utf8')
  await waitFor(`!document.querySelector('[data-export-format="md"]')?.disabled`)
  await click('[data-export-format="md"]')
  const mdPath = await waitForFile('tasks.md')
  const mdText = await readFile(mdPath, 'utf8')
  report.export = {
    csv_has_bom: csvText.charCodeAt(0) === 0xfeff,
    csv_has_header: csvText.includes('序号') && csvText.includes('事项'),
    csv_has_current_task: csvText.includes('学籍学历校验'),
    markdown_heading: mdText.trimStart().startsWith('#'),
    markdown_has_current_task: mdText.includes('学籍学历校验'),
    saved_visible: await evaluate(`Boolean(document.querySelector('.wb-export-saved'))`),
  }
  if (
    !report.export.csv_has_bom ||
    !report.export.csv_has_header ||
    !report.export.csv_has_current_task ||
    !report.export.markdown_heading ||
    !report.export.markdown_has_current_task
  ) {
    throw new Error(`Export verification failed: ${JSON.stringify(report.export)}`)
  }
  await screenshot('26-advanced-export-1920.png')
  report.screenshots.push('26-advanced-export-1920.png')

  await click('[data-tools-tab="date"]')
  await waitFor(`document.querySelector('[data-date-form]')`)
  await click('[data-date-form] button[type="submit"]')
  await waitFor(`document.querySelector('.wb-date-result')`, 60_000)
  report.date = await evaluate(`(() => ({
    value: document.querySelector('[data-date-input]')?.value || '',
    weekday: document.querySelector('.wb-date-hero span')?.textContent || '',
    result: document.querySelector('.wb-date-result')?.textContent || ''
  }))()`)
  if (!report.date.weekday.includes('周三') || !report.date.result.includes('建议')) {
    throw new Error(`Date verification failed: ${JSON.stringify(report.date)}`)
  }
  await screenshot('27-advanced-date-1920.png')
  report.screenshots.push('27-advanced-date-1920.png')

  await click('[data-close-tools]')
  if (consoleErrors.length) throw new Error(`Console errors: ${consoleErrors.join(' | ')}`)
  report.completed_at = new Date().toISOString()
  report.status = 'passed'
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  console.log(JSON.stringify(report, null, 2))
} finally {
  socket.close()
  chrome.kill()
  await Promise.race([
    new Promise((resolve) => chrome.once('exit', resolve)),
    sleep(1200),
  ])
  await rm(profile, { recursive: true, force: true }).catch(() => {})
  await rm(downloadRoot, { recursive: true, force: true }).catch(() => {})
}
