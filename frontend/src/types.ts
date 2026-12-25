export interface Profile {
  account: string
  nick: string
  color: string
  avatarUrl: string
}

export interface TaskStep {
  id: number
  title: string
  done: boolean
}

export interface Task {
  id: number
  title: string
  date: string
  done: boolean
  doneAt?: string
  desc?: string
  note?: string
  sourceText?: string
  generated?: boolean
  todo_id?: string
  source_ref?: unknown
  isDemo?: boolean
  steps?: TaskStep[]
  [key: string]: unknown
}

export interface AnalysisResult {
  id?: string
  matter_id?: string
  title?: string
  enabled_sections?: string[]
  deadline?: {
    due_at?: string
    start_at?: string
    end_at?: string
  }
  todo_list?: Array<{
    action?: string
    title?: string
    name?: string
    due_at?: string
    status?: string
    todo_id?: string
    source_ref?: unknown
  }>
  step_list?: AnalysisResult['todo_list']
  workflow_trace?: unknown[]
  [key: string]: unknown
}

export interface SourceRef {
  quote: string
  doc_id?: string
  page?: number
  chunk_id?: string
  char_start?: number
  char_end?: number
}

export interface UrlPreviewAttachment {
  attachment_id: string
  attachment_name: string
  attachment_type?: string
  attachment_url?: string
  download_url?: string
  mime?: string
  size?: number
  sha256?: string
  fetch_status?: 'pending' | 'downloaded' | 'failed' | 'blocked' | 'too_large'
  parse_status?: 'not_started' | 'parsed' | 'failed' | 'unsupported'
  is_template?: boolean
  material_id?: string
  error?: string | null
  source_ref?: SourceRef
}

export interface UrlPreviewData {
  url?: string
  final_url?: string
  title: string
  site?: string
  domain?: string
  excerpt?: string
  text?: string
  fetched_at?: string
  updated_at?: string
  updatedAt?: string
  attachment_count?: number
  attachmentCount?: number
  requires_login?: boolean
  attachments: UrlPreviewAttachment[]
}

export interface AnalyzeUrlData {
  matter: AnalysisResult
  source_meta: {
    url: string
    title: string
    fetched_at: string
    content_hash: string
  }
  attachments: UrlPreviewAttachment[]
  trace?: unknown[]
}

export type AttachmentMeta = UrlPreviewAttachment & {
  attachment_id: string
  attachment_name: string
  fetch_status?: 'pending' | 'downloaded' | 'failed' | 'blocked' | 'too_large'
  parse_status?: 'not_started' | 'parsed' | 'failed' | 'unsupported'
  error?: string | null
}

export interface DagNodeWire {
  id?: string
  node_id?: string
  title: string
  status: 'done' | 'ready' | 'active' | 'blocked' | 'missing' | 'pending' | 'not_started'
  required?: boolean
  dependencies?: Array<string | { step_id?: string; node_id?: string; from?: string; source?: string }>
  depends_on?: Array<string | { step_id?: string; node_id?: string; from?: string; source?: string }>
  material_ids?: string[]
  materialIds?: string[]
  material_id?: string
  due_at?: string
  dueAt?: string
  not_before?: string
  notBefore?: string
  order?: number
  blocked_reason?: string
  blockedReason?: string
  detail?: string
  source?: string
  source_ref?: SourceRef
  scenario_state?: 'blocked' | 'removed' | ''
  scenario_reason?: string
  scenario_fault?: boolean
  removed?: boolean
}

export interface DagInfeasibleNode {
  node_id: string
  title: string
  kind: 'blocked' | 'removed'
  reason: string
}

export interface DagAffectedPath {
  from: string
  to: string
  path: string[]
  titles: string[]
  rule: string
}

export interface DagCheckData {
  is_valid: boolean
  nodes: DagNodeWire[]
  edges: Array<{ from?: string; to?: string; source?: string; target?: string; type?: string }>
  violations: Array<{ rule: string; node_id?: string; id?: string; message?: string }>
  next_action: { node_id?: string; title?: string; reason?: string } | null
  infeasible_subset?: DagInfeasibleNode[]
  affected_paths?: DagAffectedPath[]
  explanation?: string
  scenario?: {
    blocked?: string[]
    removed?: string[]
    id?: string
    label?: string
    description?: string
    fault_id?: string
    target_id?: string
  }
}

export interface DagScenario {
  id: string
  label: string
  description: string
}

export interface DagPetriData {
  places: Array<{ id: string; label: string; tokens: number }>
  transitions: Array<{
    id: string
    label: string
    inputs: string[]
    outputs: string[]
    required: boolean
    status: string
    scenario_reason?: string
  }>
  arcs: Array<{ from: string; to: string }>
  marking: Record<string, number>
}

export interface ProvincialUploadedFile {
  file_id: string
  filename?: string
  name?: string
  chunk_count?: number
  size?: number
}

export interface ProvincialAskSource {
  file_id?: string
  filename?: string
  file_name?: string
  chunk_id?: string
  text?: string
  quote?: string
  content?: string
  score?: number
}

export interface ProvincialAskResult {
  answer?: string
  mode?: string
  found_evidence?: boolean
  sources?: ProvincialAskSource[]
  evidence_chunks?: ProvincialAskSource[]
}

export interface ProvincialCompareResult {
  diff?: {
    has_difference?: boolean
    changes?: Array<Record<string, unknown> & { type?: string; text?: string }>
    affected_todos?: Array<Record<string, unknown> | string>
    confirmation_needed?: boolean | string[] | string
    deadline?: Record<string, unknown>
    materials?: Record<string, unknown>
  }
  left?: { matter?: AnalysisResult }
  right?: { matter?: AnalysisResult }
}

export interface ProvincialDateResult {
  message?: string
  weekday?: string
  days_left?: number
  deadline_label?: string
  is_weekend?: boolean
  is_holiday?: boolean
  holiday_name?: string
  suggestion?: string
  recommended_date?: string
  needs_manual_confirmation?: boolean
  note?: string
  suggested_finish_at?: string
}

export interface AssistantAction {
  type: 'open_panel' | 'highlight_field' | 'open_attachment'
  panel?: 'materials' | 'attachments' | 'dag' | 'tasks' | 'input'
  id?: string
  label?: string
}

export interface AssistantData {
  answer: string
  citations: unknown[]
  actions: AssistantAction[]
  found: boolean
  suggested_questions: string[]
}

export type Matter = AnalysisResult

export interface ApiEnvelope<T> {
  success: boolean
  data?: T
  error?: string | ApiErrorDetail | null
  error_code?: string
  request_id?: string
}

export interface ApiErrorDetail {
  code?: string
  message?: string
  details?: unknown
  request_id?: string
}

export interface ApiErrorPayload {
  error?: string | ApiErrorDetail | null
  error_code?: string
  request_id?: string
}

export type AnalysisStageKey = 'preparing' | 'upload' | 'extract' | 'llm' | 'schema' | 'date' | 'complete'

export type ActiveTab = 'doing' | 'done' | 'history'

export interface AppState {
  profile: Profile
  tasks: Task[]
  analyzing: boolean
  analyzeError: import('./errors.ts').AppError | null
  analyzeResult: AnalysisResult | null
  resultIsDemo: boolean
  resultFromImage?: boolean
  activeTab: ActiveTab
  focusDate?: string
  analysisStage: AnalysisStageKey
  analysisSlow: boolean
  analysisNotice: string
  compareMatter?: AnalysisResult | null
  comparePreviewTodo?: unknown[]
  onUpdate?: ((keys: string[]) => void) | null
}
