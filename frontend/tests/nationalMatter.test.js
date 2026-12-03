import './setup.js'
import { describe, expect, it } from 'vitest'
import kaoyanMatterMock from '../src/fixtures/kaoyanMatterMock.json'
import { adaptNationalMatter } from '../src/adapters/nationalMatter.js'

describe('national matter adapter', () => {
  const adapted = adaptNationalMatter(kaoyanMatterMock)

  it('maps backend materials into workbench fields', () => {
    expect(adapted.materials).toHaveLength(6)
    expect(adapted.materials[0]).toMatchObject({
      id: 'mat_registration',
      name: '考研报名表',
      type: '必填',
      status: 'pending',
      template: '2027考研报名表模板.pdf',
    })
    expect(adapted.materials[1].status).toBe('need_confirm')
    expect(adapted.materials[2].status).toBe('prepared')
  })

  it('maps attachments and preserves contract fields', () => {
    expect(adapted.attachments).toHaveLength(3)
    expect(adapted.attachments[0]).toMatchObject({
      id: 'att_application',
      name: '2027考研报名表模板.pdf',
      download_url: '',
      fetch_status: 'only_link',
      parse_status: 'not_started',
      is_template: true,
      isDemo: true,
      status: '示例附件',
    })
    expect(adapted.attachments[2].status).toBe('仅原链接')
    expect(adapted.attachments[2].download_url).toBe('')
  })

  it('builds DAG nodes and dependency edges from the backend mock', () => {
    expect(adapted.dag.nodes).toHaveLength(8)
    expect(adapted.dag.edges.length).toBeGreaterThan(0)
    expect(adapted.dag.nodes[0]).toMatchObject({
      id: 'n1',
      title: '确定报考点',
      status: 'ready',
    })
    expect(adapted.dag.edges).toContainEqual(['n2', 'n4'])
  })

  it('derives the next action from backend todo items', () => {
    expect(adapted.nextAction).toMatchObject({
      nodeId: 'n2',
      materialId: 'mat_registration',
      title: '下载并填写考研报名表',
    })
  })

  it('builds a sorted schedule and ignores empty due dates', () => {
    expect(adapted.schedule[0]).toMatchObject({
      id: 'n1',
      title: '确定报考点',
      due_at: '2026-10-25T22:00:00+08:00',
    })
    expect(adapted.schedule.every((item) => !Number.isNaN(new Date(item.due_at).getTime()))).toBe(true)
    expect(adapted.schedule.some((item) => item.title.includes('居住证'))).toBe(false)
  })

  it('maps workflow trace into Agent steps', () => {
    expect(adapted.trace).toHaveLength(5)
    expect(adapted.trace[0]).toEqual(
      expect.objectContaining({
        title: '读取网页',
        status: expect.stringMatching(/done|pending|failed/),
        detail: expect.any(String),
      }),
    )
    expect(adapted.trace.every((step) => !/^[a-z_]+$/.test(step.title))).toBe(true)
  })

  it('merges top-level attachment metadata into a nested analyze-url payload', () => {
    const nested = {
      matter: {
        title: '嵌套案例',
        materials: [
          { material_id: 'mat_1', material_name: '报名表', status: 'pending', template_attachment_id: 'att_1' },
        ],
        step_list: [],
        dag: { nodes: [], edges: [] },
        attachments: [{ attachment_id: 'att_1', attachment_name: '报名表.docx', attachment_type: 'template' }],
      },
      attachments: [
        {
          attachment_id: 'att_1',
          download_url: '/api/attachments/att_1/download',
          fetch_status: 'downloaded',
          parse_status: 'parsed',
          mime: 'application/pdf',
          size: 2048,
        },
      ],
    }
    const merged = adaptNationalMatter(nested)
    expect(merged.attachments).toHaveLength(1)
    expect(merged.attachments[0]).toMatchObject({
      download_url: '/api/attachments/att_1/download',
      fetch_status: 'downloaded',
      status: '已解析',
    })
    expect(merged.materials[0].template).toBe('报名表.docx')
  })

  it('marks failed / too_large / errored attachments as link-only', () => {
    const payload = {
      attachments: [
        { attachment_id: 'att_failed', attachment_name: '失败.docx', download_url: '/x', fetch_status: 'failed', error: '附件下载失败' },
        { attachment_id: 'att_large', attachment_name: '过大.pdf', download_url: '/y', fetch_status: 'too_large' },
        { attachment_id: 'att_err', attachment_name: '异常.xlsx', download_url: '/z', fetch_status: 'downloaded', error: '解析异常' },
      ],
    }
    const linkOnly = adaptNationalMatter(payload)
    expect(linkOnly.attachments.every((item) => item.status === '仅原链接')).toBe(true)
  })
})
