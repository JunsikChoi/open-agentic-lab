import type {
  ActivityEvent,
  ArxivSnapshot,
  CustomDomainDefinition,
  DomainRegistry,
  EnrichedCandidate,
  EvaluationReport,
  ImportedPublicBriefResult,
  LabSummary,
  MetadataSummary,
  ProjectWorkbench,
  ProviderSettings,
  PublicManifestPreviewResult,
  ReviewQueue,
  SynthesisRun,
  SynthesizedCandidate,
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

export function makeRequestId(prefix: string): string {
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

async function postJson<T>(
  url: string,
  payload: Record<string, unknown>,
  reqPrefix: string | null,
): Promise<T> {
  if (!csrfToken) {
    const lab = await fetchLab()
    csrfToken = lab.csrf_token
  }
  const bodyObj =
    reqPrefix !== null
      ? {
          request_id: makeRequestId(reqPrefix),
          ...payload,
        }
      : payload
  return request<T>(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-OAL-Token': csrfToken,
    },
    body: JSON.stringify(bodyObj),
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

export function fetchDomains(): Promise<DomainRegistry> {
  return request<DomainRegistry>('/api/v1/domains')
}

export function registerDomain(input: {
  id: string
  label_en: string
  label_ko?: string
  description: string
  default_query: string
  arxiv_categories: string[]
  actor: string
  rationale?: string
  safety_attestation: boolean
  revision: number
  request_id?: string
}): Promise<CustomDomainDefinition> {
  return postJson('/api/v1/domains', input, 'domain')
}

export function fetchPapers(params?: { domain?: string; limit?: number }): Promise<{ items: ArxivSnapshot[] }> {
  const qs = new URLSearchParams()
  if (params?.domain) qs.set('domain', params.domain)
  if (params?.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return request(`/api/v1/papers${suffix}`)
}

export function fetchPaperSnapshot(snapshotId: string): Promise<ArxivSnapshot> {
  return request(`/api/v1/papers/${encodeURIComponent(snapshotId)}`)
}

export function searchArxivPapers(input: {
  domain: string
  query?: string | null
  max_results: number
  categories?: string[] | null
  sort: 'relevance' | 'submitted' | 'updated'
}): Promise<ArxivSnapshot> {
  return postJson('/api/v1/papers/search', input, null)
}

export function synthesizeDiscovery(input: {
  domain: string
  snapshot_id: string
  arxiv_ids?: string[] | null
  focus?: string | null
  provider: 'mock' | 'llama.cpp' | 'openai_compat'
  model?: string | null
  actor: string
  request_id?: string
}): Promise<SynthesisRun> {
  return postJson('/api/v1/discovery/synthesize', input, 'synth')
}

export function fetchSynthesizedDiscovery(domain?: string): Promise<{
  items: SynthesizedCandidate[]
  runs: SynthesisRun[]
}> {
  const qs = domain ? `?domain=${encodeURIComponent(domain)}` : ''
  return request(`/api/v1/discovery/synthesized${qs}`)
}

export function triageSynthesizedCandidate(
  candidateId: string,
  input: {
    decision: 'deferred' | 'declined'
    actor: string
    reason: string
    sha256: string
    triage_revision: number
  },
): Promise<any> {
  return postJson(`/api/v1/discovery/synthesized/${encodeURIComponent(candidateId)}/triage`, input, 'synth-triage')
}

export function acceptSynthesizedCandidate(
  candidateId: string,
  input: {
    actor: string
    reason: string
    sha256: string
    triage_revision: number
    checks: { source: string; novelty: string; data_rights: string; validation: string }
  },
): Promise<{ id: string }> {
  return postJson(`/api/v1/discovery/synthesized/${encodeURIComponent(candidateId)}/accept`, input, 'synth-accept')
}

export function fetchProviderSettings(): Promise<ProviderSettings> {
  return request<ProviderSettings>('/api/v1/settings/provider')
}

export function saveProviderSettings(input: {
  actor: string
  expected_revision?: number | null
  endpoint_url?: string | null
  allow_remote?: boolean | null
  default_model?: string | null
  max_project_calls?: number | null
  max_role_calls?: number | null
  timeout_seconds?: number | null
  api_key_env?: string | null
}): Promise<ProviderSettings> {
  return postJson('/api/v1/settings/provider', input, 'provider-cfg')
}

export function runOfflineEvaluation(): Promise<EvaluationReport> {
  return postJson('/api/v1/evaluation/run', {}, null)
}

export function importPublicBrief(brief: Record<string, unknown>): Promise<ImportedPublicBriefResult> {
  return postJson('/api/v1/interchange/import-brief', { brief }, null)
}

export function buildPublicManifestPreview(
  projectId: string,
  input: {
    revision: number
    manifest_id: string
    title: string
    rights_statement: string
    candidate_id?: string | null
    domain?: string | null
    question?: string | null
  },
): Promise<PublicManifestPreviewResult> {
  const payload: Record<string, unknown> = {
    revision: input.revision,
    manifest_id: input.manifest_id,
    title: input.title,
    rights_statement: input.rights_statement,
  }
  if (input.candidate_id) payload.candidate_id = input.candidate_id
  if (input.domain) payload.domain = input.domain
  if (input.question) payload.question = input.question
  return postJson(`/api/v1/projects/${encodeURIComponent(projectId)}/public-manifest`, payload, null)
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
    method: 'fixture' | 'camels-run' | 'camels-eval-reserved' | 'variable-stars-run' | 'variable-stars-eval-reserved' | string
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
    provider?: 'mock' | 'llama.cpp' | 'openai_compat' | null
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
