import { spawn, spawnSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const frontendUrl = (process.env.LIVE_FRONTEND_URL || 'http://127.0.0.1:5173').replace(/\/$/, '')
const outRoot = join(process.cwd(), 'docs/guosai')
const screenshotRoot = join(outRoot, 'screenshots')
const videoRoot = join(outRoot, 'videos')
const reportPath = join(outRoot, 'B_真实联调报告.json')
const videoPath = join(videoRoot, 'B-三次真实彩排.mp4')
const matterPath = join(process.cwd(), 'src/fixtures/kaoyanMatterMock.json')
const debugPort = 9352
const scenarios = ['residence_permit', 'social_security', 'work_proof']
const coreMaterialNames = [
  '考研报名表',
  '学籍在线验证报告',
  '身份证正反面',
  '近期免冠证件照',
  '报考点确认码',
  '考生诚信承诺书',
]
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

async function requestJson(path, body, timeoutMs = 30_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${frontendUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    const payload = await response.json()
    if (!response.ok || !payload.success) {
      throw new Error(`${path} failed: HTTP ${response.status} ${JSON.stringify(payload.error)}`)
    }
    return payload.data
  } finally {
    clearTimeout(timer)
  }
}

const chromePath = await firstExisting(chromeCandidates)
if (!chromePath) throw new Error('Chrome or Edge not found')

await mkdir(screenshotRoot, { recursive: true })
await mkdir(videoRoot, { recursive: true })

const matter = JSON.parse(await readFile(matterPath, 'utf8'))
const scenarioCheck = await requestJson('/api/dag/check', {
  matter,
  done_node_ids: [],
  scenario: 'residence_permit',
})
const nodesById = Object.fromEntries((scenarioCheck.nodes || []).map((node) => [node.id || node.node_id, node]))
for (const nodeId of ['n4', 'n5', 'n6', 'n7', 'n8']) {
  if (nodesById[nodeId]?.scenario_state !== 'blocked') {
    throw new Error(`${nodeId} did not return scenario_state=blocked`)
  }
}
if (nodesById.n5?.scenario_fault !== true || nodesById.n4?.scenario_fault !== false) {
  throw new Error('scenario_fault flags do not match the A de304a4 contract')
}

const petri = await requestJson('/api/dag/petri', {
  matter,
  done_node_ids: [],
  scenario: 'residence_permit',
})
if ((petri.transitions || []).length !== 8 || !petri.marking) {
  throw new Error('Petri response did not include 8 transitions and marking')
}

const profile = await mkdtemp(join(tmpdir(), 'national-live-'))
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
const screencastFrames = []
let messageId = 0

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.method === 'Page.screencastFrame') {
    screencastFrames.push(Buffer.from(message.params.data, 'base64'))
    socket.send(
      JSON.stringify({
        id: ++messageId,
        method: 'Page.screencastFrameAck',
        params: { sessionId: message.params.sessionId },
      }),
    )
  }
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

async function click(selector) {
  const clicked = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element) return false
    element.click()
    return true
  })()`)
  if (!clicked) throw new Error(`Element not found: ${selector}`)
}

async function clickUntil(selector, expression, timeoutMs = 30_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    await click(selector)
    await sleep(300)
    if (await evaluate(`Boolean(${expression})`)) return
  }
  throw new Error(`Timed out clicking ${selector} until: ${expression}`)
}

async function waitFor(expression, timeoutMs = 30_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await evaluate(`Boolean(${expression})`)) return
    await sleep(150)
  }
  throw new Error(`Timed out waiting for: ${expression}`)
}

async function screenshot(filename) {
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  })
  await writeFile(join(screenshotRoot, filename), Buffer.from(data, 'base64'))
}

const report = {
  started_at: new Date().toISOString(),
  frontend_url: frontendUrl,
  api_via_frontend_proxy: true,
  matter: {
    title: matter.title,
    deadline: matter.deadline?.due_at,
  },
  api: {
    scenario: 'residence_permit',
    cascade_nodes: ['n4', 'n5', 'n6', 'n7', 'n8'].map((id) => ({
      id,
      scenario_state: nodesById[id]?.scenario_state,
      scenario_fault: nodesById[id]?.scenario_fault,
    })),
    petri_transitions: petri.transitions.length,
    petri_places: petri.places.length,
    petri_arcs: petri.arcs.length,
  },
  rehearsals: [],
  screenshots: [],
  console_errors: consoleErrors,
}

try {
  await Promise.all([send('Page.enable'), send('Runtime.enable')])
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.startScreencast', {
    format: 'jpeg',
    quality: 72,
    maxWidth: 1920,
    maxHeight: 1080,
    everyNthFrame: 1,
  })
  await send('Page.navigate', { url: `${frontendUrl}/` })
  await sleep(900)
  await evaluate(`sessionStorage.setItem('triple-y-splash-seen','1')`)
  await send('Page.navigate', { url: `${frontendUrl}/` })
  await waitFor(`document.querySelector('[data-demo-url]')`, 60_000)

  await click('[data-demo-url]')
  await waitFor(`document.querySelector('[data-read-url]')`, 30_000)
  await sleep(1800)
  await click('[data-read-url]')
  try {
    await waitFor(
      `document.querySelector('.wb-case-title h2')?.textContent.includes('2028年硕士研究生招生考试报名通知') && document.querySelector('.wb-demo-label')?.textContent.includes('实时接口')`,
      45_000,
    )
  } catch {
    const debugState = await evaluate(`(() => ({
      title: document.querySelector('.wb-case-title h2')?.textContent || '',
      demoLabel: document.querySelector('.wb-demo-label')?.textContent || '',
      apiError: document.querySelector('.wb-api-error')?.textContent || '',
      analysis: document.querySelector('.wb-analysis-progress')?.textContent || '',
      input: document.querySelector('#wbInput')?.value || '',
      linkPreview: Boolean(document.querySelector('.wb-link-preview')),
      readButton: Boolean(document.querySelector('[data-read-url]'))
    }))()`)
    await screenshot('debug-real-url-failed.png')
    throw new Error(`Real URL page state did not settle: ${JSON.stringify(debugState)}`)
  }
  await click('[data-center-tab="materials"]')
  await waitFor(`document.querySelectorAll('.wb-material-table tbody tr').length > 0`)
  const realMaterialMetrics = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.wb-material-table tbody tr')]
    return {
      materialRows: rows.length,
      materialText: rows.map((row) => row.textContent || ''),
      tabCount: document.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim() || ''
    }
  })()`)
  const missingCoreMaterials = coreMaterialNames.filter(
    (name) => !realMaterialMetrics.materialText.some((text) => text.includes(name)),
  )
  if (missingCoreMaterials.length) {
    throw new Error(`Real URL material table is missing core materials: ${missingCoreMaterials.join('、')}`)
  }
  await clickUntil(
    '[data-center-tab="dag"]',
    `document.querySelector('[data-dag-scenario="residence_permit"]')`,
  )
  const realUrlMetrics = await evaluate(`(() => ({
    title: document.querySelector('.wb-case-title h2')?.textContent || '',
    materialCount: document.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim() || '',
    dagNodeCount: document.querySelectorAll('.wb-dag-node').length,
    unsupportedCount: document.querySelectorAll('.wb-dag-scenario.is-unsupported').length,
    apiLive: document.querySelector('.wb-demo-label')?.textContent.includes('实时接口') || false,
    materialRows: ${realMaterialMetrics.materialRows},
    coreMaterialCount: ${coreMaterialNames.length}
  }))()`)
  if (
    !realUrlMetrics.title.includes('2028年硕士研究生招生考试报名通知') ||
    !realUrlMetrics.apiLive
  ) {
    throw new Error(`Real URL analysis did not produce the expected notice: ${JSON.stringify(realUrlMetrics)}`)
  }

  await click('.wb-composer [data-load-case]')
  await waitFor(
    `document.querySelector('.wb-case-title h2')?.textContent === '2028年硕士研究生招生考试报名资格与报考点材料核对' && document.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim() === '6'`,
    30_000,
  )
  const resetMetrics = await evaluate(`(() => ({
    title: document.querySelector('.wb-case-title h2')?.textContent || '',
    materialCount: document.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim() || '',
    input: document.querySelector('#wbInput')?.value || '',
    linkPreview: Boolean(document.querySelector('.wb-link-preview')),
    apiLive: document.querySelector('.wb-demo-label')?.textContent.includes('实时接口') || false,
    rightTab: document.querySelector('[data-right-tab="trace"]')?.classList.contains('is-active') || false
  }))()`)
  if (
    resetMetrics.title !== '2028年硕士研究生招生考试报名资格与报考点材料核对' ||
    resetMetrics.materialCount !== '6' ||
    resetMetrics.input !== '' ||
    resetMetrics.linkPreview ||
    resetMetrics.apiLive ||
    !resetMetrics.rightTab
  ) {
    throw new Error(`Reset to Kaoyan case failed: ${JSON.stringify(resetMetrics)}`)
  }

  await clickUntil(
    '[data-center-tab="dag"]',
    `document.querySelector('[data-dag-scenario="residence_permit"]')`,
  )
  const defaultCaseMetrics = await evaluate(`(() => ({
    dagNodeCount: document.querySelectorAll('.wb-dag-node').length,
    unsupportedCount: document.querySelectorAll('.wb-dag-scenario.is-unsupported').length,
    selectedNode: document.querySelector('.wb-dag-node.is-selected')?.dataset.node || ''
  }))()`)
  if (
    defaultCaseMetrics.dagNodeCount !== 8 ||
    defaultCaseMetrics.unsupportedCount !== 0 ||
    defaultCaseMetrics.selectedNode !== 'n3'
  ) {
    throw new Error(`Default Kaoyan DAG was not restored: ${JSON.stringify(defaultCaseMetrics)}`)
  }
  report.url_reset = {
    real_url: {
      ...realUrlMetrics,
      material_rows: realMaterialMetrics.materialRows,
      tab_count: realMaterialMetrics.tabCount,
      core_materials_present: coreMaterialNames,
    },
    restored_case: resetMetrics,
    restored_dag: defaultCaseMetrics,
  }

  for (let round = 1; round <= 3; round += 1) {
    for (const scenario of scenarios) {
      await click(`[data-dag-scenario="${scenario}"]`)
      await waitFor(
        `document.querySelector('.wb-dag-diagnostic.is-alert') && document.querySelectorAll('.wb-dag-node.is-cascade').length === 5`,
      )
      await sleep(1500)
      const metrics = await evaluate(`(() => ({
        cascade: document.querySelectorAll('.wb-dag-node.is-cascade').length,
        red: document.querySelectorAll('.wb-dag-node.is-cascade.wb-status-missing').length,
        fault: document.querySelector('[data-node="n5"]')?.textContent.includes('场景阻断'),
        downstream: document.querySelector('[data-node="n4"]')?.textContent.includes('级联阻断'),
        fallback: document.querySelector('.wb-inline-notice')?.textContent.includes('后端场景接口暂不可用') || false,
        diagnostic: document.querySelector('.wb-dag-diagnostic.is-alert')?.textContent.includes('最小不可行子集'),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }))()`)
      if (
        metrics.cascade !== 5 ||
        metrics.red !== 5 ||
        !metrics.fault ||
        !metrics.downstream ||
        metrics.fallback ||
        !metrics.diagnostic ||
        metrics.overflow !== 0
      ) {
        throw new Error(`Live rehearsal failed for ${scenario}: ${JSON.stringify(metrics)}`)
      }
      report.rehearsals.push({ round, scenario, ...metrics })

      if (round === 1 && scenario === 'residence_permit') {
        const filename = '20-dag-scenario-1920.png'
        await screenshot(filename)
        report.screenshots.push(filename)
        await click('[data-dag-view="petri"]')
        await waitFor(`document.querySelector('.wb-petri')`)
        await sleep(1200)
        const petriMetrics = await evaluate(`(() => ({
          transitions: document.querySelectorAll('.wb-petri-transition').length,
          tokens: document.querySelectorAll('.wb-petri-place.has-token').length,
          fallback: document.querySelector('.wb-inline-notice')?.textContent.includes('Petri 接口暂不可用') || false
        }))()`)
        if (petriMetrics.transitions !== 8 || petriMetrics.tokens < 1 || petriMetrics.fallback) {
          throw new Error(`Live Petri rehearsal failed: ${JSON.stringify(petriMetrics)}`)
        }
        await screenshot('21-petri-view-1920.png')
        report.screenshots.push('21-petri-view-1920.png')
        await click('[data-dag-view="dag"]')
      }

      await click('[data-restore-dag-scenario]')
      await waitFor(`document.querySelectorAll('.wb-dag-node.is-cascade').length === 0`)
      await sleep(350)
    }
  }

  await send('Emulation.setDeviceMetricsOverride', {
    width: 1083,
    height: 829,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await sleep(250)
  await click('[data-dag-scenario="residence_permit"]')
  await waitFor(
    `document.querySelector('.wb-dag-diagnostic.is-alert') && document.querySelectorAll('.wb-dag-node.is-cascade').length === 5`,
  )
  await sleep(1500)
  const compactMetrics = await evaluate(`(() => ({
    width: innerWidth,
    height: innerHeight,
    cascade: document.querySelectorAll('.wb-dag-node.is-cascade').length,
    red: document.querySelectorAll('.wb-dag-node.is-cascade.wb-status-missing').length,
    fallback: document.querySelector('.wb-inline-notice')?.textContent.includes('后端场景接口暂不可用') || false,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }))()`)
  if (
    compactMetrics.width !== 1083 ||
    compactMetrics.cascade !== 5 ||
    compactMetrics.red !== 5 ||
    compactMetrics.fallback ||
    compactMetrics.overflow !== 0
  ) {
    throw new Error(`1083 scenario check failed: ${JSON.stringify(compactMetrics)}`)
  }
  await screenshot('22-dag-scenario-1083.png')
  report.screenshots.push('22-dag-scenario-1083.png')

  await click('[data-dag-view="petri"]')
  await waitFor(`document.querySelector('.wb-petri')`)
  await sleep(1200)
  const compactPetriMetrics = await evaluate(`(() => ({
    width: innerWidth,
    height: innerHeight,
    transitions: document.querySelectorAll('.wb-petri-transition').length,
    tokens: document.querySelectorAll('.wb-petri-place.has-token').length,
    fallback: document.querySelector('.wb-inline-notice')?.textContent.includes('Petri 接口暂不可用') || false,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }))()`)
  if (
    compactPetriMetrics.transitions !== 8 ||
    compactPetriMetrics.tokens < 1 ||
    compactPetriMetrics.fallback ||
    compactPetriMetrics.overflow !== 0
  ) {
    throw new Error(`1083 Petri check failed: ${JSON.stringify(compactPetriMetrics)}`)
  }
  await screenshot('23-petri-view-1083.png')
  report.screenshots.push('23-petri-view-1083.png')
  report.compact_view = {
    scenario: compactMetrics,
    petri: compactPetriMetrics,
  }
  await click('[data-dag-view="dag"]')
  await click('[data-restore-dag-scenario]')
  await waitFor(`document.querySelectorAll('.wb-dag-node.is-cascade').length === 0`)

  await send('Page.stopScreencast')
  await sleep(300)
  const frameRoot = await mkdtemp(join(tmpdir(), 'national-live-frames-'))
  for (let index = 0; index < screencastFrames.length; index += 1) {
    await writeFile(join(frameRoot, `frame-${String(index + 1).padStart(5, '0')}.jpg`), screencastFrames[index])
  }
  if (screencastFrames.length > 1) {
    const ffmpeg = spawnSync(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-y',
        '-framerate',
        '4',
        '-i',
        join(frameRoot, 'frame-%05d.jpg'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        videoPath,
      ],
      { stdio: 'ignore' },
    )
    if (ffmpeg.status !== 0) throw new Error('ffmpeg failed to encode rehearsal video')
    report.video = 'videos/B-三次真实彩排.mp4'
  }
  await rm(frameRoot, { recursive: true, force: true })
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
  try {
    await rm(profile, { recursive: true, force: true })
  } catch {
    // Chrome may hold its crashpad file briefly after exit.
  }
}
