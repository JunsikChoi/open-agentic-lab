/**
 * Canonical workbench evidence classifier. Mirrors `packages/research_core/evidence.py`:
 * only succeeded, attributed, metric-bearing runs or reserved evaluations in the closed
 * (kind, evidence_class) table on non-synthetic data are measured evidence. Inputs are untrusted
 * journal shapes; malformed fields classify conservatively and never throw.
 */

export const FIXTURE_DATASET_ID = 'oal.demo.v1'
export const FIXTURE_SHA256 = 'efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b'
export const FIXTURE_METHOD_ID = 'oal.fixture.mae'

/** The only (kind, evidence_class) pairs that can be a measured observation. */
export const MEASURED_KIND_CLASS_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['run', 'development_estimate'],
  ['run', 'independent_evaluation'],
  ['reserved_evaluation', 'independent_evaluation'],
]

export type WorkbenchRecordClass =
  | 'empirical_measured'
  | 'synthetic_demo'
  | 'attempt_incomplete'
  | 'reproduction_report'
  | 'model_proposal'
  | 'proposal_discarded_or_pending'
  | 'unclassified'

export type ClaimBasisKind = 'synthetic_demo' | 'measured' | 'unmeasured'

export interface ClassifierContext {
  /** The study is synthetic (for example `evidence.synthetic` from the API). */
  synthetic?: boolean
}

export interface ClaimBasis {
  basis: ClaimBasisKind
  supportingCount: number
  counterCount: number
  measuredSupportingCount: number
  measuredCounterCount: number
  reproductionReportCount: number
}

export interface ClaimCitations {
  evidence_ids?: unknown
  counter_evidence_ids?: unknown
}

type Obj = Record<string, unknown>

const SYNTHETIC_TYPES = ['simulated', 'synthetic']
const MAX_DEPTH = 32

function asObj(value: unknown): Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : {}
}

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function payloadOf(record: unknown): Obj | null {
  if (!isObj(record)) return null
  return isObj(record.payload) ? record.payload : null
}

function nonBlank(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function numericMetrics(value: unknown): boolean {
  if (!isObj(value)) return false
  const values = Object.values(value)
  return values.length > 0 && values.every((v) => typeof v === 'number' && Number.isFinite(v))
}

function datasetMarker(block: Obj): boolean {
  return (
    block.sha256 === FIXTURE_SHA256 ||
    block.dataset_sha256 === FIXTURE_SHA256 ||
    block.identifier === FIXTURE_DATASET_ID ||
    block.dataset_id === FIXTURE_DATASET_ID ||
    SYNTHETIC_TYPES.includes(block.observation_type as string) ||
    block.kind === 'demo' ||
    block.simulated === true ||
    block.synthetic === true
  )
}

/** Whether a record carries a fixture or simulated-data marker, whatever its relabeled class says. */
export function hasSyntheticMarker(record: unknown): boolean {
  const payload = payloadOf(record)
  if (!payload) return false
  const content = asObj(payload.content)
  const result = asObj(payload.result)
  if (payload.evidence_class === 'demo' || result.evidence_class === 'demo') return true
  if (['illustrative', ...SYNTHETIC_TYPES].includes(content.study_type as string)) return true
  const methodIds = [asObj(result.method).id, payload.method_id, content.method_id]
  if (methodIds.includes(FIXTURE_METHOD_ID)) return true
  return [payload, content, result, asObj(result.manifest), asObj(result.dataset)].some(datasetMarker)
}

function inMeasuredTable(kind: unknown, evidenceClass: unknown): boolean {
  return MEASURED_KIND_CLASS_PAIRS.some(([k, c]) => k === kind && c === evidenceClass)
}

/** A succeeded, attributed, metric-bearing record in the measured table on non-synthetic data. */
export function isMeasuredEmpiricalRecord(record: unknown, context: ClassifierContext = {}): boolean {
  const payload = payloadOf(record)
  if (!payload || !isObj(record)) return false
  if (context.synthetic === true || hasSyntheticMarker(record)) return false
  if (!inMeasuredTable(record.kind, payload.evidence_class)) return false
  if (payload.status !== 'succeeded') return false
  if (!numericMetrics(asObj(payload.result).metrics)) return false
  return nonBlank(payload.actor) || nonBlank(payload.executed_by)
}

function hasTextLeaf(value: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.some((item) => hasTextLeaf(item, depth + 1))
  if (isObj(value)) return Object.values(value).some((item) => hasTextLeaf(item, depth + 1))
  return false
}

/** Only a succeeded `provider_run` receipt with non-blank output is an active (non-evidence) proposal. */
export function isUsableModelProposal(record: unknown): boolean {
  const payload = payloadOf(record)
  if (!payload || !isObj(record) || record.kind !== 'provider_run' || payload.status !== 'succeeded') return false
  return hasTextLeaf(payload.output) || hasTextLeaf(payload.suggestion)
}

/** Classify one journal record for display. Status is checked before demo-ness. */
export function classifyWorkbenchRecord(record: unknown, context: ClassifierContext = {}): WorkbenchRecordClass {
  const payload = payloadOf(record)
  if (!payload || !isObj(record) || typeof record.kind !== 'string') return 'unclassified'
  switch (record.kind) {
    case 'provider_run':
    case 'provider_reservation':
      return isUsableModelProposal(record) ? 'model_proposal' : 'proposal_discarded_or_pending'
    case 'reproduction_report':
      return 'reproduction_report'
    case 'run':
    case 'reserved_evaluation':
      if (payload.status !== 'succeeded') return 'attempt_incomplete'
      if (context.synthetic === true || hasSyntheticMarker(record)) return 'synthetic_demo'
      return isMeasuredEmpiricalRecord(record, context) ? 'empirical_measured' : 'unclassified'
    default:
      return 'unclassified'
  }
}

function citedIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is string => typeof id === 'string'))]
}

function lookup(records: ReadonlyMap<string, unknown> | Readonly<Record<string, unknown>>, id: string): unknown {
  if (records instanceof Map) return records.get(id)
  return Object.prototype.hasOwnProperty.call(records, id) ? (records as Record<string, unknown>)[id] : undefined
}

/**
 * Classify what a claim rests on. Any demo citation (including a failed demo run) or a synthetic study is
 * `synthetic_demo`; otherwise a measured record on either side is `measured`; else `unmeasured`. A
 * reproduction report never makes a claim measured.
 */
export function classifyClaimBasis(
  claim: ClaimCitations | null | undefined,
  records: ReadonlyMap<string, unknown> | Readonly<Record<string, unknown>>,
  context: ClassifierContext = {},
): ClaimBasis {
  const supporting = citedIds(claim?.evidence_ids)
  const counter = citedIds(claim?.counter_evidence_ids)
  const resolve = (ids: string[]) => ids.map((id) => lookup(records ?? {}, id))
  const supportingRecords = resolve(supporting)
  const counterRecords = resolve(counter)
  const all = [...supportingRecords, ...counterRecords]
  const measured = (list: unknown[]) => list.filter((r) => isMeasuredEmpiricalRecord(r, context)).length
  const synthetic = context.synthetic === true || all.some(hasSyntheticMarker)
  const measuredSupportingCount = synthetic ? 0 : measured(supportingRecords)
  const measuredCounterCount = synthetic ? 0 : measured(counterRecords)
  const basis: ClaimBasisKind = synthetic
    ? 'synthetic_demo'
    : measuredSupportingCount + measuredCounterCount > 0
      ? 'measured'
      : 'unmeasured'
  return {
    basis,
    supportingCount: supporting.length,
    counterCount: counter.length,
    measuredSupportingCount,
    measuredCounterCount,
    reproductionReportCount: all.filter((r) => isObj(r) && r.kind === 'reproduction_report').length,
  }
}
