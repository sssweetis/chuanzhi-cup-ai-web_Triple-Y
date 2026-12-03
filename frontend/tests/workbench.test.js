// @ts-nocheck -- jsdom DOM mocks intentionally expose only browser APIs used by the component.
import './setup.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import kaoyanMatterMock from '../src/fixtures/kaoyanMatterMock.json'
import { adaptNationalMatter } from '../src/adapters/nationalMatter.js'

vi.mock('../src/adapters/nationalApi.js', () => ({
  loadUrlPreview: vi.fn(),
  loadUrlMatter: vi.fn(),
  loadTextMatter: vi.fn(),
  loadLocalMatter: vi.fn(),
  loadDag: vi.fn(),
  loadAssistant: vi.fn(),
  loadAsr: vi.fn(),
  loadAttachmentBlob: vi.fn(),
  loadAttachmentParse: vi.fn(),
}))

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

async function mountWorkbench() {
  vi.resetModules()
  const api = await import('../src/adapters/nationalApi.js')
  api.loadUrlPreview.mockResolvedValue({
    url: 'https://example.com',
    title: '真实网页预览',
    domain: 'example.com',
    updated_at: '2026-11-30T10:00:00+08:00',
    attachment_count: 3,
  })
  api.loadUrlMatter.mockResolvedValue({
    matter: kaoyanMatterMock,
    raw: kaoyanMatterMock,
    caseData: adaptNationalMatter(kaoyanMatterMock),
  })
  api.loadTextMatter.mockResolvedValue({
    matter: kaoyanMatterMock,
    raw: kaoyanMatterMock,
    caseData: adaptNationalMatter(kaoyanMatterMock),
  })
  api.loadDag.mockResolvedValue({
    is_valid: true,
    nodes: [],
    edges: [],
    violations: [],
    next_action: { node_id: 'n2' },
    uiNodes: adaptNationalMatter(kaoyanMatterMock).dag.nodes,
    uiEdges: adaptNationalMatter(kaoyanMatterMock).dag.edges,
  })
  const { renderWorkbench } = await import('../src/components/Workbench.js')
  const host = document.createElement('div')
  document.body.append(host)
  renderWorkbench(host)
  return { host, api }
}

describe('national workbench', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    localStorage.clear()
    vi.clearAllMocks()
  })

  it('previews a URL and converts the real analyzed Matter into the workbench', async () => {
    const { host, api } = await mountWorkbench()
    const input = host.querySelector('#wbInput')
    input.value = 'https://example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick(380)
    await tick(20)

    expect(api.loadUrlPreview).toHaveBeenCalledWith('https://example.com')
    expect(host.querySelector('.wb-link-copy b')?.textContent).toBe('真实网页预览')
    expect(host.querySelector('.wb-link-copy small')?.textContent).toContain('3 个附件')

    host.querySelector('[data-read-url]')?.click()
    await tick(30)
    expect(api.loadUrlMatter).toHaveBeenCalledWith('https://example.com', expect.any(Object))
    expect(api.loadDag).toHaveBeenCalled()
    expect(host.querySelector('.wb-case-title h2')?.textContent).toContain('硕士研究生招生考试')
  })

  it('shows an honest loading state while the real URL analysis is pending', async () => {
    const { host, api } = await mountWorkbench()
    let resolveAnalysis
    api.loadUrlMatter.mockReturnValue(
      new Promise((resolve) => {
        resolveAnalysis = resolve
      }),
    )
    const input = host.querySelector('#wbInput')
    input.value = 'https://example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick(380)
    await tick(20)

    host.querySelector('[data-read-url]')?.click()
    await tick(20)

    expect(api.loadUrlMatter).toHaveBeenCalledWith('https://example.com', expect.any(Object))
    expect(host.querySelector('.wb-analysis-progress')?.textContent).toContain('正在读取网页')

    resolveAnalysis({
      matter: kaoyanMatterMock,
      raw: kaoyanMatterMock,
      caseData: adaptNationalMatter(kaoyanMatterMock),
    })
    await tick(20)
    expect(host.querySelector('.wb-analysis-progress')).toBeNull()
  })

  it('shows explicit empty states when the DAG and attachments are missing', async () => {
    const { host, api } = await mountWorkbench()
    const emptyMatter = {
      title: '没有流程的通知',
      materials: [],
      attachments: [],
      step_list: [],
      dag: { nodes: [], edges: [] },
      todo_list: [],
      sources: [],
    }
    api.loadTextMatter.mockResolvedValue({
      matter: emptyMatter,
      raw: emptyMatter,
      caseData: adaptNationalMatter(emptyMatter),
    })
    api.loadDag.mockResolvedValue({
      nodes: [],
      edges: [],
      uiNodes: [],
      uiEdges: [],
      next_action: null,
    })

    const input = host.querySelector('#wbInput')
    input.value = '没有流程的通知'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('[data-analyze]')?.click()
    await tick(30)

    expect(host.querySelector('.wb-case-title')?.textContent).toContain('未识别到截止时间')

    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    expect(host.querySelector('.wb-dag-panel')?.textContent).toContain('没有识别到可展示的流程节点')

    host.querySelector('[data-center-tab="attachments"]')?.click()
    await tick()
    expect(host.querySelector('.wb-attachment-table')?.textContent).toContain('当前通知没有可展示的附件')
  })

  it('shows Copilot loading state and prevents duplicate questions', async () => {
    const { host, api } = await mountWorkbench()
    let resolveAssistant
    api.loadAssistant.mockReturnValue(
      new Promise((resolve) => {
        resolveAssistant = resolve
      }),
    )

    host.querySelector('[data-copilot="materials"]')?.click()
    await tick(20)

    expect(host.querySelector('.wb-copilot-loading')?.textContent).toContain('正在查看当前事项')
    expect(host.querySelector('[data-copilot="missing"]')?.disabled).toBe(true)

    resolveAssistant({
      answer: '材料在材料表里。',
      actions: [{ type: 'open_panel', panel: 'materials' }],
      citations: [],
      found: true,
      suggested_questions: [],
    })
    await tick(20)

    expect(host.querySelector('.wb-copilot-loading')).toBeNull()
    expect(host.querySelector('.wb-chat-message')?.textContent).toContain('材料在材料表里')
    expect(host.querySelector('[data-copilot="missing"]')?.disabled).toBe(false)
  })

  it('builds the calendar from backend due dates and supports month navigation', async () => {
    const { host } = await mountWorkbench()
    host.querySelector('[data-right-tab="calendar"]')?.click()
    await tick()
    expect(host.querySelector('.wb-mini-calendar')?.textContent).toContain('2026年10月')
    expect(host.querySelectorAll('.wb-calendar-grid .has-event').length).toBeGreaterThan(0)

    host.querySelector('[data-calendar-shift="1"]')?.click()
    await tick()
    expect(host.querySelector('.wb-mini-calendar')?.textContent).toContain('2026年11月')
  })

  it('shows screenshot/PDF fallback when URL preview fails', async () => {
    const { host, api } = await mountWorkbench()
    api.loadUrlPreview.mockRejectedValue(new Error('network down'))
    const input = host.querySelector('#wbInput')
    input.value = 'https://unavailable.example.com'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick(380)
    await tick(20)
    expect(host.querySelector('.wb-api-error')?.textContent).toContain('截图 / PDF')
    expect(host.querySelector('[data-upload-hint]')).toBeTruthy()
  })

  it('opens a DAG node and shows blocked details', async () => {
    const { host } = await mountWorkbench()
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    host.querySelector('[data-node="n4"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    expect(host.querySelector('.wb-dag-node.is-selected')?.dataset.node).toBe('n4')
    expect(host.querySelector('.wb-node-detail')?.textContent).toContain('网上确认')
  })

  it('simulates a missing required node and restores it', async () => {
    const { host } = await mountWorkbench()
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    expect(host.querySelector('.wb-dag-rules')).toBeTruthy()

    host.querySelector('[data-simulate-gap]')?.click()
    await tick()
    expect(host.querySelector('[data-simulate-gap]')?.textContent.trim()).toBe('还原流程')
    expect(host.querySelector('.wb-rule-list')?.textContent).toContain('网上确认')

    host.querySelector('[data-simulate-gap]')?.click()
    await tick()
    expect(host.querySelector('[data-simulate-gap]')?.textContent.trim()).toContain('模拟漏掉')
  })

  it('keeps demo attachments link-only and does not call the download API', async () => {
    const { host, api } = await mountWorkbench()
    const open = vi.fn()
    vi.stubGlobal('open', open)

    host.querySelector('[data-center-tab="materials"]')?.click()
    await tick()
    host.querySelector('[data-download]')?.click()
    await tick(20)
    expect(api.loadAttachmentBlob).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('marks a pending material prepared and updates the completion count', async () => {
    const { host } = await mountWorkbench()
    const summaryReady = () => Number(host.querySelector('.wb-summary-metrics b')?.textContent.split('/')[0].trim())
    const initialReady = summaryReady()

    host.querySelector('[data-center-tab="materials"]')?.click()
    await tick()
    const row = host.querySelector('#mat-mat_registration')
    const toggle = row?.querySelector('[data-toggle-prepared]')
    expect(toggle?.textContent.trim()).toBe('标记已准备')

    toggle?.click()
    await tick()
    const updatedRow = host.querySelector('#mat-mat_registration')
    expect(updatedRow.querySelector('.wb-status')?.textContent.trim()).toBe('已准备')
    expect(updatedRow.querySelector('[data-toggle-prepared]')?.textContent.trim()).toBe('撤销准备')

    host.querySelector('[data-center-tab="overview"]')?.click()
    await tick()
    expect(summaryReady()).toBe(initialReady + 1)
  })

  it('applies Copilot actions to the correct panel and field', async () => {
    const { host, api } = await mountWorkbench()
    api.loadAssistant.mockResolvedValue({
      answer: '报名表在附件中。',
      actions: [
        { type: 'open_panel', panel: 'attachments' },
        { type: 'open_attachment', panel: 'attachments', id: 'att_application' },
      ],
      citations: [],
      found: true,
      suggested_questions: [],
    })
    host.querySelector('[data-copilot="attachment"]')?.click()
    await tick(20)
    expect(api.loadAssistant).toHaveBeenCalledWith('报名表怎么下载？', expect.objectContaining({ page: 'matter' }))
    expect(host.querySelector('[data-center-tab="attachments"]')?.classList.contains('is-active')).toBe(true)
    expect(host.querySelector('#att-att_application')?.classList.contains('is-highlighted')).toBe(true)
  })

  it('shows voice failure and returns focus to the text editor', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
    const { host } = await mountWorkbench()
    host.querySelector('[data-voice]')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await tick(10)
    expect(host.querySelector('.wb-voice-state.is-error')).toBeTruthy()
    host.querySelector('[data-focus-input]')?.click()
    await tick()
    expect(document.activeElement?.id).toBe('wbInput')
  })
})
