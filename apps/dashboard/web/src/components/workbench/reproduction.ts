import type { LabRecord, Lang, ReproductionOutcome } from '../../types'
import { t } from '../../i18n'

const SHA256_RE = /^[0-9a-f]{64}$/

export function isSha256(value: string): boolean {
  return SHA256_RE.test(value)
}

export interface ReproductionSubmission {
  reproducer: string
  analysis_record_id: string
  method_sha256: string
  dataset_sha256: string
  independent_data: boolean
  outcome: ReproductionOutcome
  metrics: Record<string, number>
  notes: string
}

/** The method digest comes only from `result.method.sha256`; the record digest is never a fallback. */
export function runMethodSha(run: LabRecord | undefined): string {
  const sha = run?.payload?.result?.method?.sha256
  return typeof sha === 'string' ? sha : ''
}

export function runDatasetSha(run: LabRecord | undefined, fallback: string): string {
  const sha = run?.payload?.result?.dataset_sha256
  return typeof sha === 'string' ? sha : fallback
}

export type MetricsParse = { ok: true; metrics: Record<string, number> } | { ok: false; error: string }

/** Parses the optional metrics JSON; every value must be a finite number. */
export function parseMetrics(text: string, lang: Lang): MetricsParse {
  const metrics: Record<string, number> = {}
  if (!text.trim()) return { ok: true, metrics }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: t(lang, '지표 JSON 형식을 확인해 주세요.', 'Invalid JSON syntax in metrics field.') }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      error: t(lang, '지표(Metrics)는 JSON 객체 형식이어야 합니다. 예: {"mae": 1.24}', 'Metrics must be a JSON object, e.g. {"mae": 1.24}'),
    }
  }
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length > 100) {
    return { ok: false, error: t(lang, '지표는 최대 100개까지 입력할 수 있습니다.', 'Metrics may contain at most 100 entries.') }
  }
  for (const [k, v] of entries) {
    if (!k.trim() || k.length > 120) {
      return {
        ok: false,
        error: t(lang, '지표 이름은 비어 있을 수 없으며 120자 이하이어야 합니다.', 'Metric names must be non-blank and at most 120 characters.'),
      }
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return {
        ok: false,
        error: t(
          lang,
          `지표 "${k}"의 값은 유한한 숫자여야 합니다 (문자열·불리언·null·NaN 불가).`,
          `Metric "${k}" must be a finite number (strings, booleans, null, and NaN are rejected).`,
        ),
      }
    }
    metrics[k] = v
  }
  return { ok: true, metrics }
}

export interface ReproductionDraft {
  analysisRecordId: string
  reproducer: string
  methodSha: string
  datasetSha: string
  independentData: boolean
  outcome: ReproductionOutcome
  metricsText: string
  notes: string
}

export type DraftCheck = { ok: true; report: ReproductionSubmission } | { ok: false; error: string }

export function checkReproductionDraft(draft: ReproductionDraft, originalDatasetSha: string | undefined, lang: Lang): DraftCheck {
  if (!draft.analysisRecordId.trim()) {
    return { ok: false, error: t(lang, '재현 대상 분석 실행을 선택해야 합니다.', 'Select a succeeded analysis run to reproduce.') }
  }
  const method = draft.methodSha.trim().toLowerCase()
  const dataset = draft.datasetSha.trim().toLowerCase()
  if (!SHA256_RE.test(method)) {
    return {
      ok: false,
      error: t(lang, '방법 SHA-256은 64자리 소문자 16진수여야 합니다.', 'Method SHA-256 must be a 64-character lowercase hex string.'),
    }
  }
  if (!SHA256_RE.test(dataset)) {
    return {
      ok: false,
      error: t(lang, '데이터셋 SHA-256은 64자리 소문자 16진수여야 합니다.', 'Dataset SHA-256 must be a 64-character lowercase hex string.'),
    }
  }
  if (draft.independentData && originalDatasetSha && dataset === originalDatasetSha) {
    return {
      ok: false,
      error: t(
        lang,
        '원본 분석과 동일한 데이터셋 SHA-256을 사용한 경우 "독립 데이터"를 선택할 수 없습니다. 동일 데이터 재실행이라면 체크를 해제하세요.',
        'independent_data cannot be true when dataset_sha256 matches the original run. Uncheck it for a same-dataset rerun or provide the independent dataset SHA-256.',
      ),
    }
  }
  const parsed = parseMetrics(draft.metricsText, lang)
  if (!parsed.ok) return parsed
  return {
    ok: true,
    report: {
      reproducer: draft.reproducer.trim(),
      analysis_record_id: draft.analysisRecordId.trim(),
      method_sha256: method,
      dataset_sha256: dataset,
      independent_data: draft.independentData,
      outcome: draft.outcome,
      metrics: parsed.metrics,
      notes: draft.notes.trim(),
    },
  }
}
