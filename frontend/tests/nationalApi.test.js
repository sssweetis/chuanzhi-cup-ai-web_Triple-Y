import './setup.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api2 = vi.hoisted(() => ({
  analyzeImage: vi.fn(),
  analyzeNotification: vi.fn(),
  analyzeUrl: vi.fn(),
  analyzePdf: vi.fn(),
  askAssistant: vi.fn(),
  attachmentDownloadUrl: vi.fn(),
  checkDag: vi.fn(),
  checkDagScenario: vi.fn(),
  downloadAttachment: vi.fn(),
  getAttachment: vi.fn(),
  loadDagPetriNet: vi.fn(),
  parseAttachment: vi.fn(),
  previewUrl: vi.fn(),
  transcribeAudio: vi.fn(),
}))

vi.mock('../src/api2.js', () => api2)

const { loadDag, loadDagPetri, loadDagScenario, loadUrlMatter } = await import(
  '../src/adapters/nationalApi.js'
)

describe('national API adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('maps backend ready status to the workbench active status', async () => {
    api2.checkDag.mockResolvedValue({
      nodes: [
        {
          node_id: 'n1',
          title: '确认报考点',
          status: 'ready',
          source_ref: { quote: '先确认报考点' },
        },
        {
          id: 'n2',
          title: '提交材料',
          status: 'blocked',
          blockedReason: '等待报考点确认',
        },
      ],
      edges: [{ source: 'n1', target: 'n2' }],
      violations: [{ node_id: 'n2', message: '前置节点未完成' }],
      next_action: { node_id: 'n1' },
    })

    const data = await loadDag({ dag: { nodes: [], edges: [] } }, [])

    expect(data.uiNodes).toEqual([
      expect.objectContaining({
        id: 'n1',
        status: 'active',
        source: '先确认报考点',
      }),
      expect.objectContaining({
        id: 'n2',
        status: 'blocked',
        blockedReason: '等待报考点确认',
      }),
    ])
    expect(data.uiEdges).toEqual([['n1', 'n2']])
  })

  it('passes scenario ids and preserves the diagnostic fields', async () => {
    api2.checkDagScenario.mockResolvedValue({
      nodes: [
        {
          node_id: 'n5',
          title: '居住证/工作证明/社保记录',
          status: 'blocked',
          scenario_state: 'blocked',
          scenario_reason: '居住证年限不足',
          scenario_fault: true,
        },
      ],
      edges: [],
      violations: [],
      infeasible_subset: [{ node_id: 'n5', title: '居住证/工作证明/社保记录' }],
      affected_paths: [{ from: 'n5', to: 'n4', path: ['n5', 'n4'], titles: [] }],
      explanation: '居住证年限不足导致网上确认不可行。',
      scenario: { id: 'residence_permit', fault_id: 'n5' },
    })

    const data = await loadDagScenario(
      { dag: { nodes: [], edges: [] } },
      ['n1'],
      'residence_permit',
    )

    expect(api2.checkDagScenario).toHaveBeenCalledWith(
      { dag: { nodes: [], edges: [] } },
      ['n1'],
      'residence_permit',
      undefined,
    )
    expect(data.infeasible_subset).toHaveLength(1)
    expect(data.uiNodes[0]).toEqual(
      expect.objectContaining({
        scenarioState: 'blocked',
        scenarioReason: '居住证年限不足',
        scenarioFault: true,
      }),
    )
  })

  it('passes the active scenario to the Petri mapping', async () => {
    api2.loadDagPetriNet.mockResolvedValue({ places: [], transitions: [], arcs: [], marking: {} })
    const result = await loadDagPetri({ id: 'matter' }, ['n1'], 'work_proof')
    expect(api2.loadDagPetriNet).toHaveBeenCalledWith(
      { id: 'matter' },
      ['n1'],
      'work_proof',
      undefined,
    )
    expect(result.marking).toEqual({})
  })

  it('adapts the nested Matter returned by analyze-url', async () => {
    api2.analyzeUrl.mockResolvedValue({
      matter: {
        id: 'real-matter',
        title: '真实网页通知',
        materials: [],
        attachments: [{ attachment_id: 'att_real', attachment_name: '真实附件.pdf' }],
        step_list: [],
        dag: { nodes: [], edges: [] },
        todo_list: [],
        sources: [],
      },
      source_meta: { url: 'https://example.com' },
      attachments: [
        {
          attachment_id: 'att_real',
          attachment_name: '真实附件.pdf',
          download_url: '/api/attachments/att_real/download',
          fetch_status: 'downloaded',
          parse_status: 'parsed',
        },
      ],
    })

    const result = await loadUrlMatter('https://example.com', { title: '兜底标题' })

    expect(result).toMatchObject({
      matter: { title: '真实网页通知' },
      caseData: {
        title: '真实网页通知',
        attachments: [
          expect.objectContaining({
            id: 'att_real',
            download_url: '/api/attachments/att_real/download',
            status: '已解析',
          }),
        ],
      },
    })
  })

  it('handles an analyze-url response that is already a flat Matter', async () => {
    api2.analyzeUrl.mockResolvedValue({
      id: 'flat-matter',
      title: '扁平网页通知',
      materials: [],
      attachments: [],
      step_list: [],
      dag: { nodes: [], edges: [] },
      todo_list: [],
      sources: [],
    })

    const result = await loadUrlMatter('https://example.com', { title: '兜底标题' })

    expect(result).toMatchObject({
      matter: { title: '扁平网页通知' },
      caseData: { title: '扁平网页通知' },
    })
  })
})
