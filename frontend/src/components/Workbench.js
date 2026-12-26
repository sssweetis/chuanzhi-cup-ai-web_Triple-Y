// @ts-nocheck -- 国赛演示工作台使用原生 JS 模板渲染。
import { KAOYAN_CASE as FALLBACK_CASE, URL_PREVIEW, COPILOT_ACTIONS } from '../guosaiMock.js'
import kaoyanMatterMock from '../fixtures/kaoyanMatterMock.json'
import { adaptNationalMatter } from '../adapters/nationalMatter.js'
import { layoutDagNodes } from '../adapters/dagLayout.js'
import {
  loadAssistant,
  loadAsr,
  loadAttachmentBlob,
  loadAttachmentParse,
  loadDag,
  loadDagPetri,
  loadDagScenario,
  loadLocalMatter,
  loadTextMatter,
  loadUrlMatter,
  loadUrlPreview,
} from '../adapters/nationalApi.js'
import { userErrorMessage } from '../errors.js'
import { closeModal, escapeHtml, openModal, showToast } from '../util.js'
import {
  askQuestion,
  checkDate,
  compareNotifications,
  deleteFile,
  exportPrepareListMarkdown,
  exportTasks,
  listFiles,
  savePrepareList,
  uploadFile,
} from '../api2.js'

const RAW_BASE_CASE = adaptNationalMatter(kaoyanMatterMock, FALLBACK_CASE)
const DEMO_DONE_NODE_IDS = ['n1', 'n2', 'n4']
const DEMO_AUTO_READY_NODE_ID = 'n3'
const BASE_CASE = {
  ...RAW_BASE_CASE,
  dag: {
    ...RAW_BASE_CASE.dag,
    nodes: RAW_BASE_CASE.dag.nodes.map((node) =>
      DEMO_DONE_NODE_IDS.includes(node.id)
        ? { ...node, status: 'done', rawStatus: 'done' }
        : node.id === DEMO_AUTO_READY_NODE_ID
          ? { ...node, status: 'ready', rawStatus: 'ready' }
          : node,
    ),
  },
  nextAction: {
    nodeId: DEMO_AUTO_READY_NODE_ID,
    materialId: RAW_BASE_CASE.nextAction.materialId || RAW_BASE_CASE.materials[0]?.id || '',
    title: '先完成学籍学历校验',
    reason: '前两步已完成，当前可以继续推进学籍与报考信息核对。',
  },
}

const WORKBENCH_DONE_STORAGE_KEY = 'triple-y-workbench-done-v1'
const WORKBENCH_PREPARED_STORAGE_KEY = 'triple-y-workbench-prepared-v1'
const DAG_SCENARIOS = [
  {
    id: 'residence_permit',
    label: '居住证年限不足',
    keywords: ['居住证'],
    reason: '居住证年限不足，无法作为工作地报考依据',
  },
  {
    id: 'social_security',
    label: '本地社保不满一年',
    keywords: ['社保'],
    reason: '本地社保记录不足一年，无法作为工作地报考依据',
  },
  {
    id: 'work_proof',
    label: '工作证明缺失',
    keywords: ['工作证明'],
    reason: '工作证明缺失，无法证明工作地报考资格',
  },
]
const DEFAULT_COPILOT_MESSAGE =
  '这是考研报名主案例。你可以问材料在哪、为什么缺材料，或者直接问我下一步先做什么。'
const ASK_SAMPLE_TEXT = `2028年硕士研究生招生考试报名通知
网上确认截止时间为2027年12月8日17:00。
考生需要准备身份证正反面、学籍在线验证报告、近期免冠证件照和考生诚信承诺书。`
const COMPARE_SAMPLE_LEFT = `2028年硕士研究生招生考试报名通知
网上确认截止时间为2027年12月8日17:00。
考生需要准备身份证、学籍在线验证报告和近期免冠证件照。`
const COMPARE_SAMPLE_RIGHT = `2028年硕士研究生招生考试报名补充通知
网上确认截止时间调整为2027年12月10日17:00。
在原材料基础上新增健康承诺书，请考生提前准备。`
const ADVANCED_TOOL_TABS = [
  ['ask', '材料追问'],
  ['compare', '通知对比'],
  ['export', '导出清单'],
  ['date', '日期核对'],
]

const MATERIAL_LABELS = {
  prepared: '已准备',
  pending: '未准备',
  need_confirm: '需确认',
  blocked: '被阻塞',
  ready: '已准备',
  missing: '未准备',
  confirm: '需确认',
}

const STYLE_OPTIONS = [
  {
    id: 'classic',
    label: '经典版',
    description: '保留当前紧凑布局，信息密度最高',
  },
  {
    id: 'clear',
    label: '清晰专业',
    description: '放大正文和操作文字，阅读更轻松',
  },
  {
    id: 'grand',
    label: '大气展示',
    description: '更大标题和留白，适合投屏演示',
  },
  {
    id: 'focus',
    label: '高对比',
    description: '深色导航和更强层次，重点更突出',
  },
]

function loadStyle() {
  try {
    const saved = localStorage.getItem('triple-y-workbench-style')
    return STYLE_OPTIONS.some((item) => item.id === saved) ? saved : 'clear'
  } catch {
    return 'clear'
  }
}

function loadAppearance() {
  try {
    return localStorage.getItem('triple-y-workbench-appearance') === 'night' ? 'night' : 'day'
  } catch {
    return 'day'
  }
}

const currentMatterStorageId = () => ui.currentMatter?.id || ui.currentCase?.id || 'demo'

function readWorkbenchStore(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function writeWorkbenchStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式下只保留当前会话状态。
  }
}

function loadDoneNodeIds(matterId, fallbackIds = []) {
  const stored = readWorkbenchStore(WORKBENCH_DONE_STORAGE_KEY)[matterId]
  return Array.isArray(stored) ? stored : [...fallbackIds]
}

function saveDoneNodeIds() {
  const store = readWorkbenchStore(WORKBENCH_DONE_STORAGE_KEY)
  store[currentMatterStorageId()] = [...ui.doneNodeIds]
  writeWorkbenchStore(WORKBENCH_DONE_STORAGE_KEY, store)
}

function applyPreparedOverrides(caseData) {
  const overrides = readWorkbenchStore(WORKBENCH_PREPARED_STORAGE_KEY)[caseData.id]
  if (!overrides || typeof overrides !== 'object') return caseData
  return {
    ...caseData,
    materials: caseData.materials.map((material) =>
      overrides[material.id] ? { ...material, status: overrides[material.id] } : material,
    ),
  }
}

function savePreparedOverride(material) {
  const matterId = currentMatterStorageId()
  const store = readWorkbenchStore(WORKBENCH_PREPARED_STORAGE_KEY)
  store[matterId] = { ...(store[matterId] || {}), [material.id]: material.status }
  writeWorkbenchStore(WORKBENCH_PREPARED_STORAGE_KEY, store)
}

const INITIAL_CASE = applyPreparedOverrides(BASE_CASE)

const ui = {
  module: 'workspace',
  centerTab: 'overview',
  rightTab: 'trace',
  taskFilter: 'all',
  style: loadStyle(),
  styleMenuOpen: false,
  appearance: loadAppearance(),
  currentCase: INITIAL_CASE,
  currentMatter: kaoyanMatterMock,
  emptyResult: false,
  userSelectedMaterialId: '',
  doneNodeIds: loadDoneNodeIds(kaoyanMatterMock.id, DEMO_DONE_NODE_IDS),
  selectedNode: INITIAL_CASE.nextAction.nodeId || INITIAL_CASE.dag.nodes[0]?.id || '',
  highlightedMaterial: '',
  highlightedAttachment: '',
  input: '',
  linkPreview: false,
  urlPreviewData: URL_PREVIEW,
  apiLive: false,
  apiLoading: false,
  apiError: '',
  analyzing: false,
  analysisLabel: '',
  dagLoading: false,
  dagNotice: '',
  dagScenario: '',
  dagScenarioLoading: false,
  dagDiagnostics: null,
  dagScenarioAffectedIds: [],
  dagScenarioBaseNodes: null,
  dagScenarioBaseEdges: null,
  dagView: 'dag',
  dagPetriData: null,
  dagPetriLoading: false,
  copilotLoading: false,
  copilotMode: 'ready',
  copilotCitations: [],
  calendarMonth: '',
  voiceState: 'idle',
  voiceNote: '',
  copilotMessage: DEFAULT_COPILOT_MESSAGE,
  pending: new Set(BASE_CASE.pending.map((item) => item.id)),
  simulateGap: false,
  gapSnapshot: {},
  advancedToolsOpen: false,
  advancedToolsTab: 'ask',
  advancedToolsLoading: false,
  askFiles: [],
  askFilesLoading: false,
  askUploading: false,
  askDeleting: '',
  askQuestion: '',
  askAsking: false,
  askResult: null,
  askError: '',
  compareOld: '',
  compareNew: '',
  compareLoading: false,
  compareResult: null,
  compareError: '',
  exportLoading: '',
  exportError: '',
  exportSaved: null,
  dateValue: '',
  dateLoading: false,
  dateResult: null,
  dateError: '',
}

let rootRef = null
let urlInputTimer = null
let voiceRecorder = null
let voiceStream = null
let voiceChunks = []
let voiceStopRequested = false
let bound = false

const fmtDeadline = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '未识别到截止时间'
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const materialCounts = () => {
  const items = ui.currentCase.materials || []
  const ready = items.filter((item) => normalizeMaterialStatus(item.status) === 'ready').length
  const blocked = items.filter((item) => normalizeMaterialStatus(item.status) === 'blocked').length
  const confirm = items.filter((item) => normalizeMaterialStatus(item.status) === 'confirm').length
  return {
    total: items.length,
    ready,
    blocked,
    confirm,
    unresolved: items.length - ready,
  }
}

const dagCounts = () => {
  const nodes = ui.currentCase.dag?.nodes || []
  return {
    total: nodes.length,
    active: nodes.filter((node) => normalizeDagStatus(node.status) === 'active').length,
    blocked: nodes.filter((node) => normalizeDagStatus(node.status) === 'blocked').length,
    missing: nodes.filter((node) => normalizeDagStatus(node.status) === 'missing').length,
    done: nodes.filter((node) => normalizeDagStatus(node.status) === 'done').length,
  }
}

const dagRules = () => {
  const nodes = ui.currentCase.dag?.nodes || []
  const edges = ui.currentCase.dag?.edges || []
  const nodeById = Object.fromEntries(nodes.map((node) => [node.id, node]))
  const required = nodes.filter((node) => node.required)
  const done = (node) => normalizeDagStatus(node.status) === 'done'
  const uncovered = required.filter((node) => !done(node))
  const closure = nodes.filter((node) => {
    if (done(node)) return false
    const deps = node.dependencies || edges.filter(([, to]) => to === node.id).map(([from]) => from)
    return deps.some((depId) => nodeById[depId] && !done(nodeById[depId]))
  })
  const temporal = nodes.filter((node) => {
    if (done(node)) return false
    const due = node.dueAt ? new Date(node.dueAt) : null
    const overdue = due && !Number.isNaN(due.getTime()) && due.getTime() < Date.now()
    const notBefore = node.notBefore ? new Date(node.notBefore) : null
    const tooEarly = notBefore && !Number.isNaN(notBefore.getTime()) && notBefore.getTime() > Date.now()
    return overdue || tooEarly
  })
  return {
    requiredTotal: required.length,
    covered: required.length - uncovered.length,
    uncovered,
    closure,
    temporal,
  }
}

const timelineEvents = () =>
  (ui.currentCase.schedule || []).filter((item) => {
    const date = new Date(item.due_at)
    return item.due_at && !Number.isNaN(date.getTime())
  })

const calendarCursor = () => {
  if (ui.calendarMonth) return new Date(`${ui.calendarMonth}-01T00:00:00`)
  const first = timelineEvents()[0]
  if (first) {
    const date = new Date(first.due_at)
    return new Date(date.getFullYear(), date.getMonth(), 1)
  }
  const today = new Date()
  return new Date(today.getFullYear(), today.getMonth(), 1)
}

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

const eventsForDay = (date, day) =>
  timelineEvents().filter((item) => {
    const due = new Date(item.due_at)
    return (
      due.getFullYear() === date.getFullYear() &&
      due.getMonth() === date.getMonth() &&
      due.getDate() === day
    )
  })

const calendarDayLabel = (event) => `${new Date(event.due_at).getDate()}日：${event.title}`

const deadlineState = () => {
  const due = new Date(ui.currentCase.deadline)
  if (Number.isNaN(due.getTime())) return 'unknown'
  return due.getTime() < Date.now() ? 'overdue' : 'upcoming'
}

const normalizeMaterialStatus = (status) => {
  if (status === 'prepared' || status === 'ready' || status === 'uploaded' || status === 'approved') {
    return 'ready'
  }
  if (status === 'need_confirm' || status === 'confirm') return 'confirm'
  if (status === 'blocked') return 'blocked'
  return 'missing'
}

const normalizeDagStatus = (status) => {
  if (status === 'ready' || status === 'active') return 'active'
  if (status === 'done') return 'done'
  if (status === 'blocked') return 'blocked'
  return 'missing'
}

const materialStatusClass = (status) => `wb-status-${normalizeMaterialStatus(status)}`
const dagStatusClass = (status) => `wb-status-${normalizeDagStatus(status)}`

function recomputeNextAction() {
  const pendingMaterial = (ui.currentCase.materials || []).find((material) =>
    ['missing', 'confirm', 'blocked'].includes(normalizeMaterialStatus(material.status)),
  )
  if (pendingMaterial) {
    ui.currentCase.nextAction = {
      nodeId: '',
      materialId: pendingMaterial.id,
      title: pendingMaterial.status === 'blocked' ? `先解除${pendingMaterial.name}的前置` : `先处理${pendingMaterial.name}`,
      reason: pendingMaterial.source || '这是当前最早可以推进的材料事项。',
    }
    return
  }
  const readyNode = (ui.currentCase.dag?.nodes || []).find(
    (node) => normalizeDagStatus(node.status) === 'active',
  )
  if (readyNode) {
    ui.currentCase.nextAction = {
      nodeId: readyNode.id,
      materialId: readyNode.materialIds?.[0] || '',
      title: `先完成${readyNode.title}`,
      reason: readyNode.detail || readyNode.source || '前置已完成，可以继续推进。',
    }
    return
  }
  ui.currentCase.nextAction = { nodeId: '', materialId: '', title: '', reason: '' }
}

function applyDagSnapshot(dag) {
  const existingById = new Map((ui.currentCase.dag?.nodes || []).map((node) => [node.id, node]))
  const nodes = (dag.uiNodes || []).map((incoming) => {
    const existing = existingById.get(incoming.id) || {}
    return {
      ...existing,
      ...incoming,
      title: incoming.title && incoming.title !== incoming.id ? incoming.title : existing.title || incoming.title,
      required: Boolean(incoming.required || existing.required),
      dependencies: incoming.dependencies?.length ? incoming.dependencies : existing.dependencies || [],
      materialIds: incoming.materialIds?.length ? incoming.materialIds : existing.materialIds || [],
      dueAt: incoming.dueAt || existing.dueAt || '',
      notBefore: incoming.notBefore || existing.notBefore || '',
    }
  })
  ui.currentCase = {
    ...ui.currentCase,
    dag: {
      nodes,
      edges: dag.uiEdges?.length ? dag.uiEdges : ui.currentCase.dag?.edges || [],
    },
  }
  ui.doneNodeIds = nodes.filter((node) => normalizeDagStatus(node.status) === 'done').map((node) => node.id)
  saveDoneNodeIds()
  const nextNode = nodes.find((node) => node.id === dag.next_action?.node_id)
  if (nextNode) {
    ui.currentCase.nextAction = {
      nodeId: nextNode.id,
      materialId: nextNode.materialIds?.[0] || '',
      title: dag.next_action?.title || `先完成${nextNode.title}`,
      reason: dag.next_action?.reason || nextNode.detail || nextNode.source,
    }
  }
  ui.selectedNode = nextNode?.id || nodes.find((node) => node.status === 'active')?.id || nodes[0]?.id || ''
  if (!nextNode) recomputeNextAction()
}

function resetDagScenarioState() {
  ui.dagScenario = ''
  ui.dagScenarioLoading = false
  ui.dagDiagnostics = null
  ui.dagScenarioAffectedIds = []
  ui.dagScenarioBaseNodes = null
  ui.dagScenarioBaseEdges = null
  ui.dagView = 'dag'
  ui.dagPetriData = null
  ui.dagPetriLoading = false
}

function loadKaoyanCase() {
  clearTimeout(urlInputTimer)
  ui.advancedToolsOpen = false
  ui.module = 'workspace'
  ui.centerTab = 'overview'
  ui.rightTab = 'trace'
  ui.taskFilter = 'all'
  ui.styleMenuOpen = false
  ui.currentMatter = kaoyanMatterMock
  ui.currentCase = applyPreparedOverrides(BASE_CASE)
  ui.emptyResult = false
  ui.userSelectedMaterialId = ''
  ui.doneNodeIds = loadDoneNodeIds(kaoyanMatterMock.id, DEMO_DONE_NODE_IDS)
  ui.selectedNode = BASE_CASE.nextAction.nodeId || BASE_CASE.dag.nodes[0]?.id || ''
  ui.highlightedMaterial = ''
  ui.highlightedAttachment = ''
  ui.input = ''
  ui.linkPreview = false
  ui.urlPreviewData = null
  ui.apiLive = false
  ui.apiLoading = false
  ui.apiError = ''
  ui.analyzing = false
  ui.analysisLabel = ''
  ui.dagLoading = false
  ui.dagNotice = ''
  resetDagScenarioState()
  ui.copilotLoading = false
  ui.copilotMode = 'ready'
  ui.copilotCitations = []
  ui.copilotMessage = DEFAULT_COPILOT_MESSAGE
  ui.pending = new Set(BASE_CASE.pending.map((item) => item.id))
  ui.simulateGap = false
  ui.gapSnapshot = {}
  ui.calendarMonth = ''
  ui.voiceState = 'idle'
  ui.voiceNote = ''
  applyLocalDoneNodeState()
  ui.selectedNode = ui.currentCase.nextAction?.nodeId || BASE_CASE.nextAction.nodeId || ''
  render()
  showToast('已切换到考研主案例')
}

function scenarioAffectedIds(data = ui.dagDiagnostics) {
  const ordered = []
  const seen = new Set()
  for (const path of data?.affectedPaths || []) {
    for (const nodeId of path.path || []) {
      if (!seen.has(nodeId)) {
        seen.add(nodeId)
        ordered.push(nodeId)
      }
    }
  }
  for (const item of data?.infeasibleSubset || []) {
    if (!seen.has(item.node_id)) {
      seen.add(item.node_id)
      ordered.unshift(item.node_id)
    }
  }
  return ordered
}

function applyScenarioSnapshot(dag) {
  applyDagSnapshot(dag)
  const diagnostics = {
    infeasibleSubset: dag.infeasible_subset || [],
    affectedPaths: dag.affected_paths || [],
    violations: dag.violations || [],
    explanation: dag.explanation || '',
    scenario: dag.scenario || {},
  }
  ui.dagDiagnostics = diagnostics
  ui.dagScenarioAffectedIds = scenarioAffectedIds(diagnostics)
  ui.selectedNode =
    dag.scenario?.fault_id ||
    diagnostics.infeasibleSubset[0]?.node_id ||
    ui.dagScenarioAffectedIds[0] ||
    ui.currentCase.nextAction?.nodeId ||
    ui.currentCase.dag.nodes[0]?.id ||
    ''
  ui.dagPetriData = null
}

function buildLocalScenarioResult(scenarioId) {
  const spec = DAG_SCENARIOS.find((item) => item.id === scenarioId)
  const baseNodes = ui.dagScenarioBaseNodes || ui.currentCase.dag.nodes || []
  const baseEdges = ui.dagScenarioBaseEdges || ui.currentCase.dag.edges || []
  if (!spec || !baseNodes.length) return null
  const nodes = baseNodes.map((node) => ({ ...node }))
  const edges = baseEdges.map((edge) => [...edge])
  const fault = nodes.find((node) => spec.keywords.some((keyword) => node.title.includes(keyword)))
  const target =
    nodes.find((node) => node.title.includes('网上确认')) ||
    nodes.find((node) => node.id === 'n4')
  if (!fault) return null
  if (target && target.id !== fault.id && !edges.some(([from, to]) => from === fault.id && to === target.id)) {
    edges.push([fault.id, target.id])
  }
  const graph = new Map(nodes.map((node) => [node.id, node]))
  const dependents = new Map(nodes.map((node) => [node.id, []]))
  for (const [from, to] of edges) dependents.get(from)?.push(to)
  nodes.forEach((node) => {
    if (node.id === fault.id) return
    const dependencies = node.dependencies?.length
      ? node.dependencies
      : edges.filter(([, to]) => to === node.id).map(([from]) => from)
    node.dependencies = dependencies
  })
  const queue = [fault.id]
  const affected = new Set()
  while (queue.length) {
    const current = queue.shift()
    for (const next of dependents.get(current) || []) {
      if (next === fault.id || affected.has(next)) continue
      affected.add(next)
      queue.push(next)
    }
  }
  const scenarioNodes = nodes.map((node) => {
    if (node.id === fault.id) {
      return {
        ...node,
        status: 'blocked',
        rawStatus: 'blocked',
        blockedReason: spec.reason,
        scenarioState: 'blocked',
        scenarioReason: spec.reason,
        scenarioFault: true,
      }
    }
    if (affected.has(node.id)) {
      return {
        ...node,
        status: 'blocked',
        rawStatus: 'blocked',
        blockedReason: '上游报考资格材料不可行，当前节点被级联阻断',
        scenarioState: 'blocked',
        scenarioReason: spec.reason,
        scenarioFault: false,
      }
    }
    return node
  })
  const affectedPaths = [...affected]
    .filter((id) => graph.has(id))
    .map((id) => {
      const path = findLocalPath(fault.id, id, dependents)
      return {
        from: fault.id,
        to: id,
        path,
        titles: path.map((nodeId) => graph.get(nodeId)?.title || nodeId),
        rule: 'dependency_closure',
      }
    })
  const downstreamTitles = affectedPaths
    .map((item) => item.titles[item.titles.length - 1])
    .filter(Boolean)
  return {
    is_valid: false,
    nodes: scenarioNodes,
    edges: edges.map(([from, to]) => ({ from, to })),
    violations: [],
    next_action: {
      node_id: fault.id,
      title: `先补齐${fault.title}`,
      reason: spec.reason,
    },
    infeasible_subset: [
      {
        node_id: fault.id,
        title: fault.title,
        kind: 'blocked',
        reason: spec.reason,
      },
    ],
    affected_paths: affectedPaths,
    explanation: `场景导致${downstreamTitles.slice(0, 4).join('、') || '后续节点'}不可行；最小不可行子集：${fault.title}。`,
    scenario: {
      id: spec.id,
      label: spec.label,
      description: spec.reason,
      fault_id: fault.id,
      target_id: target?.id || '',
    },
    uiNodes: scenarioNodes,
    uiEdges: edges.map(([from, to]) => [from, to]),
  }
}

function findLocalPath(from, to, dependents) {
  const queue = [[from]]
  const seen = new Set([from])
  while (queue.length) {
    const path = queue.shift()
    const current = path[path.length - 1]
    if (current === to) return path
    for (const next of dependents.get(current) || []) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push([...path, next])
    }
  }
  return [from, to]
}

function buildLocalPetriData() {
  const nodes = ui.currentCase.dag?.nodes || []
  const edges = ui.currentCase.dag?.edges || []
  const done = new Set(ui.doneNodeIds)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const places = [{ id: 'p_start', label: '开始', tokens: 1 }]
  const transitions = []
  const arcs = []
  for (const node of nodes) {
    const output = `p_${node.id}_done`
    const dependencies = node.dependencies?.length
      ? node.dependencies
      : edges.filter(([, to]) => to === node.id).map(([from]) => from)
    const inputs = dependencies.filter((id) => nodeById.has(id)).map((id) => `p_${id}_done`)
    const allDone = dependencies.every((id) => done.has(id))
    places.push({
      id: output,
      label: `${node.title} 已完成`,
      tokens: done.has(node.id) ? 1 : 0,
    })
    transitions.push({
      id: `t_${node.id}`,
      label: node.title,
      inputs: inputs.length ? inputs : ['p_start'],
      outputs: [output],
      required: node.required,
      status:
        ui.dagScenario && ui.dagScenarioAffectedIds.includes(node.id)
          ? 'blocked'
          : done.has(node.id)
            ? 'done'
            : allDone
              ? 'ready'
              : 'blocked',
      scenario_reason: node.scenarioReason || node.blockedReason || '',
    })
    for (const input of inputs.length ? inputs : ['p_start']) {
      arcs.push({ from: input, to: `t_${node.id}` })
    }
    arcs.push({ from: `t_${node.id}`, to: output })
  }
  return {
    places,
    transitions,
    arcs,
    marking: Object.fromEntries(places.map((place) => [place.id, place.tokens])),
  }
}

function nextActionCard() {
  const action = ui.currentCase.nextAction
  if (ui.emptyResult || !action?.title) {
    return `<article class="wb-next-card is-empty">
      <span class="wb-next-kicker">下一步</span>
      <strong>暂无可执行事项</strong>
      <span class="wb-next-reason">这次没有从通知中解析出材料或流程，请重新解析或改用截图/PDF。</span>
      <button class="wb-next-empty-action" type="button" data-focus-input>返回输入框</button>
    </article>`
  }
  const node = ui.currentCase.dag?.nodes?.find((item) => item.id === action.nodeId)
  const material = ui.currentCase.materials?.find((item) => item.id === action.materialId)
  const completion = node
    ? `<button class="wb-next-complete" type="button" data-toggle-node-done="${node.id}">${normalizeDagStatus(node.status) === 'done' ? '撤销完成' : '标记该步骤完成'}</button>`
    : material
      ? `<button class="wb-next-complete" type="button" data-toggle-prepared="${material.id}">${normalizeMaterialStatus(material.status) === 'ready' ? '撤销准备' : '标记已准备'}</button>`
      : ''
  return `<article class="wb-next-card">
    <button class="wb-next-main" type="button" data-next-action>
      <span class="wb-next-kicker">下一步</span>
      <strong>${escapeHtml(action.title)}</strong>
      <span class="wb-next-reason">${escapeHtml(action.reason)}</span>
      <span class="wb-next-go" aria-hidden="true">${node ? '查看流程' : '打开材料'} <i>→</i></span>
    </button>
    ${completion}
  </article>`
}

function composer() {
  const urlValue = ui.input.trim()
  const detectedUrl = /^https?:\/\/\S+/i.test(urlValue)
  const previewInfo = ui.urlPreviewData
  const previewUpdatedAt = previewInfo?.fetched_at || previewInfo?.updated_at || previewInfo?.updatedAt
  const previewAttachmentCount = Array.isArray(previewInfo?.attachments)
    ? previewInfo.attachments.length
    : previewInfo?.attachment_count || previewInfo?.attachmentCount || 0
  const preview =
    detectedUrl && ui.linkPreview && previewInfo && !ui.apiError
      ? `<div class="wb-link-preview">
    <div class="wb-link-icon" aria-hidden="true">↗</div>
    <div class="wb-link-copy">
      <b>${escapeHtml(previewInfo.title)}</b>
      <span>${escapeHtml(previewInfo.site || previewInfo.domain || '网页链接')} · ${previewUpdatedAt ? '读取于 ' + escapeHtml(String(previewUpdatedAt).replace('T', ' ').slice(0, 16)) : '等待读取'}</span>
      <small>发现 ${previewAttachmentCount} 个附件，可提取正文后核对材料。</small>
    </div>
    <button class="wb-btn wb-btn-primary wb-btn-sm" type="button" data-read-url ${ui.apiLoading ? 'disabled' : ''}>${ui.apiLoading ? '读取中…' : '读取网页'}</button>
  </div>`
      : ''
  const analyzing = ui.analyzing
    ? `<div class="wb-analysis-progress" role="status" aria-live="polite">
    <span class="wb-spinner" aria-hidden="true"></span>
    <span>${escapeHtml(ui.analysisLabel || '正在整理通知…')}</span>
  </div>`
    : ''
  const voice = ui.voiceState !== 'idle' ? voiceStatus() : ''
  return `<section class="wb-composer" id="wbComposer">
    <div class="wb-composer-head">
      <div>
        <div class="wb-eyebrow">今天要办什么？</div>
        <p>粘贴通知、导入链接，或者按住说话。系统会把下一步、材料和卡点一起整理出来。</p>
      </div>
      <button class="wb-silent" type="button" data-load-case>试用考研案例</button>
    </div>
    <div class="wb-input-shell">
      <textarea id="wbInput" rows="3" aria-label="输入通知或链接" placeholder="粘贴辅导员通知、考试公告链接，或直接说明今天要办的事…">${escapeHtml(ui.input)}</textarea>
      <div class="wb-composer-tools">
        <div class="wb-tool-group">
          <button class="wb-tool-btn" type="button" data-demo-url><span aria-hidden="true">↗</span> 链接导入</button>
          <button class="wb-tool-btn" type="button" data-upload-hint><span aria-hidden="true">＋</span> 截图 / PDF</button>
          <button class="wb-tool-btn wb-voice-btn ${ui.voiceState === 'recording' ? 'is-recording' : ''}" type="button" data-voice>
            <span class="wb-mic" aria-hidden="true"></span> ${ui.voiceState === 'recording' ? '松开转文字' : '按住说话'}
          </button>
        </div>
        <button class="wb-btn wb-btn-primary" type="button" data-analyze ${ui.analyzing ? 'disabled' : ''}>${ui.analyzing ? '处理中…' : '开始整理'}<span aria-hidden="true">→</span></button>
      </div>
    </div>
    ${voice}
    ${preview}
    ${analyzing}
    ${
      ui.apiError
        ? `<div class="wb-api-error" role="alert">
            <span>!</span>
            <div><b>真实接口暂不可用</b><p>${escapeHtml(ui.apiError)}</p></div>
            <button type="button" data-upload-hint>改用截图 / PDF</button>
            <button type="button" data-retry-analysis>重试</button>
          </div>`
        : ''
    }
  </section>`
}

function voiceStatus() {
  if (ui.voiceState === 'starting') {
    return '<div class="wb-voice-state" role="status" aria-live="polite"><span class="wb-spinner"></span>正在准备麦克风…</div>'
  }
  if (ui.voiceState === 'recording') {
    return '<div class="wb-voice-state is-recording" role="status" aria-live="polite"><span class="wb-pulse"></span>正在录音，松开后转为文字</div>'
  }
  if (ui.voiceState === 'transcribing') {
    return '<div class="wb-voice-state" role="status" aria-live="polite"><span class="wb-spinner"></span>正在转写…</div>'
  }
  if (ui.voiceState === 'error') {
    return `<div class="wb-voice-state is-error" role="alert"><span>语音转写失败，输入内容不会被清空。</span><button type="button" data-voice-retry>重试</button><button type="button" data-focus-input>改用文字</button></div>`
  }
  if (ui.voiceState === 'success') {
    return `<div class="wb-voice-state is-success" role="status">已插入输入框。${escapeHtml(ui.voiceNote)}</div>`
  }
  return ''
}

function leftRail() {
  const counts = materialCounts()
  const dag = dagCounts()
  const now = new Date()
  const progress = counts.total ? Math.round((counts.ready / counts.total) * 100) : 0
  const completed = (ui.currentCase.dag?.nodes || []).filter((node) => normalizeDagStatus(node.status) === 'done').slice(0, 2)
  const overdue = deadlineState() === 'overdue'
  const urgency = overdue ? '已逾期' : dag.blocked ? '有卡点' : counts.confirm ? '待确认' : '可推进'
  return `<aside class="wb-left-rail">
    <section class="wb-today-card">
      <div class="wb-today-top"><span>今天</span><b>${now.getMonth() + 1}月${now.getDate()}日</b></div>
      <div class="wb-today-ring"><strong>${counts.unresolved}</strong><span>项待推进</span></div>
      <p>${counts.total} 项材料 · ${dag.blocked} 个流程卡点</p>
      <div class="wb-today-progress"><i style="width:${progress}%"></i></div>
    </section>
    <section class="wb-rail-section">
      <div class="wb-rail-title"><span>进行中事项</span><button type="button" data-nav="tasks">全部</button></div>
      <button class="wb-case-item is-active" type="button" data-load-case>
        <span class="wb-case-dot"></span>
        <span><b>${escapeHtml(ui.currentCase.title)}</b><small>${escapeHtml(fmtDeadline(ui.currentCase.deadline))} 截止</small></span>
        <em>${urgency}</em>
      </button>
      <button class="wb-case-item" type="button" data-nav="new">
        <span class="wb-case-dot is-blue"></span>
        <span><b>新建通知任务</b><small>粘贴文字、链接或上传截图</small></span>
      </button>
    </section>
    <section class="wb-rail-section">
      <div class="wb-rail-title"><span>最近完成</span></div>
      ${
        completed.length
          ? completed
              .map(
                (node) =>
                  `<div class="wb-done-item"><span>✓</span><div><b>${escapeHtml(node.title)}</b><small>已在流程中完成</small></div></div>`,
              )
              .join('')
          : '<div class="wb-rail-empty">完成步骤后会显示在这里。</div>'
      }
    </section>
    <section class="wb-rail-links">
      <button type="button" data-nav="materials"><span>▦</span>材料库</button>
      <button type="button" data-open-calendar><span>▣</span>日历</button>
      <button type="button" data-help><span>?</span>使用说明</button>
    </section>
  </aside>`
}

function caseHeader() {
  const counts = materialCounts()
  const dag = dagCounts()
  const overdue = deadlineState() === 'overdue'
  const risk = overdue ? '已逾期' : dag.blocked ? '有流程卡点' : counts.confirm ? '有材料待确认' : '当前可推进'
  const readiness = counts.total && counts.ready === counts.total ? '材料已齐' : `${counts.ready}/${counts.total} 项材料已准备`
  return `<section class="wb-case-header">
    <div class="wb-case-title">
      <div class="wb-case-overline"><span>当前事项</span><span class="wb-risk-pill ${overdue ? 'is-muted' : dag.blocked ? '' : 'is-amber'}">${escapeHtml(risk)}</span><span class="wb-live-pill"><i></i>${escapeHtml(readiness)}</span></div>
      <h2>${escapeHtml(ui.currentCase.title)}</h2>
      <p>${escapeHtml(ui.currentCase.source)} <span>·</span> 截止 ${fmtDeadline(ui.currentCase.deadline)}</p>
    </div>
    <div class="wb-case-actions">
      <button class="wb-btn wb-btn-ghost" type="button" data-open-calendar>加入日历</button>
      <button class="wb-icon-btn" type="button" data-case-more aria-label="更多操作">•••</button>
    </div>
  </section>`
}

function centerTabs() {
  const tabs = [
    ['overview', '概览'],
    ['materials', '材料'],
    ['dag', '流程 / DAG'],
    ['attachments', '附件'],
    ['source', '原文依据'],
  ]
  return `<div class="wb-center-tabs" role="tablist" aria-label="事项详情">
    ${tabs.map(([key, label]) => `<button type="button" role="tab" data-center-tab="${key}" aria-selected="${ui.centerTab === key}" class="${ui.centerTab === key ? 'is-active' : ''}">${label}${key === 'materials' ? `<span class="wb-tab-count">${ui.currentCase.materials.length}</span>` : ''}</button>`).join('')}
  </div>`
}

function overviewPanel() {
  if (ui.emptyResult) {
    return `<section class="wb-summary-panel wb-empty-result">
      <div class="wb-empty-state">
        <span>!</span>
        <b>这次没有从网页里解析出材料或步骤</b>
        <p>页面不会再用演示案例填充结果。你可以重新解析、改用截图/PDF，或查看原网页。</p>
        <div class="wb-empty-actions">
          <button class="wb-btn wb-btn-primary" type="button" data-retry-analysis>重新解析</button>
          <button class="wb-btn wb-btn-ghost" type="button" data-upload-hint>改用截图 / PDF</button>
          ${ui.input.trim() ? '<button class="wb-btn wb-btn-ghost" type="button" data-open-input-source>查看原文链接</button>' : ''}
        </div>
      </div>
    </section>`
  }
  const counts = materialCounts()
  const dag = dagCounts()
  const overdue = deadlineState() === 'overdue'
  const firstBlocked = (ui.currentCase.materials || []).find(
    (item) => normalizeMaterialStatus(item.status) === 'blocked',
  )
  const firstPending = (ui.currentCase.materials || []).find(
    (item) => normalizeMaterialStatus(item.status) === 'confirm',
  )
  const riskText = overdue
    ? '通知中的截止时间已经过去，请确认是否仍可补办，并以最新通知为准。'
    : firstBlocked
      ? `${firstBlocked.name}尚未完成，相关步骤暂时无法推进。`
      : firstPending
        ? `${firstPending.name}需要确认，请先核对条件和来源。`
        : '当前材料未发现阻断性问题，可以按流程继续。'
  const noteItems = (ui.currentCase.materials || [])
    .filter((item) => normalizeMaterialStatus(item.status) !== 'ready')
    .slice(0, 3)
  return `<div class="wb-overview-grid">
    <section class="wb-summary-panel">
      <div class="wb-section-kicker">当前情况</div>
      <p>${escapeHtml(ui.currentCase.summary)}</p>
      <div class="wb-summary-metrics">
        <div><span>材料完成</span><b>${counts.ready} / ${counts.total}</b></div>
        <div><span>可执行步骤</span><b>${dag.active}</b></div>
        <div><span>待确认</span><b class="is-amber">${counts.confirm}</b></div>
      </div>
      <div class="wb-risk-strip ${overdue ? 'is-muted' : ''}"><span>!</span><p><b>${overdue ? '逾期：' : firstBlocked ? '卡点：' : firstPending ? '待确认：' : '状态：'}</b>${escapeHtml(riskText)}</p></div>
    </section>
    <section class="wb-task-list-panel">
      <div class="wb-panel-title"><div><span>下一步清单</span><small>按依赖关系排序</small></div><button type="button" data-center-tab="dag">查看流程图</button></div>
      ${ui.currentCase.materials
        .slice(0, 4)
        .map(
          (
            item,
            index,
          ) => `<button class="wb-task-line ${index === 0 ? 'is-primary' : ''}" type="button" data-material="${item.id}">
        <span class="wb-task-index">${String(index + 1).padStart(2, '0')}</span>
        <span class="wb-task-copy"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.condition)} · ${escapeHtml(item.source)}</small></span>
        <span class="wb-status ${materialStatusClass(item.status)}">${MATERIAL_LABELS[item.status] || MATERIAL_LABELS[normalizeMaterialStatus(item.status)]}</span>
        <span class="wb-task-arrow">→</span>
      </button>`,
        )
        .join('')}
    </section>
  </div>
  <section class="wb-note-panel">
    <div class="wb-panel-title"><div><span>系统发现</span><small>来自原文和材料核对</small></div></div>
    <div class="wb-note-grid">
      ${
        noteItems.length
          ? noteItems
              .map((item) => {
                const status = normalizeMaterialStatus(item.status)
                return `<div><span class="wb-note-mark ${status === 'blocked' ? 'is-red' : 'is-amber'}">${status === 'blocked' ? '×' : '!'}</span><p><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.condition)} · ${escapeHtml(item.source)}</small></p></div>`
              })
              .join('')
          : '<div><span class="wb-note-mark is-green">✓</span><p><b>材料状态正常</b><small>当前没有发现待确认或缺失材料。</small></p></div>'
      }
    </div>
  </section>`
}

function materialsPanel() {
  return `<section class="wb-table-panel">
    <div class="wb-panel-title"><div><span>材料表</span><small>可直接操作，优先完成被阻塞前置材料</small></div><button class="wb-btn wb-btn-ghost wb-btn-sm" type="button" data-upload-hint>上传材料</button></div>
    <div class="wb-table-scroll">
      <table class="wb-material-table">
        <thead><tr><th>材料</th><th>类型</th><th>条件</th><th>状态</th><th>模板 / 附件</th><th>来源</th><th>操作</th></tr></thead>
        <tbody>${ui.currentCase.materials
          .map(
            (item) => `<tr id="mat-${item.id}" class="${ui.highlightedMaterial === item.id ? 'is-highlighted' : ''}">
          <td><b>${escapeHtml(item.name)}</b></td>
          <td>${escapeHtml(item.type)}</td>
          <td>${escapeHtml(item.condition)}</td>
          <td><span class="wb-status ${materialStatusClass(item.status)}">${MATERIAL_LABELS[item.status] || MATERIAL_LABELS[normalizeMaterialStatus(item.status)]}</span></td>
          <td>${item.template ? `<button class="wb-inline-link" type="button" data-download="${item.id}">${escapeHtml(item.template)}</button>` : '<span class="wb-muted">未提供</span>'}</td>
          <td><button class="wb-inline-link" type="button" data-source="${item.source}">${escapeHtml(item.source)}</button></td>
          <td>${materialActionButton(item)}</td>
        </tr>`,
          )
          .join('')}</tbody>
      </table>
    </div>
  </section>`
}

function scenarioToolbar() {
  const supportsScenario = (scenario) =>
    (ui.currentCase.dag?.nodes || []).some((node) =>
      scenario.keywords.some((keyword) => node.title.includes(keyword)),
    )
  const unsupported = DAG_SCENARIOS.every((scenario) => !supportsScenario(scenario))
  return `<div class="wb-scenario-toolbar">
    <div class="wb-scenario-heading"><span>现场场景</span><small>${unsupported ? '当前事项不适用，现场场景仅用于考研主案例' : '点击后由后端确定性计算阻断与隐性依赖'}</small></div>
    <div class="wb-scenario-buttons">
      ${DAG_SCENARIOS.map(
        (scenario) => {
          const supported = supportsScenario(scenario)
          return `<button class="wb-scenario-button ${ui.dagScenario === scenario.id ? 'is-active' : ''} ${supported ? '' : 'is-unsupported'}" type="button" data-dag-scenario="${scenario.id}" aria-pressed="${ui.dagScenario === scenario.id}" aria-disabled="${!supported}" title="${supported ? '点击运行现场场景' : '当前事项没有对应资格材料节点'}" ${ui.dagScenarioLoading ? 'disabled' : ''}>${escapeHtml(scenario.label)}</button>`
        },
      ).join('')}
    </div>
    <button class="wb-restore-scenario" type="button" data-restore-dag-scenario ${ui.dagScenario ? '' : 'disabled'}>还原流程</button>
  </div>`
}

function dagDiagnosticPanel() {
  const diagnostics = ui.dagDiagnostics
  if (!diagnostics) {
    return `<aside class="wb-dag-diagnostic is-idle">
      <span>诊断栏</span>
      <b>选择现场场景</b>
      <p>故障节点会先变红，下游节点沿依赖路径逐级阻断。这里会展示最小不可行子集、原文依据和先补哪项。</p>
    </aside>`
  }
  const subset = diagnostics.infeasibleSubset || []
  const paths = diagnostics.affectedPaths || []
  const first = subset[0]
  const faultNode = ui.currentCase.dag.nodes.find((node) => node.id === first?.node_id)
  const source = faultNode?.source_ref?.quote || faultNode?.source || '报考点资格材料要求'
  const ruleLabels = [
    ...new Set(
      paths
        .map((path) => path.rule)
        .filter(Boolean)
        .map((rule) =>
          rule === 'node_coverage'
            ? '节点覆盖'
            : rule === 'dependency_closure'
              ? '依赖闭包'
              : rule === 'temporal_constraint'
                ? '时序约束'
                : rule,
        ),
    ),
  ]
  return `<aside class="wb-dag-diagnostic is-alert">
    <div class="wb-diagnostic-head"><span>诊断栏 · ${escapeHtml(diagnostics.scenario?.label || '现场场景')}</span><b>${escapeHtml(diagnostics.explanation || '当前场景会阻断后续流程')}</b></div>
    <div class="wb-diagnostic-rule"><span>命中规则</span><b>${escapeHtml(ruleLabels.join('、') || '依赖闭包')}</b></div>
    <div class="wb-diagnostic-block">
      <span>最小不可行子集</span>
      <div class="wb-diagnostic-subset">
        ${subset.map((item) => `<button type="button" data-node="${escapeHtml(item.node_id)}">${escapeHtml(item.title)}</button>`).join('') || '<i>无</i>'}
      </div>
      ${first ? `<p>${escapeHtml(first.reason)}</p>` : ''}
    </div>
    <div class="wb-diagnostic-block">
      <span>级联路径</span>
      <div class="wb-diagnostic-paths">
        ${paths.slice(0, 5).map((path) => `<button type="button" data-node="${escapeHtml(path.to)}">${path.titles.map((title) => escapeHtml(title)).join(' → ')}</button>`).join('') || '<i>没有下游节点</i>'}
      </div>
    </div>
    <div class="wb-diagnostic-block">
      <span>原文依据</span>
      <blockquote>${escapeHtml(source)}</blockquote>
    </div>
    <div class="wb-diagnostic-next"><span>先补哪项</span><b>${escapeHtml(first?.title || '报考点资格材料')}</b><button type="button" data-center-tab-jump="materials">去补材料</button></div>
  </aside>`
}

function renderPetriNet(data) {
  if (ui.dagPetriLoading) {
    return '<div class="wb-petri-loading" role="status"><span class="wb-spinner"></span><b>正在映射 Petri 状态机</b><p>把流程节点转换为变迁、库所与托肯。</p></div>'
  }
  if (!data) {
    return '<div class="wb-petri-loading"><b>Petri 视图尚未生成</b><p>点击“Petri 视图”后从后端加载。</p></div>'
  }
  const nodes = ui.currentCase.dag?.nodes || []
  const edges = ui.currentCase.dag?.edges || []
  const layout = layoutDagNodes(nodes, edges)
  const nodePositions = Object.fromEntries(
    Object.entries(layout.positions).map(([id, pos]) => [id, { x: pos.x, y: pos.y + 46 }]),
  )
  const placePositions = {
    p_start: { x: 18, y: 18 },
  }
  for (const node of nodes) {
    const pos = nodePositions[node.id]
    if (pos) placePositions[`p_${node.id}_done`] = { x: pos.x + 64, y: pos.y + 82 }
  }
  const transitionPositions = Object.fromEntries(
    nodes
      .filter((node) => nodePositions[node.id])
      .map((node) => [
        `t_${node.id}`,
        { x: nodePositions[node.id].x + 64, y: nodePositions[node.id].y + 30 },
      ]),
  )
  const arcs = (data.arcs || [])
    .map((arc) => {
      const from =
        placePositions[arc.from] ||
        transitionPositions[arc.from] ||
        null
      const to =
        placePositions[arc.to] ||
        transitionPositions[arc.to] ||
        null
      if (!from || !to) return ''
      const className =
        arc.from.startsWith('p_') && placePositions[arc.from]?.x === 18
          ? 'is-start'
          : ui.dagScenarioAffectedIds.some((id) => arc.from.includes(id) || arc.to.includes(id))
            ? 'is-danger'
            : ''
      return `<line class="wb-petri-arc ${className}" x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" marker-end="url(#wbPetriArrow)"></line>`
    })
    .join('')
  const transitionEls = (data.transitions || [])
    .map((transition) => {
      const position = transitionPositions[transition.id]
      if (!position) return ''
      const status =
        transition.status === 'done'
          ? 'is-done'
          : transition.status === 'ready'
            ? 'is-ready'
            : 'is-blocked'
      return `<g class="wb-petri-transition ${status}" data-node="${escapeHtml(transition.id.replace(/^t_/, ''))}" tabindex="0" role="button">
        <rect x="${position.x - 64}" y="${position.y - 30}" width="128" height="60" rx="8"></rect>
        <text x="${position.x}" y="${position.y - 5}" text-anchor="middle">${escapeHtml(transition.label.length > 11 ? `${transition.label.slice(0, 10)}…` : transition.label)}</text>
        <text class="wb-petri-state" x="${position.x}" y="${position.y + 13}" text-anchor="middle">${status === 'is-done' ? '已取火' : status === 'is-ready' ? '可执行' : '被阻断'}</text>
      </g>`
    })
    .join('')
  const placeEls = (data.places || [])
    .map((place) => {
      const position = placePositions[place.id.replace(/^p_start$/, 'p_start')]
      if (!position) return ''
      return `<g class="wb-petri-place ${place.tokens ? 'has-token' : ''}">
        <circle cx="${position.x}" cy="${position.y}" r="15"></circle>
        <circle class="wb-petri-token" cx="${position.x}" cy="${position.y}" r="${place.tokens ? 5 : 0}"></circle>
        <text x="${position.x}" y="${position.y + 3}" text-anchor="middle">${place.tokens}</text>
      </g>`
    })
    .join('')
  return `<div class="wb-petri-wrap">
    <div class="wb-petri-legend"><span><i class="place"></i>库所 / 状态</span><span><i class="transition"></i>变迁 / 任务</span><span><i class="token"></i>托肯 / marking</span></div>
    <div class="wb-dag-scroll">
      <svg class="wb-petri" viewBox="0 0 ${Math.max(560, layout.width)} ${layout.height + 150}" role="img" aria-label="Petri 状态机视图">
        <defs><marker id="wbPetriArrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z"></path></marker></defs>
        ${arcs}${transitionEls}${placeEls}
      </svg>
    </div>
  </div>`
}

function dagSvg() {
  const nodes = ui.currentCase.dag?.nodes || []
  if (ui.dagLoading) {
    return `<section class="wb-dag-panel">
      <div class="wb-empty-state" role="status" aria-live="polite"><span class="wb-spinner"></span><b>正在校验流程依赖</b><p>完成后会标出可执行步骤、阻塞点和缺失节点。</p></div>
    </section>`
  }
  if (!nodes.length) {
    return `<section class="wb-dag-panel">
      <div class="wb-empty-state"><span>!</span><b>没有识别到可展示的流程节点</b><p>当前通知可能只有截止时间，或后端尚未返回 DAG。</p><button class="wb-row-action" type="button" data-refresh-dag>重新校验</button></div>
      ${ui.dagNotice ? `<div class="wb-inline-notice" role="status">${escapeHtml(ui.dagNotice)}</div>` : ''}
    </section>`
  }
  const nodeById = Object.fromEntries(nodes.map((node) => [node.id, node]))
  const layout = layoutDagNodes(nodes, ui.currentCase.dag?.edges || [])
  const positions = layout.positions
  const edgeLines = (ui.currentCase.dag?.edges || [])
    .map(([from, to]) => {
      const start = positions[from]
      const end = positions[to]
      if (!start || !end) return ''
      const x1 = start.x + 128
      const y1 = start.y + 30
      const x2 = end.x
      const y2 = end.y + 30
      const mid = (x1 + x2) / 2
      const cascadeIndex = ui.dagScenarioAffectedIds.indexOf(to)
      const isScenarioEdge = ui.dagScenario && cascadeIndex >= 0
      const isScenarioMuted = ui.dagScenario && !isScenarioEdge
      return `<path d="M ${x1} ${y1} H ${mid} V ${y2} H ${x2}" class="wb-dag-edge ${nodeById[to]?.status === 'blocked' ? 'is-blocked' : ''} ${isScenarioEdge ? 'is-scenario-flow' : ''} ${isScenarioMuted ? 'is-scenario-muted' : ''}" style="animation-delay:${isScenarioEdge ? cascadeIndex * 0.16 : 0}s" marker-end="url(#wbArrow)"/>`
    })
    .join('')
  const nodeEls = nodes
    .map((node) => {
      const pos = positions[node.id]
      const active = node.id === ui.selectedNode
      const title = node.title.length > 11 ? `${node.title.slice(0, 10)}…` : node.title
      const cascadeIndex = ui.dagScenarioAffectedIds.indexOf(node.id)
      const isScenarioNode = ui.dagScenario && cascadeIndex >= 0
      const isScenarioMuted = ui.dagScenario && !isScenarioNode
      const statusClass = node.scenarioState === 'blocked' ? 'wb-status-missing' : dagStatusClass(node.status)
      return `<g class="wb-dag-node ${statusClass} ${active ? 'is-selected' : ''} ${isScenarioNode ? 'is-cascade' : ''} ${isScenarioMuted ? 'is-scenario-muted' : ''}" style="animation-delay:${isScenarioNode ? cascadeIndex * 0.16 : 0}s" data-node="${node.id}" tabindex="0" role="button" aria-label="${escapeHtml(node.title)}，${escapeHtml(node.status)}">
      <rect x="${pos.x}" y="${pos.y}" width="128" height="60" rx="8"></rect>
        <text x="${pos.x + 14}" y="${pos.y + 24}" class="wb-dag-title">${escapeHtml(title)}</text>
      <text x="${pos.x + 14}" y="${pos.y + 43}" class="wb-dag-state">${node.scenarioState === 'blocked' ? (node.scenarioFault ? '场景阻断' : '级联阻断') : normalizeDagStatus(node.status) === 'active' ? '建议先做' : normalizeDagStatus(node.status) === 'done' ? '已完成' : normalizeDagStatus(node.status) === 'blocked' ? '被阻塞' : '缺失'}</text>
    </g>`
    })
    .join('')
  const rules = dagRules()
  const followingLabels = (node) =>
    (ui.currentCase.dag?.edges || [])
      .filter(([from]) => from === node.id)
      .map(([, to]) => nodes.find((item) => item.id === to)?.title)
      .filter(Boolean)
      .join('、')
  const ruleItems = [
    ...rules.uncovered.map((node) => ({
      kind: 'node_coverage',
      kindLabel: '节点覆盖',
      node,
      reason: '必办节点尚未完成，覆盖不完整',
      consequence: `会漏办：${node.title}`,
    })),
    ...rules.closure.map((node) => ({
      kind: 'dependency_closure',
      kindLabel: '依赖闭包',
      node,
      reason: '前置步骤未完成，当前节点被依赖阻塞',
      consequence: followingLabels(node) ? `会阻塞：${followingLabels(node)}` : '会卡在当前步骤无法继续',
    })),
    ...rules.temporal.map((node) => {
      const due = node.dueAt ? new Date(node.dueAt) : null
      const overdue = due && !Number.isNaN(due.getTime()) && due.getTime() < Date.now()
      const reason = overdue ? '已超过截止时间仍未完成' : '尚未到最早可办时间，等待期未满'
      return {
        kind: 'temporal_constraint',
        kindLabel: '时序约束',
        node,
        reason,
        consequence: overdue ? '会错过当前截止时间' : '提前办理可能不被系统接受',
      }
    }),
  ]
  return `<section class="wb-dag-panel">
    <div class="wb-panel-title"><div><span>依赖与校验工作台</span><small>节点覆盖 · 依赖闭包 · 时序约束，点击节点查看卡点和原文</small></div><div class="wb-panel-actions"><div class="wb-dag-view-switch"><button type="button" class="${ui.dagView === 'dag' ? 'is-active' : ''}" data-dag-view="dag">依赖图</button><button type="button" class="${ui.dagView === 'petri' ? 'is-active' : ''}" data-dag-view="petri">Petri 视图</button></div><button class="wb-btn wb-btn-ghost wb-btn-sm" type="button" data-simulate-gap>${ui.simulateGap ? '还原流程' : '模拟漏掉“网上确认”'}</button><div class="wb-dag-legend"><span class="is-done">已完成</span><span class="is-active">可做</span><span class="is-blocked">被阻塞</span><span class="is-missing">场景阻断 / 不可行</span></div></div></div>
    ${scenarioToolbar()}
    <div class="wb-dag-explainer">这张图检查三件事：必办节点是否完成、有没有跳过前置、有没有错过等待期或截止时间。</div>
    <div class="wb-dag-rules">
      <div class="wb-rule-card ${rules.uncovered.length ? 'is-warn' : 'is-ok'}"><span>节点覆盖</span><b>${rules.covered} / ${rules.requiredTotal}</b><small>${rules.uncovered.length ? '缺少必办节点' : '必办节点齐全'}</small></div>
      <div class="wb-rule-card ${rules.closure.length ? 'is-warn' : 'is-ok'}"><span>依赖闭包</span><b>${rules.closure.length} 个</b><small>${rules.closure.length ? '前置待完成' : '闭包满足'}</small></div>
      <div class="wb-rule-card ${rules.temporal.length ? 'is-warn' : 'is-ok'}"><span>时序约束</span><b>${rules.temporal.length} 个</b><small>${rules.temporal.length ? '存在逾期' : '时序满足'}</small></div>
    </div>
    ${ui.dagNotice ? `<div class="wb-inline-notice" role="status">${escapeHtml(ui.dagNotice)}</div>` : ''}
    <div class="wb-dag-workspace">
      <div class="wb-dag-stage ${ui.dagScenarioLoading ? 'is-loading' : ''}">
        ${ui.dagScenarioLoading ? '<div class="wb-dag-scenario-loading"><span class="wb-spinner"></span><b>正在计算场景阻断与隐性依赖</b></div>' : ''}
        ${ui.dagView === 'petri' ? renderPetriNet(ui.dagPetriData) : `<div class="wb-dag-scroll">
          <svg class="wb-dag" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="考研报名依赖图">
            <defs><marker id="wbArrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z"></path></marker></defs>
            ${edgeLines}${nodeEls}
          </svg>
        </div>`}
      </div>
      ${dagDiagnosticPanel()}
    </div>
    <div class="wb-rule-list">
      ${ruleItems.length ? ruleItems.map((item) => `<button class="wb-rule-item" type="button" data-node="${item.node.id}">
        <span class="wb-rule-tag ${item.kind}">${item.kindLabel}</span>
        <span class="wb-rule-copy"><b>${escapeHtml(item.node.title)}</b><small>${escapeHtml(item.reason)}</small><em>${escapeHtml(item.consequence)}</em></span>
      </button>`).join('') : '<div class="wb-empty-inline">三类规则均已满足，没有待处理违规。</div>'}
    </div>
    ${dagDetail()}
  </section>`
}

function dagDetail() {
  const node = ui.currentCase.dag.nodes.find((item) => item.id === ui.selectedNode) || ui.currentCase.dag.nodes[0]
  if (!node) {
    return '<aside class="wb-node-detail"><div class="wb-empty-state"><b>选择一个流程节点</b><p>点击图中节点查看前置、卡点和原文依据。</p></div></aside>'
  }
  const nodes = ui.currentCase.dag.nodes
  const edges = ui.currentCase.dag.edges || []
  const prerequisites = edges
    .filter(([, to]) => to === node.id)
    .map(([from]) => nodes.find((item) => item.id === from)?.title)
    .filter(Boolean)
  const following = edges
    .filter(([from]) => from === node.id)
    .map(([, to]) => nodes.find((item) => item.id === to)?.title)
    .filter(Boolean)
  const rules = dagRules()
  const temporalNode = rules.temporal.find((item) => item.id === node.id)
  const temporalLabel = temporalNode
    ? (() => {
        const due = node.dueAt ? new Date(node.dueAt) : null
        const overdue = due && !Number.isNaN(due.getTime()) && due.getTime() < Date.now()
        return overdue ? '时序约束：已超过截止时间' : '时序约束：等待期未满'
      })()
    : ''
  const hitKinds = [
    rules.uncovered.some((item) => item.id === node.id) ? '节点覆盖：必办节点尚未完成' : '',
    rules.closure.some((item) => item.id === node.id) ? '依赖闭包：前置步骤未完成' : '',
    temporalLabel,
  ].filter(Boolean)
  const scenarioBlocked = Boolean(ui.dagScenario && ui.dagScenarioAffectedIds.includes(node.id))
  return `<aside class="wb-node-detail">
    <div class="wb-node-detail-head"><span class="wb-node-icon">${scenarioBlocked ? '×' : normalizeDagStatus(node.status) === 'active' ? '→' : normalizeDagStatus(node.status) === 'done' ? '✓' : '!'}</span><div><span>${escapeHtml(node.title)}</span><b>${scenarioBlocked ? '场景阻断' : normalizeDagStatus(node.status) === 'active' ? '当前推荐' : normalizeDagStatus(node.status) === 'blocked' ? '需要先解除前置' : normalizeDagStatus(node.status) === 'done' ? '已完成' : '尚未开始'}</b></div></div>
    <p>${escapeHtml(node.detail)}</p>
    ${node.blockedReason || node.scenarioReason ? `<div class="wb-blocked-reason"><b>卡点</b><span>${escapeHtml(node.scenarioReason || node.blockedReason)}</span></div>` : ''}
    ${hitKinds.length ? `<div class="wb-rule-hits"><b>命中规则</b><span>${hitKinds.map((kind) => `<i>${escapeHtml(kind)}</i>`).join('')}</span></div>` : ''}
    <div class="wb-node-links">
      <div><b>前置</b><span>${escapeHtml(prerequisites.join('、') || '无前置步骤')}</span></div>
      <div><b>完成后解锁</b><span>${escapeHtml(following.join('、') || '当前流程末端')}</span></div>
    </div>
    <button class="wb-node-done-action" type="button" data-toggle-node-done="${node.id}" ${scenarioBlocked ? 'disabled' : ''}>
      ${scenarioBlocked ? '还原流程后可修改状态' : normalizeDagStatus(node.status) === 'done' ? '撤销完成' : '标记该步骤完成'}
    </button>
    <button class="wb-source-pill" type="button" data-source="${escapeHtml(node.source)}">${escapeHtml(node.source)} <span>查看原文</span></button>
  </aside>`
}

function attachmentsPanel() {
  const attachments = ui.currentCase.attachments || []
  const attachmentStatusClass = (status) => {
    if (status === '已解析' || status === '可下载') return 'wb-status-ready'
    if (status === '待处理') return 'wb-status-confirm'
    return 'wb-status-blocked'
  }
  return `<section class="wb-table-panel">
    <div class="wb-panel-title"><div><span>附件</span><small>下载、预览、加入材料库或解析</small></div><span class="wb-soft-badge">${attachments.length} 个附件</span></div>
    <div class="wb-table-scroll">
      <table class="wb-attachment-table">
        <thead><tr><th>文件名</th><th>类型</th><th>大小</th><th>状态</th><th>来源</th><th>操作</th></tr></thead>
        <tbody>${attachments.length ? attachments
          .map(
            (item) => `<tr id="att-${item.id}" class="${ui.highlightedAttachment === item.id ? 'is-highlighted' : ''}">
          <td><b>${escapeHtml(item.name)}</b></td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.size)}</td>
          <td><span class="wb-status ${attachmentStatusClass(item.status)}">${escapeHtml(item.status)}</span></td>
          <td>${escapeHtml(item.source)}</td>
          <td><div class="wb-row-actions">
            ${attachmentUnavailable(item)
              ? `<button type="button" data-attachment-action="source" data-attachment="${item.id}">查看原文</button>`
              : `<button type="button" data-attachment-action="download" data-attachment="${item.id}">下载</button>
            <button type="button" data-attachment-action="preview" data-attachment="${item.id}">预览</button>
            <button type="button" data-attachment-action="library" data-attachment="${item.id}">加入材料库</button>
            <button type="button" data-attachment-action="parse" data-attachment="${item.id}">解析</button>`}
          </div></td>
        </tr>`,
          )
          .join('') : '<tr><td colspan="6"><div class="wb-table-empty"><b>当前通知没有可展示的附件</b><span>可以重新上传截图、PDF，或检查原通知是否包含附件。</span></div></td></tr>'}</tbody>
      </table>
    </div>
  </section>`
}

function sourcesPanel() {
  return `<section class="wb-source-list">
    <div class="wb-panel-title"><div><span>原文依据</span><small>每个结论都能回到公告原文</small></div></div>
    ${ui.currentCase.sources
      .map(
        (source, index) => `<article class="wb-source-card">
      <span class="wb-source-index">${String(index + 1).padStart(2, '0')}</span>
      <div><b>${escapeHtml(source.title)}</b><p>“${escapeHtml(source.quote)}”</p><small>${escapeHtml(ui.currentCase.source)}</small></div>
    </article>`,
      )
      .join('') || '<div class="wb-empty-state"><span>!</span><b>没有返回原文依据</b><p>请检查通知原文或重新解析。</p></div>'}
  </section>`
}

function moduleHeader(kicker, title, description, extra = '') {
  return `<section class="wb-module-header">
    <div>
      <span>${escapeHtml(kicker)}</span>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(description)}</p>
    </div>
    ${extra}
  </section>`
}

function taskStatusLabel(status) {
  const normalized = normalizeDagStatus(status)
  if (normalized === 'active') return '可做'
  if (normalized === 'blocked') return '被阻塞'
  if (normalized === 'missing') return '缺失'
  if (normalized === 'done') return '已完成'
  return status
}

function tasksModule() {
  const stats = dagCounts()
  const tasks = (ui.currentCase.dag?.nodes || [])
    .map((node) => {
      const status = normalizeDagStatus(node.status)
      return {
        ...node,
        status,
        action:
          status === 'active'
            ? '立即执行'
            : status === 'blocked'
              ? '查看卡点'
              : status === 'missing'
                ? '去准备'
                : '查看详情',
      }
    })
  const filters = [
    ['all', '全部'],
    ['active', '可做'],
    ['blocked', '被阻塞'],
    ['missing', '缺失'],
    ['done', '已完成'],
  ]
  const visible = ui.taskFilter === 'all' ? tasks : tasks.filter((task) => task.status === ui.taskFilter)
  return `${moduleHeader(
    '我的任务',
    ui.currentCase.title,
    '按依赖关系排序。被阻塞的任务必须优先处理前置事项。',
    '<button class="wb-btn wb-btn-primary" type="button" data-nav="new">＋ 新建事项</button>',
  )}
  <section class="wb-module-panel">
    <div class="wb-module-stats">
      <div><span>待推进</span><b>${stats.active + stats.blocked + stats.missing}</b><small>其中 ${stats.active} 项可立即执行</small></div>
      <div><span>被阻塞</span><b class="is-amber">${stats.blocked}</b><small>${stats.blocked ? '需要先完成前置步骤' : '当前没有阻塞步骤'}</small></div>
      <div><span>待确认</span><b class="is-red">${ui.pending.size}</b><small>${ui.pending.size ? '请检查材料与字段' : '没有待确认项'}</small></div>
      <div><span>截止时间</span><b>${escapeHtml(fmtDeadline(ui.currentCase.deadline).replace(' ', ' · '))}</b><small>按通知原文核对</small></div>
    </div>
    <div class="wb-filter-row">
      ${filters
        .map(
          ([key, label]) =>
            `<button type="button" data-task-filter="${key}" class="${ui.taskFilter === key ? 'is-active' : ''}">${label}</button>`,
        )
        .join('')}
    </div>
    <div class="wb-task-table">
      ${visible
        .map(
          (task, index) => `<button type="button" class="wb-task-table-row" data-module-task="${task.id}">
            <span class="wb-task-order">${String(index + 1).padStart(2, '0')}</span>
            <span class="wb-task-table-copy"><b>${escapeHtml(task.title)}</b><small>${escapeHtml(task.detail)}</small></span>
            <span class="wb-status ${dagStatusClass(task.status)}">${taskStatusLabel(task.status)}</span>
            <span class="wb-task-source">${escapeHtml(task.source)}</span>
            <span class="wb-task-open">${escapeHtml(task.action)} →</span>
          </button>`,
        )
        .join('')}
      ${visible.length ? '' : '<div class="wb-module-empty">当前筛选下没有任务。</div>'}
    </div>
  </section>`
}

function materialsModule() {
  return `${moduleHeader(
    '材料库',
    '考研报名材料',
    '当前事项关联的全部材料。模板、附件和状态可直接操作。',
    '<button class="wb-btn wb-btn-ghost" type="button" data-upload-hint>＋ 上传材料</button>',
  )}
  <div class="wb-module-content">${materialsPanel()}</div>
  <section class="wb-library-extra">
    <div class="wb-panel-title"><div><span>材料库中的其他文件</span><small>与当前事项无关的文件不会参与核对</small></div></div>
    <div class="wb-library-row"><span class="wb-file-badge">PDF</span><div><b>四级报名照片要求.pdf</b><small>其他考试 · 2026-10-12</small></div><span class="wb-status wb-status-ready">已归档</span></div>
    <div class="wb-library-row"><span class="wb-file-badge is-doc">DOC</span><div><b>奖学金申请书模板.docx</b><small>奖学金 · 2026-10-08</small></div><span class="wb-status wb-status-ready">已归档</span></div>
  </section>`
}

function bigCalendarDays() {
  const cursor = calendarCursor()
  const cells = []
  const startOffset = new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay()
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
  const today = new Date()
  const nowTime = Date.now()
  for (let index = 0; index < startOffset; index += 1) cells.push('<div class="is-empty"></div>')
  for (let day = 1; day <= daysInMonth; day += 1) {
    const events = eventsForDay(cursor, day)
    const isToday =
      today.getFullYear() === cursor.getFullYear() &&
      today.getMonth() === cursor.getMonth() &&
      today.getDate() === day
    const isPast = events.length > 0 && events.every((event) => new Date(event.due_at).getTime() < nowTime)
    cells.push(`<button type="button" class="wb-big-calendar-day ${events.length ? 'has-event' : ''} ${isToday ? 'is-today' : ''} ${isPast ? 'is-overdue' : ''}" data-calendar-day="${day}">
      <span>${day}</span>
      ${events[0] ? `<small>${escapeHtml(events[0].title)}</small>` : ''}
    </button>`)
  }
  return cells.join('')
}

function calendarModule() {
  const cursor = calendarCursor()
  return `${moduleHeader(
    '日历',
    `${cursor.getFullYear()} 年 ${cursor.getMonth() + 1} 月`,
    '当前事项、考试节点和其他重要安排集中展示。',
    '',
  )}
  <div class="wb-calendar-module-grid">
    <section class="wb-big-calendar">
      <div class="wb-big-calendar-head"><button type="button" data-calendar-shift="-1" aria-label="上个月">‹</button><b>${cursor.getFullYear()}年${cursor.getMonth() + 1}月</b><button type="button" data-calendar-shift="1" aria-label="下个月">›</button></div>
      <div class="wb-big-calendar-week"><span>周日</span><span>周一</span><span>周二</span><span>周三</span><span>周四</span><span>周五</span><span>周六</span></div>
      <div class="wb-big-calendar-grid">${bigCalendarDays()}</div>
    </section>
  </div>`
}

function moduleView() {
  if (ui.module === 'tasks') return tasksModule()
  if (ui.module === 'materials') return materialsModule()
  if (ui.module === 'calendar') return calendarModule()
  return ''
}

function centerPanel() {
  if (ui.centerTab === 'materials') return materialsPanel()
  if (ui.centerTab === 'dag') return dagSvg()
  if (ui.centerTab === 'attachments') return attachmentsPanel()
  if (ui.centerTab === 'source') return sourcesPanel()
  return overviewPanel()
}

function rightRail() {
  const agentStatus = ui.analyzing || ui.dagLoading || ui.copilotLoading ? '正在处理当前事项' : '已完成当前事项解析'
  return `<aside class="wb-right-rail">
    <section class="wb-agent-panel">
      <div class="wb-agent-head"><div><span class="wb-agent-pulse"></span><b>Agent</b><small>${agentStatus}</small></div><button class="wb-icon-btn" type="button" data-help aria-label="Agent 使用说明">?</button></div>
      <div class="wb-agent-tabs" role="tablist" aria-label="Agent 面板">
        <button type="button" data-right-tab="trace" aria-selected="${ui.rightTab === 'trace'}" class="${ui.rightTab === 'trace' ? 'is-active' : ''}">轨迹</button>
        <button type="button" data-right-tab="pending" aria-selected="${ui.rightTab === 'pending'}" class="${ui.rightTab === 'pending' ? 'is-active' : ''}">待确认<span class="wb-red-dot">${ui.pending.size}</span></button>
        <button type="button" data-right-tab="calendar" aria-selected="${ui.rightTab === 'calendar'}" class="${ui.rightTab === 'calendar' ? 'is-active' : ''}">日历</button>
      </div>
      <div class="wb-agent-content">${rightContent()}</div>
    </section>
    ${copilotPanel()}
  </aside>`
}

function rightContent() {
  if (ui.rightTab === 'pending') return pendingPanel()
  if (ui.rightTab === 'calendar') return calendarPanel()
  return tracePanel()
}

function tracePanel() {
  return `<div class="wb-trace-list">
    ${ui.currentCase.trace
      .map(
        (
          item,
          index,
        ) => `<details class="wb-trace-item ${item.status === 'pending' ? 'is-pending' : ''}" ${index < 3 ? 'open' : ''}>
      <summary><span class="wb-trace-state">${item.status === 'done' ? '✓' : '…'}</span><span class="wb-trace-title">${escapeHtml(item.title)}</span><span class="wb-trace-time">${escapeHtml(item.duration)}</span></summary>
      <p>${escapeHtml(item.detail)}</p>
    </details>`,
      )
      .join('')}
  </div>`
}

function pendingPanel() {
  const items = ui.currentCase.pending.filter((item) => ui.pending.has(item.id))
  if (!items.length)
    return '<div class="wb-empty-state"><span>✓</span><b>没有待确认事项</b><p>材料与字段均已核对。</p></div>'
  return `<div class="wb-pending-list">
    ${items
      .map(
        (item) => `<article class="wb-pending-card">
      <div class="wb-pending-title"><span></span><b>${escapeHtml(item.title)}</b></div>
      <p>${escapeHtml(item.message)}</p>
      <button type="button" data-confirm-pending="${item.id}">${escapeHtml(item.action)} →</button>
    </article>`,
      )
      .join('')}
  </div>`
}

function calendarPanel() {
  const cursor = calendarCursor()
  const startOffset = new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay()
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
  const today = new Date()
  const nowTime = Date.now()
  const days = []
  for (let i = 0; i < startOffset; i += 1) days.push('<span class="is-muted"></span>')
  for (let day = 1; day <= daysInMonth; day += 1) {
    const events = eventsForDay(cursor, day)
    const isToday =
      today.getFullYear() === cursor.getFullYear() &&
      today.getMonth() === cursor.getMonth() &&
      today.getDate() === day
    const isPast = events.length > 0 && events.every((event) => new Date(event.due_at).getTime() < nowTime)
    days.push(
      `<button type="button" class="${events.length ? 'has-event' : ''} ${isToday ? 'is-today' : ''} ${isPast ? 'is-overdue' : ''}" data-calendar-day="${day}"><span>${day}</span>${events.length ? '<i></i>' : ''}</button>`,
    )
  }
  const monthEvents = timelineEvents().filter((event) => {
    const due = new Date(event.due_at)
    return due.getFullYear() === cursor.getFullYear() && due.getMonth() === cursor.getMonth()
  })
  return `<div class="wb-mini-calendar">
    <div class="wb-calendar-head"><button type="button" data-calendar-shift="-1" aria-label="上个月">‹</button><b>${cursor.getFullYear()}年${cursor.getMonth() + 1}月</b><button type="button" data-calendar-shift="1" aria-label="下个月">›</button></div>
    <div class="wb-calendar-week"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
    <div class="wb-calendar-grid">${days.join('')}</div>
    ${
      monthEvents[0]
        ? `<div class="wb-calendar-note ${new Date(monthEvents[0].due_at).getTime() < Date.now() ? 'is-overdue' : ''}"><span></span>${escapeHtml(calendarDayLabel(monthEvents[0]))}</div>`
        : '<div class="wb-calendar-note is-empty"><span></span>这个月没有截止事项</div>'
    }
  </div>`
}

function copilotPanel() {
  const statusLabel = ui.copilotLoading ? '思考中' : ui.copilotMode === 'fallback' ? '本地导航' : '在线'
  const statusClass = ui.copilotLoading ? 'is-loading' : ui.copilotMode === 'fallback' ? 'is-fallback' : ''
  const citations = (ui.copilotCitations || [])
    .slice(0, 3)
    .map((citation) => citation?.title || citation?.label || citation?.quote || citation?.source_ref?.quote)
    .filter(Boolean)
  return `<section class="wb-copilot-panel">
    <div class="wb-copilot-head"><div class="wb-copilot-avatar">AI</div><div><b>Copilot</b><small>当前事项导航</small></div><span class="wb-live-pill ${statusClass}"><i></i>${statusLabel}</span></div>
    <div class="wb-chat-message ${ui.copilotMode === 'fallback' ? 'is-fallback' : ''}" aria-live="polite" aria-busy="${ui.copilotLoading}">
      ${escapeHtml(ui.copilotMessage)}
      ${ui.copilotLoading ? '<div class="wb-copilot-loading" role="status"><span></span><span></span><span></span><em>正在查看当前事项…</em></div>' : ''}
      ${citations.length ? `<div class="wb-copilot-citations"><b>依据</b>${citations.map((item) => `<span>${escapeHtml(String(item))}</span>`).join('')}</div>` : ''}
    </div>
    <div class="wb-quick-questions">
      <button type="button" data-copilot="materials" ${ui.copilotLoading ? 'disabled' : ''}>材料表在哪里？</button>
      <button type="button" data-copilot="missing" ${ui.copilotLoading ? 'disabled' : ''}>为什么缺成绩单？</button>
      <button type="button" data-copilot="next" ${ui.copilotLoading ? 'disabled' : ''}>下一步先做什么？</button>
      <button type="button" data-copilot="attachment" ${ui.copilotLoading ? 'disabled' : ''}>报名表怎么下载？</button>
    </div>
    <form class="wb-chat-form" id="wbChatForm">
      <input id="wbChatInput" type="text" aria-label="向 Copilot 提问" placeholder="问问当前事项…">
      <button type="submit" aria-label="发送" ${ui.copilotLoading ? 'disabled' : ''}>↑</button>
    </form>
  </section>`
}

function stylePicker() {
  const current = STYLE_OPTIONS.find((item) => item.id === ui.style) || STYLE_OPTIONS[1]
  return `<div class="wb-style-picker">
    <button class="wb-style-trigger" type="button" data-style-toggle aria-expanded="${ui.styleMenuOpen}" aria-haspopup="menu">
      <span class="wb-style-aa" aria-hidden="true">Aa</span>
      <span>${escapeHtml(current.label)}</span>
      <i aria-hidden="true">▾</i>
    </button>
    ${
      ui.styleMenuOpen
        ? `<div class="wb-style-menu" role="menu" aria-label="页面风格选择">
            <div class="wb-style-menu-head"><b>页面风格</b><small>立即切换，自动保存</small></div>
            ${STYLE_OPTIONS.map(
              (
                item,
              ) => `<button type="button" role="menuitemradio" aria-checked="${item.id === ui.style}" data-style="${item.id}" class="${item.id === ui.style ? 'is-active' : ''}">
                <span class="wb-style-preview is-${item.id}"><i></i><i></i><i></i></span>
                <span><b>${escapeHtml(item.label)}</b><small>${escapeHtml(item.description)}</small></span>
                <em>${item.id === ui.style ? '✓' : ''}</em>
              </button>`,
            ).join('')}
          </div>`
        : ''
    }
  </div>`
}

function appearanceToggle() {
  const isNight = ui.appearance === 'night'
  return `<button class="wb-mode-toggle ${isNight ? 'is-night' : 'is-day'}" type="button" data-mode-toggle aria-label="${isNight ? '切换为白天模式' : '切换为夜间模式'}" title="${isNight ? '白天模式' : '夜间模式'}">
    <span class="wb-mode-icon" aria-hidden="true"><i></i></span>
    <span>${isNight ? '夜间' : '白天'}</span>
  </button>`
}

function currentDeadlineDate() {
  const value =
    ui.currentMatter?.deadline?.due_at ||
    ui.currentCase?.deadline ||
    ui.currentCase?.deadlineInfo?.due_at ||
    ''
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/)
  return match?.[1] || '2027-12-08'
}

function advancedToolsDrawer() {
  return `<div class="wb-tools-layer" data-tools-backdrop>
    <aside class="wb-tools-drawer" role="dialog" aria-modal="true" aria-labelledby="wbToolsTitle">
      <header class="wb-tools-head">
        <div><span>省赛能力回归</span><h2 id="wbToolsTitle">高级工具</h2><p>材料追问、通知对比、清单导出与日期核对均连接当前后端。</p></div>
        <button type="button" data-close-tools aria-label="关闭高级工具">×</button>
      </header>
      <div class="wb-tools-tabs" role="tablist" aria-label="高级工具">
        ${ADVANCED_TOOL_TABS.map(
          ([id, label]) => `<button type="button" role="tab" aria-selected="${ui.advancedToolsTab === id}" class="${ui.advancedToolsTab === id ? 'is-active' : ''}" data-tools-tab="${id}">${label}</button>`,
        ).join('')}
      </div>
      <div class="wb-tools-content">
        ${ui.advancedToolsTab === 'compare' ? renderCompareTool() : ui.advancedToolsTab === 'export' ? renderExportTool() : ui.advancedToolsTab === 'date' ? renderDateTool() : renderAskTool()}
      </div>
    </aside>
  </div>`
}

function renderAskTool() {
  const files = ui.askFiles || []
  const result = ui.askResult
  const evidence = result
    ? [...(result.sources || []), ...(result.evidence_chunks || [])].filter(Boolean)
    : []
  const seenEvidence = new Set()
  const uniqueEvidence = evidence.filter((item) => {
    const key = `${item.file_id || ''}:${item.chunk_id || ''}:${item.text || item.quote || item.content || ''}`
    if (seenEvidence.has(key)) return false
    seenEvidence.add(key)
    return true
  })
  const rejected =
    result &&
    (result.found_evidence === false ||
      /未找到|没有找到|无法回答|没有相关/.test(result.answer || ''))
  return `<section class="wb-tool-pane" aria-labelledby="wbAskTitle">
    <div class="wb-tool-intro"><span>材料追问</span><h3 id="wbAskTitle">让回答回到上传材料</h3><p>上传 TXT、Markdown 或 PDF，问题只基于当前会话里的材料回答。</p></div>
    <div class="wb-tool-action-row">
      <label class="wb-btn wb-btn-primary wb-file-button">${ui.askUploading ? '上传解析中…' : '上传材料'}<input type="file" accept=".txt,.md,.pdf" data-ask-file hidden ${ui.askUploading ? 'disabled' : ''}></label>
      <button class="wb-btn wb-btn-ghost" type="button" data-ask-sample ${ui.askUploading ? 'disabled' : ''}>载入示例材料</button>
    </div>
    ${ui.askError ? `<div class="wb-tool-alert" role="alert">${escapeHtml(ui.askError)}</div>` : ''}
    <div class="wb-uploaded-materials">
      ${
        ui.askFilesLoading
          ? '<div class="wb-tool-empty"><span class="wb-spinner"></span><b>正在读取已上传材料</b></div>'
          : files.length
            ? files
                .map(
                  (file) => `<article class="wb-uploaded-file">
                    <span>文</span>
                    <div><b>${escapeHtml(file.filename || file.name || file.file_id)}</b><small>${Number(file.chunk_count || 0)} 个引用片段 · ${file.file_id}</small></div>
                    <button type="button" data-delete-ask-file="${escapeHtml(file.file_id)}" ${ui.askDeleting === file.file_id ? 'disabled' : ''}>${ui.askDeleting === file.file_id ? '删除中' : '删除'}</button>
                  </article>`,
                )
                .join('')
            : '<div class="wb-tool-empty"><b>还没有上传材料</b><p>可以先载入示例材料，上传后在这里查看解析片段。</p></div>'
      }
    </div>
    <form class="wb-tool-form" data-ask-form>
      <label for="wbAskQuestion">向材料提问</label>
      <textarea id="wbAskQuestion" rows="3" data-ask-question placeholder="例如：报名截止时间是什么时候？" ${ui.askAsking ? 'disabled' : ''}>${escapeHtml(ui.askQuestion)}</textarea>
      <button class="wb-btn wb-btn-primary" type="submit" ${ui.askAsking || !files.length ? 'disabled' : ''}>${ui.askAsking ? '正在查找依据…' : '提交问题'}</button>
    </form>
    ${
      ui.askAsking
        ? '<div class="wb-tool-loading" role="status"><span class="wb-spinner"></span><b>正在检索材料并组织回答</b><p>回答会附上可追溯的文件片段。</p></div>'
        : result
          ? `<article class="wb-answer-card ${rejected ? 'is-rejected' : 'is-grounded'}">
              <div class="wb-answer-head"><span>${rejected ? '未找到依据 / 拒答' : '基于材料回答'}</span><i>${escapeHtml(result.mode || 'retrieval')}</i></div>
              <p class="wb-answer-text">${escapeHtml(result.answer || '没有得到明确回答。')}</p>
              ${
                uniqueEvidence.length
                  ? `<div class="wb-answer-sources"><h4>引用来源</h4>${uniqueEvidence
                      .map(
                        (item, index) => `<blockquote><b>${escapeHtml(item.filename || item.file_name || item.file_id || `来源 ${index + 1}`)}</b><small>${escapeHtml(item.chunk_id || `片段 ${index + 1}`)}</small><p>${escapeHtml(item.text || item.quote || item.content || '')}</p></blockquote>`,
                      )
                      .join('')}</div>`
                  : ''
              }
            </article>`
          : ''
    }
  </section>`
}

function renderCompareTool() {
  const result = ui.compareResult
  const diff = result?.diff || {}
  const changes = Array.isArray(diff.changes) ? diff.changes : []
  const affected = Array.isArray(diff.affected_todos) ? diff.affected_todos : []
  const changesText = (item) =>
    typeof item === 'string'
      ? item
      : item?.text || item?.summary || item?.description || JSON.stringify(item)
  const changeType = (item) =>
    String(item?.type || item?.kind || item?.change_type || 'changed').toLowerCase()
  const affectedText = (item) =>
    typeof item === 'string' ? item : item?.title || item?.action || item?.text || JSON.stringify(item)
  const confirmation =
    typeof diff.confirmation_needed === 'string'
      ? diff.confirmation_needed
      : Array.isArray(diff.confirmation_needed)
        ? diff.confirmation_needed.join('、')
        : diff.confirmation_needed
          ? '差异可能影响当前任务，请人工确认'
          : ''
  return `<section class="wb-tool-pane">
    <div class="wb-tool-intro"><span>通知对比</span><h3>看清补充通知改了什么</h3><p>两版通知会生成差异项、受影响待办和需要确认的内容。</p></div>
    <button class="wb-btn wb-btn-ghost wb-sample-button" type="button" data-compare-sample>填充示例</button>
    <div class="wb-compare-inputs">
      <label><span>原通知</span><textarea rows="7" data-compare-old placeholder="粘贴原通知…" ${ui.compareLoading ? 'disabled' : ''}>${escapeHtml(ui.compareOld)}</textarea></label>
      <label><span>补充通知</span><textarea rows="7" data-compare-new placeholder="粘贴补充通知…" ${ui.compareLoading ? 'disabled' : ''}>${escapeHtml(ui.compareNew)}</textarea></label>
    </div>
    <button class="wb-btn wb-btn-primary wb-tool-submit" type="button" data-compare-submit ${ui.compareLoading ? 'disabled' : ''}>${ui.compareLoading ? '正在对比两版通知…' : '开始对比'}</button>
    ${ui.compareError ? `<div class="wb-tool-alert" role="alert">${escapeHtml(ui.compareError)}</div>` : ''}
    ${
      result
        ? diff.has_difference === false
          ? '<div class="wb-tool-empty"><b>两份通知未发现明确差异</b><p>截止时间、材料和待办保持一致。</p></div>'
          : `<div class="wb-diff-result">
              <div class="wb-diff-summary"><b>发现 ${changes.length} 项变化</b><span>${affected.length} 项待办受影响</span></div>
              <div class="wb-change-list">${changes.map((item) => `<div class="wb-change-item is-${escapeHtml(changeType(item))}"><i>${escapeHtml(changeType(item) === 'added' ? '新增' : changeType(item) === 'removed' ? '删除' : '变化')}</i><p>${escapeHtml(changesText(item))}</p></div>`).join('')}</div>
              ${affected.length ? `<div class="wb-affected-list"><h4>受影响待办</h4>${affected.map((item) => `<div><span>!</span>${escapeHtml(affectedText(item))}</div>`).join('')}</div>` : ''}
              ${confirmation ? `<div class="wb-confirm-note"><b>需要确认</b><span>${escapeHtml(confirmation)}</span></div>` : ''}
            </div>`
        : ''
    }
  </section>`
}

function renderExportTool() {
  return `<section class="wb-tool-pane">
    <div class="wb-tool-intro"><span>导出清单</span><h3>先保存，再下载当前清单</h3><p>导出前会先把国赛工作台里的待办与材料状态保存到当前会话。</p></div>
    <article class="wb-export-summary"><span>当前清单</span><b>${escapeHtml(ui.currentCase.title)}</b><p>${ui.currentCase.materials.length} 项材料 · ${ui.currentCase.dag.nodes.length} 个流程节点</p></article>
    <div class="wb-export-actions">
      <button class="wb-btn wb-btn-primary" type="button" data-export-format="csv" ${ui.exportLoading ? 'disabled' : ''}>${ui.exportLoading === 'csv' ? '正在保存并导出…' : '保存并导出 CSV'}</button>
      <button class="wb-btn wb-btn-ghost" type="button" data-export-format="md" ${ui.exportLoading ? 'disabled' : ''}>${ui.exportLoading === 'md' ? '正在保存并导出…' : '保存并导出 Markdown'}</button>
    </div>
    ${ui.exportSaved ? `<div class="wb-export-saved"><b>清单已保存</b><span>版本 ${escapeHtml(ui.exportSaved.version || '-')} · ${escapeHtml(ui.exportSaved.saved_at || '刚刚')}</span></div>` : ''}
    ${ui.exportError ? `<div class="wb-tool-alert" role="alert">${escapeHtml(ui.exportError)}</div>` : ''}
    <div class="wb-tool-note"><b>导出失败时不会下载错误文件</b><p>如果后端返回 JSON 错误，页面会保留提示并允许重试。</p></div>
  </section>`
}

function renderDateTool() {
  const result = ui.dateResult
  const dateValue = ui.dateValue || currentDeadlineDate()
  return `<section class="wb-tool-pane">
    <div class="wb-tool-intro"><span>日期核对</span><h3>检查星期、节假日与建议提前日期</h3><p>默认读取当前 Matter 的截止日期，日期无法解析时会给出后端错误。</p></div>
    <form class="wb-date-form" data-date-form>
      <label><span>待核对日期</span><input type="date" data-date-input value="${escapeHtml(dateValue)}"></label>
      <button class="wb-btn wb-btn-primary" type="submit" ${ui.dateLoading ? 'disabled' : ''}>${ui.dateLoading ? '正在核对…' : '核对日期'}</button>
    </form>
    ${ui.dateError ? `<div class="wb-tool-alert" role="alert">${escapeHtml(ui.dateError)}</div>` : ''}
    ${
      result
        ? `<article class="wb-date-result">
            <div class="wb-date-hero"><span>${escapeHtml(result.weekday || '')}</span><b>${escapeHtml(result.deadline_label || ui.dateValue)}</b><p>${escapeHtml(result.message || '')}</p></div>
            <dl>
              <div><dt>剩余天数</dt><dd>${result.days_left ?? '-'} 天</dd></div>
              <div><dt>日期类型</dt><dd>${result.is_holiday ? `节假日 · ${escapeHtml(result.holiday_name || '')}` : result.is_weekend ? '周末' : '工作日'}</dd></div>
              <div><dt>建议日期</dt><dd>${escapeHtml(result.recommended_date || result.suggested_finish_at || '-')}</dd></div>
              <div><dt>人工确认</dt><dd>${result.needs_manual_confirmation ? '需要' : '不需要'}</dd></div>
            </dl>
            ${result.suggestion ? `<div class="wb-date-suggestion"><b>建议</b><p>${escapeHtml(result.suggestion)}</p></div>` : ''}
            ${result.note ? `<p class="wb-date-note">${escapeHtml(result.note)}</p>` : ''}
          </article>`
        : ''
    }
  </section>`
}

function shiftCalendarMonth(delta) {
  const cursor = calendarCursor()
  ui.calendarMonth = monthKey(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1))
  render()
}

function openCalendarDay(day) {
  const cursor = calendarCursor()
  const events = eventsForDay(cursor, day)
  const nodes = ui.currentCase.dag?.nodes || []
  if (!events.length) {
    showToast(`${cursor.getFullYear()}年${cursor.getMonth() + 1}月${day}日没有截止事项`)
    return
  }
  showToast(events.map(calendarDayLabel).join('；'))
  const target = events.find((event) => nodes.some((node) => node.id === event.id))
  if (target) {
    ui.module = 'workspace'
    ui.centerTab = 'dag'
    ui.selectedNode = target.id
    render()
    scrollPageTop()
  }
}

function openAdvancedTools(tab = 'ask') {
  if (!ui.dateValue) ui.dateValue = currentDeadlineDate()
  ui.advancedToolsOpen = true
  ui.advancedToolsTab = tab
  render()
  window.setTimeout(() => rootRef?.querySelector('[data-close-tools]')?.focus(), 30)
  if (tab === 'ask') refreshAskFiles()
}

function closeAdvancedTools() {
  if (!ui.advancedToolsOpen) return
  ui.advancedToolsOpen = false
  render()
  window.setTimeout(() => rootRef?.querySelector('[data-open-tools]')?.focus(), 30)
}

function switchAdvancedToolsTab(tab) {
  if (!ADVANCED_TOOL_TABS.some(([id]) => id === tab)) return
  ui.advancedToolsTab = tab
  if (tab === 'date' && !ui.dateValue) ui.dateValue = currentDeadlineDate()
  render()
  window.setTimeout(() => rootRef?.querySelector(`[data-tools-tab="${tab}"]`)?.focus(), 30)
  if (tab === 'ask' && !ui.askFilesLoading) refreshAskFiles()
}

async function refreshAskFiles() {
  if (ui.askFilesLoading) return
  ui.askFilesLoading = true
  ui.askError = ''
  render()
  try {
    ui.askFiles = await listFiles()
  } catch (error) {
    ui.askError = userErrorMessage(error, '暂时无法读取已上传材料，请重试。')
  } finally {
    ui.askFilesLoading = false
    render()
  }
}

async function uploadAskMaterial(file) {
  if (!file || ui.askUploading) return
  const allowed = /\.(txt|md|pdf)$/i.test(file.name)
  if (!allowed) {
    ui.askError = '仅支持 TXT、Markdown 或 PDF 材料。'
    render()
    return
  }
  ui.askUploading = true
  ui.askError = ''
  ui.askResult = null
  render()
  try {
    await uploadFile(file)
    ui.askFiles = await listFiles()
    showToast(`材料“${file.name}”上传并解析完成`, 'success')
  } catch (error) {
    ui.askError = userErrorMessage(error, '材料上传失败，请检查文件后重试。')
  } finally {
    ui.askUploading = false
    render()
  }
}

async function deleteAskFile(fileId) {
  if (!fileId || ui.askDeleting) return
  ui.askDeleting = fileId
  ui.askError = ''
  render()
  try {
    await deleteFile(fileId)
    ui.askFiles = await listFiles()
    ui.askResult = null
    showToast('材料已删除', 'success')
  } catch (error) {
    ui.askError = userErrorMessage(error, '删除材料失败，请重试。')
  } finally {
    ui.askDeleting = ''
    render()
  }
}

async function submitAskQuestion() {
  if (ui.askAsking) return
  const question = ui.askQuestion.trim()
  if (!ui.askFiles.length) {
    ui.askError = '请先上传至少一份材料，再提交问题。'
    render()
    return
  }
  if (!question) {
    ui.askError = '请输入要追问的问题。'
    render()
    return
  }
  ui.askAsking = true
  ui.askError = ''
  ui.askResult = null
  render()
  try {
    ui.askResult = await askQuestion({
      question,
      file_ids: ui.askFiles.map((file) => file.file_id).filter(Boolean),
      top_k: 5,
    })
  } catch (error) {
    ui.askError = userErrorMessage(error, '材料追问失败，请重试。')
  } finally {
    ui.askAsking = false
    render()
  }
}

async function runNotificationCompare() {
  if (ui.compareLoading) return
  const oldText = ui.compareOld.trim()
  const newText = ui.compareNew.trim()
  if (!oldText || !newText) {
    ui.compareError = '请同时填写原通知和补充通知。'
    render()
    return
  }
  ui.compareLoading = true
  ui.compareError = ''
  ui.compareResult = null
  render()
  try {
    ui.compareResult = await compareNotifications({
      left: { filename: '原通知', text: oldText },
      right: { filename: '补充通知', text: newText },
    })
  } catch (error) {
    ui.compareError = userErrorMessage(error, '两版通知对比失败，请重试。')
  } finally {
    ui.compareLoading = false
    render()
  }
}

async function exportCurrentPrepareList(format) {
  if (ui.exportLoading) return
  const matterId = ui.currentCase.id || 'matter_current'
  const payload = {
    matter_id: matterId,
    title: ui.currentCase.title,
    todo_list: (ui.currentCase.dag?.nodes || []).map((node) => ({
      todo_id: node.id,
      action: node.title,
      status: node.status,
      source_ref: node.source_ref || null,
    })),
    checked_material_ids: (ui.currentCase.materials || [])
      .filter((material) => material.status === 'prepared')
      .map((material) => material.id),
    confirmed: true,
  }
  ui.exportLoading = format
  ui.exportError = ''
  render()
  try {
    ui.exportSaved = await savePrepareList(payload)
    const download =
      format === 'md'
        ? await exportPrepareListMarkdown(matterId)
        : await exportTasks()
    triggerBlobDownload(download.blob, format === 'md' ? 'tasks.md' : 'tasks.csv')
    showToast(format === 'md' ? '已导出清单 Markdown' : '已导出清单 CSV', 'success')
  } catch (error) {
    ui.exportError =
      error?.backendMessage || userErrorMessage(error, '保存或导出清单失败，请重试。')
  } finally {
    ui.exportLoading = ''
    render()
  }
}

async function runDateCheck() {
  if (ui.dateLoading) return
  const date = (ui.dateValue || '').trim()
  if (!date) {
    ui.dateError = '请选择要核对的日期。'
    render()
    return
  }
  ui.dateLoading = true
  ui.dateError = ''
  ui.dateResult = null
  render()
  try {
    ui.dateResult = await checkDate({ date })
  } catch (error) {
    ui.dateError = userErrorMessage(error, '日期核对失败，请检查输入后重试。')
  } finally {
    ui.dateLoading = false
    render()
  }
}

function render() {
  if (!rootRef) return
  const isCalendarFocus = ui.module === 'calendar'
  rootRef.innerHTML = `<div class="wb-app wb-style-${ui.style} wb-appearance-${ui.appearance}">
    <header class="wb-topbar">
      <button class="wb-brand" type="button" data-nav="home"><span class="wb-brand-mark">不</span><span><b>不漏办</b><small>Triple Y 工作台</small></span></button>
      <nav class="wb-nav" aria-label="主导航">
        <button type="button" class="${ui.module === 'workspace' ? 'is-active' : ''}" data-nav="home">工作台</button>
        <button type="button" class="${ui.module === 'tasks' ? 'is-active' : ''}" data-nav="tasks">我的任务</button>
        <button type="button" class="${ui.module === 'materials' ? 'is-active' : ''}" data-nav="materials">材料库</button>
        <button type="button" class="${ui.module === 'calendar' ? 'is-active' : ''}" data-nav="calendar">日历</button>
      </nav>
      <div class="wb-top-actions">
        ${appearanceToggle()}
        ${stylePicker()}
        <span class="wb-demo-label ${ui.emptyResult ? 'is-empty' : ''}"><i></i>${ui.emptyResult ? '未解析出清单' : ui.apiLive ? '实时接口' : '考研主案例'}</span>
        <button class="wb-btn wb-btn-ghost wb-tools-trigger" type="button" data-open-tools>高级工具</button>
        <button class="wb-btn wb-btn-ghost" type="button" data-nav="new">＋ 新建</button>
        <button class="wb-user-button" type="button" data-user aria-label="个人中心">TY</button>
      </div>
    </header>
    <div class="wb-layout ${isCalendarFocus ? 'is-calendar-focus' : ''}">
      ${isCalendarFocus ? '' : leftRail()}
      <main class="wb-main">
        ${
          ui.module === 'workspace'
            ? `<div class="wb-hero-grid">${composer()}${nextActionCard()}</div>
              ${caseHeader()}
              ${centerTabs()}
              <div class="wb-center-content" id="wbCenterContent">${centerPanel()}</div>`
            : `<div class="wb-module-view" id="wbCenterContent">${moduleView()}</div>`
        }
      </main>
      ${isCalendarFocus ? '' : rightRail()}
    </div>
    ${isCalendarFocus ? '' : `<button class="wb-mobile-agent-link" type="button" data-agent-jump>Agent 与 Copilot${ui.pending.size ? `<span>${ui.pending.size}</span>` : ''}</button>`}
    ${ui.advancedToolsOpen ? advancedToolsDrawer() : ''}
    <input id="wbFallbackUpload" type="file" accept="image/jpeg,image/png,image/webp,.pdf" hidden>
  </div>`
  bind()
}

function bind() {
  if (!rootRef) return
  const styleToggle = rootRef.querySelector('[data-style-toggle]')
  if (styleToggle) {
    styleToggle.onclick = (event) => {
      event.stopPropagation()
      ui.styleMenuOpen = !ui.styleMenuOpen
      render()
    }
  }
  rootRef.querySelectorAll('[data-style]').forEach((button) => {
    button.onclick = (event) => {
      event.stopPropagation()
      ui.style = button.dataset.style
      ui.styleMenuOpen = false
      try {
        localStorage.setItem('triple-y-workbench-style', ui.style)
      } catch {
        // 隐私模式下只在本次会话生效。
      }
      render()
      showToast('页面风格已切换', 'success')
    }
  })
  const modeToggle = rootRef.querySelector('[data-mode-toggle]')
  if (modeToggle) {
    modeToggle.onclick = () => {
      ui.appearance = ui.appearance === 'night' ? 'day' : 'night'
      try {
        localStorage.setItem('triple-y-workbench-appearance', ui.appearance)
      } catch {
        // 隐私模式下只在本次会话生效。
      }
      render()
      showToast(ui.appearance === 'night' ? '已切换到夜间模式' : '已切换到白天模式', 'success')
    }
  }
  rootRef.querySelectorAll('[data-open-tools]').forEach((button) => {
    button.onclick = () => openAdvancedTools('ask')
  })
  rootRef.querySelectorAll('[data-close-tools]').forEach((button) => {
    button.onclick = closeAdvancedTools
  })
  const toolsBackdrop = rootRef.querySelector('[data-tools-backdrop]')
  if (toolsBackdrop) {
    toolsBackdrop.onclick = (event) => {
      if (event.target === toolsBackdrop) closeAdvancedTools()
    }
  }
  rootRef.querySelectorAll('[data-tools-tab]').forEach((button) => {
    button.onclick = () => switchAdvancedToolsTab(button.dataset.toolsTab)
  })
  const askFileInput = rootRef.querySelector('[data-ask-file]')
  if (askFileInput) {
    askFileInput.onchange = () => {
      const file = askFileInput.files?.[0]
      if (file) uploadAskMaterial(file)
      askFileInput.value = ''
    }
  }
  rootRef.querySelectorAll('[data-ask-sample]').forEach((button) => {
    button.onclick = () =>
      uploadAskMaterial(
        new File(
          [`${ASK_SAMPLE_TEXT}\n报名截止时间：2027年12月8日17:00。`],
          '研考报名材料-示例.txt',
          { type: 'text/plain;charset=utf-8' },
        ),
      )
  })
  rootRef.querySelectorAll('[data-delete-ask-file]').forEach((button) => {
    button.onclick = () => deleteAskFile(button.dataset.deleteAskFile)
  })
  const askQuestionInput = rootRef.querySelector('[data-ask-question]')
  if (askQuestionInput) {
    askQuestionInput.oninput = (event) => {
      ui.askQuestion = event.target.value
    }
  }
  const askForm = rootRef.querySelector('[data-ask-form]')
  if (askForm) {
    askForm.onsubmit = (event) => {
      event.preventDefault()
      submitAskQuestion()
    }
  }
  rootRef.querySelectorAll('[data-compare-old]').forEach((input) => {
    input.oninput = (event) => {
      ui.compareOld = event.target.value
    }
  })
  rootRef.querySelectorAll('[data-compare-new]').forEach((input) => {
    input.oninput = (event) => {
      ui.compareNew = event.target.value
    }
  })
  rootRef.querySelectorAll('[data-compare-sample]').forEach((button) => {
    button.onclick = () => {
      ui.compareOld = COMPARE_SAMPLE_LEFT
      ui.compareNew = COMPARE_SAMPLE_RIGHT
      ui.compareResult = null
      ui.compareError = ''
      render()
    }
  })
  rootRef.querySelectorAll('[data-compare-submit]').forEach((button) => {
    button.onclick = runNotificationCompare
  })
  rootRef.querySelectorAll('[data-export-format]').forEach((button) => {
    button.onclick = () => exportCurrentPrepareList(button.dataset.exportFormat)
  })
  rootRef.querySelectorAll('[data-date-input]').forEach((input) => {
    input.oninput = (event) => {
      ui.dateValue = event.target.value
    }
  })
  const dateForm = rootRef.querySelector('[data-date-form]')
  if (dateForm) {
    dateForm.onsubmit = (event) => {
      event.preventDefault()
      runDateCheck()
    }
  }
  rootRef.querySelectorAll('[data-center-tab]').forEach((button) => {
    button.onclick = () => {
      ui.centerTab = button.dataset.centerTab
      ui.highlightedMaterial = ''
      ui.highlightedAttachment = ''
      render()
      scrollCenter()
    }
  })
  rootRef.querySelectorAll('[data-right-tab]').forEach((button) => {
    button.onclick = () => {
      if (button.dataset.rightTab === 'calendar') {
        ui.module = 'calendar'
        render()
        scrollPageTop()
        return
      }
      ui.rightTab = button.dataset.rightTab
      render()
    }
  })
  rootRef.querySelectorAll('[data-nav]').forEach((button) => {
    button.onclick = () => handleNav(button.dataset.nav)
  })
  rootRef.querySelectorAll('[data-next-action]').forEach((button) => {
    button.onclick = () => openNextAction()
  })
  rootRef.querySelectorAll('[data-material]').forEach((button) => {
    button.onclick = () => {
      ui.userSelectedMaterialId = button.dataset.material
      jumpTo('materials', button.dataset.material)
    }
  })
  rootRef.querySelectorAll('[data-material-action]').forEach((button) => {
    button.onclick = () => {
      ui.userSelectedMaterialId = button.dataset.materialAction
      handleMaterialAction(button.dataset.materialAction)
    }
  })
  rootRef.querySelectorAll('[data-toggle-prepared]').forEach((button) => {
    button.onclick = () => togglePrepared(button.dataset.togglePrepared)
  })
  rootRef.querySelectorAll('[data-toggle-node-done]').forEach((button) => {
    button.onclick = () => toggleNodeDone(button.dataset.toggleNodeDone)
  })
  rootRef.querySelectorAll('[data-simulate-gap]').forEach((button) => {
    button.onclick = () => toggleSimulateGap()
  })
  rootRef.querySelectorAll('[data-dag-scenario]').forEach((button) => {
    button.onclick = () => activateDagScenario(button.dataset.dagScenario)
  })
  rootRef.querySelectorAll('[data-restore-dag-scenario]').forEach((button) => {
    button.onclick = () => restoreDagScenario()
  })
  rootRef.querySelectorAll('[data-dag-view]').forEach((button) => {
    button.onclick = () => switchDagView(button.dataset.dagView)
  })
  rootRef.querySelectorAll('[data-center-tab-jump]').forEach((button) => {
    button.onclick = () => jumpTo(button.dataset.centerTabJump)
  })
  rootRef.querySelectorAll('[data-download]').forEach((button) => {
    button.onclick = () => downloadTemplate(button.dataset.download)
  })
  rootRef.querySelectorAll('[data-source]').forEach((button) => {
    button.onclick = () => openSource(button.dataset.source)
  })
  rootRef.querySelectorAll('[data-attachment-action]').forEach((button) => {
    button.onclick = () => handleAttachmentAction(button.dataset.attachmentAction, button.dataset.attachment)
  })
  rootRef.querySelectorAll('[data-node]').forEach((node) => {
    const open = () => {
      ui.selectedNode = node.dataset.node
      render()
    }
    node.addEventListener('click', open)
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        open()
      }
    })
  })
  rootRef.querySelectorAll('[data-confirm-pending]').forEach((button) => {
    button.onclick = () => {
      ui.pending.delete(button.dataset.confirmPending)
      ui.copilotMessage = '已记录确认结果。当前只剩一项材料需要补齐。'
      showToast('确认已保存', 'success')
      render()
    }
  })
  rootRef.querySelectorAll('[data-copilot]').forEach((button) => {
    button.onclick = () => {
      if (!ui.copilotLoading) runCopilot(button.dataset.copilot)
    }
  })
  rootRef.querySelectorAll('[data-refresh-dag]').forEach((button) => {
    button.onclick = retryDagValidation
  })
  rootRef.querySelectorAll('[data-open-input-source]').forEach((button) => {
    button.onclick = () => {
      if (/^https?:\/\//i.test(ui.input.trim())) window.open(ui.input.trim(), '_blank', 'noopener')
    }
  })
  const chatForm = rootRef.querySelector('#wbChatForm')
  if (chatForm) {
    chatForm.onsubmit = (event) => {
      event.preventDefault()
      if (ui.copilotLoading) return
      const input = rootRef.querySelector('#wbChatInput')
      const value = input.value.trim()
      if (!value) return
      input.value = ''
      runCopilotQuestion(value)
    }
  }
  rootRef.querySelectorAll('[data-load-case]').forEach((button) => {
    button.onclick = loadKaoyanCase
  })
  rootRef.querySelectorAll('[data-demo-url]').forEach((button) => {
    button.onclick = () => {
      ui.input = 'http://10.182.145.251:8008/demo/notice/%E8%80%83%E7%A0%94%E6%8A%A5%E5%90%8D'
      ui.linkPreview = true
      ui.urlPreviewData = URL_PREVIEW
      render()
      rootRef.querySelector('#wbInput')?.focus()
      refreshUrlPreview(ui.input.trim())
    }
  })
  const input = rootRef.querySelector('#wbInput')
  if (input) {
    input.oninput = (event) => {
      ui.input = event.target.value
      clearTimeout(urlInputTimer)
      urlInputTimer = setTimeout(() => {
        const next = /^https?:\/\/\S+/i.test(ui.input.trim())
        if (next !== ui.linkPreview) {
          ui.linkPreview = next
          render()
          rootRef.querySelector('#wbInput')?.focus()
          if (next) refreshUrlPreview(ui.input.trim())
        }
      }, 320)
    }
  }
  rootRef.querySelectorAll('[data-analyze]').forEach((button) => {
    button.onclick = () => {
      const text = ui.input.trim()
      const isUrl = /^https?:\/\/\S+/i.test(text)
      ui.linkPreview = isUrl
      runAnalysis(isUrl ? 'url' : 'text')
    }
  })
  rootRef.querySelectorAll('[data-read-url]').forEach((button) => {
    button.onclick = () => runAnalysis('url')
  })
  rootRef.querySelectorAll('[data-upload-hint]').forEach((button) => {
    button.onclick = () => rootRef.querySelector('#wbFallbackUpload')?.click()
  })
  const fallbackUpload = rootRef.querySelector('#wbFallbackUpload')
  if (fallbackUpload) {
    fallbackUpload.onchange = () => {
      const file = fallbackUpload.files?.[0]
      if (file) runFileAnalysis(file)
    }
  }
  rootRef.querySelectorAll('[data-retry-analysis]').forEach((button) => {
    button.onclick = () => {
      const text = ui.input.trim()
      const isUrl = /^https?:\/\/\S+/i.test(text)
      ui.linkPreview = isUrl
      runAnalysis(isUrl ? 'url' : 'text')
    }
  })
  rootRef.querySelectorAll('[data-voice]').forEach((button) => {
    button.addEventListener('pointerdown', startVoice)
    button.addEventListener('pointerup', finishVoice)
    button.addEventListener('pointerleave', finishVoice)
  })
  rootRef.querySelectorAll('[data-voice-retry]').forEach((button) => {
    button.onclick = () => {
      ui.voiceState = 'idle'
      ui.voiceNote = ''
      render()
    }
  })
  rootRef.querySelectorAll('[data-focus-input]').forEach((button) => {
    button.onclick = () => {
      ui.voiceState = 'idle'
      render()
      rootRef.querySelector('#wbInput')?.focus()
    }
  })
  rootRef.querySelectorAll('[data-open-calendar]').forEach((button) => {
    button.onclick = () => {
      ui.module = 'calendar'
      render()
      scrollPageTop()
    }
  })
  rootRef.querySelectorAll('[data-placeholder-case]').forEach((button) => {
    button.onclick = () => showToast('该事项为辅助示例，当前演示聚焦考研报名')
  })
  rootRef.querySelectorAll('[data-case-more]').forEach((button) => {
    button.onclick = () => showToast('更多操作：导出材料表、复制事项编号、归档')
  })
  rootRef.querySelectorAll('[data-user]').forEach((button) => {
    button.onclick = () => showToast('个人中心：Triple Y 演示账号')
  })
  rootRef.querySelectorAll('[data-agent-jump]').forEach((button) => {
    button.onclick = () => {
      if (ui.module !== 'workspace') {
        ui.module = 'workspace'
        render()
      }
      scrollElementIntoView('.wb-agent-panel', { behavior: 'smooth', block: 'start' })
    }
  })
  rootRef.querySelectorAll('[data-help]').forEach((button) => {
    button.onclick = openHelp
  })
  rootRef.querySelectorAll('[data-calendar-day]').forEach((button) => {
    button.onclick = () => openCalendarDay(Number(button.dataset.calendarDay))
  })
  rootRef.querySelectorAll('[data-calendar-shift]').forEach((button) => {
    button.onclick = () => shiftCalendarMonth(Number(button.dataset.calendarShift))
  })
  rootRef.querySelectorAll('[data-task-filter]').forEach((button) => {
    button.onclick = () => {
      ui.taskFilter = button.dataset.taskFilter
      render()
    }
  })
  rootRef.querySelectorAll('[data-module-task]').forEach((button) => {
    button.onclick = () => {
      ui.module = 'workspace'
      ui.centerTab = 'dag'
      ui.selectedNode = button.dataset.moduleTask
      render()
      scrollPageTop()
    }
  })
}

function handleNav(nav) {
  if (nav === 'home') {
    ui.module = 'workspace'
    ui.centerTab = 'overview'
    ui.rightTab = 'trace'
    render()
    scrollPageTop()
    return
  }
  if (nav === 'tasks') {
    ui.module = 'tasks'
    render()
    scrollPageTop()
    return
  }
  if (nav === 'materials') {
    ui.module = 'materials'
    ui.highlightedMaterial = ''
    render()
    scrollPageTop()
    return
  }
  if (nav === 'calendar') {
    ui.module = 'calendar'
    render()
    scrollPageTop()
    return
  }
  if (nav === 'new') {
    ui.module = 'workspace'
    ui.centerTab = 'overview'
    ui.input = ''
    ui.linkPreview = false
    render()
    rootRef.querySelector('#wbInput')?.focus()
  }
}

async function refreshUrlPreview(url) {
  if (!url) return
  ui.apiLoading = true
  ui.apiError = ''
  render()
  try {
    const data = await loadUrlPreview(url)
    ui.urlPreviewData = data
  } catch (error) {
    ui.urlPreviewData = null
    ui.apiError = userErrorMessage(error, '网页预览失败，请改用截图或 PDF。')
  } finally {
    ui.apiLoading = false
    render()
  }
}

const COPILOT_QUESTIONS = {
  materials: '材料表在哪里？',
  missing: '为什么缺材料？',
  next: '下一步先做什么？',
  attachment: '报名表怎么下载？',
}

function localCopilotResult(question, fallbackKey = '') {
  const quickFallback = COPILOT_ACTIONS[fallbackKey]
  if (quickFallback) {
    return {
      answer: quickFallback.response,
      actions: [
        { type: 'open_panel', panel: quickFallback.panel },
        ...(quickFallback.highlight
          ? [
              {
                type: quickFallback.panel === 'attachments' ? 'open_attachment' : 'highlight_field',
                panel: quickFallback.panel,
                id: quickFallback.highlight,
              },
            ]
          : []),
      ],
      citations: [],
    }
  }
  const requiredNodes = (ui.currentCase.dag?.nodes || []).filter((node) => node.required)
  const doneRequired = requiredNodes.filter((node) => normalizeDagStatus(node.status) === 'done')
  const blocked = (ui.currentCase.dag?.nodes || []).filter(
    (node) => normalizeDagStatus(node.status) === 'blocked',
  )
  if (/dag|流程|规则|依赖/.test(question)) {
    return {
      answer: `DAG 会检查必办节点覆盖、依赖闭包和时序约束。当前必办节点完成 ${doneRequired.length}/${requiredNodes.length}，${blocked.length ? `被阻塞节点包括：${blocked.map((node) => node.title).join('、')}。` : '暂时没有阻塞节点。'}`,
      actions: [],
      citations: [],
    }
  }
  if (/完成|标记|勾选/.test(question)) {
    return {
      answer: '材料行可以点“标记已准备”；DAG 节点详情可以点“标记该步骤完成”。如果前置未完成，系统会提示先完成哪个步骤。',
      actions: [],
      citations: [],
    }
  }
  if (/总结|概括|通知讲什么/.test(question)) {
    const materials = (ui.currentCase.materials || []).filter(
      (material) => normalizeMaterialStatus(material.status) !== 'ready',
    )
    return {
      answer: `${ui.currentCase.title || '当前通知'}，截止 ${fmtDeadline(ui.currentCase.deadline)}。当前下一步是“${ui.currentCase.nextAction?.title || '暂无'}”。${materials.length ? `仍待处理材料：${materials.slice(0, 3).map((item) => item.name).join('、')}。` : '当前材料已全部准备。'}`,
      actions: [],
      citations: [],
    }
  }
  if (/材料|在哪/.test(question)) {
    const materialId = ui.userSelectedMaterialId || ''
    return {
      answer: materialId
        ? '已定位到你选中的材料。'
        : '材料都在“材料”Tab，可以直接查看状态、模板和来源。',
      actions: [
        { type: 'open_panel', panel: 'materials' },
        ...(materialId ? [{ type: 'highlight_field', panel: 'materials', id: materialId }] : []),
      ],
      citations: [],
    }
  }
  if (/附件|下载|报名表/.test(question)) {
    const fallback = COPILOT_ACTIONS.attachment
    return { answer: fallback.response, actions: [{ type: 'open_panel', panel: 'attachments' }], citations: [] }
  }
  if (/下一步|先做|卡/.test(question)) {
    return {
      answer: `下一步建议：${ui.currentCase.nextAction?.title || '当前没有可执行步骤'}。原因：${ui.currentCase.nextAction?.reason || '当前事项已处理完成。'}`,
      actions: ui.currentCase.nextAction?.nodeId
        ? [
            { type: 'open_panel', panel: 'dag' },
            { type: 'highlight_field', panel: 'dag', id: ui.currentCase.nextAction.nodeId },
          ]
        : [],
      citations: [],
    }
  }
  const fallback = COPILOT_ACTIONS[fallbackKey] || null
  return {
    answer: fallback?.response || '我暂时没有找到明确答案。你可以问当前通知的总结、下一步、材料或 DAG 规则。',
    actions: fallback
      ? [{ type: 'open_panel', panel: fallback.panel }]
      : [],
    citations: [],
  }
}

async function runCopilotQuestion(question, fallbackKey = '') {
  if (ui.copilotLoading) return
  const normalizedQuestion = question.trim()
  if (!normalizedQuestion) return
  ui.copilotLoading = true
  ui.copilotMode = 'loading'
  ui.copilotMessage = '正在查看当前事项的材料、流程和原文依据…'
  ui.copilotCitations = []
  render()
  try {
    const data = await loadAssistant(normalizedQuestion, {
      page: 'matter',
      matter: ui.currentMatter,
      selected_material_id: ui.userSelectedMaterialId || '',
      attachments: ui.currentCase.attachments,
      done_node_ids: ui.doneNodeIds || [],
    })
    if (!data?.answer?.trim()) throw new Error('empty assistant answer')
    ui.copilotMessage = data.answer
    ui.copilotCitations = data.citations || []
    ui.copilotMode = 'ready'
    applyAssistantActions(data.actions || [])
  } catch {
    const fallback = localCopilotResult(normalizedQuestion, fallbackKey)
    applyAssistantActions(fallback.actions)
    ui.copilotMessage = fallback.answer
    ui.copilotCitations = fallback.citations
    ui.copilotMode = 'fallback'
  }
  ui.copilotLoading = false
  render()
  if (ui.centerTab !== 'dag') scrollCenter()
  requestAnimationFrame(() => scrollElementIntoView('.is-highlighted', { block: 'center', behavior: 'smooth' }))
}

function runCopilot(key) {
  return runCopilotQuestion(COPILOT_QUESTIONS[key] || COPILOT_QUESTIONS.materials, key)
}

function applyAssistantActions(actions) {
  if (!actions.length) return
  const panelAction = actions.find((action) => action.type === 'open_panel')
  if (panelAction?.panel === 'tasks') {
    ui.module = 'tasks'
    return
  }
  if (panelAction?.panel === 'input') {
    ui.module = 'workspace'
    ui.centerTab = 'overview'
    return
  }
  if (panelAction?.panel) {
    ui.module = 'workspace'
    ui.centerTab = panelAction.panel
  }
  actions.forEach((action) => {
    if (action.type === 'highlight_field') {
      if (action.panel === 'materials') ui.highlightedMaterial = action.id
      if (action.panel === 'attachments') ui.highlightedAttachment = action.id
      if (action.panel === 'dag' && action.id) ui.selectedNode = action.id
    }
    if (action.type === 'open_attachment') {
      ui.centerTab = 'attachments'
      ui.highlightedAttachment = action.id
    }
  })
}

function jumpTo(panel, highlight = '') {
  ui.module = 'workspace'
  ui.centerTab = panel
  ui.highlightedMaterial = panel === 'materials' ? highlight : ''
  ui.highlightedAttachment = panel === 'attachments' ? highlight : ''
  render()
  scrollCenter()
  requestAnimationFrame(() => scrollElementIntoView('.is-highlighted', { block: 'center', behavior: 'smooth' }))
}

function openNextAction() {
  const action = ui.currentCase.nextAction
  ui.module = 'workspace'
  if (action.nodeId) {
    ui.centerTab = 'dag'
    ui.selectedNode = action.nodeId
    render()
    scrollCenter()
    return
  }
  if (action.materialId) {
    jumpTo('materials', action.materialId)
  }
}

function scrollCenter() {
  scrollElementIntoView('.wb-center-content', { behavior: 'smooth', block: 'start' })
}

function scrollPageTop() {
  try {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch {
    // jsdom 等非浏览器环境不支持窗口滚动。
  }
}

function scrollElementIntoView(selector, options) {
  const element = rootRef?.querySelector(selector)
  if (typeof element?.scrollIntoView !== 'function') return
  element.scrollIntoView(options)
}

async function runAnalysis(source) {
  if (ui.analyzing) return
  const text = ui.input.trim()
  if (!text) {
    showToast('先粘贴通知或网页链接')
    rootRef.querySelector('#wbInput')?.focus()
    return
  }
  ui.analyzing = true
  ui.analysisLabel =
    source === 'url' ? '正在读取网页、提取附件并解析 Matter…' : '正在调用通知解析接口并生成 Matter…'
  ui.apiError = ''
  ui.copilotMessage =
    source === 'url' ? '正在读取网页并发现附件，稍后会把卡点整理出来。' : '正在整理通知，稍后会把卡点整理出来。'
  render()
  try {
    const result = source === 'url' ? await loadUrlMatter(text, BASE_CASE) : await loadTextMatter(text, BASE_CASE)
    const hasContent = await applyMatterResult(result)
    ui.apiError = ''
    if (hasContent) {
      ui.copilotMessage = '真实接口已返回 Matter。下一步、材料、DAG 和 Agent 轨迹均已更新。'
      showToast('真实接口解析完成', 'success')
    } else {
      ui.copilotMessage = '已读取网页，但这次没有解析出材料和流程。可以重新解析或改用截图/PDF。'
      showToast('已读取网页，但未解析出清单', 'error')
    }
  } catch (error) {
    const message = userErrorMessage(
      error,
      source === 'url' ? '网页读取失败，请改用截图或 PDF。' : '通知解析失败，请重试。',
    )
    ui.apiLive = false
    ui.apiError = message
    ui.copilotMessage = `当前仍展示演示案例。${message}`
    showToast(message, 'error')
  } finally {
    ui.analyzing = false
    ui.analysisLabel = ''
    ui.centerTab = 'overview'
    render()
  }
}

async function runFileAnalysis(file) {
  if (!file || ui.analyzing) return
  ui.analyzing = true
  ui.analysisLabel = '正在上传文件并调用解析接口…'
  ui.apiError = ''
  ui.copilotMessage = '正在上传并解析截图/PDF，输入内容不会丢失。'
  render()
  try {
    const result = await loadLocalMatter(file, BASE_CASE)
    const hasContent = await applyMatterResult(result)
    ui.copilotMessage = hasContent
      ? '文件解析完成，已切换为真实 Matter。'
      : '文件已读取，但这次没有解析出材料和流程。'
    showToast(hasContent ? '文件解析完成' : '文件已读取，但未解析出清单', hasContent ? 'success' : 'error')
  } catch (error) {
    const message = userErrorMessage(error, '文件解析失败，请改用文字输入或重新上传。')
    ui.apiLive = false
    ui.apiError = message
    ui.copilotMessage = `当前仍展示演示案例。${message}`
    showToast(message, 'error')
  } finally {
    ui.analyzing = false
    ui.analysisLabel = ''
    ui.centerTab = 'overview'
    render()
  }
}

async function applyMatterResult(result) {
  resetDagScenarioState()
  ui.currentMatter = result.matter
  const preparedCase = applyPreparedOverrides(result.caseData)
  ui.currentCase = preparedCase
  const initialDoneNodeIds = preparedCase.dag.nodes
    .filter((node) => node.status === 'done')
    .map((node) => node.id)
  ui.doneNodeIds = loadDoneNodeIds(result.matter?.id || preparedCase.id || 'demo', initialDoneNodeIds)
  ui.emptyResult = preparedCase.materials.length === 0 && preparedCase.dag.nodes.length === 0
  ui.apiLive = !ui.emptyResult
  ui.apiError = ''
  ui.calendarMonth = ''
  ui.dagLoading = true
  ui.dagNotice = ''
  ui.userSelectedMaterialId = ''
  ui.pending = new Set(preparedCase.pending.map((item) => item.id))
  ui.simulateGap = false
  ui.gapSnapshot = {}
  ui.selectedNode = preparedCase.nextAction.nodeId || preparedCase.dag.nodes[0]?.id || ''
  render()
  if (ui.emptyResult) {
    ui.dagLoading = false
    render()
    return false
  }
  try {
    const dag = await loadDag(result.matter, ui.doneNodeIds)
    if (dag.uiNodes.length) {
      applyDagSnapshot(dag)
    } else {
      ui.dagNotice = '后端没有返回流程节点，当前展示通知中可直接识别的步骤。'
      recomputeNextAction()
    }
  } catch {
    ui.dagNotice = 'DAG 校验暂时失败，当前保留通知中提取到的流程。'
    recomputeNextAction()
  } finally {
    ui.dagLoading = false
    render()
  }
  return true
}

async function retryDagValidation() {
  if (ui.dagLoading || !ui.currentMatter) return
  ui.dagLoading = true
  ui.dagNotice = ''
  render()
  try {
    const dag = await loadDag(ui.currentMatter, ui.doneNodeIds)
    if (!dag.uiNodes.length) throw new Error('empty dag')
    applyDagSnapshot(dag)
    showToast('流程校验已更新', 'success')
  } catch {
    ui.dagNotice = '仍未获取到流程节点，请稍后重试或检查通知内容。'
    showToast(ui.dagNotice, 'error')
  } finally {
    ui.dagLoading = false
    render()
  }
}

async function startVoice() {
  if (['starting', 'recording', 'transcribing'].includes(ui.voiceState)) return
  voiceStopRequested = false
  ui.voiceState = 'starting'
  ui.voiceNote = ''
  render()
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    ui.voiceState = 'error'
    ui.voiceNote = '当前浏览器无法录音。'
    render()
    return
  }
  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    voiceChunks = []
    voiceRecorder = new MediaRecorder(voiceStream)
    voiceRecorder.ondataavailable = (event) => {
      if (event.data?.size) voiceChunks.push(event.data)
    }
    voiceRecorder.onstop = transcribeRecordedVoice
    voiceRecorder.start()
    ui.voiceState = 'recording'
    render()
    if (voiceStopRequested) finishVoice()
  } catch (error) {
    ui.voiceState = 'error'
    ui.voiceNote = error?.name === 'NotAllowedError' ? '麦克风权限未开启。' : '无法启动录音。'
    render()
  }
}

function finishVoice() {
  if (ui.voiceState === 'starting') {
    voiceStopRequested = true
    return
  }
  if (ui.voiceState !== 'recording' || !voiceRecorder) return
  ui.voiceState = 'transcribing'
  render()
  voiceRecorder.stop()
}

async function transcribeRecordedVoice() {
  voiceStream?.getTracks().forEach((track) => track.stop())
  const mime = voiceRecorder?.mimeType || 'audio/webm'
  const blob = new Blob(voiceChunks, { type: mime })
  const extension = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm'
  const file = new File([blob], `voice.${extension}`, { type: mime })
  try {
    if (!file.size) throw new Error('音频为空')
    const data = await loadAsr(file)
    if (!data.transcript) throw new Error('未识别到文字')
    ui.input = data.transcript
    ui.linkPreview = false
    ui.voiceState = 'success'
    ui.voiceNote = `已插入转写文本（${data.language || '中文'}）。`
    ui.copilotMessage = '语音已转成文字。你可以直接开始整理，或者继续修改。'
  } catch (error) {
    ui.voiceState = 'error'
    ui.voiceNote = error?.backendMessage || error?.message || '语音转写失败。'
  } finally {
    voiceRecorder = null
    voiceStream = null
    voiceChunks = []
    render()
  }
}

async function activateDagScenario(scenarioId) {
  if (ui.dagScenarioLoading || ui.dagScenario === scenarioId) return
  const spec = DAG_SCENARIOS.find((item) => item.id === scenarioId)
  if (!spec) return
  const faultNode = (ui.currentCase.dag?.nodes || []).find((node) =>
    spec.keywords.some((keyword) => node.title.includes(keyword)),
  )
  if (!faultNode) {
    ui.dagNotice = '当前事项没有“居住证/社保/工作证明”节点，现场场景适用于考研主案例。'
    showToast('当前事项不适用现场场景', 'error')
    render()
    return
  }
  ui.dagScenarioBaseNodes = (ui.currentCase.dag?.nodes || []).map((node) => ({
    ...node,
    dependencies: [...(node.dependencies || [])],
  }))
  ui.dagScenarioBaseEdges = (ui.currentCase.dag?.edges || []).map((edge) => [...edge])
  ui.dagScenario = scenarioId
  ui.dagScenarioLoading = true
  ui.dagDiagnostics = null
  ui.dagScenarioAffectedIds = []
  ui.dagPetriData = null
  ui.dagView = 'dag'
  ui.simulateGap = false
  ui.gapSnapshot = {}
  ui.dagNotice = ''
  render()
  let dag = null
  try {
    dag = await loadDagScenario(ui.currentMatter, ui.doneNodeIds, scenarioId)
  } catch (error) {
    const errorDetails = [
      error?.code,
      error?.backendMessage,
      error?.message,
      error?.cause?.errorCode,
      error?.cause?.backendMessage,
    ]
      .filter(Boolean)
      .join(' ')
    if (/DAG_SCENARIO_NOT_FOUND|当前\s*Matter\s*没有找到.*对应|没有找到.*对应.*节点/i.test(errorDetails)) {
      resetDagScenarioState()
      ui.dagNotice = '当前事项没有该现场场景所需的资格材料节点，现场场景适用于考研主案例。'
      showToast('当前事项不适用该现场场景', 'error')
      render()
      return
    }
    dag = buildLocalScenarioResult(scenarioId)
    ui.dagNotice = '后端场景接口暂不可用，当前展示同结构本地计算。'
  }
  if (dag?.uiNodes?.length) {
    applyScenarioSnapshot(dag)
    showToast(`${spec.label}已运行，故障沿依赖链逐级传播`, 'success')
  } else {
    resetDagScenarioState()
    ui.dagNotice = `当前 Matter 没有找到“${spec.label}”需要核验的节点。`
    showToast('当前流程无法运行该场景', 'error')
  }
  ui.dagScenarioLoading = false
  render()
}

async function restoreDagScenario() {
  if (!ui.dagScenario || ui.dagScenarioLoading) return
  ui.dagScenarioLoading = true
  render()
  try {
    const dag = await loadDag(ui.currentMatter, ui.doneNodeIds)
    if (dag.uiNodes?.length) applyDagSnapshot(dag)
    else applyLocalDoneNodeState()
  } catch {
    applyLocalDoneNodeState()
    ui.dagNotice = '常规 DAG 接口暂不可用，当前使用本地完成状态重新计算。'
  }
  resetDagScenarioState()
  ui.dagScenarioLoading = false
  render()
  showToast('流程已还原，红黄绿状态重新计算', 'success')
}

async function switchDagView(view) {
  if (!['dag', 'petri'].includes(view) || ui.dagView === view) return
  ui.dagView = view
  if (view !== 'petri') {
    render()
    return
  }
  ui.dagPetriLoading = true
  render()
  try {
    ui.dagPetriData = await loadDagPetri(ui.currentMatter, ui.doneNodeIds, ui.dagScenario)
  } catch {
    ui.dagPetriData = buildLocalPetriData()
    ui.dagNotice = 'Petri 接口暂不可用，当前展示根据同一 DAG 生成的本地映射。'
  } finally {
    ui.dagPetriLoading = false
    render()
  }
}

function toggleSimulateGap() {
  if (ui.dagScenario) resetDagScenarioState()
  const nodes = ui.currentCase.dag?.nodes || []
  const target =
    nodes.find((node) => node.title.includes('网上确认')) ||
    nodes.find((node) => node.id === 'n4') ||
    nodes[3]
  if (!target) return
  if (!ui.simulateGap) {
    ui.gapSnapshot = {
      nodeId: target.id,
      wasDone: (ui.doneNodeIds || []).includes(target.id),
    }
    ui.doneNodeIds = (ui.doneNodeIds || []).filter((id) => id !== target.id)
    ui.simulateGap = true
    ui.selectedNode = target.id
    applyLocalDoneNodeState()
    showToast('已模拟漏掉“网上确认”，系统标出缺失的必办节点', 'success')
  } else {
    if (ui.gapSnapshot.wasDone && !ui.doneNodeIds.includes(ui.gapSnapshot.nodeId)) {
      ui.doneNodeIds = [...ui.doneNodeIds, ui.gapSnapshot.nodeId]
    }
    applyLocalDoneNodeState()
    ui.simulateGap = false
    ui.gapSnapshot = {}
    showToast('已还原流程状态')
  }
  render()
}

function applyLocalDoneNodeState() {
  const done = new Set(ui.doneNodeIds)
  const nodes = ui.currentCase.dag?.nodes || []
  ui.currentCase = {
    ...ui.currentCase,
    dag: {
      ...ui.currentCase.dag,
      nodes: nodes.map((node) => {
        if (done.has(node.id)) return { ...node, status: 'done', rawStatus: 'done', blockedReason: '' }
        const dependencies = node.dependencies || []
        const blocked = dependencies.some((dependencyId) => !done.has(dependencyId))
        return {
          ...node,
          status: blocked ? 'blocked' : 'ready',
          rawStatus: blocked ? 'blocked' : 'ready',
          blockedReason: blocked ? node.blockedReason || '前置步骤尚未完成' : '',
        }
      }),
    },
  }
  recomputeNextAction()
}

async function toggleNodeDone(id) {
  if (ui.dagScenario) {
    showToast('请先还原现场场景，再修改节点完成状态', 'error')
    return
  }
  const node = ui.currentCase.dag?.nodes?.find((item) => item.id === id)
  if (!node) return
  const done = new Set(ui.doneNodeIds)
  if (done.has(id)) {
    done.delete(id)
  } else {
    const dependencies = node.dependencies || []
    const missing = dependencies.filter((dependencyId) => !done.has(dependencyId))
    if (missing.length) {
      const titles = missing.map(
        (dependencyId) => ui.currentCase.dag.nodes.find((item) => item.id === dependencyId)?.title || dependencyId,
      )
      showToast(`请先完成前置：${titles.join('、')}`, 'error')
      return
    }
    done.add(id)
    for (const materialId of node.materialIds || []) {
      const material = ui.currentCase.materials.find((item) => item.id === materialId)
      if (material) {
        material.status = 'prepared'
        savePreparedOverride(material)
      }
    }
  }
  ui.doneNodeIds = [...done]
  saveDoneNodeIds()
  applyLocalDoneNodeState()
  render()
  if (!ui.currentMatter) return
  try {
    const dag = await loadDag(ui.currentMatter, ui.doneNodeIds)
    if (dag.uiNodes.length) applyDagSnapshot(dag)
    showToast(done.has(id) ? '步骤已完成，后续依赖已更新' : '已撤销步骤完成状态', 'success')
  } catch {
    showToast('状态已在本地更新，DAG 在线校验暂不可用')
  } finally {
    render()
  }
}

function materialActionButton(item) {
  const status = normalizeMaterialStatus(item.status)
  if (status === 'blocked') {
    return `<button class="wb-row-action" type="button" disabled title="前置材料尚未完成">前置未完成</button>`
  }
  if (status === 'ready') {
    return `<button class="wb-row-action" type="button" data-toggle-prepared="${item.id}">撤销准备</button>`
  }
  return `<button class="wb-row-action" type="button" data-toggle-prepared="${item.id}">标记已准备</button>`
}

async function togglePrepared(id) {
  const material = ui.currentCase.materials.find((item) => item.id === id)
  if (!material) return
  const status = normalizeMaterialStatus(material.status)
  if (status === 'blocked') {
    showToast('前置材料尚未完成，暂不能标记', 'error')
    return
  }
  if (status === 'ready') {
    material.status = 'pending'
    showToast(`已撤销「${material.name}」的准备状态`)
  } else {
    material.status = 'prepared'
    showToast(`已标记「${material.name}」为已准备`, 'success')
  }
  savePreparedOverride(material)
  const relatedNode = (ui.currentCase.dag?.nodes || []).find((node) =>
    (node.materialIds || []).includes(material.id),
  )
  if (relatedNode) {
    const isDone = (ui.doneNodeIds || []).includes(relatedNode.id)
    const shouldBeDone = normalizeMaterialStatus(material.status) === 'ready'
    if (isDone !== shouldBeDone) {
      await toggleNodeDone(relatedNode.id)
      return
    }
  }
  recomputeNextAction()
  render()
}

function handleMaterialAction(id) {
  const material = ui.currentCase.materials.find((item) => item.id === id)
  if (!material) return
  const status = normalizeMaterialStatus(material.status)
  if (status === 'missing' && material.template) {
    downloadTemplate(id)
    return
  }
  if (status === 'blocked') {
    ui.centerTab = 'dag'
    ui.selectedNode =
      ui.currentCase.dag.nodes.find((node) => node.title.includes('确认'))?.id || ui.currentCase.dag.nodes[0]?.id || ''
    render()
    scrollCenter()
    return
  }
  if (status === 'confirm') {
    ui.rightTab = 'pending'
    render()
    showToast('已定位到待确认事项')
    return
  }
  showToast(`${material.name}已打开`)
}

async function downloadTemplate(id) {
  const material = ui.currentCase.materials.find((item) => item.id === id)
  if (!material) return
  const attachment = ui.currentCase.attachments.find((item) => item.id === material.template_attachment_id)
  if (!attachment) {
    showToast('后端没有返回对应模板附件')
    return
  }
  await downloadAttachmentToDisk(attachment)
}

function openSource(source) {
  const sources = ui.currentCase.sources || []
  if (!sources.length) {
    showToast('当前事项没有可展示的原文依据')
    return
  }
  let mask = document.getElementById('wbSourceMask')
  if (!mask) {
    mask = document.createElement('div')
    mask.id = 'wbSourceMask'
    mask.className = 'mask'
    mask.innerHTML = `<div class="modal wb-source-modal">
      <div class="modal-kicker">原文依据</div>
      <h3>公告中的依据</h3>
      <div class="wb-source-quote" id="wbSourceQuote"></div>
      <div class="modal-foot"><button class="btn btn-primary" id="wbSourceClose" type="button">我知道了</button></div>
    </div>`
    document.body.appendChild(mask)
    mask.querySelector('#wbSourceClose').onclick = () => closeModal(mask)
  }
  const sourceItem =
    sources.find((item) => item.title.includes(source) || item.quote.includes(source)) || sources[0]
  mask.querySelector('#wbSourceQuote').innerHTML =
    `<b>${escapeHtml(sourceItem.title)}</b><p>“${escapeHtml(sourceItem.quote)}”</p><small>${escapeHtml(ui.currentCase.source)}</small>`
  openModal(mask, { initialFocus: '#wbSourceClose' })
}

function handleAttachmentAction(action, id) {
  const attachment = ui.currentCase.attachments.find((item) => item.id === id)
  if (!attachment) return
  if (action === 'download') {
    downloadAttachmentToDisk(attachment)
    return
  }
  if (action === 'preview') {
    previewAttachment(attachment)
    return
  }
  if (action === 'library') {
    showToast('已加入材料库', 'success')
    return
  }
  if (action === 'source') {
    openOriginalAttachment(attachment)
    return
  }
  const attachmentId = attachment.attachment_id || attachment.id
  ui.copilotMessage = `正在解析 ${attachment.name}。解析完成后会更新材料状态。`
  render()
  loadAttachmentParse(attachmentId)
    .then((metadata) => {
      const attachments = ui.currentCase.attachments.map((item) =>
        item.id === id
          ? {
              ...item,
              fetch_status: metadata.fetch_status || item.fetch_status,
              parse_status: metadata.parse_status || 'parsed',
              status: metadata.parse_status === 'parsed' ? '已解析' : item.status,
            }
          : item,
      )
      ui.currentCase = { ...ui.currentCase, attachments }
      ui.apiError = ''
      showToast('附件解析完成', 'success')
      render()
    })
    .catch((error) => {
      ui.apiError = userErrorMessage(error, '附件解析失败，请稍后重试。')
      showToast(ui.apiError, 'error')
      render()
    })
}

function attachmentUnavailable(attachment) {
  return (
    !attachment.download_url ||
    ['failed', 'blocked', 'too_large', 'only_link'].includes(attachment.fetch_status) ||
    Boolean(attachment.error)
  )
}

function openOriginalAttachment(attachment) {
  if (!attachment.attachment_url) {
    showToast('附件下载失败，后端未提供原链接')
    return
  }
  window.open(attachment.attachment_url, '_blank', 'noopener')
  showToast('受控下载不可用，已打开仅原链接')
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function downloadAttachmentToDisk(attachment) {
  if (attachmentUnavailable(attachment)) {
    openOriginalAttachment(attachment)
    return
  }
  try {
    const blob = await loadAttachmentBlob(attachment.attachment_id || attachment.id)
    triggerBlobDownload(blob, attachment.name)
    showToast('附件已下载', 'success')
  } catch (error) {
    const message = userErrorMessage(error, '附件下载失败，请改用原链接。')
    showToast(message, 'error')
    openOriginalAttachment(attachment)
  }
}

async function previewAttachment(attachment) {
  if (attachmentUnavailable(attachment)) {
    openOriginalAttachment(attachment)
    return
  }
  if (!attachment.mime?.includes('pdf') && !attachment.mime?.startsWith('image/')) {
    await downloadAttachmentToDisk(attachment)
    return
  }
  try {
    const blob = await loadAttachmentBlob(attachment.attachment_id || attachment.id)
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    showToast(userErrorMessage(error, '附件预览失败，请改用原链接。'), 'error')
    openOriginalAttachment(attachment)
  }
}

function openHelp() {
  let mask = document.getElementById('wbHelpMask')
  if (!mask) {
    mask = document.createElement('div')
    mask.id = 'wbHelpMask'
    mask.className = 'mask'
    mask.innerHTML = `<div class="modal wb-help-modal">
      <div class="modal-kicker">快速上手</div>
      <h3>从通知到下一步，只需三步</h3>
      <ol class="wb-help-list">
        <li><b>输入通知或链接</b><span>可以粘贴文字、导入网页，也可以按住说话。</span></li>
        <li><b>看下一步和卡点</b><span>首屏只给你一个主动作，点击直接跳到对应材料。</span></li>
        <li><b>问 Copilot</b><span>它会打开材料、附件或 DAG，并高亮相关字段。</span></li>
      </ol>
      <div class="modal-foot"><button class="btn btn-primary" id="wbHelpClose" type="button">开始使用</button></div>
    </div>`
    document.body.appendChild(mask)
    mask.querySelector('#wbHelpClose').onclick = () => closeModal(mask)
  }
  openModal(mask, { initialFocus: '#wbHelpClose' })
}

export function renderWorkbench(mount) {
  rootRef = mount
  if (!bound) {
    bound = true
    document.addEventListener('click', (event) => {
      if (!ui.styleMenuOpen) return
      if (event.target instanceof Element && event.target.closest('.wb-style-picker')) return
      ui.styleMenuOpen = false
      render()
    })
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      if (ui.advancedToolsOpen) {
        event.preventDefault()
        closeAdvancedTools()
        return
      }
      if (!ui.styleMenuOpen) return
      ui.styleMenuOpen = false
      render()
    })
    window.addEventListener('online', () => {
      if (ui.voiceState === 'error') {
        ui.voiceState = 'idle'
        render()
      }
    })
  }
  render()
}
