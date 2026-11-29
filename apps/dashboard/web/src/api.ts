import type {
  ActivityEvent,
  EnrichedCandidate,
  LabSummary,
  MetadataSummary,
  ProjectWorkbench,
  ReviewQueue,
  WorkspaceSnapshot,
} from './types'

export class ApiError extends Error {
  status: number
  code: string
  requestId?: string

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message)
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

let csrfToken = ''

export function setCsrfToken(token: string) {
  csrfToken = token
}

function makeRequestId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 14)
  return `${prefix}-${rand}`
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options?.headers ?? {}),
    },
  })
  const text = await res.text()
  let parsed: any = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  if (!res.ok) {
    const err = parsed?.error
    throw new ApiError(
      res.status,
      err?.code ?? `http_${res.status}`,
      err?.message ?? `Request failed (${res.status})`,
      err?.request_id,
    )
  }
  return parsed as T
}

async function postJson<T>(url: string, payload: Record<string, unknown>, reqPrefix: string): Promise<T> {
  if (!csrfToken) {
    const lab = await fetchLab()
    csrfToken = lab.csrf_token
  }
  return request<T>(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-OAL-Token': csrfToken,
    },
    body: JSON.stringify({
      request_id: makeRequestId(reqPrefix),
      ...payload,
    }),
  })
}

export async function fetchLab(checkLlama = false): Promise<LabSummary> {
  const lab = await request<LabSummary>(`/api/v1/lab${checkLlama ? '?check_llama=1' : ''}`)
  if (lab.csrf_token) setCsrfToken(lab.csrf_token)
  return lab
}

export function fetchWorkspace(): Promise<WorkspaceSnapshot> {
  return request<WorkspaceSnapshot>('/api/v1/workspace')
}

export function fetchDiscovery(params?: { q?: string; domain?: string }): Promise<{ items: EnrichedCandidate[]; nextCursor: string | null }> {
  const qs = new URLSearchParams({ enriched: '1', limit: '100' })
  if (params?.q) qs.set('q', params.q)
  if (params?.domain) qs.set('domain', params.domain)
  return request(`/api/v1/discovery?${qs.toString()}`)
}

export function fetchMetadata(domain: string): Promise<MetadataSummary> {
  return request(`/api/v1/metadata/${encodeURIComponent(domain)}`)
}

export function refreshMetadata(domain: string): Promise<MetadataSummary> {
  return postJson(`/api/v1/metadata/${encodeURIComponent(domain)}/refresh`, {}, 'meta')
}

export function fetchProjectWorkbench(projectId: string): Promise<ProjectWorkbench> {
  return request(`/api/v1/projects/${encodeURIComponent(projectId)}/workbench`)
}

export function fetchReviews(): Promise<ReviewQueue> {
  return request('/api/v1/reviews')
}

export function fetchActivity(limit = 100): Promise<{ items: ActivityEvent[] }> {
  return request(`/api/v1/activity?limit=${limit}`)
}

export function createProject(input: {
  title: string
  domain: string
  question: string
  actor: string
}): Promise<{ id: string; revision: number }> {
  return postJson('/api/v1/projects', input, 'create')
}

export function triageCandidate(
  candidateId: string,
  input: {
    decision: 'deferred' | 'declined'
    actor: string
    reason: string
    sha256: string
    triage_revision: number
  },
): Promise<any> {
  return postJson(`/api/v1/discovery/${encodeURIComponent(candidateId)}/triage`, input, 'triage')
}

export function acceptCandidate(
  candidateId: string,
  input: {
    actor: string
    reason: string
    sha256: string
    triage_revision: number
    checks: { source: string; novelty: string; data_rights: string; validation: string }
  },
): Promise<{ id: string }> {
  return postJson(`/api/v1/discovery/${encodeURIComponent(candidateId)}/accept`, input, 'accept')
}

export function submitStageArtifact(
  projectId: string,
  input: { revision: number; actor: string; content: Record<string, unknown> },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/submit`, input, 'submit')
}

export function decideGate(
  projectId: string,
  input: {
    revision: number
    actor: string
    decision: 'accepted' | 'changes_requested' | 'paused' | 'rejected'
    reason: string
    outcome?: string
  },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/decide`, input, 'decide')
}

export function reviseStage(
  projectId: string,
  input: { revision: number; actor: string; stage: string; reason: string; question?: string },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/revise`, input, 'revise')
}

export function runAnalysis(
  projectId: string,
  input: {
    revision: number
    actor: string
    method: 'fixture' | 'camels-run' | 'camels-eval-reserved' | string
    confirm_reserved_once?: boolean
    reserved_sha256?: string | null
  },
): Promise<{
  id: string
  revision: number
  stage: string
  status: string
  evaluation?: { id: string | null; status: string; error: string | null }
  [key: string]: any
}> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/analyze`, input, 'analyze')
}

export function recordReproduction(
  projectId: string,
  input: {
    revision: number
    actor: string
    report: {
      reproducer: string
      analysis_record_id: string
      method_sha256: string
      dataset_sha256: string
      independent_data: boolean
      outcome: 'reproduced' | 'partially_reproduced' | 'failed' | 'contradictory'
      metrics: Record<string, number>
      notes: string
    }
  },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/reproductions`, input, 'repro')
}

export function invokeRoleSuggestion(
  projectId: string,
  input: {
    revision: number
    actor: string
    role: string
    local_model?: string | null
    retry_of?: string | null
  },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/suggest`, input, 'suggest')
}

export function approveLocalExport(
  projectId: string,
  input: { revision: number; actor: string; reason: string; rights_checked: true },
): Promise<any> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/approve-export`, input, 'approve-export')
}

export function exportLocalBundle(
  projectId: string,
  input: { revision: number },
): Promise<{ path: string; sha256: string; bytes: number; scope: string; kind?: string }> {
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/export`, input, 'export')
}
