import { AppError, type AppErrorCode } from './errors.ts'
import type {
  AnalyzeUrlData,
  ApiEnvelope,
  ApiErrorPayload,
  AnalysisResult,
  AssistantData,
  AttachmentMeta,
  DagCheckData,
  DagPetriData,
  DagScenario,
  ProvincialAskResult,
  ProvincialCompareResult,
  ProvincialDateResult,
  ProvincialUploadedFile,
  UrlPreviewData,
} from './types.ts'

const BASE_URL = ''
export const REQUEST_WARNING_MS = 90_000

let SESSION_ID = localStorage.getItem('zhiban-session-id')
if (!SESSION_ID) {
  SESSION_ID = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  localStorage.setItem('zhiban-session-id', SESSION_ID)
}

export interface RequestOptions {
  signal?: AbortSignal
  onTimeoutWarning?: () => void
  timeoutWarningMs?: number
}

const EXPLICIT_AI_ERROR_CODES: Record<string, AppErrorCode> = {
  AI_NO_KEY: 'auth',
  AI_AUTH: 'auth',
  AI_QUOTA: 'server_error',
  AI_RATE_LIMIT: 'rate_limited',
  AI_TIMEOUT: 'timeout',
  AI_NETWORK: 'network',
  AI_SCHEMA: 'invalid_response',
  AI_EMPTY: 'empty_result',
  AI_PARSE_FAILED: 'invalid_response',
  AI_UNKNOWN: 'server_error',
}

function payloadCode(status: number, payload: ApiErrorPayload): AppErrorCode {
  const detail = payload.error
  const detailCode = detail && typeof detail === 'object' ? detail.code || '' : ''
  const detailMessage = detail && typeof detail === 'object' ? detail.message || '' : detail || ''
  const value = `${payload.error_code || ''} ${detailCode} ${detailMessage}`.toLowerCase()
  if (detailCode && EXPLICIT_AI_ERROR_CODES[detailCode]) return EXPLICIT_AI_ERROR_CODES[detailCode]
  if (status === 429 || /rate.?limit|too many requests|请求过多/.test(value)) return 'rate_limited'
  if (status === 413 || /too large|payload too large|文件过大|超过.*大小/.test(value)) return 'file_too_large'
  if (status === 415 || /unsupported media|unsupported file|不支持.*格式/.test(value)) return 'unsupported_media'
  if (status === 401 || /unauthorized|api.?key|invalid token|llm.*401/.test(value)) return 'auth'
  if (/scanned|扫描版|扫描 pdf|no extractable text|未提取到文字/.test(value)) return 'scanned_pdf'
  if (/ocr|vision unavailable|图片识别|截图识别/.test(value)) return 'ocr_unavailable'
  if (/schema|validation|missing required|格式异常/.test(value)) return 'invalid_response'
  if (/empty result|no tasks|未找到.*任务|没有.*任务/.test(value)) return 'empty_result'
  if (/timeout|timed out|超时/.test(value)) return 'timeout'
  return status >= 500 ? 'server_error' : 'network'
}

function responseError(status: number, payload: ApiErrorPayload, path: string, cause?: unknown): AppError {
  const detail = payload.error
  const detailRequestId = detail && typeof detail === 'object' ? detail.request_id || '' : ''
  const backendMessage = typeof detail === 'string' ? detail : detail?.message || ''
  return new AppError({
    code: payloadCode(status, payload),
    status,
    requestId: detailRequestId || payload.request_id,
    backendMessage,
    cause: {
      path,
      status,
      backendMessage,
      errorCode: payload.error_code || (detail && typeof detail === 'object' ? detail.code : ''),
      original: cause || payload,
    },
  })
}

function transportError(error: unknown): AppError {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new AppError({ code: 'cancelled', cause: error })
  }
  if (error instanceof Error && /abort/i.test(error.name)) {
    return new AppError({ code: 'cancelled', cause: error })
  }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  return new AppError({ code: offline ? 'offline' : 'network', cause: error })
}

async function fetchWithWarning(url: string, init: RequestInit, options: RequestOptions): Promise<Response> {
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(options.signal?.reason)
  if (options.signal?.aborted) forwardAbort()
  else options.signal?.addEventListener('abort', forwardAbort, { once: true })
  const warningTimer = options.onTimeoutWarning
    ? window.setTimeout(options.onTimeoutWarning, options.timeoutWarningMs || REQUEST_WARNING_MS)
    : 0
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    throw transportError(error)
  } finally {
    clearTimeout(warningTimer)
    options.signal?.removeEventListener('abort', forwardAbort)
  }
}

async function readEnvelope<T>(response: Response, path: string): Promise<T> {
  let payload: ApiEnvelope<T> = { success: false }
  try {
    payload = (await response.json()) as ApiEnvelope<T>
  } catch (error) {
    throw new AppError({ code: 'invalid_response', status: response.status, cause: { path, error } })
  }
  if (!response.ok || !payload.success) {
    throw responseError(response.status, payload, path, payload)
  }
  return payload.data as T
}

async function requestJson<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  const response = await fetchWithWarning(
    BASE_URL + path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': SESSION_ID },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    options,
  )
  return readEnvelope<T>(response, path)
}

async function requestGet<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetchWithWarning(
    BASE_URL + path,
    {
      method: 'GET',
      headers: { 'X-Session-Id': SESSION_ID },
    },
    options,
  )
  return readEnvelope<T>(response, path)
}

async function requestForm<T>(path: string, field: string, file: File, options: RequestOptions = {}): Promise<T> {
  const form = new FormData()
  form.append(field, file)
  const response = await fetchWithWarning(
    BASE_URL + path,
    {
      method: 'POST',
      body: form,
      headers: { 'X-Session-Id': SESSION_ID },
    },
    options,
  )
  return readEnvelope<T>(response, path)
}

export async function health(): Promise<{ status: string; mode?: 'mock' | 'real' }> {
  try {
    const response = await fetch(`${BASE_URL}/health`)
    return await response.json()
  } catch {
    return { status: 'down' }
  }
}

export function analyzeNotification(text: string, options?: RequestOptions): Promise<AnalysisResult> {
  return requestJson('/api/analyze', { text }, options)
}

export function checkProfile<T = unknown>(payload: unknown, options?: RequestOptions): Promise<T> {
  return requestJson('/api/check', payload, options)
}

export function prepareList<T = { todo_list?: AnalysisResult['todo_list'] }>(
  payload: unknown,
  options?: RequestOptions,
): Promise<T> {
  return requestJson('/api/prepare-list', payload, options)
}

export function savePrepareList<T = unknown>(payload: unknown, options?: RequestOptions): Promise<T> {
  return requestJson('/api/prepare-list/save', payload, options)
}

export async function loadPrepareList<T = unknown>(matterId: string): Promise<T> {
  const path = `/api/prepare-list/${encodeURIComponent(matterId)}`
  try {
    const response = await fetch(BASE_URL + path, { headers: { 'X-Session-Id': SESSION_ID } })
    return await readEnvelope<T>(response, path)
  } catch (error) {
    throw error instanceof AppError ? error : transportError(error)
  }
}

export function analyzeImage(file: File, options?: RequestOptions): Promise<AnalysisResult> {
  return requestForm('/api/analyze-image', 'image', file, options)
}

export function analyzePdf(file: File, options?: RequestOptions): Promise<AnalysisResult> {
  return requestForm('/api/analyze-pdf', 'file', file, options)
}

export async function getEvidence<T = { found?: boolean; quote?: string; is_suggestion?: boolean }>(
  payload: unknown,
): Promise<T> {
  return requestJson('/api/evidence', payload)
}

export function uploadFile<T = unknown>(file: File): Promise<T> {
  return requestForm('/api/files', 'file', file)
}

export async function listFiles<T = ProvincialUploadedFile>(): Promise<T[]> {
  const path = '/api/files'
  try {
    const response = await fetch(BASE_URL + path, { headers: { 'X-Session-Id': SESSION_ID } })
    const payload = (await response.json()) as ApiEnvelope<T[] | { items?: T[] }>
    if (!response.ok || !payload.success) throw responseError(response.status, payload, path)
    if (Array.isArray(payload.data)) return payload.data
    return Array.isArray(payload.data?.items) ? payload.data.items : []
  } catch (error) {
    throw error instanceof AppError ? error : transportError(error)
  }
}

export async function deleteFile(fileId: string): Promise<void> {
  const path = `/api/files/${encodeURIComponent(fileId)}`
  const response = await fetchWithWarning(
    BASE_URL + path,
    {
      method: 'DELETE',
      headers: { 'X-Session-Id': SESSION_ID },
    },
    {},
  )
  await readEnvelope<unknown>(response, path)
}

export function searchFiles<T = unknown[]>(query: string): Promise<T[]> {
  return requestJson('/api/files/search', { query })
}

export function askQuestion<T = ProvincialAskResult>(payload: unknown): Promise<T> {
  return requestJson('/api/ask', payload)
}

export function compareNotifications<T = ProvincialCompareResult>(payload: unknown): Promise<T> {
  return requestJson('/api/compare', payload)
}

export function checkDate<T = ProvincialDateResult>(
  payload: unknown,
  options?: RequestOptions,
): Promise<T> {
  return requestJson('/api/tools/check-date', payload, options)
}

async function requestDownload(
  path: string,
  options: RequestOptions = {},
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  const response = await fetchWithWarning(
    BASE_URL + path,
    { headers: { 'X-Session-Id': SESSION_ID } },
    options,
  )
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (!response.ok || contentType.includes('application/json')) {
    let payload: ApiErrorPayload = { error: { message: '导出失败' } }
    try {
      payload = (await response.json()) as ApiErrorPayload
    } catch {
      // Keep the generic download error when the failure body is not JSON.
    }
    throw responseError(response.status, payload, path)
  }
  const disposition = response.headers.get('content-disposition') || ''
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)
  const filename = match ? decodeURIComponent(match[1].replace(/"/g, '')) : ''
  return {
    blob: await response.blob(),
    filename,
    contentType: contentType.split(';')[0].trim(),
  }
}

export function exportTasks(options?: RequestOptions): Promise<{
  blob: Blob
  filename: string
  contentType: string
}> {
  return requestDownload('/api/export', options)
}

export function exportPrepareListMarkdown(
  matterId: string,
  options?: RequestOptions,
): Promise<{ blob: Blob; filename: string; contentType: string }> {
  return requestDownload(
    `/api/prepare-list/${encodeURIComponent(matterId)}/export?format=md`,
    options,
  )
}

export function previewUrl(url: string, options?: RequestOptions): Promise<UrlPreviewData> {
  return requestJson<UrlPreviewData>('/api/url/preview', { url }, options)
}

export function analyzeUrl(
  url: string,
  settings: { parseAttachments?: boolean; maxAttachments?: number } = {},
  options?: RequestOptions,
): Promise<AnalyzeUrlData> {
  return requestJson(
    '/api/analyze-url',
    {
      url,
      parse_attachments: settings.parseAttachments ?? true,
      max_attachments: settings.maxAttachments ?? 5,
    },
    options,
  )
}

export async function getAttachment(attachmentId: string): Promise<AttachmentMeta> {
  const path = `/api/attachments/${encodeURIComponent(attachmentId)}`
  try {
    const response = await fetch(BASE_URL + path, {
      headers: { 'X-Session-Id': SESSION_ID },
    })
    return await readEnvelope<AttachmentMeta>(response, path)
  } catch (error) {
    throw error instanceof AppError ? error : transportError(error)
  }
}

export function attachmentDownloadUrl(attachmentId: string): string {
  return `${BASE_URL}/api/attachments/${encodeURIComponent(attachmentId)}/download`
}

export async function downloadAttachment(attachmentId: string): Promise<Blob> {
  const path = `/api/attachments/${encodeURIComponent(attachmentId)}/download`
  const response = await fetch(BASE_URL + path, {
    headers: { 'X-Session-Id': SESSION_ID },
  })
  const contentType = response.headers.get('content-type') || ''
  if (!response.ok || contentType.includes('application/json')) {
    let payload: ApiErrorPayload = { error: { message: '附件下载失败' } }
    try {
      payload = (await response.json()) as ApiErrorPayload
    } catch {
      // 非 JSON 错误响应保留通用文案。
    }
    throw responseError(response.status, payload, path)
  }
  return response.blob()
}

export function parseAttachment(attachmentId: string): Promise<AttachmentMeta> {
  return requestJson(`/api/attachments/${encodeURIComponent(attachmentId)}/parse`, {})
}

export function checkDag(
  matter: AnalysisResult,
  doneNodeIds: string[] = [],
  options?: RequestOptions,
): Promise<DagCheckData> {
  return requestJson('/api/dag/check', { matter, done_node_ids: doneNodeIds }, options)
}

export function checkDagScenario(
  matter: AnalysisResult,
  doneNodeIds: string[],
  scenario: string,
  options?: RequestOptions,
): Promise<DagCheckData> {
  return requestJson(
    '/api/dag/check',
    { matter, done_node_ids: doneNodeIds, scenario },
    options,
  )
}

export function listDagScenarios(options?: RequestOptions): Promise<DagScenario[]> {
  return requestGet('/api/dag/scenarios', options)
}

export function loadDagPetriNet(
  matter: AnalysisResult,
  doneNodeIds: string[] = [],
  scenario = '',
  options?: RequestOptions,
): Promise<DagPetriData> {
  return requestJson(
    '/api/dag/petri',
    { matter, done_node_ids: doneNodeIds, ...(scenario ? { scenario } : {}) },
    options,
  )
}

export function transcribeAudio(
  file: File,
  options?: RequestOptions,
): Promise<{ transcript: string; language?: string; status?: string }> {
  return requestForm('/api/asr', 'audio', file, options)
}

export function askAssistant(
  question: string,
  context: Record<string, unknown> & { selected_material_id?: string } = {},
  options?: RequestOptions,
): Promise<AssistantData> {
  return requestJson('/api/assistant', { question, context }, options)
}

export const apiBaseUrl = BASE_URL
