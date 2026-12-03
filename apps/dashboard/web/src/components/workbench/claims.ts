import type { ClaimStatus, ClaimType, LabRecord, Lang, ReproductionOutcome, StructuredClaim } from '../../types'
import { CLAIM_STATUS_LABEL, t } from '../../i18n'

export const CLAIM_TYPES: ClaimType[] = ['descriptive', 'predictive', 'causal', 'novelty', 'methodological']
export const CLAIM_STATUSES: ClaimStatus[] = ['supported', 'qualified', 'contradicted', 'insufficient']
export const REPRO_OUTCOMES: ReproductionOutcome[] = ['reproduced', 'partially_reproduced', 'failed', 'contradictory']
const EVIDENCE_ARTIFACT_STAGES = new Set(['literature', 'hypothesis', 'data', 'analysis', 'validation'])

export function isEvidenceEligibleRecord(rec: LabRecord): boolean {
  if (rec.kind === 'artifact') return EVIDENCE_ARTIFACT_STAGES.has(String(rec.payload?.stage ?? ''))
  if (rec.kind === 'run') return rec.payload?.status === 'succeeded'
  if (rec.kind === 'reproduction_report') return true
  if (rec.kind === 'reserved_evaluation') return rec.payload?.status === 'succeeded'
  return false
}

export function validateStructuredClaims(claims: StructuredClaim[], lang: Lang): string | null {
  const seenIds = new Set<string>()
  for (let i = 0; i < claims.length; i++) {
    const c = claims[i]
    const id = (c.id ?? '').trim()
    if (!id) return t(lang, `주장 #${i + 1}의 ID가 비어 있습니다.`, `Claim #${i + 1} is missing an ID.`)
    if (seenIds.has(id)) return t(lang, `중복된 주장 ID가 있습니다: ${id}`, `Duplicate claim ID: ${id}`)
    seenIds.add(id)
    if (!c.text.trim()) return t(lang, `주장 ${id}의 내용을 입력해야 합니다.`, `Claim ${id} requires non-empty text.`)
    if (!(c.limitations ?? '').trim()) {
      return t(
        lang,
        `주장 ${id}의 한계 및 교란 요인(Limitations)은 필수 입력 항목입니다.`,
        `Claim ${id} requires non-empty limitations.`,
      )
    }
    if ((c.status === 'supported' || c.status === 'qualified') && c.evidence_ids.length === 0) {
      return t(
        lang,
        `주장 ${id}의 상태가 '${CLAIM_STATUS_LABEL[c.status]?.ko ?? c.status}'이면 최소 1개의 지지 근거 기록을 연결해야 합니다.`,
        `Claim ${id} has status "${c.status}" and must link at least one supporting evidence record.`,
      )
    }
    if (c.status === 'contradicted' && c.counter_evidence_ids.length === 0) {
      return t(
        lang,
        `주장 ${id}의 상태가 '반박 근거 존재'이면 최소 1개의 반박·상반 근거 기록을 연결해야 합니다.`,
        `Claim ${id} is contradicted and must link at least one counter-evidence record.`,
      )
    }
  }
  return null
}

/** Never reuses an ID still present, and always moves past the highest `claim-N` seen. */
export function nextUniqueClaimId(claims: StructuredClaim[]): string {
  const existing = new Set(claims.map((c) => c.id))
  let maxNum = 0
  for (const c of claims) {
    const m = /^claim-(\d+)$/.exec(c.id)
    if (m) {
      const n = Number.parseInt(m[1], 10)
      if (Number.isFinite(n) && n > maxNum) maxNum = n
    }
  }
  let candidate = maxNum + 1
  while (existing.has(`claim-${candidate}`)) candidate += 1
  return `claim-${candidate}`
}

export function recordShortLabel(rec: LabRecord, lang: Lang): string {
  const kind =
    rec.kind === 'artifact'
      ? rec.payload?.artifact_kind?.replace(/_/g, ' ') ?? 'artifact'
      : rec.kind === 'run'
        ? rec.payload?.result?.method?.id ?? t(lang, '분석 실행', 'run')
        : rec.kind === 'reproduction_report'
          ? t(lang, '재현 보고서', 'reproduction')
          : rec.kind === 'reserved_evaluation'
            ? rec.payload?.result?.method?.id === 'oal.variable_stars.phase_template'
              ? t(lang, '예비 표본 평가', 'reserved eval')
              : t(lang, '예비 유역 평가', 'reserved eval')
            : rec.kind
  return `r${rec.revision} · ${kind}`
}

/** Claims shown on the Manuscript tab: the S1 `claims` contract first, legacy single-claim rendered truthfully. */
export function resolveClaims(wbClaims: StructuredClaim[] | undefined, manuscript: LabRecord | undefined): StructuredClaim[] {
  if (Array.isArray(wbClaims)) return wbClaims
  const content = manuscript?.payload?.content
  if (Array.isArray(content?.claims) && content.claims.length > 0) return content.claims
  if (content?.claim) {
    const basisId = manuscript?.payload?.claim_basis?.id
    return [
      {
        id: 'claim-1',
        text: String(content.claim),
        claim_type: null,
        evidence_ids: basisId ? [String(basisId)] : [],
        counter_evidence_ids: [],
        status: null,
        limitations: content.limitations != null ? String(content.limitations) : null,
        source: 'legacy_claim',
      },
    ]
  }
  return []
}
