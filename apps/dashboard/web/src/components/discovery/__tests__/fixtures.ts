import type { ArxivSnapshot, LabSummary, ProviderSettings, SynthesizedCandidate } from '../../../types'

// Shared fixtures for discovery-ops tests (not a test file itself).
export const providerSettings: ProviderSettings = {
  revision: 0,
  updated_at: null,
  updated_by: null,
  endpoint_url: 'http://127.0.0.1:8080',
  endpoint_remote: false,
  allow_remote: false,
  default_model: null,
  max_project_calls: 12,
  max_role_calls: 4,
  timeout_seconds: 60,
  api_key_env: null,
  api_key_present: false,
  explicit: [],
  bounds: { max_project_calls: [1, 100], max_role_calls: [1, 50], timeout_seconds: [5, 180] },
  providers: ['mock', 'llama.cpp', 'openai_compat'],
}

export const labSummary = {
  domains: ['hydrology', 'world_models'],
  domain_registry: {
    builtin: [],
    custom: [{ id: 'world_models', label_en: 'World Models & JEPA', label_ko: 'AI 월드 모델 (JEPA)', default_query: 'JEPA', arxiv_categories: ['cs.LG'] }],
    presets: [],
  },
  provider_settings: providerSettings,
  llama_server: { checked: false, reachable: null, endpoint: 'http://127.0.0.1:8080' },
  data_dir: '/tmp/lab',
  quotas: { max_project_calls: 12, max_role_calls: 4, max_suggestion_chars: 4000 },
  roles: [],
  schema_version: 1,
} as unknown as LabSummary

export const paper = (id: string, title: string) => ({
  arxiv_id: id,
  version: 'v1',
  title,
  authors: ['A. Author'],
  author_count: 1,
  published: '2024-01-01',
  updated: null,
  summary: 'Abstract text.',
  categories: ['cs.LG'],
  url: `https://arxiv.org/abs/${id}`,
  pdf_url: `https://arxiv.org/pdf/${id}`,
})

export const snapshot = {
  snapshot_id: 'snap-1',
  domain: 'world_models',
  query: 'JEPA',
  search_query: 'all:JEPA',
  sort: 'relevance',
  fetched_at: '2026-01-01T00:00:00Z',
  status: 'ok',
  error: null,
  sha256: 'a'.repeat(64),
  paper_count: 2,
  total_results: 2,
  papers: [paper('2401.10001', 'Joint-Embedding Predictive Architectures'), paper('2402.20002', 'Latent Rollouts')],
  verification: 'metadata_snapshot',
} as unknown as ArxivSnapshot

export const candidate = {
  id: 'synth-1',
  domain: 'world_models',
  snapshot_id: 'snap-1',
  snapshot_sha256: 'b'.repeat(64),
  provider: 'mock',
  model: 'mock-synthesis',
  created_at: '2026-01-01T00:00:00Z',
  title: 'Latent vs pixel objectives',
  question: 'Do latent objectives generalize better?',
  summary: 's',
  known_gap: 'g',
  validation: 'v',
  uncertainty: 'u',
  cited_arxiv_ids: ['2401.10001'],
  ungrounded_citations: [],
  suggested_criteria: {},
  score: 70,
  source_papers: [snapshot.papers[0]],
  sha256: 'c'.repeat(64),
  triage_status: 'unreviewed',
  triage_revision: 0,
  triage_history: [],
} as unknown as SynthesizedCandidate

export const snapshotFor = (domain: string, id: string, title: string) =>
  ({ ...snapshot, snapshot_id: id, domain, papers: [paper(`${id}.1`, title)], paper_count: 1 }) as unknown as ArxivSnapshot
