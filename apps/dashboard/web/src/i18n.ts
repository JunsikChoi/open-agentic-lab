import type { DomainRegistry, Lang } from './types'

export const DOMAINS_LABEL: Record<string, { ko: string; en: string }> = {
  hydrology: { ko: '수문학', en: 'Hydrology' },
  observational_astronomy: { ko: '관측천문학', en: 'Observational Astronomy' },
  climate_science: { ko: '기후과학', en: 'Climate Science' },
  environmental_monitoring: { ko: '환경 관측', en: 'Environmental Monitoring' },
  energy_data: { ko: '에너지 데이터', en: 'Energy Data' },
}

let activeDomainRegistry: DomainRegistry | null = null

export function setDynamicDomainRegistry(registry: DomainRegistry | null | undefined) {
  activeDomainRegistry = registry ?? null
}

export const STAGES_LABEL: Record<string, { ko: string; en: string; gate: string }> = {
  literature: { ko: '문헌 검토', en: 'Literature', gate: 'G1' },
  hypothesis: { ko: '가설 · 프로토콜', en: 'Hypothesis', gate: 'G2' },
  data: { ko: '데이터 명세', en: 'Data Provenance', gate: 'G3' },
  analysis: { ko: '재현 분석', en: 'Analysis', gate: 'G4' },
  validation: { ko: '독립 검증', en: 'Validation', gate: 'G5' },
  manuscript: { ko: '원고 · 주장', en: 'Manuscript', gate: 'G6' },
  review: { ko: '인간 심사', en: 'Review', gate: 'G7' },
  ready: { ko: '로컬 준비 완료', en: 'Local Ready', gate: 'DONE' },
}

export const STATUS_LABEL: Record<string, { ko: string; en: string }> = {
  draft: { ko: '작성 중', en: 'Draft' },
  review_pending: { ko: '검토 대기', en: 'Review Pending' },
  changes_requested: { ko: '수정 요청됨', en: 'Changes Requested' },
  paused: { ko: '일시 중지', en: 'Paused' },
  rejected: { ko: '반려됨', en: 'Rejected' },
  approved: { ko: '내보내기 승인됨', en: 'Export Approved' },
  accepted: { ko: '승인 완료', en: 'Accepted' },
  succeeded: { ko: '성공', en: 'Succeeded' },
  failed: { ko: '실패', en: 'Failed' },
  reserved: { ko: '예약됨', en: 'Reserved' },
  stale: { ko: '폐기됨 (이전 리비전)', en: 'Stale (Discarded)' },
  unreviewed: { ko: '미검토', en: 'Unreviewed' },
  deferred: { ko: '보류', en: 'Deferred' },
  declined: { ko: '기각', en: 'Declined' },
  prepared: { ko: '검증 완료', en: 'Verified' },
  missing: { ko: '준비 전', en: 'Not Prepared' },
  invalid: { ko: '무결성 불일치', en: 'Checksum Mismatch' },
  unavailable: { ko: '확인 불가', en: 'Unavailable' },
  reproduced: { ko: '재현 성공', en: 'Reproduced' },
  partially_reproduced: { ko: '부분 재현', en: 'Partially Reproduced' },
  contradictory: { ko: '상반 결과', en: 'Contradictory' },
  supported: { ko: '근거 지지', en: 'Supported' },
  qualified: { ko: '조건부 지지', en: 'Qualified' },
  contradicted: { ko: '반박됨', en: 'Contradicted' },
  insufficient: { ko: '근거 부족', en: 'Insufficient' },
  ok: { ko: '성공', en: 'OK' },
}

export const CLAIM_TYPE_LABEL: Record<string, { ko: string; en: string }> = {
  descriptive: { ko: '기술적 (Descriptive)', en: 'Descriptive' },
  predictive: { ko: '예측적 (Predictive)', en: 'Predictive' },
  causal: { ko: '인과적 (Causal)', en: 'Causal' },
  novelty: { ko: '독창성 (Novelty)', en: 'Novelty' },
  methodological: { ko: '방법론 (Methodological)', en: 'Methodological' },
}

export const CLAIM_STATUS_LABEL: Record<string, { ko: string; en: string }> = {
  supported: { ko: '근거 지지', en: 'Supported' },
  qualified: { ko: '조건부 지지', en: 'Qualified' },
  contradicted: { ko: '반박 근거 존재', en: 'Contradicted' },
  insufficient: { ko: '근거 부족', en: 'Insufficient' },
}

export const REPRODUCTION_OUTCOME_LABEL: Record<string, { ko: string; en: string }> = {
  reproduced: { ko: '재현 성공 (Reproduced)', en: 'Reproduced' },
  partially_reproduced: { ko: '부분 재현 (Partially Reproduced)', en: 'Partially Reproduced' },
  failed: { ko: '재현 실패 (Failed)', en: 'Failed' },
  contradictory: { ko: '상반 결과 (Contradictory)', en: 'Contradictory' },
}

export const EXPORT_KIND_LABEL: Record<string, { ko: string; en: string }> = {
  synthetic_software_walkthrough: {
    ko: '합성 데이터 소프트웨어 워크스루 번들 (비실증)',
    en: 'Synthetic Software Walkthrough Bundle (Non-Empirical)',
  },
  empirical_local_bundle: {
    ko: '실증 연구 로컬 번들 (출판·동료심사 아님)',
    en: 'Empirical Local Bundle (Not Published / Not Peer-Reviewed)',
  },
}

export const ROLES_LABEL: Record<string, { ko: string; en: string }> = {
  methodologist: { ko: '방법론 보조', en: 'Methodologist' },
  data_curator: { ko: '데이터 큐레이터', en: 'Data Curator' },
  writer: { ko: '원고 작성 보조', en: 'Writer' },
  reviewer: { ko: '비판적 검토 보조', en: 'Reviewer' },
}

export const CRITERIA_LABEL: Record<string, { ko: string; en: string }> = {
  data_access: { ko: '데이터 접근성', en: 'Data Access' },
  validation: { ko: '검증 가능성', en: 'Validation' },
  research_gap: { ko: '연구 공백', en: 'Research Gap' },
  scope: { ko: '연구 범위', en: 'Scope' },
  resource_fit: { ko: '자원 적합성', en: 'Resource Fit' },
}

export const ACTIONS_LABEL: Record<string, { ko: string; en: string }> = {
  prepare: { ko: '단계 산출물 작성', en: 'Prepare stage artifact' },
  review: { ko: '제출 산출물 검토 (게이트 결정)', en: 'Review & decide gate' },
  revise: { ko: '수정 요청 반영', en: 'Address requested changes' },
  reopen: { ko: '보류·반려 상태 재개 검토', en: 'Inspect / reopen study' },
  run: { ko: '격리 분석 실행 가능', en: 'Run isolated analysis' },
  review_method: { ko: '지원 분석 방법 확인 필요', en: 'Check supported method' },
  review_export: { ko: '로컬 내보내기 승인 검토', en: 'Review local export' },
  export: { ko: '승인된 로컬 번들 내보내기', en: 'Export local bundle' },
  review_release_policy: { ko: '공개·배포 정책 검토', en: 'Review release policy' },
  review_candidate: { ko: '후보 질문 검토 및 연구 개시', en: 'Review candidate & open study' },
  reconsider_deferred: { ko: '보류된 후보 재검토', en: 'Reconsider deferred candidate' },
  reconsider_declined: { ko: '기각된 후보 확인', en: 'Inspect declined candidate' },
  view_project: { ko: '연결된 연구 확인', en: 'Open linked study' },
  prepare_input: { ko: '원본 관측 데이터 준비', en: 'Prepare source data' },
  check_input: { ko: '로컬 원본 파일 무결성 점검', en: 'Inspect source file integrity' },
}

export const OUTCOMES_LABEL: Record<string, { ko: string; en: string }> = {
  not_evaluated: { ko: '평가 전', en: 'Not Evaluated' },
  supportive: { ko: '가설 지지', en: 'Supportive' },
  contradictory: { ko: '가설과 상반', en: 'Contradictory' },
  null: { ko: '효과 미검출 (Null)', en: 'Null' },
  inconclusive: { ko: '결론 보류 (Inconclusive)', en: 'Inconclusive' },
}

export const STANDINGS_LABEL: Record<string, { ko: string; en: string }> = {
  current_input: { ko: '현재 유효 입력', en: 'Current Input' },
  historical: { ko: '과거 이력', en: 'Historical' },
  current_decision: { ko: '현재 유효 결정', en: 'Current Decision' },
  historical_decision: { ko: '과거 결정', en: 'Historical Decision' },
  receipt_recorded: { ko: '영수증 기록됨', en: 'Receipt Recorded' },
  awaiting_receipt: { ko: '응답 대기 중', en: 'Awaiting Receipt' },
  stale_discarded: { ko: '폐기됨 (이전 리비전)', en: 'Stale Discarded' },
  current_export_approval: { ko: '유효한 내보내기 승인', en: 'Valid Export Approval' },
  expired_export_approval: { ko: '만료된 내보내기 승인', en: 'Expired Export Approval' },
  current_lineage: { ko: '현재 계보', en: 'Current Lineage' },
  historical_lineage: { ko: '과거 계보', en: 'Historical Lineage' },
  recorded: { ko: '기록됨', en: 'Recorded' },
}

export const FIELD_LABEL: Record<string, { ko: string; en: string }> = {
  citation: { ko: '인용 문헌 (Citation)', en: 'Citation' },
  location: { ko: '자료 위치 (Location)', en: 'Location' },
  source_version: { ko: '출처 버전 (Source Version)', en: 'Source Version' },
  limitations: { ko: '한계점 (Limitations)', en: 'Limitations' },
  hypothesis: { ko: '가설 (Hypothesis)', en: 'Hypothesis' },
  falsifier: { ko: '반증 조건 (Falsifier)', en: 'Falsifier' },
  alternative: { ko: '대안 설명 (Alternative)', en: 'Alternative Explanation' },
  method_id: { ko: '분석 방법 ID', en: 'Method ID' },
  method_version: { ko: '방법 버전', en: 'Method Version' },
  metric: { ko: '평가 지표 (Metric)', en: 'Metric' },
  baseline: { ko: '기준선 (Baseline)', en: 'Baseline' },
  units: { ko: '단위 (Units)', en: 'Units' },
  exclusions: { ko: '제외 기준 (Exclusions)', en: 'Exclusions' },
  evaluation: { ko: '평가 계획 (Evaluation)', en: 'Evaluation Plan' },
  stopping_rule: { ko: '종료 기준 (Stopping Rule)', en: 'Stopping Rule' },
  study_type: { ko: '연구 유형 (Study Type)', en: 'Study Type' },
  kind: { ko: '데이터 유형 (Kind)', en: 'Data Kind' },
  identifier: { ko: '데이터셋 식별자', en: 'Dataset Identifier' },
  version: { ko: '버전', en: 'Version' },
  sha256: { ko: 'SHA-256 다이제스트', en: 'SHA-256 Digest' },
  source: { ko: '출처 URL / 경로', en: 'Source URL / Path' },
  provider: { ko: '제공 기관', en: 'Provider' },
  accessed_on: { ko: '열람일 (YYYY-MM-DD)', en: 'Accessed On (YYYY-MM-DD)' },
  license: { ko: '사용권 (License)', en: 'License' },
  observation_type: { ko: '관측 유형', en: 'Observation Type' },
  window: { ko: '관측 기간', en: 'Observation Window' },
  transformations: { ko: '변환 과정', en: 'Transformations' },
  partition: { ko: '데이터 분할', en: 'Partition' },
  quality_limits: { ko: '품질 한계', en: 'Quality Limits' },
  checks: { ko: '검증 점검 내용', en: 'Validation Checks' },
  independence: { ko: '독립성 평가', en: 'Independence' },
  draft: { ko: '원고 초안 (Draft)', en: 'Manuscript Draft' },
  claim: { ko: '핵심 주장 (Claim)', en: 'Designated Claim' },
  basis_stage: { ko: '근거 단계 (Basis Stage)', en: 'Basis Stage' },
  ai_disclosure: { ko: 'AI 보조 사용 내역', en: 'AI Assistance Disclosure' },
  findings: { ko: '심사 소견 (Findings)', en: 'Review Findings' },
  conflicts: { ko: '이해관계 (Conflicts)', en: 'Conflicts of Interest' },
  claims: { ko: '구조화 주장 목록 (Claims)', en: 'Structured Claims' },
  reproducer: { ko: '재현 수행자 (Reproducer)', en: 'Reproducer' },
  method_sha256: { ko: '방법 SHA-256', en: 'Method SHA-256' },
  dataset_sha256: { ko: '데이터셋 SHA-256', en: 'Dataset SHA-256' },
  independent_data: { ko: '독립 데이터 여부', en: 'Independent Data' },
  notes: { ko: '재현 소견 (Notes)', en: 'Reproduction Notes' },
}

export function t(lang: Lang, ko: string, en: string): string {
  return lang === 'ko' ? ko : en
}

export function domainName(domain: string, lang: Lang, registry?: DomainRegistry | null): string {
  const reg = registry ?? activeDomainRegistry
  if (reg) {
    for (const list of [reg.custom, reg.builtin, reg.presets]) {
      const found = list?.find((item) => item.id === domain)
      if (found) {
        return lang === 'ko' ? found.label_ko || found.label_en : found.label_en
      }
    }
  }
  return DOMAINS_LABEL[domain]?.[lang] ?? domain.replace(/_/g, ' ')
}

export function stageName(stage: string, lang: Lang): string {
  return STAGES_LABEL[stage]?.[lang] ?? stage
}

export function statusName(status: string, lang: Lang): string {
  return STATUS_LABEL[status]?.[lang] ?? status.replace(/_/g, ' ')
}

export function roleName(role: string, lang: Lang): string {
  return ROLES_LABEL[role]?.[lang] ?? role.replace(/_/g, ' ')
}

export function actionName(action: string, lang: Lang): string {
  return ACTIONS_LABEL[action]?.[lang] ?? action.replace(/_/g, ' ')
}

export function fieldName(key: string, lang: Lang): string {
  return FIELD_LABEL[key]?.[lang] ?? key.replace(/_/g, ' ')
}

export function formatDateTime(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    return new Intl.DateTimeFormat(lang === 'ko' ? 'ko-KR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return iso
  }
}

export function shortHash(hash: string | null | undefined, n = 10): string {
  if (!hash) return '—'
  return hash.length > n ? `${hash.slice(0, n)}…` : hash
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}
