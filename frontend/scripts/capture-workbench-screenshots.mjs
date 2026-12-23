import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

const frontendRoot = process.cwd()
const distRoot = join(frontendRoot, 'dist')
const outIndex = process.argv.indexOf('--out')
const outRoot = outIndex >= 0 ? resolve(process.argv[outIndex + 1]) : join(frontendRoot, 'docs/guosai/screenshots')
const appPort = 5181
const debugPort = 9351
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
      // Try the next browser candidate.
    }
  }
  return ''
}

const chromePath = await firstExisting(chromeCandidates)
if (!chromePath) {
  console.log('SKIP: Chrome/Edge not found. Set CHROME_PATH to capture screenshots.')
  process.exit(0)
}

await access(join(distRoot, 'index.html'))
await mkdir(outRoot, { recursive: true })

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

await new Promise((resolveServer) => server.listen(appPort, '127.0.0.1', resolveServer))

const profile = join(frontendRoot, `.screenshot-profile-${Date.now()}`)
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    `http://127.0.0.1:${appPort}/`,
  ],
  { stdio: 'ignore' },
)

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

async function getTarget() {
  for (let index = 0; index < 80; index += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) => response.json())
      const page = list.find((item) => item.type === 'page')
      if (page) return page
    } catch {
      // Chrome is still starting.
    }
    await sleep(100)
  }
  throw new Error('Chrome DevTools target unavailable')
}

const page = await getTarget()
const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolveSocket, rejectSocket) => {
  socket.addEventListener('open', resolveSocket, { once: true })
  socket.addEventListener('error', rejectSocket, { once: true })
})

const pending = new Map()
let messageId = 0
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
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
  return new Promise((resolveSend, rejectSend) => pending.set(id, { resolve: resolveSend, reject: rejectSend }))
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

async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
  })
}

async function navigate(waitMs = 850) {
  await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/` })
  await sleep(waitMs)
}

async function click(selector) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) return false
    element.click()
    return true
  })()`)
  if (!clicked) throw new Error(`Element not found: ${selector}`)
  await sleep(220)
}

async function capture(filename) {
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  })
  await writeFile(join(outRoot, filename), Buffer.from(data, 'base64'))
  console.log(`captured ${filename}`)
}

try {
  await Promise.all([send('Page.enable'), send('Runtime.enable')])
  await setViewport(1920, 1080)
  await navigate()
  await evaluate(`sessionStorage.setItem('triple-y-splash-seen', '1')`)
  await navigate(700)

  await capture('01-workspace-1920.png')

  await click('[data-center-tab="materials"]')
  await capture('02-materials-1920.png')

  await click('[data-center-tab="dag"]')
  await capture('03-dag-1920.png')

  await click('[data-dag-scenario="residence_permit"]')
  await sleep(520)
  await capture('20-dag-scenario-1920.png')

  await click('[data-dag-view="petri"]')
  await sleep(520)
  await capture('21-petri-view-1920.png')
  await click('[data-dag-view="dag"]')
  await click('[data-restore-dag-scenario]')
  await sleep(360)

  await click('[data-center-tab="attachments"]')
  await capture('04-attachments-1920.png')

  await click('[data-nav="home"]')
  await click('[data-right-tab="trace"]')
  await capture('05-agent-copilot-1920.png')

  await evaluate(`document.querySelector('[data-voice]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
  await sleep(800)
  if (!(await evaluate(`Boolean(document.querySelector('.wb-voice-state.is-recording'))`))) {
    throw new Error('Voice recording state did not start')
  }
  await capture('06-voice-recording-1920.png')
  await evaluate(`document.querySelector('[data-voice]')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`)
  await navigate(650)

  await click('[data-demo-url]')
  await capture('08-url-preview-1920.png')

  await click('[data-nav="tasks"]')
  await capture('09-tasks-1920.png')

  await click('[data-nav="materials"]')
  await capture('10-materials-page-1920.png')

  await click('[data-nav="calendar"]')
  await capture('11-calendar-page-1920.png')

  await click('[data-nav="home"]')
  await click('[data-style-toggle]')
  await click('[data-style="classic"]')
  await capture('12-style-classic-1920.png')

  await click('[data-style-toggle]')
  await click('[data-style="clear"]')
  await capture('13-style-clear-1920.png')

  await click('[data-style-toggle]')
  await click('[data-style="grand"]')
  await capture('14-style-grand-1920.png')

  await click('[data-style-toggle]')
  await click('[data-style="focus"]')
  await capture('15-style-focus-1920.png')

  await click('[data-style-toggle]')
  await capture('16-style-picker-1920.png')

  await click('[data-style="focus"]')
  await click('[data-mode-toggle]')
  await capture('17-night-focus-1920.png')

  await click('[data-style-toggle]')
  await click('[data-style="clear"]')
  await capture('18-night-clear-1920.png')

  await click('[data-mode-toggle]')
  await capture('19-day-clear-1920.png')

  await setViewport(390, 844, true)
  await click('[data-nav="home"]')
  await capture('07-mobile-390.png')
} finally {
  socket.close()
  chrome.kill()
  await Promise.race([
    new Promise((resolveExit) => chrome.once('exit', resolveExit)),
    sleep(1200),
  ])
  await new Promise((resolveClose) => server.close(resolveClose))
  try {
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  } catch {
    // Chromium may release its profile cache after process exit; leave it for OS cleanup.
  }
}
