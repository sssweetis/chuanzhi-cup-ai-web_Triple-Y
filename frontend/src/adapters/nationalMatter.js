const MATERIAL_STATUS = {
  prepared: 'prepared',
  pending: 'pending',
  need_confirm: 'need_confirm',
  blocked: 'blocked',
  ready: 'prepared',
  missing: 'pending',
  confirm: 'need_confirm',
  unchecked: 'pending',
  not_started: 'pending',
}

const MATERIAL_TYPE_LABELS = {
  required: '必填',
  optional: '选填',
  conditional: '条件必填',
}

const TRACE_LABELS = {
  url_preview: '读取网页',
  attachment_parse: '解析附件',
  ai_extract: '抽取材料与步骤',
  dag_check: 'DAG 校验',
  finalize: '生成清单',
  check_date: '日期核对',
  asr: '语音转写',
}

const DAG_STATUS = {
  done: 'done',
  ready: 'ready',
  active: 'ready',
  blocked: 'blocked',
  missing: 'missing',
  pending: 'missing',
  not_started: 'missing',
}

const formatSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '仅原链接'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const traceLabel = (item, index) =>
  TRACE_LABELS[item?.name] || item?.title || item?.step_name || item?.tool || item?.stage || `处理步骤 ${index + 1}`

const traceDetail = (item) => {
  if (typeof item?.detail === 'string') return item.detail
  if (typeof item?.message === 'string') return item.message
  try {
    return JSON.stringify(item)
  } catch {
    return String(item || '')
  }
}

const traceDuration = (item) => {
  if (typeof item?.duration === 'string') return item.duration
  if (Number.isFinite(item?.duration_ms)) return `${(item.duration_ms / 1000).toFixed(1)}s`
  if (Number.isFinite(item?.elapsed_ms)) return `${(item.elapsed_ms / 1000).toFixed(1)}s`
  return item?.status === 'failed' ? '失败' : '完成'
}

const traceStatus = (item) => {
  if (item?.status === 'failed' || item?.status === 'error') return 'failed'
  if (item?.status === 'pending' || item?.status === 'running') return 'pending'
  return 'done'
}

const buildSchedule = (matter) => {
  const candidates = [...(matter.todo_list || []), ...(matter.step_list || [])].map((item, index) => ({
    id: item.step_id || item.node_id || item.id || `schedule-${index + 1}`,
    title: item.action || item.title || `待办 ${index + 1}`,
    due_at: item.due_at || '',
    status: item.status || 'pending',
  }))
  if (matter.deadline?.due_at) {
    candidates.push({
      id: 'deadline',
      title: `${matter.title || fallbackTitle(matter)}截止`,
      due_at: matter.deadline.due_at,
      status: 'deadline',
    })
  }

  const seen = new Set()
  return candidates
    .filter((item) => {
      const date = new Date(item.due_at)
      if (!item.due_at || Number.isNaN(date.getTime())) return false
      const key = `${item.id}|${item.due_at}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => (Date.parse(a.due_at) || 0) - (Date.parse(b.due_at) || 0))
}

const fallbackTitle = (matter) => matter.title || '当前事项'

// 顶层附件携带下载元数据（download_url/fetch_status/parse_status/error/mime/size），
// Matter 内附件只挂关联字段；按 attachment_id 合并，元数据以顶层为准。
function mergeAttachments(inner = [], outer = []) {
  const byId = new Map()
  for (const attachment of inner) {
    const id = attachment?.attachment_id || attachment?.id
    if (id) byId.set(id, { ...attachment })
  }
  for (const attachment of outer) {
    const id = attachment?.attachment_id || attachment?.id
    if (!id) continue
    byId.set(id, { ...(byId.get(id) || {}), ...attachment })
  }
  return Array.from(byId.values())
}

// 兼容两种后端形状：/api/analyze-url 返回嵌套 { matter, attachments, trace }，
// /api/analyze、analyze-image、analyze-pdf 与本地 fixture 返回扁平 Matter。
function normalizeInput(input) {
  if (!input || typeof input !== 'object') return { matter: {} }
  if (input.matter && typeof input.matter === 'object') {
    const attachments = mergeAttachments(input.matter.attachments, input.attachments)
    return {
      matter: {
        ...input.matter,
        attachments,
        workflow_trace: input.matter.workflow_trace || input.trace || input.matter.workflow_trace,
      },
    }
  }
  return { matter: input }
}

const UNAVAILABLE_FETCH_STATUS = ['failed', 'blocked', 'too_large', 'only_link']

export function adaptNationalMatter(input, fallback = {}) {
  const { matter } = normalizeInput(input)
  const attachments = (matter.attachments || []).map((attachment) => {
    const unavailable =
      !attachment.download_url ||
      UNAVAILABLE_FETCH_STATUS.includes(attachment.fetch_status) ||
      Boolean(attachment.error)
    const isDemo = Boolean(attachment.demo)
    return {
      id: attachment.attachment_id || attachment.id,
      attachment_id: attachment.attachment_id || attachment.id,
      name: attachment.attachment_name,
      attachment_name: attachment.attachment_name,
      type: attachment.mime?.includes('pdf') ? 'PDF' : attachment.attachment_type || '文件',
      size: formatSize(attachment.size),
      size_bytes: attachment.size,
      status: unavailable
        ? isDemo
          ? '示例附件'
          : '仅原链接'
        : attachment.fetch_status === 'downloaded'
          ? attachment.parse_status === 'parsed'
            ? '已解析'
            : '可下载'
          : '待处理',
      source: attachment.anchor_text || attachment.source_page_url || fallback.source || '',
      source_page_url: attachment.source_page_url || '',
      attachment_url: attachment.attachment_url || '',
      download_url: attachment.download_url || '',
      mime: attachment.mime || '',
      fetch_status: attachment.fetch_status || '',
      parse_status: attachment.parse_status || '',
      is_template: Boolean(attachment.is_template),
      isDemo,
      material_id: attachment.material_id || '',
      error: attachment.error || null,
    }
  })
  const attachmentMap = Object.fromEntries(attachments.map((attachment) => [attachment.attachment_id, attachment]))

  const materials = (matter.materials || []).map((material) => ({
    id: material.material_id,
    name: material.material_name,
    type: MATERIAL_TYPE_LABELS[material.material_type] || MATERIAL_TYPE_LABELS.required,
    condition: material.condition || '',
    status: MATERIAL_STATUS[material.status] || 'pending',
    template: attachmentMap[material.template_attachment_id]?.attachment_name || '',
    template_attachment_id: material.template_attachment_id || '',
    source: material.source_ref?.quote || '原文未标注',
    source_ref: material.source_ref || null,
    is_suggestion: Boolean(material.is_suggestion),
  }))

  const stepList = matter.step_list || []
  const dagNodeMap = new Map((matter.dag?.nodes || []).map((node) => [node.node_id || node.id, node]))
  const requiredSet = new Set(matter.dag?.required_node_ids || [])
  const violationMap = new Map(
    (matter.dag?.violations || []).map((violation) => [violation.node_id || violation.id, violation]),
  )
  const dagNodes = stepList.map((step, index) => {
    const node = dagNodeMap.get(step.step_id) || {}
    const violation = violationMap.get(step.step_id)
    const dependencies = step.dependencies || []
    const rawStatus =
      node.status ||
      (!['pending', 'not_started', undefined].includes(step.status)
        ? step.status
        : dependencies.length
          ? 'missing'
          : 'ready')
    return {
      id: step.step_id || node.node_id || node.id,
      title: node.title || step.title || `步骤 ${index + 1}`,
      status: DAG_STATUS[rawStatus] || 'missing',
      rawStatus,
      required: node.required ?? requiredSet.has(step.step_id || node.node_id || node.id),
      dependencies: node.dependencies || step.dependencies || [],
      notBefore: node.not_before || '',
      dueAt: node.due_at || step.due_at || '',
      order: node.order || step.order || index + 1,
      blockedReason: node.blocked_reason || node.blockedReason || violation?.message || step.blocked_reason || '',
      source: node.source_ref?.quote || step.source_ref?.quote || '原文未标注',
      source_ref: node.source_ref || step.source_ref || null,
      detail:
        node.detail ||
        node.blocked_reason ||
        node.blockedReason ||
        violation?.message ||
        step.source_ref?.quote ||
        '等待更多上下文',
    }
  })
  for (const node of matter.dag?.nodes || []) {
    const id = node.node_id || node.id
    if (dagNodes.some((item) => item.id === id)) continue
    const violation = violationMap.get(id)
    dagNodes.push({
      id,
      title: node.title || id,
      status: DAG_STATUS[node.status] || 'missing',
      rawStatus: node.status,
      required: node.required ?? requiredSet.has(id),
      dependencies: node.dependencies || [],
      notBefore: node.not_before || '',
      dueAt: node.due_at || '',
      order: node.order || dagNodes.length + 1,
      blockedReason: node.blocked_reason || node.blockedReason || violation?.message || '',
      source: node.source_ref?.quote || '原文未标注',
      source_ref: node.source_ref || null,
      detail: node.detail || node.blocked_reason || node.blockedReason || violation?.message || '等待更多上下文',
    })
  }

  const dagEdges = []
  for (const edge of matter.dag?.edges || []) {
    const from = edge.from || edge.source
    const to = edge.to || edge.target
    if (from && to) dagEdges.push([from, to])
  }
  stepList.forEach((step) => {
    for (const dependency of step.dependencies || []) {
      const from = typeof dependency === 'string' ? dependency : dependency.step_id || dependency.from
      if (from && step.step_id && !dagEdges.some(([a, b]) => a === from && b === step.step_id)) {
        dagEdges.push([from, step.step_id])
      }
    }
  })

  const todo = (matter.todo_list || []).find((item) => ['pending', 'need_confirm', 'blocked'].includes(item.status))
  const primaryMaterial = materials.find((item) => ['pending', 'need_confirm', 'blocked'].includes(item.status))
  const summaryItems = (matter.todo_list || [])
    .slice(0, 3)
    .map((item) => item.action)
    .filter(Boolean)

  const pending = materials
    .filter((material) => material.status === 'need_confirm')
    .map((material) => ({
      id: `pending-${material.id}`,
      title: `确认${material.name}`,
      message: material.condition || material.source,
      action: '去材料表',
    }))

  return {
    ...fallback,
    id: matter.id || fallback.id,
    title: matter.title || fallback.title,
    source: fallback.source || '全国硕士研究生招生考试公告',
    deadline: matter.deadline?.due_at || fallback.deadline,
    priority: matter.priority || fallback.priority || 'medium',
    status: matter.status || fallback.status || 'not_started',
    schedule: buildSchedule(matter),
    summary:
      summaryItems.length > 0
        ? `当前待办包括：${summaryItems.join('、')}。${fallback.summary || ''}`.trim()
        : fallback.summary || '',
    materials,
    attachments,
    dag: { nodes: dagNodes, edges: dagEdges },
    trace: (matter.workflow_trace || fallback.trace || []).map((item, index) => ({
      title: traceLabel(item, index),
      status: traceStatus(item),
      duration: traceDuration(item),
      detail: traceDetail(item),
    })),
    pending,
    sources: (matter.sources || []).map((source, index) => ({
      id: `source-${index + 1}`,
      title: source.title || `原文依据 ${index + 1}`,
      quote: source.quote || source.text || '',
    })),
    nextAction: {
      nodeId: todo?.step_id || dagNodes.find((node) => node.status === 'ready')?.id || dagNodes[0]?.id,
      materialId: todo?.material_id || primaryMaterial?.id || materials[0]?.id,
      title: todo?.action || `先处理${primaryMaterial?.name || fallback.nextAction?.title || '当前事项'}`,
      reason:
        todo?.source_ref?.quote ||
        primaryMaterial?.source ||
        fallback.nextAction?.reason ||
        '这是当前依赖链中最早可以推进的事项。',
    },
  }
}
