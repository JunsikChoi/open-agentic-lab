export type Lang = 'ko' | 'en'
export type Theme = 'light' | 'dark'

export interface LocalizedText {
  en: string
  ko: string
}

export interface RoleSpec {
  id: string
  stage: string
  input_stage: string
  mock_model: string
  instruction: string
}

export interface LabSummary {
  name: string
  mode: string
  api_version: number
  schema_version: number
  data_dir: string
  domains: string[]
  stages: string[]
  outcomes: string[]
  review_checks: string[]
  feasibility_criteria: string[]
  roles: RoleSpec[]
  quotas: {
    max_project_calls: number
    max_role_calls: number
    max_suggestion_chars: number
  }
  llama_server: {
    checked: boolean
    reachable: boolean | null
    endpoint: string
    http_status?: number
  }
  csrf_token: string
}

export interface ObservationPeriod {
  role: string
  site: LocalizedText
  start: string
  end: string
  observed_days: number | null
  expected_days: number | null
}

export interface LinkedProject {
  id: string
  title: string
  basis: 'candidate' | 'manifest' | 'candidate_and_manifest'
}

export interface WorkspaceInput {
  id: string
  candidate_id: string
  domain: string
  title: LocalizedText
  state: 'prepared' | 'missing' | 'invalid' | 'unavailable'
  source_url: string
  source_title: string
  license: string
  units: string
  sha256: string
  bytes: number
  periods: ObservationPeriod[]
  projects: LinkedProject[]
  analysis_run_count: number | null
  triage_decision: string | null
  next_action: string
}

export interface WorkspaceProject {
  id: string
  title: string
  domain: string
  question: string
  revision: number
  stage: string
  status: string
  updated_at: string
  next_action: string
}

export interface WorkspaceManifest {
  project_id: string
  project_title: string
  record_id: string
  identifier: string | null
  units: string | null
  kind: string | null
  revision: number
  accepted: boolean
}

export interface WorkspaceRun {
  record_id: string
  project_id: string
  project_title: string
  kind: 'analysis' | 'agent'
  role: string
  status: string
  created_at: string
  provider: string | null
  model: string | null
  evidence_class: string | null
}

export interface WorkspaceSnapshot {
  schema_version: 1
  projects: WorkspaceProject[]
  inputs: WorkspaceInput[]
  manifests: WorkspaceManifest[]
  runs: WorkspaceRun[]
  counts: {
    projects: number
    awaiting_review: number
    prepared_inputs: number
    unlinked_prepared_inputs: number
    runs: number
  }
}

export interface BriefText {
  title: string
  question: string
  summary: string
  known_gap: string
  validation: string
  resource_estimate: string
  uncertainty: string
  source_title: string
  source_status: string
  score_label: string
}

export interface TriageEntry {
  revision: number
  decision: 'accepted' | 'deferred' | 'declined'
  actor: string
  rationale: string
  created_at: string
  project_id: string | null
  checks?: Record<string, string> | null
}

export interface EnrichedCandidate extends BriefText {
  id: string
  domain: string
  status: string
  source_url: string
  source_id: string
  source_date: string
  data_url: string
  additional_data_urls: string[]
  score: number
  criteria: Record<string, number>
  revision: number
  sha256: string
  catalogued_on: string
  localized: { en: BriefText; ko: BriefText }
  triage_history: TriageEntry[]
  triage_revision: number
  triage_status: 'unreviewed' | 'accepted' | 'deferred' | 'declined'
  linked_project_ids: string[]
}

export interface MetadataSummary {
  source: string
  domain: string
  query: string
  requested_query: string
  status: 'empty' | 'fresh' | 'stale' | 'unavailable'
  snapshot_revision: number | null
  fetched_at: string | null
  items: { doi: string; title: string | null; year: number | null }[]
  skipped: number | null
  response_sha256: string | null
  last_error: string | null
  last_attempt_at: string | null
  next_refresh_at: string | null
  novelty: string
}

export interface LabRecord {
  id: string
  project_id: string
  revision: number
  kind: string
  payload: Record<string, any>
  sha256: string
  created_at: string
  standing?: string
}

export interface StageState {
  id: string
  index: number
  gate: string | null
  artifact_kind: string | null
  state: string
  active_record_id: string | null
  accepted_record_id: string | null
}

export interface AnalysisMethodStatus {
  id: 'fixture' | 'camels-run' | string
  method_id: string
  label_en: string
  label_ko: string
  eligible: boolean
  reason: string | null
  evidence_class: string
}

export type ClaimType = 'descriptive' | 'predictive' | 'causal' | 'novelty' | 'methodological'
export type ClaimStatus = 'supported' | 'qualified' | 'contradicted' | 'insufficient'

export interface ClaimRecordSummary {
  id: string
  kind: string | null
  stage?: string
  label?: string
  revision?: number
  sha256?: string
  standing: string
  evidence_class?: string | null
  status?: string | null
}

export interface StructuredClaim {
  id: string
  text: string
  claim_type: ClaimType | string | null
  evidence_ids: string[]
  counter_evidence_ids: string[]
  status: ClaimStatus | string | null
  limitations: string | null
  source?: 'claims' | 'legacy_claim' | string
  manuscript_record_id?: string
  evidence_records?: ClaimRecordSummary[]
  counter_evidence_records?: ClaimRecordSummary[]
}

export type ReproductionOutcome = 'reproduced' | 'partially_reproduced' | 'failed' | 'contradictory'

export interface ReproductionReport {
  id: string
  revision: number
  created_at: string
  sha256: string
  actor: string
  reproducer: string
  analysis_record_id: string
  outcome: ReproductionOutcome | string
  independent_data: boolean
  method_sha256: string
  dataset_sha256: string
  method_matches_original: boolean
  dataset_matches_original: boolean
  metrics: Record<string, number>
  original_metrics: Record<string, number> | null
  notes: string
  evidence_class: 'reproduction_report' | 'demo' | string
  current_lineage: boolean
}

export interface ReservedEvaluation {
  id: string
  revision: number
  created_at: string
  sha256: string
  actor: string
  status: 'succeeded' | 'failed' | string
  error: string | null
  development_run_id: string
  reserved_sha256: string
  evidence_class: string
  current_lineage: boolean
  lab_prior_uses: { project_id: string; record_id: string }[]
  metrics: Record<string, number> | null
  paired_days: number | null
  coverage: Record<string, any> | null
  fallback_months: number[] | null
  frozen_monthly_medians: (number | null)[] | null
  frozen_pooled_median: number | null
  reserved_dataset: Record<string, any> | null
}

export interface ReservedEvaluationAction {
  method: 'camels-eval-reserved' | string
  label_en: string
  label_ko: string
  eligible: boolean
  reason: string | null
  requires_confirmation: 'confirm_reserved_once' | string
  prepared_reserved_sha256: string[]
  evidence_class: string
}

export interface EligibleRole {
  role: string
  stage: string
  input_stage: string
  input_record_id: string
  mock_model: string
  instruction: string
  can_invoke: boolean
  blocked_reason: string | null
  retry_of: string | null
  remaining_role_calls: number
  remaining_project_calls: number
}

export interface GraphNode {
  id: string
  kind: string
  revision: number
  stage: string
  label: string
  status: string | null
  standing: string
  evidence_class: string | null
  actor: string | null
  created_at: string
  sha256: string
}

export interface GraphEdge {
  from: string
  to: string
  relation: string
}

export interface ProjectWorkbench {
  project: {
    id: string
    title: string
    domain: string
    question: string
    origin: Record<string, any> | null
    revision: number
    stage: string
    status: string
    created_at: string
    updated_at: string
  }
  evidence: {
    code: string
    level: string
    synthetic: boolean
    label_en: string
    label_ko: string
    reproductions?: number
    independent_reproductions?: number
    conflicting_reproductions?: number
    reserved_evaluation_recorded?: boolean
  }
  accounting: {
    total_calls: number
    max_project_calls: number
    by_role: Record<string, number>
    max_role_calls: number
    outstanding_reservations: number
    cost_known: boolean
    total_cost_usd: number | null
  }
  stages: StageState[]
  active_by_stage: Record<string, string>
  accepted_by_stage: Record<string, string>
  analysis: {
    action: string | null
    methods: AnalysisMethodStatus[]
  }
  export: {
    eligible: boolean
    approved: boolean
    can_approve: boolean
    can_export: boolean
    reason: string | null
    scope?: string
    kind?: 'synthetic_software_walkthrough' | 'empirical_local_bundle' | string | null
    bundle_kind?: 'synthetic_software_walkthrough' | 'empirical_local_bundle' | string | null
  }
  available_role: EligibleRole | null
  templates: Record<string, Record<string, any>>
  records: LabRecord[]
  claims?: StructuredClaim[]
  reproductions?: ReproductionReport[]
  reserved_evaluations?: ReservedEvaluation[]
  reserved_evaluation_action?: ReservedEvaluationAction | null
  graph: {
    nodes: GraphNode[]
    edges: GraphEdge[]
  }
}

export interface ReviewQueue {
  gate_reviews: {
    project_id: string
    project_title: string
    domain: string
    revision: number
    stage: string
    gate: string
    updated_at: string
    subject_record: LabRecord | null
  }[]
  export_reviews: {
    project_id: string
    project_title: string
    domain: string
    revision: number
    stage: string
    status: string
    updated_at: string
  }[]
  candidate_reviews: {
    input_id: string
    candidate_id: string
    domain: string
    title: LocalizedText
    state: string
    next_action: string
  }[]
  total: number
}

export interface ActivityEvent {
  id: string
  project_id: string
  project_title: string
  domain: string
  revision: number
  kind: string
  label: string
  stage: string | null
  actor: string | null
  status: string | null
  evidence_class: string | null
  created_at: string
  sha256: string
}
