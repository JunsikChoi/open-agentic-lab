import { describe, expect, it } from 'vitest'
import type { ClaimRecordSummary, LabRecord } from '../../../types'
import {
  classifyClaimBasis,
  classifyWorkbenchRecord,
  FIXTURE_DATASET_ID,
  FIXTURE_SHA256,
  isMeasuredEmpiricalRecord,
  isUsableModelProposal,
  MEASURED_KIND_CLASS_PAIRS,
  type WorkbenchRecordClass,
} from '../evidenceClassifier'

function rec(id: string, kind: string, payload: Record<string, any>): LabRecord {
  return { id, project_id: 'proj-1', revision: 1, kind, payload, sha256: 'c'.repeat(64), created_at: '2026-01-01T00:00:00Z' }
}

const CAMELS = { id: 'oal.camels_kr.monthly_median' }
const run = (overrides: Record<string, any> = {}, kind = 'run'): LabRecord =>
  rec('run-1', kind, {
    actor: 'operator',
    status: 'succeeded',
    evidence_class: 'development_estimate',
    result: { metrics: { nse: 0.61 }, method: CAMELS },
    ...overrides,
  })
const demoRun = (status: string) =>
  rec('demo-1', 'run', {
    actor: 'operator',
    status,
    evidence_class: 'demo',
    result: { metrics: { prediction_mae: 0.4 }, method: { id: 'oal.fixture.mae' } },
  })
const reserved = (status: string, overrides: Record<string, any> = {}) =>
  run({ status, evidence_class: 'independent_evaluation', development_run: { id: 'run-1', sha256: 'c'.repeat(64) }, ...overrides }, 'reserved_evaluation')
const repro = (outcome: string, metrics: unknown = { nse: 0.5 }) =>
  rec('rep-1', 'reproduction_report', { actor: 'operator', outcome, metrics, evidence_class: 'reproduction_report', independent_data: true })
const receipt = (status: unknown, output: unknown, kind = 'provider_run') =>
  rec('prv-1', kind, { role: 'hypothesis', status, output })

describe('T2-1 measured table: only succeeded, non-synthetic, closed (kind, evidence_class) pairs', () => {
  it('pins the closed table', () => {
    expect(MEASURED_KIND_CLASS_PAIRS.map(([k, c]) => `${k}|${c}`)).toEqual([
      'run|development_estimate',
      'run|independent_evaluation',
      'reserved_evaluation|independent_evaluation',
    ])
  })

  it.each<[string, LabRecord, boolean]>([
    ['development run', run(), true],
    ['independent evaluation run', run({ evidence_class: 'independent_evaluation' }), true],
    ['succeeded reserved evaluation', reserved('succeeded'), true],
    ['swapped: reserved_evaluation + development_estimate', run({}, 'reserved_evaluation'), false],
    ['unknown class', run({ evidence_class: 'empirical' }), false],
    ['model_suggestion class', run({ evidence_class: 'model_suggestion' }), false],
    ['human_review class', run({ evidence_class: 'human_review' }), false],
    ['reproduction_report class', run({ evidence_class: 'reproduction_report' }), false],
    ['demo class', run({ evidence_class: 'demo' }), false],
    ['failed', run({ status: 'failed' }), false],
    ['pending', run({ status: 'pending' }), false],
    ['no status', run({ status: undefined }), false],
    ['empty metrics', run({ result: { metrics: {} } }), false],
    ['non-numeric metric', run({ result: { metrics: { nse: '0.6' } } }), false],
    ['non-finite metric', run({ result: { metrics: { nse: Number.NaN } } }), false],
    ['blank actor', run({ actor: '  ' }), false],
    ['execution attribution', run({ actor: undefined, executed_by: 'worker' }), true],
    ['provider_run relabeled', run({}, 'provider_run'), false],
  ])('%s', (_name, record, expected) => {
    expect(isMeasuredEmpiricalRecord(record)).toBe(expected)
    expect(classifyWorkbenchRecord(record) === 'empirical_measured').toBe(expected)
  })

  it.each<[string, LabRecord, boolean]>([
    ['reserved evaluation without development_run', reserved('succeeded', { development_run: undefined }), false],
    ['reserved evaluation with empty development_run', reserved('succeeded', { development_run: {} }), false],
    ['reserved evaluation with blank ref ids', reserved('succeeded', { development_run: { id: ' ', sha256: '' } }), false],
    ['reserved evaluation with string development_run', reserved('succeeded', { development_run: 'run-1' }), false],
    ['reserved evaluation with id-only ref', reserved('succeeded', { development_run: { id: 'run-1' } }), false],
    ['reserved evaluation with full ref', reserved('succeeded'), true],
  ])('audit #1: %s', (_name, record, expected) => {
    expect(isMeasuredEmpiricalRecord(record)).toBe(expected)
    expect(classifyWorkbenchRecord(record) === 'empirical_measured').toBe(expected)
  })

  const stars = { template_mae: 0.21, null_baseline_mae: 0.35, median_phase_correlation: null }
  it.each<[string, unknown, boolean]>([
    ['variable-stars metrics with null correlation', stars, true],
    ['only null metrics', { median_phase_correlation: null }, false],
    ['null beside NaN', { a: null, b: Number.NaN }, false],
    ['null beside Infinity', { a: null, b: Number.POSITIVE_INFINITY }, false],
    ['JSON-parsed 1e400 overflows to Infinity', JSON.parse('{"mae": 1.0, "n": 1e400}'), false],
    ['null beside boolean', { a: null, b: true }, false],
    ['null beside string', { a: null, b: '1' }, false],
    ['finite beside nested object', { a: 1, b: { c: 1 } }, false],
    ['undefined metric', { a: 1, b: undefined }, false],
  ])('audit #3: %s', (_name, metrics, expected) => {
    expect(isMeasuredEmpiricalRecord(run({ result: { metrics, method: CAMELS } }))).toBe(expected)
  })

  it('a synthetic study never yields measured records', () => {
    expect(isMeasuredEmpiricalRecord(run(), { synthetic: true })).toBe(false)
    expect(classifyWorkbenchRecord(run(), { synthetic: true })).toBe('synthetic_demo')
  })
})

describe('T2-2 failed/pending demo runs and failed reserved evaluations are incomplete attempts', () => {
  it.each<[string, LabRecord, WorkbenchRecordClass]>([
    ['failed demo run', demoRun('failed'), 'attempt_incomplete'],
    ['pending demo run', demoRun('pending'), 'attempt_incomplete'],
    ['succeeded demo run', demoRun('succeeded'), 'synthetic_demo'],
    ['failed reserved evaluation', reserved('failed'), 'attempt_incomplete'],
    ['failed empirical run', run({ status: 'failed' }), 'attempt_incomplete'],
    ['succeeded run with unknown class', run({ evidence_class: 'mystery' }), 'unclassified'],
    ['audit #7: succeeded demo run without result', rec('demo-2', 'run', { actor: 'op', status: 'succeeded', evidence_class: 'demo' }), 'attempt_incomplete'],
    ['audit #7: succeeded demo run with empty result', rec('demo-3', 'run', { actor: 'op', status: 'succeeded', evidence_class: 'demo', result: {} }), 'attempt_incomplete'],
    ['audit #7: succeeded demo run with null result', rec('demo-4', 'run', { actor: 'op', status: 'succeeded', evidence_class: 'demo', result: null }), 'attempt_incomplete'],
    ['audit #7: succeeded demo reserved evaluation without result', rec('demo-5', 'reserved_evaluation', { actor: 'op', status: 'succeeded', evidence_class: 'demo' }), 'attempt_incomplete'],
    ['audit #7: succeeded run in synthetic-marked data without result', rec('demo-6', 'run', { actor: 'op', status: 'succeeded', evidence_class: 'development_estimate', dataset_sha256: FIXTURE_SHA256 }), 'attempt_incomplete'],
  ])('%s → %s', (_name, record, expected) => {
    expect(classifyWorkbenchRecord(record)).toBe(expected)
  })
})

describe('T2-3 operator-entered reproduction reports stay reproduction reports', () => {
  it.each(['reproduced', 'failed', 'contradictory', 'inconclusive'])('%s is never measured', (outcome) => {
    const report = repro(outcome)
    expect(classifyWorkbenchRecord(report)).toBe('reproduction_report')
    expect(isMeasuredEmpiricalRecord(report)).toBe(false)
    expect(report.payload.outcome).toBe(outcome)
  })

  it('audit #7: a synthetic study run without result is incomplete, not a completed demo', () => {
    expect(classifyWorkbenchRecord(run({ result: undefined }), { synthetic: true })).toBe('attempt_incomplete')
    expect(classifyWorkbenchRecord(run(), { synthetic: true })).toBe('synthetic_demo')
  })

  it('relabeled reproduction report is still not measured', () => {
    const relabeled = rec('rep-2', 'reproduction_report', {
      actor: 'op', status: 'succeeded', evidence_class: 'independent_evaluation', result: { metrics: { nse: 1 } },
    })
    expect(classifyWorkbenchRecord(relabeled)).toBe('reproduction_report')
    expect(isMeasuredEmpiricalRecord(relabeled)).toBe(false)
  })

  it.each<[string, string, 'supporting' | 'counter']>([
    ['reproduced', 'rep-1', 'supporting'],
    ['failed', 'rep-1', 'counter'],
    ['contradictory', 'rep-1', 'counter'],
    ['inconclusive', 'rep-1', 'supporting'],
  ])('sole %s citation does not suppress the no-measured-runs state', (outcome, id, side) => {
    const claim = side === 'supporting' ? { evidence_ids: [id], counter_evidence_ids: [] } : { evidence_ids: [], counter_evidence_ids: [id] }
    const basis = classifyClaimBasis(claim, new Map([[id, repro(outcome)]]))
    expect(basis.basis).toBe('unmeasured')
    expect(basis.reproductionReportCount).toBe(1)
    expect(basis.measuredSupportingCount + basis.measuredCounterCount).toBe(0)
  })
})

describe('T2-4 provider receipts: only succeeded, non-blank output.suggestion is a model proposal', () => {
  const text = { suggestion: 'Monthly median beats persistence.' }
  it.each<[string, LabRecord, boolean]>([
    ['valid suggestion', receipt('succeeded', text), true],
    ['explicit suggestion string', rec('prv-2', 'provider_run', { status: 'succeeded', output: null, suggestion: 'Use the median.' }), true],
    ['audit #5: blank suggestion beside error text', receipt('succeeded', { suggestion: '', error: 'output unavailable' }), false],
    ['audit #5: error text only', receipt('succeeded', { error: 'output unavailable' }), false],
    ['audit #5: metadata text, no suggestion', receipt('succeeded', { hypothesis: 'x', model: 'm' }), false],
    ['audit #5: nested leaf instead of suggestion', receipt('succeeded', { items: [{ t: '' }, { t: 'x' }] }), false],
    ['audit #5: plain string output', receipt('succeeded', 'A suggestion'), false],
    ['audit #5: suggestion is an object', receipt('succeeded', { suggestion: { text: 'y' } }), false],
    ['audit #5: whitespace suggestion', receipt('succeeded', { suggestion: ' \n' }), false],
    ['empty dict', receipt('succeeded', {}), false],
    ['null output', receipt('succeeded', null), false],
    ['empty string', receipt('succeeded', ''), false],
    ['whitespace', receipt('succeeded', ' \n\t'), false],
    ['blank leaves only', receipt('succeeded', { a: '', b: ['  '], c: { d: null } }), false],
    ['pending reservation', receipt(undefined, text, 'provider_reservation'), false],
    ['failed with text', receipt('failed', text), false],
    ['stale', receipt('stale', null), false],
    ['stale_discarded with retained text', receipt('stale_discarded', text), false],
    ['missing status', receipt(undefined, text), false],
  ])('%s', (_name, record, expected) => {
    expect(isUsableModelProposal(record)).toBe(expected)
    expect(classifyWorkbenchRecord(record)).toBe(expected ? 'model_proposal' : 'proposal_discarded_or_pending')
    expect(isMeasuredEmpiricalRecord(record)).toBe(false)
  })
})

describe('T2-5 claim basis: synthetic contamination, measured sides and accurate counts', () => {
  const byId = new Map<string, LabRecord>([
    ['m1', { ...run(), id: 'm1' }],
    ['m2', { ...run({ evidence_class: 'independent_evaluation' }), id: 'm2' }],
    ['d-ok', { ...demoRun('succeeded'), id: 'd-ok' }],
    ['d-fail', { ...demoRun('failed'), id: 'd-fail' }],
    ['relabeled', { ...run({ result: { metrics: { mae: 0.4 }, dataset_sha256: FIXTURE_SHA256 } }), id: 'relabeled' }],
    ['manifest', { ...run({ result: { metrics: { mae: 0.4 }, manifest: { identifier: FIXTURE_DATASET_ID } } }), id: 'manifest' }],
    ['rep', repro('reproduced')],
    ['prv', receipt('succeeded', { text: 'x' })],
  ])

  it.each<[string, Record<string, unknown>, Record<string, number | string>]>([
    ['measured supporting', { evidence_ids: ['m1'], counter_evidence_ids: [] }, { basis: 'measured', supportingCount: 1, counterCount: 0, measuredSupportingCount: 1 }],
    ['measured counter only', { evidence_ids: ['rep'], counter_evidence_ids: ['m2'] }, { basis: 'measured', supportingCount: 1, counterCount: 1, measuredSupportingCount: 0, measuredCounterCount: 1 }],
    ['duplicates counted once', { evidence_ids: ['m1', 'm1', 'm2'], counter_evidence_ids: ['m2'] }, { basis: 'measured', supportingCount: 2, counterCount: 1, measuredSupportingCount: 2, measuredCounterCount: 1 }],
    ['demo citation contaminates', { evidence_ids: ['m1'], counter_evidence_ids: ['d-ok'] }, { basis: 'synthetic_demo', measuredSupportingCount: 0 }],
    ['failed demo citation contaminates', { evidence_ids: ['m1', 'd-fail'], counter_evidence_ids: [] }, { basis: 'synthetic_demo', supportingCount: 2 }],
    ['fixture digest relabeled empirical', { evidence_ids: ['relabeled'], counter_evidence_ids: [] }, { basis: 'synthetic_demo' }],
    ['fixture manifest relabeled empirical', { evidence_ids: ['manifest'], counter_evidence_ids: [] }, { basis: 'synthetic_demo' }],
    ['model proposal only', { evidence_ids: ['prv'], counter_evidence_ids: [] }, { basis: 'unmeasured', supportingCount: 1 }],
    ['unknown ids', { evidence_ids: ['ghost'], counter_evidence_ids: ['ghost2'] }, { basis: 'unmeasured', supportingCount: 1, counterCount: 1 }],
    ['no citations', {}, { basis: 'unmeasured', supportingCount: 0, counterCount: 0 }],
  ])('%s', (_name, claim, expected) => {
    expect(classifyClaimBasis(claim, byId)).toMatchObject(expected)
  })

  it('synthetic study context always wins', () => {
    expect(classifyClaimBasis({ evidence_ids: ['m1'] }, byId, { synthetic: true }).basis).toBe('synthetic_demo')
  })

  const summary = (id: string, fields: Partial<ClaimRecordSummary>): ClaimRecordSummary => ({
    id, kind: 'run', standing: 'accepted', ...fields,
  })
  const summaries = new Map<string, unknown>([
    ['s-measured', summary('s-measured', { status: 'succeeded', evidence_class: 'development_estimate' })],
    ['s-reserved', summary('s-reserved', { kind: 'reserved_evaluation', status: 'succeeded', evidence_class: 'independent_evaluation' })],
    ['s-demo', summary('s-demo', { status: 'succeeded', evidence_class: 'demo' })],
    ['s-demo-failed', summary('s-demo-failed', { status: 'failed', evidence_class: 'demo' })],
    ['s-failed', summary('s-failed', { status: 'failed', evidence_class: 'development_estimate' })],
    ['s-swapped', summary('s-swapped', { kind: 'reserved_evaluation', status: 'succeeded', evidence_class: 'development_estimate' })],
    ['s-repro', summary('s-repro', { kind: 'reproduction_report', status: 'reproduced', evidence_class: 'reproduction_report' })],
    ['s-unresolved', { id: 's-unresolved', kind: null, standing: 'unresolved' }],
    ['s-unresolved-run', summary('s-unresolved-run', { standing: 'unresolved', status: 'succeeded', evidence_class: 'development_estimate' })],
    ['s-bad-payload', { id: 's-bad-payload', kind: 'run', status: 'succeeded', evidence_class: 'development_estimate', payload: 'x' }],
    ['m1', byId.get('m1')],
    ['d-ok', byId.get('d-ok')],
  ])

  it.each<[string, Record<string, unknown>, Record<string, number | string>]>([
    ['audit #6: measured summary', { evidence_ids: ['s-measured'] }, { basis: 'measured', measuredSupportingCount: 1 }],
    ['audit #6: measured reserved summary on counter side', { counter_evidence_ids: ['s-reserved'] }, { basis: 'measured', measuredCounterCount: 1 }],
    ['audit #6: demo summary', { evidence_ids: ['s-demo'] }, { basis: 'synthetic_demo', measuredSupportingCount: 0 }],
    ['audit #6: failed demo summary contaminates', { evidence_ids: ['s-measured', 's-demo-failed'] }, { basis: 'synthetic_demo' }],
    ['audit #6: demo summary mixed with measured full record', { evidence_ids: ['m1'], counter_evidence_ids: ['s-demo'] }, { basis: 'synthetic_demo', measuredSupportingCount: 0 }],
    ['audit #6: demo full record mixed with measured summary', { evidence_ids: ['s-measured', 'd-ok'] }, { basis: 'synthetic_demo' }],
    ['audit #6: measured summary and full record', { evidence_ids: ['s-measured', 'm1'] }, { basis: 'measured', measuredSupportingCount: 2 }],
    ['audit #6: failed summary', { evidence_ids: ['s-failed'] }, { basis: 'unmeasured' }],
    ['audit #6: swapped kind/class summary', { evidence_ids: ['s-swapped'] }, { basis: 'unmeasured' }],
    ['audit #6: reproduction summary only', { evidence_ids: ['s-repro'] }, { basis: 'unmeasured', reproductionReportCount: 1 }],
    ['audit #6: unresolved summaries', { evidence_ids: ['s-unresolved', 's-unresolved-run'] }, { basis: 'unmeasured', supportingCount: 2 }],
    ['audit #6: malformed payload is not treated as a summary', { evidence_ids: ['s-bad-payload'] }, { basis: 'unmeasured' }],
  ])('%s', (_name, claim, expected) => {
    expect(classifyClaimBasis(claim, summaries)).toMatchObject(expected)
  })

  it('audit #6: measured summaries in a synthetic study stay synthetic', () => {
    expect(classifyClaimBasis({ evidence_ids: ['s-measured'] }, summaries, { synthetic: true })).toMatchObject({
      basis: 'synthetic_demo', measuredSupportingCount: 0,
    })
  })

  it('accepts a plain object lookup', () => {
    expect(classifyClaimBasis({ evidence_ids: ['m1'] }, { m1: byId.get('m1') }).basis).toBe('measured')
    expect(classifyClaimBasis({ evidence_ids: ['toString'] }, {}).basis).toBe('unmeasured')
  })
})

describe('malformed journal records classify conservatively without throwing', () => {
  const malformed: unknown[] = [
    null, undefined, 'run-1', 7, [], {}, { kind: 'run' }, { kind: 'run', payload: [1] }, { kind: 'run', payload: 'succeeded' },
    { kind: ['run'], payload: { status: 'succeeded' } }, { kind: 'run', payload: { status: 'succeeded', result: [] } },
    { kind: 'run', payload: { status: 'succeeded', evidence_class: ['development_estimate'], result: { metrics: [1] } } },
    { kind: 'provider_run', payload: { status: 'succeeded', output: 5 } }, { kind: 'run', payload: { content: ['oal.demo.v1'] } },
  ]
  it.each(malformed.map((m) => [JSON.stringify(m) ?? String(m), m]))('%s', (_name, record) => {
    expect(isMeasuredEmpiricalRecord(record)).toBe(false)
    expect(isUsableModelProposal(record)).toBe(false)
    expect(['unclassified', 'attempt_incomplete', 'proposal_discarded_or_pending']).toContain(classifyWorkbenchRecord(record))
  })

  it('malformed claims and lookups', () => {
    expect(classifyClaimBasis(null, new Map()).basis).toBe('unmeasured')
    expect(classifyClaimBasis({ evidence_ids: 'm1', counter_evidence_ids: [1, null] }, new Map())).toMatchObject({
      basis: 'unmeasured', supportingCount: 0, counterCount: 0,
    })
  })

  it('deeply nested output does not throw', () => {
    let deep: unknown = 'x'
    for (let i = 0; i < 5000; i += 1) deep = [deep]
    expect(isUsableModelProposal(receipt('succeeded', deep))).toBe(false)
  })

  it('summary carrying synthetic:true is classified synthetic_demo even with empirical evidence_class', () => {
    const fixtureSummary = {
      id: 'sum-fixture',
      kind: 'run',
      status: 'succeeded',
      evidence_class: 'development_estimate',
      standing: 'current_input',
      synthetic: true,
    }
    expect(classifyClaimBasis({ evidence_ids: ['sum-fixture'] }, { 'sum-fixture': fixtureSummary })).toMatchObject({
      basis: 'synthetic_demo',
      measuredSupportingCount: 0,
    })
  })
})
