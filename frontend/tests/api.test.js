// @ts-nocheck -- fetch mocks intentionally implement only the Response fields used by the API layer.
import './setup.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

async function loadApi() {
  vi.resetModules()
  return import('../src/api2.ts')
}

describe('api cancellation and response mapping', () => {
  beforeEach(() => {
    localStorage.setItem('zhiban-session-id', 'test-session')
  })

  it('cancels an in-flight analysis request', async () => {
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        }),
    )
    const controller = new AbortController()
    const request = analyzeNotification('通知', { signal: controller.signal })
    controller.abort()
    await expect(request).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('emits the 90 second warning without aborting the request', async () => {
    vi.useFakeTimers()
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        }),
    )
    const onTimeoutWarning = vi.fn()
    const controller = new AbortController()
    const request = analyzeNotification('通知', { signal: controller.signal, onTimeoutWarning })
    await vi.advanceTimersByTimeAsync(90_000)
    expect(onTimeoutWarning).toHaveBeenCalledTimes(1)
    expect(controller.signal.aborted).toBe(false)
    controller.abort()
    await expect(request).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('maps a 429 envelope to a friendly rate-limit error', async () => {
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 429,
      json: async () => ({ success: false, error: 'Too many requests' }),
    }))
    await expect(analyzeNotification('通知')).rejects.toMatchObject({ code: 'rate_limited', status: 429 })
  })

  it('maps a structured error object without exposing its message', async () => {
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({
        success: false,
        error: { code: 'llm_unauthorized', message: 'internal api key invalid at 127.0.0.1' },
        request_id: 'req-structured-401',
      }),
    }))
    await expect(analyzeNotification('通知')).rejects.toMatchObject({
      code: 'auth',
      status: 401,
      requestId: 'req-structured-401',
      backendMessage: 'internal api key invalid at 127.0.0.1',
      cause: { backendMessage: 'internal api key invalid at 127.0.0.1' },
    })
  })

  it.each([
    ['AI_AUTH', 'auth'],
    ['AI_QUOTA', 'server_error'],
    ['AI_TIMEOUT', 'timeout'],
    ['AI_EMPTY', 'empty_result'],
    ['AI_SCHEMA', 'invalid_response'],
  ])('maps %s from an HTTP 200 error envelope', async (serverCode, expectedCode) => {
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: false,
        data: null,
        error: { code: serverCode, message: 'structured AI failure', request_id: 'req-ai-structured' },
      }),
    }))
    await expect(analyzeNotification('通知')).rejects.toMatchObject({
      code: expectedCode,
      status: 200,
      requestId: 'req-ai-structured',
    })
  })

  it('keeps the existing X-Session-Id header', async () => {
    const { analyzeNotification } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { title: '任务' } }),
    }))
    await analyzeNotification('通知')
    expect(globalThis.fetch.mock.calls[0][1].headers['X-Session-Id']).toBe('test-session')
  })

  it('uses the C-side URL preview contract', async () => {
    const { previewUrl } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { url: 'https://example.com', title: 'Example', attachments: [] },
      }),
    }))
    await previewUrl('https://example.com')
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/url/preview')
    expect(JSON.parse(init.body)).toEqual({ url: 'https://example.com' })
    expect(init.headers['X-Session-Id']).toBe('test-session')
  })

  it('does not fall back to GET when the formal POST URL preview is unavailable', async () => {
    const { previewUrl } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 405,
      json: async () => ({
        success: false,
        error: { code: 'METHOD_NOT_ALLOWED', message: 'POST not allowed' },
      }),
    }))

    await expect(previewUrl('https://example.com')).rejects.toMatchObject({ status: 405 })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/url/preview')
    expect(globalThis.fetch.mock.calls[0][1].method).toBe('POST')
  })

  it('uses the C-side analyze URL contract', async () => {
    const { analyzeUrl } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { matter: {}, attachments: [] } }),
    }))
    await analyzeUrl('https://example.com', { parseAttachments: false, maxAttachments: 3 })
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/analyze-url')
    expect(JSON.parse(init.body)).toEqual({
      url: 'https://example.com',
      parse_attachments: false,
      max_attachments: 3,
    })
  })

  it('uses the C-side DAG contract', async () => {
    const { checkDag } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { is_valid: true, nodes: [], edges: [] } }),
    }))
    await checkDag({ id: 'matter-1', dag: { nodes: [], edges: [] } }, ['n1'])
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/dag/check')
    expect(JSON.parse(init.body)).toEqual({
      matter: { id: 'matter-1', dag: { nodes: [], edges: [] } },
      done_node_ids: ['n1'],
    })
  })

  it('uses the C-side DAG scenario contract', async () => {
    const { checkDagScenario } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          is_valid: false,
          nodes: [],
          edges: [],
          violations: [],
          infeasible_subset: [],
          affected_paths: [],
        },
      }),
    }))
    await checkDagScenario({ id: 'matter-1' }, ['n1'], 'work_proof')
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/dag/check')
    expect(JSON.parse(init.body)).toEqual({
      matter: { id: 'matter-1' },
      done_node_ids: ['n1'],
      scenario: 'work_proof',
    })
  })

  it('loads DAG scenarios with GET and maps Petri tokens with scenario context', async () => {
    const { listDagScenarios, loadDagPetriNet } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data:
          globalThis.fetch.mock.calls.length === 1
            ? [{ id: 'work_proof', label: '工作证明缺失', description: '阻断' }]
            : { places: [], transitions: [], arcs: [], marking: {} },
      }),
    }))
    await listDagScenarios()
    await loadDagPetriNet({ id: 'matter-1' }, ['n1'], 'work_proof')

    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/dag/scenarios')
    expect(globalThis.fetch.mock.calls[0][1].method).toBe('GET')
    const [url, init] = globalThis.fetch.mock.calls[1]
    expect(url).toBe('/api/dag/petri')
    expect(JSON.parse(init.body)).toEqual({
      matter: { id: 'matter-1' },
      done_node_ids: ['n1'],
      scenario: 'work_proof',
    })
  })

  it('uses the C-side assistant contract', async () => {
    const { askAssistant } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { answer: '材料在材料 Tab', actions: [], found: true, suggested_questions: [] },
      }),
    }))
    await askAssistant('材料表在哪里？', { selected_material_id: 'mat_1' })
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/assistant')
    expect(JSON.parse(init.body)).toEqual({
      question: '材料表在哪里？',
      context: { selected_material_id: 'mat_1' },
    })
  })

  it('reads uploaded files from data.items', async () => {
    const { listFiles } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          items: [
            { file_id: 'file-1', filename: '材料.txt', chunk_count: 3 },
            { file_id: 'file-2', filename: '通知.pdf', chunk_count: 5 },
          ],
        },
      }),
    }))
    const files = await listFiles()
    expect(files).toEqual([
      { file_id: 'file-1', filename: '材料.txt', chunk_count: 3 },
      { file_id: 'file-2', filename: '通知.pdf', chunk_count: 5 },
    ])
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/files', {
      headers: { 'X-Session-Id': 'test-session' },
    })
  })

  it('downloads CSV and Markdown exports with the session header', async () => {
    const { exportTasks, exportPrepareListMarkdown } = await loadApi()
    const csvBlob = new Blob(['﻿序号,事项'], { type: 'text/csv' })
    globalThis.fetch = vi.fn(async (url) => ({
      ok: true,
      status: 200,
      headers: new Headers({
        'content-type': url === '/api/export' ? 'text/csv; charset=utf-8' : 'text/markdown',
        'content-disposition':
          url === '/api/export' ? 'attachment; filename="tasks.csv"' : 'attachment; filename="tasks.md"',
      }),
      blob: async () => csvBlob,
    }))

    const csv = await exportTasks()
    const markdown = await exportPrepareListMarkdown('matter / 1')

    expect(csv).toMatchObject({ blob: csvBlob, filename: 'tasks.csv', contentType: 'text/csv' })
    expect(markdown).toMatchObject({ filename: 'tasks.md', contentType: 'text/markdown' })
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/export')
    expect(globalThis.fetch.mock.calls[1][0]).toBe('/api/prepare-list/matter%20%2F%201/export?format=md')
    expect(globalThis.fetch.mock.calls[1][1].headers['X-Session-Id']).toBe('test-session')
  })

  it('does not treat an HTTP 200 EXPORT_EMPTY envelope as a downloaded CSV', async () => {
    const { exportTasks } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
      json: async () => ({
        success: false,
        error: {
          code: 'EXPORT_EMPTY',
          message: '没有可导出的准备清单，请先保存一份清单',
        },
      }),
    }))
    await expect(exportTasks()).rejects.toMatchObject({
      backendMessage: '没有可导出的准备清单，请先保存一份清单',
      cause: { errorCode: 'EXPORT_EMPTY' },
    })
  })

  it('uploads ASR audio using the audio field', async () => {
    const { transcribeAudio } = await loadApi()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { transcript: '测试语音' } }),
    }))
    const file = new File(['voice'], 'voice.webm', { type: 'audio/webm' })
    await transcribeAudio(file)
    const [url, init] = globalThis.fetch.mock.calls[0]
    expect(url).toBe('/api/asr')
    expect(init.body.get('audio')).toBe(file)
    expect(init.headers['X-Session-Id']).toBe('test-session')
  })
})
