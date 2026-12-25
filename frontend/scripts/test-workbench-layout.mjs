import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { access, readFile, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'

const frontendRoot = process.cwd()
const distRoot = join(frontendRoot, 'dist')
const appPort = 5180
const debugPort = 9350
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
}

async function firstExisting(paths) {
  for (const path of paths) {
    try {
      await access(path)
      return path
    } catch {
      // 尝试下一个浏览器路径。
    }
  }
  return ''
}

const chromePath = await firstExisting(chromeCandidates)
if (!chromePath) {
  console.log('SKIP: Chrome/Edge not found. Set CHROME_PATH to run layout checks.')
  process.exit(0)
}

await access(join(distRoot, 'index.html'))

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', `http://${request.headers.host}`)
    const relative = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
    const filePath = join(distRoot, relative)
    const data = await readFile(filePath)
    response.writeHead(200, {
      'Content-Type': contentTypes[extname(filePath)] || 'application/octet-stream',
    })
    response.end(data)
  } catch {
    response.writeHead(404)
    response.end('Not found')
  }
})

await new Promise((resolve) => server.listen(appPort, '127.0.0.1', resolve))

const profile = join(frontendRoot, `.layout-check-${Date.now()}`)
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    `http://127.0.0.1:${appPort}/`,
  ],
  { stdio: 'ignore' },
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function getTarget() {
  for (let index = 0; index < 80; index += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) => response.json())
      const page = list.find((item) => item.type === 'page')
      if (page) return page
    } catch {
      // Chrome 尚未完成启动。
    }
    await sleep(100)
  }
  throw new Error('Chrome DevTools target unavailable')
}

const page = await getTarget()
const socket = new WebSocket(page.webSocketDebuggerUrl)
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
    consoleErrors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'Runtime exception')
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(message.params.args?.map((item) => item.value || item.description || '').join(' ') || 'console.error')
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

await Promise.all([send('Page.enable'), send('Runtime.enable')])

const viewports = [
  [1920, 1080],
  [1440, 900],
  [1083, 829],
  [1000, 829],
  [1024, 768],
  [760, 900],
  [390, 844],
]
const results = []

for (const [width, height] of viewports) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 600,
  })
  await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/` })
  await sleep(800)
  await evaluate(`sessionStorage.setItem('triple-y-splash-seen','1')`)
  await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/` })
  await sleep(700)
  const metrics = await evaluate(`(() => {
    const next = document.querySelector('.wb-next-card')?.getBoundingClientRect()
    const agentButton = document.querySelector('[data-agent-jump]')
    const main = document.querySelector('.wb-main')?.getBoundingClientRect()
    const leftRail = document.querySelector('.wb-left-rail')
    const primary = document.querySelector('.wb-composer-tools .wb-btn-primary')
    return {
      width: innerWidth,
      height: innerHeight,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      nextVisible: Boolean(next && next.width > 0 && next.height > 0),
      agentEntryVisible: agentButton ? getComputedStyle(agentButton).display !== 'none' : false,
      mainWidth: main ? Math.round(main.width) : 0,
      leftRailHidden: leftRail ? getComputedStyle(leftRail).display === 'none' : true,
      primaryWrapped: primary ? primary.scrollWidth > primary.clientWidth + 1 : false,
      textLength: document.body.innerText.length
    }
  })()`)
  await evaluate(`document.querySelector('[data-nav="calendar"]')?.click()`)
  await sleep(160)
  const calendarMetrics = await evaluate(`(() => {
    const layout = document.querySelector('.wb-layout')
    const main = document.querySelector('.wb-main')?.getBoundingClientRect()
    const calendar = document.querySelector('.wb-big-calendar')?.getBoundingClientRect()
    const agentButton = document.querySelector('[data-agent-jump]')
    return {
      focusClass: layout?.classList.contains('is-calendar-focus') || false,
      leftRailCount: document.querySelectorAll('.wb-left-rail').length,
      rightRailCount: document.querySelectorAll('.wb-right-rail').length,
      agentEntryVisible: agentButton
        ? getComputedStyle(agentButton).display !== 'none'
        : false,
      mainWidth: main ? Math.round(main.width) : 0,
      calendarWidth: calendar ? Math.round(calendar.width) : 0,
      dayCount: document.querySelectorAll('.wb-big-calendar-day').length,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }
  })()`)
  metrics.calendar = calendarMetrics
  await evaluate(`document.querySelector('[data-nav="home"]')?.click()`)
  await sleep(160)
  await evaluate(`document.querySelector('[data-center-tab="dag"]')?.click()`)
  await sleep(160)
  await evaluate(`document.querySelector('[data-dag-scenario="residence_permit"]')?.click()`)
  await sleep(300)
  const scenarioMetrics = await evaluate(`(() => {
    const diagnostic = document.querySelector('.wb-dag-diagnostic')
    return {
      scenarioButtonCount: document.querySelectorAll('[data-dag-scenario]').length,
      cascadeCount: document.querySelectorAll('.wb-dag-node.is-cascade').length,
      redCascadeCount: document.querySelectorAll(
        '.wb-dag-node.is-cascade.wb-status-missing'
      ).length,
      faultLabel: document.querySelector('[data-node="n5"]')?.textContent || '',
      downstreamLabel: document.querySelector('[data-node="n4"]')?.textContent || '',
      diagnosticVisible: Boolean(
        diagnostic &&
        diagnostic.classList.contains('is-alert') &&
        diagnostic.textContent.includes('最小不可行子集')
      ),
      ruleVisible: Boolean(
        diagnostic?.querySelector('.wb-diagnostic-rule')?.textContent.includes('依赖闭包')
      ),
      mutedNodeCount: document.querySelectorAll('.wb-dag-node.is-scenario-muted').length,
      restoreEnabled: !document.querySelector('[data-restore-dag-scenario]')?.disabled,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }
  })()`)
  await evaluate(`document.querySelector('[data-dag-view="petri"]')?.click()`)
  await sleep(300)
  const petriMetrics = await evaluate(`(() => ({
    svgVisible: Boolean(document.querySelector('.wb-petri')),
    transitionCount: document.querySelectorAll('.wb-petri-transition').length,
    tokenCount: document.querySelectorAll('.wb-petri-place.has-token').length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }))()`)
  await evaluate(`document.querySelector('[data-restore-dag-scenario]')?.click()`)
  await sleep(240)
  scenarioMetrics.restoredCascadeCount = await evaluate(
    `document.querySelectorAll('.wb-dag-node.is-cascade').length`,
  )
  scenarioMetrics.extraScenarios = []
  if (width === 1920) {
    for (const scenarioId of ['social_security', 'work_proof']) {
      await evaluate(
        `document.querySelector('[data-dag-scenario="${scenarioId}"]')?.click()`,
      )
      await sleep(260)
      scenarioMetrics.extraScenarios.push(
        await evaluate(`(() => ({
          id: '${scenarioId}',
          cascadeCount: document.querySelectorAll('.wb-dag-node.is-cascade').length,
          diagnosticVisible: Boolean(
            document
              .querySelector('.wb-dag-diagnostic')
              ?.textContent.includes('最小不可行子集')
          )
        }))()`),
      )
      await evaluate(
        `document.querySelector('[data-restore-dag-scenario]')?.click()`,
      )
      await sleep(220)
    }
  }
  await evaluate(`document.querySelector('[data-open-tools]')?.click()`)
  await sleep(420)
  const toolTabs = []
  for (const [tabId, contentSelector] of [
    ['ask', '.wb-tool-form'],
    ['compare', '.wb-compare-inputs'],
    ['export', '.wb-export-actions'],
    ['date', '.wb-date-form'],
  ]) {
    await evaluate(`document.querySelector('[data-tools-tab="${tabId}"]')?.click()`)
    await sleep(100)
    toolTabs.push(
      await evaluate(`(() => {
        const drawer = document.querySelector('.wb-tools-drawer')
        return {
          id: '${tabId}',
          active: document.querySelector('[data-tools-tab="${tabId}"]')?.classList.contains('is-active') || false,
          contentVisible: Boolean(document.querySelector('${contentSelector}')),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          drawerOverflow: drawer ? drawer.scrollWidth - drawer.clientWidth : 999
        }
      })()`),
    )
  }
  const toolDrawerMetrics = await evaluate(`(() => {
    const drawer = document.querySelector('.wb-tools-drawer')?.getBoundingClientRect()
    return {
      tabCount: document.querySelectorAll('[data-tools-tab]').length,
      left: drawer ? Math.round(drawer.left) : -1,
      right: drawer ? Math.round(drawer.right) : 99999,
      height: drawer ? Math.round(drawer.height) : 0,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight
    }
  })()`)
  await evaluate(
    `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`,
  )
  await sleep(80)
  toolDrawerMetrics.closed = await evaluate(`!document.querySelector('.wb-tools-drawer')`)
  toolDrawerMetrics.tabs = toolTabs
  metrics.tools = toolDrawerMetrics
  metrics.scenario = scenarioMetrics
  metrics.petri = petriMetrics
  results.push(metrics)
}

const failed = results.some(
  (item) =>
    item.overflowX !== 0 ||
    !item.nextVisible ||
    item.textLength < 300 ||
    item.primaryWrapped ||
    (item.width <= 980 && !item.agentEntryVisible) ||
    (item.width >= 1083 && item.width <= 1180 && (!item.leftRailHidden || item.mainWidth < 700)) ||
    !item.calendar.focusClass ||
    item.calendar.leftRailCount !== 0 ||
    item.calendar.rightRailCount !== 0 ||
    item.calendar.agentEntryVisible ||
    item.calendar.overflowX !== 0 ||
    item.calendar.dayCount < 28 ||
    item.calendar.calendarWidth < item.calendar.mainWidth * 0.9 ||
    item.scenario.scenarioButtonCount !== 3 ||
    item.scenario.cascadeCount < 1 ||
    item.scenario.redCascadeCount !== item.scenario.cascadeCount ||
    !item.scenario.faultLabel.includes('场景阻断') ||
    !item.scenario.downstreamLabel.includes('级联阻断') ||
    !item.scenario.diagnosticVisible ||
    !item.scenario.ruleVisible ||
    item.scenario.mutedNodeCount < 1 ||
    !item.scenario.restoreEnabled ||
    item.scenario.overflowX !== 0 ||
    item.scenario.restoredCascadeCount !== 0 ||
    (item.width === 1920 &&
      (item.scenario.extraScenarios.length !== 2 ||
        item.scenario.extraScenarios.some(
          (scenario) => scenario.cascadeCount < 1 || !scenario.diagnosticVisible,
        ))) ||
    !item.petri.svgVisible ||
    item.petri.transitionCount < 8 ||
    item.petri.tokenCount < 1 ||
    item.petri.overflowX !== 0 ||
    item.tools.tabCount !== 4 ||
    item.tools.left < 0 ||
    item.tools.right > item.tools.viewportWidth + 1 ||
    item.tools.height !== item.tools.viewportHeight ||
    !item.tools.closed ||
    item.tools.tabs.some(
      (tab) => !tab.active || !tab.contentVisible || tab.overflow !== 0 || tab.drawerOverflow !== 0,
    ),
)

console.log(JSON.stringify({ results, consoleErrors, failed }, null, 2))

socket.close()
chrome.kill()
server.close()
await Promise.race([
  new Promise((resolve) => chrome.once('exit', resolve)),
  sleep(1200),
])
try {
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
} catch {
  // Chromium may release its profile cache shortly after exit.
}
process.exitCode = failed || consoleErrors.length ? 1 : 0
