import type { LabRecord, Lang } from '../../types'
import { t } from '../../i18n'

// Pure extraction helpers for RunComparePanel. No React, no styling.

export function extractUnits(record: LabRecord): string {
  const result = record.payload?.result
  const manifest = result?.manifest
  if (typeof manifest?.units === 'string') return manifest.units
  if (typeof manifest?.units?.observed === 'string') return manifest.units.observed
  const reservedDs = result?.reserved_dataset
  if (typeof reservedDs?.units === 'string') return reservedDs.units
  if (typeof reservedDs?.units?.observed === 'string') return reservedDs.units.observed
  return ''
}

export function extractSampleSize(record: LabRecord, lang: Lang): string | null {
  const result = record.payload?.result
  if (!result) return null
  if (typeof result.paired_days === 'number') {
    return `n = ${result.paired_days.toLocaleString()} ${t(lang, '일', 'days')}`
  }
  if (typeof result.coverage?.scored_objects === 'number') {
    const obs =
      typeof result.coverage?.scored_observations === 'number'
        ? ` (${result.coverage.scored_observations.toLocaleString()} ${t(lang, '관측', 'obs')})`
        : ''
    return `n = ${result.coverage.scored_objects} ${t(lang, '천체', 'objects')}${obs}`
  }
  if (typeof result.row_count === 'number') {
    return `n = ${result.row_count.toLocaleString()} ${t(lang, '행', 'rows')}`
  }
  return null
}

export function extractMethodInfo(record: LabRecord): { id: string; sha256: string | null } {
  const method = record.payload?.result?.method ?? record.payload?.method
  const id =
    (typeof method?.id === 'string' && method.id) ||
    (typeof record.payload?.method_id === 'string' && record.payload.method_id) ||
    (record.kind === 'reserved_evaluation'
      ? 'reserved-evaluation'
      : record.payload?.evidence_class === 'demo'
        ? 'oal.fixture.mae'
        : 'analysis_run')
  const sha =
    (typeof method?.sha256 === 'string' && method.sha256) ||
    (typeof record.payload?.method_sha256 === 'string' && record.payload.method_sha256) ||
    null
  return { id, sha256: sha }
}

const LOWER_IS_BETTER_TOKENS = new Set(['mae', 'rmse', 'mse', 'error', 'loss'])
const NON_ERROR_TOKENS = new Set(['improvement', 'correlation', 'count', 'excluded', 'observations'])

export function isLowerBetterMetric(metricKey: string): boolean {
  const tokens = metricKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (tokens.some((tok) => NON_ERROR_TOKENS.has(tok))) return false
  return tokens.some((tok) => LOWER_IS_BETTER_TOKENS.has(tok))
}

export type DeltaDirection = 'none' | 'neutral' | 'better' | 'worse'

export interface MetricDelta {
  text: string
  direction: DeltaDirection
}

/** Exact delta vs baseline; direction is only claimed for known lower-is-better error metrics. */
export function formatMetricDelta(metricKey: string, base: number | undefined, curr: number | undefined): MetricDelta {
  if (typeof base !== 'number' || typeof curr !== 'number' || !Number.isFinite(base) || !Number.isFinite(curr)) {
    return { text: '—', direction: 'none' }
  }
  const diff = curr - base
  const sign = diff > 0 ? '+' : ''
  const pct = base !== 0 ? ` (${sign}${((diff / Math.abs(base)) * 100).toFixed(1)}%)` : ''
  const directional = isLowerBetterMetric(metricKey)
  const direction: DeltaDirection =
    !directional || Math.abs(diff) < 1e-12 ? 'neutral' : diff < 0 ? 'better' : 'worse'
  return { text: `${sign}${diff.toFixed(4)}${pct}`, direction }
}

export function metricValue(record: LabRecord, metric: string): number | undefined {
  const v = record.payload?.result?.metrics?.[metric]
  return typeof v === 'number' ? v : undefined
}
