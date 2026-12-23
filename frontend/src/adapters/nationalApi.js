import {
  analyzeImage,
  analyzeNotification,
  analyzeUrl,
  analyzePdf,
  askAssistant,
  attachmentDownloadUrl,
  checkDag,
  checkDagScenario,
  downloadAttachment,
  getAttachment,
  loadDagPetriNet,
  parseAttachment,
  previewUrl,
  transcribeAudio,
} from '../api2.js'
import { adaptNationalMatter } from './nationalMatter.js'

const normalizeNodeStatus = (status) => {
  if (status === 'ready' || status === 'active') return 'active'
  if (status === 'done') return 'done'
  if (status === 'blocked') return 'blocked'
  return 'missing'
}

export function loadUrlPreview(url, options) {
  return previewUrl(url, options)
}

export async function loadUrlMatter(url, fallbackCase, options) {
  const data = await analyzeUrl(url, { parseAttachments: true, maxAttachments: 5 }, options)
  const nestedTrace = data.matter?.workflow_trace
  const outerTrace = 'trace' in data ? data.trace : undefined
  const matter = data.matter
    ? {
        ...data.matter,
        attachments: data.attachments?.length ? data.attachments : data.matter.attachments || [],
        workflow_trace:
          Array.isArray(nestedTrace) && nestedTrace.length
            ? nestedTrace
            : Array.isArray(outerTrace)
              ? outerTrace
              : [],
      }
    : data
  return {
    raw: data,
    matter,
    caseData: adaptNationalMatter(matter, fallbackCase),
  }
}

export async function loadTextMatter(text, fallbackCase, options) {
  const matter = await analyzeNotification(text, options)
  return {
    raw: matter,
    matter,
    caseData: adaptNationalMatter(matter, fallbackCase),
  }
}

export async function loadLocalMatter(file, fallbackCase, options) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  const matter = isPdf ? await analyzePdf(file, options) : await analyzeImage(file, options)
  return {
    raw: matter,
    matter,
    caseData: adaptNationalMatter(matter, fallbackCase),
  }
}

export async function loadAttachmentMeta(attachmentId) {
  return getAttachment(attachmentId)
}

export function loadAttachmentDownloadUrl(attachmentId) {
  return attachmentDownloadUrl(attachmentId)
}

export function loadAttachmentBlob(attachmentId) {
  return downloadAttachment(attachmentId)
}

export function loadAttachmentParse(attachmentId) {
  return parseAttachment(attachmentId)
}

export async function loadDag(matter, doneNodeIds = [], options) {
  const data = await checkDag(matter, doneNodeIds, options)
  return adaptDagResponse(data)
}

export async function loadDagScenario(matter, doneNodeIds = [], scenario, options) {
  const data = await checkDagScenario(matter, doneNodeIds, scenario, options)
  return adaptDagResponse(data)
}

export function loadDagPetri(matter, doneNodeIds = [], scenario = '', options) {
  return loadDagPetriNet(matter, doneNodeIds, scenario, options)
}

function adaptDagResponse(data) {
  const violations = new Map((data.violations || []).map((violation) => [violation.node_id || violation.id, violation]))
  return {
    ...data,
    uiNodes: (data.nodes || []).map((node) => {
      const id = node.node_id || node.id
      const violation = violations.get(id)
      return {
        id,
        title: node.title || id,
        status: normalizeNodeStatus(node.status),
        required: Boolean(node.required),
        dependencies: node.dependencies || node.depends_on || [],
        materialIds:
          node.material_ids ||
          node.materialIds ||
          (node.material_id ? [node.material_id] : []),
        dueAt: node.due_at || node.dueAt || '',
        notBefore: node.not_before || node.notBefore || '',
        order: node.order || 0,
        blockedReason: node.blocked_reason || node.blockedReason || violation?.message || '',
        source: node.source_ref?.quote || '原文未标注',
        source_ref: node.source_ref || null,
        detail: node.detail || node.blocked_reason || node.blockedReason || violation?.message || '等待更多上下文',
        scenarioState: node.scenario_state || '',
        scenarioReason: node.scenario_reason || '',
        scenarioFault: Boolean(node.scenario_fault),
      }
    }),
    uiEdges: (data.edges || [])
      .map((edge) => [edge.from || edge.source, edge.to || edge.target])
      .filter(([from, to]) => from && to),
  }
}

export function loadAssistant(question, context, options) {
  return askAssistant(question, context, options)
}

export async function loadAsr(file, options) {
  const data = await transcribeAudio(file, options)
  return {
    transcript: data.transcript || '',
    language: data.language || '',
    status: data.status || 'ok',
  }
}
