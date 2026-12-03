export const STAGE_FIELDS: Record<string, string[]> = {
  literature: ['citation', 'location', 'source_version', 'limitations'],
  hypothesis: [
    'hypothesis', 'falsifier', 'alternative', 'method_id', 'method_version', 'metric',
    'baseline', 'units', 'exclusions', 'evaluation', 'stopping_rule', 'study_type',
  ],
  data: [
    'kind', 'identifier', 'version', 'sha256', 'source', 'provider', 'accessed_on',
    'license', 'units', 'observation_type', 'window', 'transformations', 'partition', 'quality_limits',
  ],
  validation: ['checks', 'independence', 'limitations'],
  manuscript: ['draft', 'claim', 'basis_stage', 'limitations', 'ai_disclosure'],
  review: ['findings', 'independence', 'conflicts', 'limitations'],
}

export const LONG_FIELDS = new Set([
  'draft', 'limitations', 'ai_disclosure', 'hypothesis', 'falsifier', 'alternative',
  'evaluation', 'partition', 'quality_limits', 'checks', 'findings', 'claim',
])

/** Fields that only accept a closed vocabulary; the first entry is the empty prompt. */
export const SELECT_FIELDS: Record<string, Array<[string, string]>> = {
  study_type: [
    ['', '-- select --'],
    ['illustrative', 'illustrative (synthetic walkthrough)'],
    ['exploratory', 'exploratory'],
    ['confirmatory', 'confirmatory'],
  ],
  kind: [
    ['', '-- select --'],
    ['public', 'public (documented observation)'],
    ['demo', 'demo (synthetic fixture)'],
  ],
  observation_type: [
    ['', '-- select --'],
    ['observed', 'observed'],
    ['simulated', 'simulated'],
  ],
  basis_stage: [
    ['', '-- select --'],
    ['analysis', 'analysis'],
    ['validation', 'validation'],
    ['literature', 'literature'],
  ],
}

export type WorkbenchTab = 'workbench' | 'compare' | 'graph' | 'timeline' | 'manuscript'
export type JournalFilter = 'all' | 'artifacts' | 'runs' | 'decisions'
export type SuggestProvider = 'mock' | 'llama.cpp' | 'openai_compat'
export type GateDecision = 'accepted' | 'changes_requested' | 'paused' | 'rejected'
