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
  downloadAttachment: vi.fn(),
  getAttachment: vi.fn(),
  parseAttachment: vi.fn(),
  previewUrl: vi.fn(),
  transcribeAudio: vi.fn(),
}))

vi.mock('../src/api2.js', () => api2)

const { loadDag, loadUrlMatter } = await import('../src/adapters/nationalApi.js')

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
