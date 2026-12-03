import type { LabRecord, ProjectWorkbench } from '../../../types'

export const METHOD_SHA = 'a'.repeat(64)
export const DATASET_SHA = 'b'.repeat(64)
export const RECORD_SHA = 'c'.repeat(64)
export const RESERVED_SHA = 'd'.repeat(64)

export const analysisRun: LabRecord = {
  id: 'run-1',
  project_id: 'proj-1',
  revision: 4,
  kind: 'run',
  sha256: RECORD_SHA,
  created_at: '2026-01-02T00:00:00Z',
  standing: 'current_lineage',
  payload: {
    status: 'succeeded',
    evidence_class: 'demo',
    result: { method: { id: 'oal.fixture.mae', sha256: METHOD_SHA }, dataset_sha256: DATASET_SHA },
  },
}

export const literatureArtifact: LabRecord = {
  id: 'art-lit',
  project_id: 'proj-1',
  revision: 2,
  kind: 'artifact',
  sha256: 'e'.repeat(64),
  created_at: '2026-01-01T00:00:00Z',
  standing: 'current_input',
  payload: { stage: 'literature', artifact_kind: 'literature_note', content: { citation: 'Doe 2024' } },
}

export const hypothesisArtifact: LabRecord = {
  id: 'art-hyp',
  project_id: 'proj-1',
  revision: 3,
  kind: 'artifact',
  sha256: 'f'.repeat(64),
  created_at: '2026-01-01T12:00:00Z',
  standing: 'current_input',
  payload: {
    stage: 'hypothesis',
    artifact_kind: 'hypothesis_protocol',
    actor: 'tester',
    content: { hypothesis: 'MAE is lower', path: `/very/long/${'segment'.repeat(30)}/file.csv`, sha256: DATASET_SHA },
  },
}

const STAGE_IDS = ['literature', 'hypothesis', 'data', 'analysis', 'validation', 'manuscript', 'review', 'ready']

export function makeWorkbench(overrides: Partial<ProjectWorkbench> = {}): ProjectWorkbench {
  return {
    project: {
      id: 'proj-1',
      title: 'Repeatability baseline study',
      domain: 'hydrology',
      question: 'What changes with a held-out basin?',
      origin: null,
      revision: 5,
      stage: 'hypothesis',
      status: 'review_pending',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    },
    evidence: { code: 'demo_illustrative', level: 'L0', synthetic: true, label_en: 'Illustrative · synthetic workflow', label_ko: '예시 · 합성 워크플로우' },
    accounting: {
      total_calls: 1,
      max_project_calls: 12,
      by_role: {},
      max_role_calls: 3,
      outstanding_reservations: 1,
      cost_known: false,
      total_cost_usd: null,
    },
    stages: STAGE_IDS.map((id, i) => ({
      id,
      index: i + 1,
      gate: id === 'ready' ? null : `G${i + 1}`,
      artifact_kind: null,
      state: i === 0 ? 'accepted' : i === 1 ? 'review_pending' : 'locked',
      active_record_id: i === 0 ? 'art-lit' : i === 1 ? 'art-hyp' : null,
      accepted_record_id: i === 0 ? 'art-lit' : null,
    })),
    active_by_stage: { literature: 'art-lit', hypothesis: 'art-hyp' },
    accepted_by_stage: { literature: 'art-lit' },
    analysis: { action: null, methods: [] },
    export: { eligible: false, approved: false, can_approve: false, can_export: false, reason: null },
    available_role: null,
    templates: {},
    records: [literatureArtifact, hypothesisArtifact],
    graph: { nodes: [], edges: [] },
    ...overrides,
  }
}

export function labValue(overrides: Record<string, unknown> = {}) {
  return {
    lang: 'en',
    actor: 'local-tester',
    lab: { provider_settings: {} },
    notify: () => undefined,
    refreshAll: async () => undefined,
    ...overrides,
  }
}
