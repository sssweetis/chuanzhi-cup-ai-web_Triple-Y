// @ts-nocheck -- jsdom DOM mocks intentionally expose only browser APIs used by the component.
import './setup.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import kaoyanMatterMock from '../src/fixtures/kaoyanMatterMock.json'
import { adaptNationalMatter } from '../src/adapters/nationalMatter.js'

const provincialApi = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  listFiles: vi.fn(),
  deleteFile: vi.fn(),
  askQuestion: vi.fn(),
  compareNotifications: vi.fn(),
  checkDate: vi.fn(),
  savePrepareList: vi.fn(),
  exportTasks: vi.fn(),
  exportPrepareListMarkdown: vi.fn(),
}))

vi.mock('../src/api2.js', () => provincialApi)

vi.mock('../src/adapters/nationalApi.js', () => ({
  loadUrlPreview: vi.fn(),
  loadUrlMatter: vi.fn(),
  loadTextMatter: vi.fn(),
  loadLocalMatter: vi.fn(),
  loadDag: vi.fn(),
  loadDagScenario: vi.fn(),
  loadDagPetri: vi.fn(),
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
  api.loadDagScenario.mockRejectedValue(new Error('not configured'))
  api.loadDagPetri.mockRejectedValue(new Error('not configured'))
  provincialApi.listFiles.mockResolvedValue([])
  provincialApi.uploadFile.mockResolvedValue({ file_id: 'file-1', chunk_count: 2 })
  provincialApi.deleteFile.mockResolvedValue()
  provincialApi.askQuestion.mockResolvedValue({
    answer: '未找到依据',
    mode: 'retrieval',
    found_evidence: false,
    sources: [],
    evidence_chunks: [],
  })
  provincialApi.compareNotifications.mockResolvedValue({ diff: { has_difference: false } })
  provincialApi.checkDate.mockResolvedValue({})
  provincialApi.savePrepareList.mockResolvedValue({ version: 1, saved_at: '2026-12-25T12:00:00+08:00' })
  provincialApi.exportTasks.mockResolvedValue({
    blob: new Blob(['csv'], { type: 'text/csv' }),
    filename: 'tasks.csv',
    contentType: 'text/csv',
  })
  provincialApi.exportPrepareListMarkdown.mockResolvedValue({
    blob: new Blob(['# tasks'], { type: 'text/markdown' }),
    filename: 'tasks.md',
    contentType: 'text/markdown',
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
    expect(host.querySelector('.wb-empty-result')?.textContent).toContain('没有从网页里解析出材料或步骤')
    expect(host.querySelector('.wb-demo-label')?.textContent).toContain('未解析出清单')
    expect(host.querySelector('.wb-next-card')?.textContent).toContain('暂无可执行事项')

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

  it('sends the exact Copilot free-form question and does not open materials without an action', async () => {
    const { host, api } = await mountWorkbench()
    api.loadAssistant.mockResolvedValue({
      answer: 'DAG 用来检查节点覆盖、依赖闭包和时序约束。',
      actions: [],
      citations: [{ title: 'DAG 规则' }],
      found: true,
      suggested_questions: [],
    })
    const form = host.querySelector('#wbChatForm')
    const input = host.querySelector('#wbChatInput')
    input.value = '这个 DAG 到底有什么用？'
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick(20)

    expect(api.loadAssistant).toHaveBeenCalledWith(
      '这个 DAG 到底有什么用？',
      expect.objectContaining({ selected_material_id: '' }),
    )
    expect(host.querySelector('#wbChatInput')?.value).toBe('')
    expect(host.querySelector('.wb-chat-message')?.textContent).toContain('节点覆盖')
    expect(host.querySelector('.wb-center-tabs [data-center-tab="overview"]')?.getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('.is-highlighted')).toBeNull()
  })

  it('opens the full-page calendar from the right calendar title and supports month navigation', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { host } = await mountWorkbench()
    host.querySelector('[data-right-tab="calendar"]')?.click()
    await tick()
    expect(host.querySelector('.wb-layout')?.classList.contains('is-calendar-focus')).toBe(true)
    expect(host.querySelector('.wb-big-calendar')?.textContent).toContain('2027年10月')
    expect(host.querySelectorAll('.wb-big-calendar-day.has-event').length).toBeGreaterThan(0)
    expect(host.querySelector('.wb-left-rail')).toBeNull()
    expect(host.querySelector('.wb-right-rail')).toBeNull()

    host.querySelector('[data-calendar-shift="1"]')?.click()
    await tick()
    expect(host.querySelector('.wb-big-calendar')?.textContent).toContain('2027年11月')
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

  it('marks a DAG node done, updates dependents and persists the state', async () => {
    const { host, api } = await mountWorkbench()
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    host.querySelector('[data-node="n3"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()

    api.loadDag.mockRejectedValueOnce(new Error('offline'))
    host.querySelector('[data-toggle-node-done="n3"]')?.click()
    await tick(20)

    expect(host.querySelector('[data-node="n3"]')?.classList.contains('wb-status-done')).toBe(true)
    expect(host.querySelector('.wb-node-detail')?.textContent).toContain('撤销完成')
    expect(localStorage.getItem('triple-y-workbench-done-v1')).toContain('n3')
  })

  it('simulates a missing required node and restores it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-12-01T10:00:00+08:00'))
    const { host } = await mountWorkbench()
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    expect(host.querySelector('.wb-dag-rules')).toBeTruthy()
    const coverageBefore = host.querySelector('.wb-rule-card b')?.textContent
    expect(coverageBefore?.replace(/\s+/g, '')).toBe('3/8')
    expect(host.querySelectorAll('.wb-rule-card b')[2]?.textContent.trim()).toBe('0 个')

    host.querySelector('[data-simulate-gap]')?.click()
    await tick()
    expect(host.querySelector('[data-simulate-gap]')?.textContent.trim()).toBe('还原流程')
    expect(host.querySelector('.wb-rule-list')?.textContent).toContain('网上确认')
    expect(host.querySelector('.wb-rule-card b')?.textContent).not.toBe(coverageBefore)

    host.querySelector('[data-simulate-gap]')?.click()
    await tick()
    expect(host.querySelector('[data-simulate-gap]')?.textContent.trim()).toContain('模拟漏掉')
  })

  it('runs a scenario, shows the diagnostic MIS, and restores the DAG', async () => {
    const { host, api } = await mountWorkbench()
    const base = adaptNationalMatter(kaoyanMatterMock).dag
    const affected = new Set(['n5', 'n4', 'n6', 'n7', 'n8'])
    const uiNodes = base.nodes.map((node) =>
      affected.has(node.id)
        ? {
            ...node,
            status: 'blocked',
            rawStatus: 'blocked',
            scenarioState: 'blocked',
            scenarioFault: node.id === 'n5',
            scenarioReason: node.id === 'n5' ? '居住证年限不足' : '上游资格材料被阻断',
          }
        : node,
    )
    api.loadDagScenario.mockResolvedValue({
      is_valid: false,
      nodes: [],
      edges: [],
      violations: [],
      next_action: { node_id: 'n5', title: '先补齐居住证', reason: '居住证年限不足' },
      uiNodes,
      uiEdges: [...base.edges, ['n5', 'n4']],
      infeasible_subset: [
        { node_id: 'n5', title: '居住证/工作证明/社保记录', kind: 'blocked', reason: '居住证年限不足' },
      ],
      affected_paths: [
        {
          from: 'n5',
          to: 'n4',
          path: ['n5', 'n4'],
          titles: ['居住证/工作证明/社保记录', '网上确认'],
          rule: 'dependency_closure',
        },
        {
          from: 'n5',
          to: 'n6',
          path: ['n5', 'n4', 'n6'],
          titles: ['居住证/工作证明/社保记录', '网上确认', '下载准考证'],
          rule: 'dependency_closure',
        },
        {
          from: 'n5',
          to: 'n7',
          path: ['n5', 'n4', 'n6', 'n7'],
          titles: ['居住证/工作证明/社保记录', '网上确认', '下载准考证', '复试政审表盖章'],
          rule: 'dependency_closure',
        },
        {
          from: 'n5',
          to: 'n8',
          path: ['n5', 'n4', 'n6', 'n7', 'n8'],
          titles: [
            '居住证/工作证明/社保记录',
            '网上确认',
            '下载准考证',
            '复试政审表盖章',
            '档案转递',
          ],
          rule: 'dependency_closure',
        },
      ],
      explanation: '居住证年限不足导致网上确认与后续节点不可行。',
      scenario: {
        id: 'residence_permit',
        label: '居住证年限不足',
        fault_id: 'n5',
      },
    })

    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    host.querySelector('[data-dag-scenario="residence_permit"]')?.click()
    await tick(30)

    expect(api.loadDagScenario).toHaveBeenCalledWith(
      kaoyanMatterMock,
      expect.any(Array),
      'residence_permit',
    )
    expect(host.querySelectorAll('.wb-dag-node.is-cascade').length).toBeGreaterThanOrEqual(5)
    expect(host.querySelector('[data-node="n5"]')?.classList.contains('wb-status-missing')).toBe(true)
    expect(host.querySelector('[data-node="n5"]')?.textContent).toContain('场景阻断')
    expect(host.querySelector('[data-node="n4"]')?.classList.contains('wb-status-missing')).toBe(true)
    expect(host.querySelector('[data-node="n4"]')?.classList.contains('wb-status-blocked')).toBe(false)
    expect(host.querySelector('[data-node="n4"]')?.textContent).toContain('级联阻断')
    expect(host.querySelector('.wb-dag-diagnostic.is-alert')?.textContent).toContain('最小不可行子集')
    expect(host.querySelector('.wb-dag-diagnostic.is-alert')?.textContent).toContain('居住证年限不足')
    expect(host.querySelector('.wb-dag-diagnostic.is-alert')?.textContent).toContain('依赖闭包')
    expect(host.querySelectorAll('.wb-dag-node.is-scenario-muted').length).toBeGreaterThan(0)
    expect(host.querySelector('[data-restore-dag-scenario]')?.disabled).toBe(false)

    host.querySelector('[data-restore-dag-scenario]')?.click()
    await tick(30)
    expect(api.loadDag).toHaveBeenCalled()
    expect(host.querySelectorAll('.wb-dag-node.is-cascade').length).toBe(0)
  })

  it('does not misapply a live-case scenario when qualification nodes are absent', async () => {
    const { host, api } = await mountWorkbench()
    const nodeTitles = ['确认报考点', '网上报名', '提交材料', '网上确认', '复试安排']
    const realMatter = {
      ...kaoyanMatterMock,
      id: 'real-five-node-matter',
      title: '真实五节点通知',
      materials: [],
      attachments: [],
      step_list: [],
      todo_list: [],
      sources: [],
      dag: {
        nodes: nodeTitles.map((title, index) => ({
          node_id: `node_${index + 1}`,
          title,
          status: index === 0 ? 'done' : 'blocked',
          required: true,
          dependencies: index ? [{ node_id: `node_${index}` }] : [],
        })),
        edges: Array.from({ length: 4 }, (_, index) => ({
          from: `node_${index + 1}`,
          to: `node_${index + 2}`,
        })),
      },
    }
    const realCase = adaptNationalMatter(realMatter)
    api.loadUrlMatter.mockResolvedValue({
      matter: realMatter,
      raw: realMatter,
      caseData: realCase,
    })
    api.loadDag.mockResolvedValue({
      is_valid: false,
      nodes: [],
      edges: [],
      violations: [],
      next_action: null,
      uiNodes: realCase.dag.nodes,
      uiEdges: realCase.dag.edges,
    })
    const input = host.querySelector('#wbInput')
    input.value = 'https://example.com/real-five'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick(380)
    host.querySelector('[data-read-url]')?.click()
    await tick(40)
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()

    const scenarioButton = host.querySelector('[data-dag-scenario="residence_permit"]')
    expect(scenarioButton?.getAttribute('aria-disabled')).toBe('true')
    expect(host.querySelector('.wb-scenario-toolbar')?.textContent).toContain(
      '现场场景仅用于考研主案例',
    )

    scenarioButton?.click()
    await tick(20)
    expect(api.loadDagScenario).not.toHaveBeenCalled()
    expect(host.querySelector('.wb-inline-notice')?.textContent).toContain('现场场景适用于考研主案例')
    expect(host.querySelectorAll('.wb-dag-node.is-cascade').length).toBe(0)
    expect(host.querySelectorAll('.wb-dag-edge').length).toBe(4)
  })

  it('restores the default Kaoyan case after live URL analysis and keeps scenarios usable', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { host, api } = await mountWorkbench()
    const realMatter = {
      ...kaoyanMatterMock,
      id: 'real-url-three-material-five-node',
      title: '2028年硕士研究生招生考试报名通知',
      materials: kaoyanMatterMock.materials.slice(0, 3),
      attachments: [],
      step_list: [],
      todo_list: [],
      sources: [],
      dag: {
        nodes: ['确认报考点', '网上报名', '提交材料', '网上确认', '复试安排'].map(
          (title, index) => ({
            node_id: `node_${index + 1}`,
            title,
            status: index === 0 ? 'done' : 'blocked',
            required: true,
            dependencies: index ? [{ node_id: `node_${index}` }] : [],
          }),
        ),
        edges: Array.from({ length: 4 }, (_, index) => ({
          from: `node_${index + 1}`,
          to: `node_${index + 2}`,
        })),
      },
    }
    const realCase = adaptNationalMatter(realMatter)
    api.loadUrlMatter.mockResolvedValue({
      matter: realMatter,
      raw: realMatter,
      caseData: realCase,
    })
    api.loadDag.mockResolvedValue({
      is_valid: false,
      nodes: [],
      edges: [],
      violations: [],
      next_action: null,
      uiNodes: realCase.dag.nodes,
      uiEdges: realCase.dag.edges,
    })

    const input = host.querySelector('#wbInput')
    input.value = 'https://example.com/club-test'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick(380)
    host.querySelector('[data-read-url]')?.click()
    await tick(40)
    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()

    expect(host.querySelector('.wb-case-title h2')?.textContent).toContain(
      '2028年硕士研究生招生考试报名通知',
    )
    expect(host.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim()).toBe(
      '3',
    )
    expect(host.querySelectorAll('.wb-dag-node').length).toBe(5)
    expect(host.querySelector('[data-dag-scenario="residence_permit"]')?.classList.contains('is-unsupported')).toBe(
      true,
    )

    const base = adaptNationalMatter(kaoyanMatterMock).dag
    const doneNodeIds = ['n1', 'n2', 'n3']
    const affectedIds = ['n4', 'n5', 'n6', 'n7', 'n8']
    api.loadDagScenario.mockResolvedValue({
      is_valid: false,
      nodes: [],
      edges: [],
      violations: [],
      next_action: {
        node_id: 'n5',
        title: '先补齐居住证资格材料',
        reason: '居住证年限不足',
      },
      uiNodes: base.nodes.map((node) => {
        if (!affectedIds.includes(node.id)) return node
        return {
          ...node,
          status: 'blocked',
          rawStatus: 'blocked',
          scenarioState: 'blocked',
          scenarioFault: node.id === 'n5',
          scenarioReason: node.id === 'n5' ? '居住证年限不足' : '上游资格材料被阻断',
        }
      }),
      uiEdges: base.edges,
      infeasible_subset: [
        {
          node_id: 'n5',
          title: '居住证/工作证明/社保记录',
          kind: 'blocked',
          reason: '居住证年限不足',
        },
      ],
      affected_paths: [
        {
          from: 'n5',
          to: 'n4',
          path: ['n5', 'n4'],
          titles: ['居住证/工作证明/社保记录', '网上确认'],
          rule: 'dependency_closure',
        },
        {
          from: 'n5',
          to: 'n8',
          path: ['n5', 'n4', 'n6', 'n7', 'n8'],
          titles: [
            '居住证/工作证明/社保记录',
            '网上确认',
            '下载准考证',
            '复试政审表盖章',
            '档案转递',
          ],
          rule: 'dependency_closure',
        },
      ],
      explanation: '居住证年限不足导致网上确认、准考证与后续节点不可行。',
      scenario: {
        id: 'residence_permit',
        label: '居住证年限不足',
        fault_id: 'n5',
      },
    })
    api.loadDagPetri.mockResolvedValue({
      places: [
        { id: 'p_start', label: '开始', tokens: 1 },
        ...base.nodes.map((node) => ({
          id: `p_${node.id}_done`,
          label: `${node.title} 已完成`,
          tokens: doneNodeIds.includes(node.id) ? 1 : 0,
        })),
      ],
      transitions: base.nodes.map((node) => ({
        id: `t_${node.id}`,
        label: node.title,
        inputs: [],
        outputs: [`p_${node.id}_done`],
        required: node.required,
        status: affectedIds.includes(node.id)
          ? 'blocked'
          : doneNodeIds.includes(node.id)
            ? 'done'
            : 'ready',
      })),
      arcs: [
        { from: 'p_start', to: 't_n1' },
        { from: 't_n1', to: 'p_n1_done' },
      ],
      marking: {
        p_start: 1,
        p_n1_done: 1,
        p_n2_done: 1,
        p_n3_done: 1,
      },
    })

    host.querySelector('.wb-composer [data-load-case]')?.click()
    await tick()

    expect(host.querySelector('.wb-case-title h2')?.textContent).toBe(
      '2028年硕士研究生招生考试报名资格与报考点材料核对',
    )
    expect(host.querySelector('[data-center-tab="materials"] .wb-tab-count')?.textContent.trim()).toBe(
      '6',
    )
    expect(host.querySelector('.wb-summary-metrics b')?.textContent.trim()).toBe('2 / 6')
    expect(host.querySelector('#wbInput')?.value).toBe('')
    expect(host.querySelector('.wb-link-preview')).toBeNull()
    expect(host.querySelector('.wb-demo-label')?.textContent).toContain('考研主案例')
    expect(host.querySelector('.wb-demo-label')?.textContent).not.toContain('实时接口')
    expect(host.querySelector('[data-right-tab="trace"]')?.classList.contains('is-active')).toBe(true)

    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    expect(host.querySelectorAll('.wb-dag-node').length).toBe(8)
    expect(host.querySelector('.wb-dag-node.is-selected')?.dataset.node).toBe('n3')
    expect(host.querySelector('[data-dag-scenario="residence_permit"]')?.classList.contains('is-unsupported')).toBe(
      false,
    )

    host.querySelector('[data-dag-scenario="residence_permit"]')?.click()
    await tick(30)
    expect(host.querySelectorAll('.wb-dag-node.is-cascade.wb-status-missing').length).toBe(5)
    expect(host.querySelector('.wb-dag-diagnostic.is-alert')?.textContent).toContain('最小不可行子集')
    expect(host.querySelector('.wb-inline-notice')?.textContent || '').not.toContain(
      '后端场景接口暂不可用',
    )

    host.querySelector('[data-dag-view="petri"]')?.click()
    await tick(30)
    expect(host.querySelectorAll('.wb-petri-transition').length).toBe(8)
    expect(host.querySelectorAll('.wb-petri-place.has-token').length).toBe(4)
    expect(host.querySelector('.wb-inline-notice')?.textContent || '').not.toContain(
      'Petri 接口暂不可用',
    )
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('switches to the Petri status-machine view', async () => {
    const { host, api } = await mountWorkbench()
    api.loadDagPetri.mockResolvedValue({
      places: [
        { id: 'p_start', label: '开始', tokens: 1 },
        { id: 'p_n1_done', label: '确定报考点 已完成', tokens: 1 },
      ],
      transitions: [
        {
          id: 't_n1',
          label: '确定报考点',
          inputs: ['p_start'],
          outputs: ['p_n1_done'],
          required: true,
          status: 'done',
        },
      ],
      arcs: [
        { from: 'p_start', to: 't_n1' },
        { from: 't_n1', to: 'p_n1_done' },
      ],
      marking: { p_start: 1, p_n1_done: 1 },
    })

    host.querySelector('[data-center-tab="dag"]')?.click()
    await tick()
    host.querySelector('[data-dag-view="petri"]')?.click()
    await tick(30)

    expect(api.loadDagPetri).toHaveBeenCalledWith(kaoyanMatterMock, expect.any(Array), '')
    expect(host.querySelector('.wb-petri')).toBeTruthy()
    expect(host.querySelector('.wb-petri-transition')?.textContent).toContain('确定报考点')
  })

  it('downloads fixed demo attachments through the real attachment API', async () => {
    const { host, api } = await mountWorkbench()
    api.loadAttachmentBlob.mockResolvedValue(new Blob(['demo'], { type: 'application/octet-stream' }))
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:demo') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    host.querySelector('[data-center-tab="materials"]')?.click()
    await tick()
    host.querySelector('[data-download]')?.click()
    await tick(20)
    expect(api.loadAttachmentBlob).toHaveBeenCalledWith('att_demo_kaoyan_point')
    expect(click).toHaveBeenCalled()
    click.mockRestore()
  })

  it('marks a pending material prepared and updates the completion count', async () => {
    const { host } = await mountWorkbench()
    const summaryReady = () => Number(host.querySelector('.wb-summary-metrics b')?.textContent.split('/')[0].trim())
    const initialReady = summaryReady()
    const initialNextAction = host.querySelector('.wb-next-card strong')?.textContent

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
    expect(host.querySelector('.wb-next-card strong')?.textContent).not.toBe(initialNextAction)
  })

  it('detects an immediately submitted URL without waiting for preview debounce', async () => {
    const { host, api } = await mountWorkbench()
    const input = host.querySelector('#wbInput')
    input.value = 'https://example.com/notice'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('[data-analyze]')?.click()
    await tick(30)

    expect(api.loadUrlMatter).toHaveBeenCalledWith('https://example.com/notice', expect.any(Object))
    expect(api.loadTextMatter).not.toHaveBeenCalled()
  })

  it('applies Copilot actions to the correct panel and field', async () => {
    const { host, api } = await mountWorkbench()
    api.loadAssistant.mockResolvedValue({
      answer: '报名表在附件中。',
      actions: [
        { type: 'open_panel', panel: 'attachments' },
        { type: 'open_attachment', panel: 'attachments', id: 'att_demo_kaoyan_point' },
      ],
      citations: [],
      found: true,
      suggested_questions: [],
    })
    host.querySelector('[data-copilot="attachment"]')?.click()
    await tick(20)
    expect(api.loadAssistant).toHaveBeenCalledWith('报名表怎么下载？', expect.objectContaining({ page: 'matter' }))
    expect(host.querySelector('[data-center-tab="attachments"]')?.classList.contains('is-active')).toBe(true)
    expect(host.querySelector('#att-att_demo_kaoyan_point')?.classList.contains('is-highlighted')).toBe(true)
  })

  it('opens the advanced tools drawer, switches tabs, and closes with button or Escape', async () => {
    const { host } = await mountWorkbench()
    host.querySelector('[data-open-tools]')?.click()
    await tick(20)

    expect(host.querySelector('.wb-tools-drawer')?.getAttribute('aria-modal')).toBe('true')
    expect(host.querySelector('[data-tools-tab="ask"]')?.getAttribute('aria-selected')).toBe('true')
    expect(provincialApi.listFiles).toHaveBeenCalled()

    host.querySelector('[data-tools-tab="export"]')?.click()
    await tick()
    expect(host.querySelector('.wb-export-actions')).toBeTruthy()
    expect(host.querySelector('[data-tools-tab="export"]')?.classList.contains('is-active')).toBe(true)

    host.querySelector('[data-close-tools]')?.click()
    await tick()
    expect(host.querySelector('.wb-tools-drawer')).toBeNull()

    host.querySelector('[data-open-tools]')?.click()
    await tick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await tick()
    expect(host.querySelector('.wb-tools-drawer')).toBeNull()
  })

  it('uploads, asks with evidence, renders citations, and shows grounded refusal', async () => {
    const { host } = await mountWorkbench()
    const uploaded = { file_id: 'file-1', filename: '研考报名材料.txt', chunk_count: 2 }
    provincialApi.listFiles.mockResolvedValue([uploaded])
    provincialApi.uploadFile.mockResolvedValue(uploaded)
    provincialApi.askQuestion
      .mockResolvedValueOnce({
        answer: '报名截止时间是2027年12月8日17:00。',
        mode: 'llm',
        found_evidence: true,
        sources: [{ file_id: 'file-1', filename: '研考报名材料.txt', chunk_id: 'chunk-1' }],
        evidence_chunks: [
          {
            file_id: 'file-1',
            filename: '研考报名材料.txt',
            chunk_id: 'chunk-1',
            text: '报名截止时间为2027年12月8日17:00。',
          },
        ],
      })
      .mockResolvedValueOnce({
        answer: '当前材料没有找到依据，无法回答。',
        mode: 'retrieval',
        found_evidence: false,
        sources: [],
        evidence_chunks: [],
      })
    host.querySelector('[data-open-tools]')?.click()
    await tick(20)
    host.querySelector('[data-ask-sample]')?.click()
    await tick(30)

    expect(provincialApi.uploadFile).toHaveBeenCalledWith(expect.any(File))
    expect(provincialApi.uploadFile.mock.calls[0][0].name).toContain('示例')
    expect(host.querySelector('.wb-uploaded-file')?.textContent).toContain('研考报名材料.txt')

    let question = host.querySelector('[data-ask-question]')
    question.value = '报名截止时间是什么时候？'
    question.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('[data-ask-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick(30)
    expect(provincialApi.askQuestion).toHaveBeenCalledWith({
      question: '报名截止时间是什么时候？',
      file_ids: ['file-1'],
      top_k: 5,
    })
    expect(host.querySelector('.wb-answer-text')?.textContent).toContain('2027年12月8日17:00')
    expect(host.querySelector('.wb-answer-sources')?.textContent).toContain('chunk-1')
    expect(host.querySelector('.wb-answer-sources')?.textContent).toContain('报名截止时间')

    question = host.querySelector('[data-ask-question]')
    question.value = '食堂几点开门？'
    question.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('[data-ask-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick(30)
    expect(host.querySelector('.wb-answer-card')?.classList.contains('is-rejected')).toBe(true)
    expect(host.querySelector('.wb-answer-head')?.textContent).toContain('未找到依据 / 拒答')
  })

  it('compares notifications and renders changes and affected todos', async () => {
    const { host } = await mountWorkbench()
    provincialApi.compareNotifications.mockResolvedValue({
      diff: {
        has_difference: true,
        changes: [
          { type: 'changed', text: '截止时间由2027年12月8日调整为2027年12月10日' },
          { type: 'added', text: '新增材料：健康承诺书' },
        ],
        affected_todos: ['网上确认', '准备健康承诺书'],
        confirmation_needed: '请确认是否按补充通知执行',
      },
    })
    host.querySelector('[data-open-tools]')?.click()
    await tick(20)
    host.querySelector('[data-tools-tab="compare"]')?.click()
    await tick()
    host.querySelector('[data-compare-sample]')?.click()
    await tick()
    host.querySelector('[data-compare-submit]')?.click()
    await tick(30)

    expect(provincialApi.compareNotifications).toHaveBeenCalledWith({
      left: { filename: '原通知', text: expect.stringContaining('2027年12月8日') },
      right: { filename: '补充通知', text: expect.stringContaining('2027年12月10日') },
    })
    expect(host.querySelector('.wb-change-item.is-added')?.textContent).toContain('新增材料')
    expect(host.querySelector('.wb-change-item.is-changed')?.textContent).toContain('截止时间')
    expect(host.querySelector('.wb-affected-list')?.textContent).toContain('网上确认')
    expect(host.querySelector('.wb-confirm-note')?.textContent).toContain('请确认')
  })

  it('saves the current prepare-list before CSV and Markdown exports and handles failure', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:export') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { host } = await mountWorkbench()
    host.querySelector('[data-open-tools]')?.click()
    await tick(20)
    host.querySelector('[data-tools-tab="export"]')?.click()
    await tick()

    host.querySelector('[data-export-format="csv"]')?.click()
    await tick(30)
    host.querySelector('[data-export-format="md"]')?.click()
    await tick(30)

    expect(provincialApi.savePrepareList).toHaveBeenCalledTimes(2)
    const payload = provincialApi.savePrepareList.mock.calls[0][0]
    expect(payload).toMatchObject({
      matter_id: 'matter_kaoyan_mock',
      title: '2028年硕士研究生招生考试报名资格与报考点材料核对',
      confirmed: true,
    })
    expect(payload.todo_list).toHaveLength(8)
    expect(payload.checked_material_ids.length).toBeGreaterThan(0)
    expect(provincialApi.exportTasks.mock.invocationCallOrder[0]).toBeGreaterThan(
      provincialApi.savePrepareList.mock.invocationCallOrder[0],
    )
    expect(provincialApi.exportPrepareListMarkdown).toHaveBeenCalledWith('matter_kaoyan_mock')
    expect(click).toHaveBeenCalledTimes(2)
    expect(host.querySelector('.wb-export-saved')?.textContent).toContain('版本 1')

    const exportError = new Error('没有可导出的准备清单，请先保存一份清单')
    exportError.backendMessage = '没有可导出的准备清单，请先保存一份清单'
    provincialApi.exportTasks.mockRejectedValueOnce(exportError)
    host.querySelector('[data-export-format="csv"]')?.click()
    await tick(30)
    expect(host.querySelector('.wb-tool-alert')?.textContent).toContain('没有可导出的准备清单')
    expect(click).toHaveBeenCalledTimes(2)
    click.mockRestore()
  })

  it('checks a date and renders weekday, remaining days, and recommendation', async () => {
    const { host } = await mountWorkbench()
    provincialApi.checkDate.mockResolvedValue({
      message: '日期核对完成',
      weekday: '周三',
      days_left: 5,
      deadline_label: '2027-12-08',
      is_weekend: false,
      is_holiday: false,
      suggestion: '建议提前三天完成网上确认',
      recommended_date: '2027-12-05',
      needs_manual_confirmation: false,
      note: '节假日以官方通知为准',
    })
    host.querySelector('[data-open-tools]')?.click()
    await tick(20)
    host.querySelector('[data-tools-tab="date"]')?.click()
    await tick()

    expect(host.querySelector('[data-date-input]')?.value).toBe('2027-12-08')
    host.querySelector('[data-date-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick(30)
    expect(provincialApi.checkDate).toHaveBeenCalledWith({ date: '2027-12-08' })
    const result = host.querySelector('.wb-date-result')
    expect(result?.textContent).toContain('周三')
    expect(result?.textContent).toContain('5 天')
    expect(result?.textContent).toContain('2027-12-05')
    expect(result?.textContent).toContain('建议提前三天')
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
