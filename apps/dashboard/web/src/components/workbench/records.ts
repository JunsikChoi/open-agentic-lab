import type { LabRecord, Lang } from '../../types'
import { REPRODUCTION_OUTCOME_LABEL, roleName, statusName, t } from '../../i18n'

/** Human-readable title for an immutable journal record (shared by the journal and the inspector). */
export function recordTitle(record: LabRecord, lang: Lang, long = false): string {
  const p = record.payload ?? {}
  switch (record.kind) {
    case 'artifact':
      return p.artifact_kind?.replace(/_/g, ' ') ?? 'artifact'
    case 'gate_decision':
      return `${p.gate} · ${statusName(p.decision, lang)}`
    case 'provider_run':
    case 'provider_reservation':
      return `${roleName(p.role, lang)} · ${statusName(p.status, lang)}`
    case 'reproduction_report':
      return `${long ? t(lang, '독립 재현 보고서', 'Independent Reproduction Report') : t(lang, '독립 재현 보고서', 'Reproduction Report')} · ${
        REPRODUCTION_OUTCOME_LABEL[p.outcome]?.[lang] ?? p.outcome ?? ''
      }`
    case 'reserved_evaluation': {
      const stars = p.result?.method?.id === 'oal.variable_stars.phase_template'
      const label = long
        ? stars ? t(lang, '예비 표본 보류 평가', 'Reserved-Sample Evaluation') : t(lang, '예비 유역 보류 평가', 'Reserved-Basin Evaluation')
        : stars ? t(lang, '예비 표본 평가', 'Reserved-Sample Evaluation') : t(lang, '예비 유역 평가', 'Reserved-Basin Evaluation')
      return `${label} · ${statusName(p.status ?? 'recorded', lang)}`
    }
    default:
      return record.kind
  }
}

export interface RecordRef {
  id: string
  rel: string
}

/** Verified references from a record payload to other records in the same project journal. */
export function collectRecordRefs(payload: Record<string, any>, byId: Map<string, LabRecord>): RecordRef[] {
  const refs: RecordRef[] = []
  const push = (id: unknown, rel: string) => {
    if (typeof id === 'string' && byId.has(id)) refs.push({ id, rel })
  }
  for (const r of payload.depends_on ?? []) push(r?.id, 'depends_on')
  for (const r of payload.inputs ?? []) push(r?.id, 'input')
  for (const key of ['artifact', 'draft', 'supersedes', 'claim_basis', 'analysis', 'development_run'] as const) {
    push(payload[key]?.id, key)
  }
  for (const key of ['retry_of', 'reservation_id'] as const) push(payload[key], key)
  if (Array.isArray(payload.content?.claims)) {
    for (const c of payload.content.claims) {
      for (const eid of c?.evidence_ids ?? []) push(eid, 'supports')
      for (const cid of c?.counter_evidence_ids ?? []) push(cid, 'contradicts')
    }
  }
  return refs
}

export function displayValue(v: unknown, pretty = false): string {
  return typeof v === 'object' && v !== null ? JSON.stringify(v, null, pretty ? 2 : undefined) : String(v)
}
