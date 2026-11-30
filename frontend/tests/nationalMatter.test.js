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
      download_url: '/api/attachments/att_application/download',
      fetch_status: 'downloaded',
      parse_status: 'parsed',
      is_template: true,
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

  it('maps workflow trace into Agent steps', () => {
    expect(adapted.trace).toHaveLength(5)
    expect(adapted.trace[0]).toEqual(
      expect.objectContaining({
        title: expect.any(String),
        status: expect.stringMatching(/done|pending|failed/),
        detail: expect.any(String),
      }),
    )
  })
})
