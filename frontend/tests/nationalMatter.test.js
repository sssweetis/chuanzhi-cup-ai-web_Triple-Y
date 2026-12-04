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
      template: '报考点对照表.docx',
    })
    expect(adapted.materials[1].status).toBe('need_confirm')
    expect(adapted.materials[2].status).toBe('prepared')
  })

  it('maps attachments and preserves contract fields', () => {
    expect(adapted.attachments).toHaveLength(3)
    expect(adapted.attachments[0]).toMatchObject({
      id: 'att_demo_kaoyan_point',
      name: '报考点对照表.docx',
      download_url: '/api/attachments/att_demo_kaoyan_point/download',
      fetch_status: 'downloaded',
      parse_status: 'not_started',
      is_template: true,
      isDemo: true,
      status: '可下载',
    })
    expect(adapted.attachments[2].id).toBe('att_demo_kaoyan_politics')
    expect(adapted.attachments[2].status).toBe('可下载')
    expect(adapted.attachments[2].download_url).toBe('/api/attachments/att_demo_kaoyan_politics/download')
  })

  it('builds DAG nodes and dependency edges from the backend mock', () => {
    expect(adapted.dag.nodes).toHaveLength(8)
    expect(adapted.dag.edges.length).toBeGreaterThan(0)
    expect(adapted.dag.nodes[0]).toMatchObject({
      id: 'n1',
      title: '确定报考点',
      status: 'ready',
      required: true,
    })
    expect(adapted.dag.nodes.filter((node) => node.required)).toHaveLength(8)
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

  it('maps real trace names to readable Chinese labels', () => {
    const result = adaptNationalMatter({
      workflow_trace: [
        { name: 'validate_input', status: 'ok' },
        { name: 'ai_extract', status: 'ok' },
        { name: 'schema_validate', status: 'ok' },
        { name: 'normalize', status: 'ok' },
        { name: 'finalize', status: 'ok' },
      ],
      materials: [],
      step_list: [],
      dag: { nodes: [], edges: [] },
    })
    expect(result.trace.map((item) => item.title)).toEqual([
      '校验输入',
      '抽取材料与步骤',
      '结构校验',
      '整理清单',
      '生成清单',
    ])
  })

  it('uses dag.nodes as the primary source without duplicating step_list nodes', () => {
    const stepList = Array.from({ length: 5 }, (_, index) => ({
      step_id: `step_${index + 1}`,
      title: `步骤 ${index + 1}`,
      status: 'pending',
      dependencies: index ? [`step_${index}`] : [],
    }))
    const dagNodes = Array.from({ length: 5 }, (_, index) => ({
      node_id: `node_${index + 1}`,
      title: `节点 ${index + 1}`,
      required: true,
      dependencies: index ? [`node_${index}`] : [],
    }))
    const result = adaptNationalMatter({
      step_list: stepList,
      dag: {
        nodes: dagNodes,
        edges: [],
        required_node_ids: dagNodes.map((node) => node.node_id),
      },
    })
    expect(result.dag.nodes).toHaveLength(5)
    expect(result.dag.nodes.map((node) => node.id)).toEqual([
      'node_1',
      'node_2',
      'node_3',
      'node_4',
      'node_5',
    ])
    expect(result.dag.nodes.every((node) => node.required)).toBe(true)
    expect(result.dag.nodes[1].dependencies).toEqual(['node_1'])
  })

  it('does not fill an empty real Matter with fallback summary or next action', () => {
    const result = adaptNationalMatter(
      {
        title: '空结果通知',
        materials: [],
        step_list: [],
        dag: { nodes: [], edges: [] },
        todo_list: [],
        sources: [],
      },
      {
        title: '旧 mock',
        summary: '旧 mock 摘要',
        nextAction: { title: '旧 mock 下一步', reason: '旧 mock 原因' },
      },
    )
    expect(result.summary).toBe('')
    expect(result.nextAction.title).toBe('')
    expect(result.nextAction.reason).toBe('')
    expect(result.materials).toHaveLength(0)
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
