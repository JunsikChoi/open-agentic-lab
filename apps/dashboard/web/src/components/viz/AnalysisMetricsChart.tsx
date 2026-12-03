import { AlertTriangle } from 'lucide-react'
import type { Lang } from '../../types'
import { t } from '../../i18n'
import { Badge } from '../../design-system'
import { DemoStrip, LegendSwatch, VIZ_BASELINE, seriesColor } from './encoding'
import type { MarkerShape } from './encoding'
import { MonthlyMedianChart } from './MonthlyMedianChart'

function resultUnits(result: Record<string, any>): string {
  const candidates = [
    result.manifest?.units,
    result.manifest?.units?.observed,
    result.reserved_dataset?.units,
    result.reserved_dataset?.units?.observed,
  ]
  return (candidates.find((c) => typeof c === 'string') as string | undefined) ?? ''
}

const ERROR_TOKENS = ['mae', 'rmse', 'mse', 'error', 'loss']
const NON_ERROR_TOKENS = ['improvement', 'correlation', 'count', 'excluded']

function isErrorMetric(key: string): boolean {
  const toks = key.toLowerCase().split(/[^a-z0-9]+/)
  if (toks.some((tok) => NON_ERROR_TOKENS.includes(tok))) return false
  return toks.some((tok) => ERROR_TOKENS.includes(tok))
}

interface BarEncoding {
  color: string
  shape: MarkerShape
  dashed: boolean
  role: 'baseline' | 'primary' | 'secondary' | 'negative'
}

function barEncoding(key: string, idx: number, value: number | null): BarEncoding {
  if (typeof value === 'number' && value < 0) {
    return { color: 'var(--intent-danger-solid)', shape: 'triangle', dashed: false, role: 'negative' }
  }
  if (key.includes('baseline') || key.includes('pooled')) {
    return { color: VIZ_BASELINE, shape: 'bar', dashed: true, role: 'baseline' }
  }
  return idx === 0
    ? { color: seriesColor(1), shape: 'circle', dashed: false, role: 'primary' }
    : { color: seriesColor(2), shape: 'square', dashed: false, role: 'secondary' }
}

function formatValue(key: string, value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return key.endsWith('_count') || key === 'excluded_observations' ? value.toLocaleString() : value.toFixed(4)
  }
  return value === null || value === undefined ? '—' : String(value)
}

export function AnalysisMetricsChart({
  result,
  evidenceClass,
  lang,
}: {
  result: Record<string, any>
  evidenceClass?: string | null
  lang: Lang
}) {
  const metrics = result?.metrics as Record<string, number> | undefined
  if (!metrics || Object.keys(metrics).length === 0) return null

  const units = resultUnits(result)
  const isDemo = evidenceClass === 'demo'
  const metricPairs = Object.entries(metrics)
  const numericValues = metricPairs
    .map(([, v]) => v)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const hasNegative = numericValues.some((v) => v < 0)
  const maxVal = Math.max(...numericValues, 0.0001)
  const maxAbs = Math.max(...numericValues.map((v) => Math.abs(v)), 0.0001)
  const allErrorMetrics = metricPairs.every(([k]) => isErrorMetric(k))
  const monthlyMedians: (number | null)[] | undefined = result.training_monthly_medians ?? result.frozen_monthly_medians
  const pooledMedian: number | undefined = result.training_pooled_median ?? result.frozen_pooled_median
  const fallbackMonths: number[] = result.fallback_months ?? []

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-border-default bg-surface-2 p-4">
        {isDemo && <DemoStrip />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="ods-label-md text-fg-primary">
            {allErrorMetrics
              ? t(lang, '오차 지표 비교 (낮을수록 유리)', 'Error Metric Comparison (Lower is Better)')
              : t(lang, '측정 지표 비교', 'Measured Metric Comparison')}
          </div>
          <div className="flex flex-wrap items-center gap-2 ods-mono-data text-fg-muted">
            {units && <span>{t(lang, '단위', 'Units')}: {units}</span>}
            {result.paired_days !== undefined && (
              <span>· n = {result.paired_days} {t(lang, '일', 'days')}</span>
            )}
            {result.coverage?.scored_objects !== undefined && (
              <span>
                · n = {result.coverage.scored_objects} {t(lang, '천체', 'objects')}
                {result.coverage.scored_observations !== undefined
                  ? ` (${result.coverage.scored_observations} ${t(lang, '관측', 'obs')})`
                  : ''}
              </span>
            )}
            {result.row_count !== undefined && (
              <span>· n = {result.row_count} {t(lang, '행 (합성)', 'rows (synthetic)')}</span>
            )}
            {isDemo && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
          </div>
        </div>
        <ul className="space-y-3">
          {metricPairs.map(([key, value], idx) => {
            const isNumeric = typeof value === 'number' && Number.isFinite(value)
            const enc = barEncoding(key, idx, isNumeric ? value : null)
            const unitSuffix =
              key.endsWith('_count') || key === 'excluded_observations' || key.includes('correlation') ? '' : units
            const barStyle = {
              backgroundColor: enc.color,
              outline: enc.dashed ? '1px dashed var(--fg-secondary)' : undefined,
              outlineOffset: enc.dashed ? -1 : undefined,
            }
            return (
              <li key={key} className="space-y-1" data-bar-role={enc.role}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                  <span className="inline-flex min-w-0 items-center gap-1.5 ods-label-md text-fg-secondary">
                    <LegendSwatch color={enc.color} shape={enc.shape} />
                    <span className="break-all">{key.replace(/_/g, ' ').toUpperCase()}</span>
                  </span>
                  <span className="ods-mono-data font-bold text-fg-primary">
                    {formatValue(key, value)} {unitSuffix}
                  </span>
                </div>
                {hasNegative ? (
                  <div className="relative h-3 w-full overflow-hidden rounded-md bg-surface-subtle">
                    <div className="absolute inset-y-0 left-1/2 w-px" style={{ backgroundColor: VIZ_BASELINE }} />
                    {isNumeric && value !== 0 && (
                      <div
                        className="absolute inset-y-0 overflow-hidden rounded-sm"
                        style={{
                          ...barStyle,
                          ...(value < 0
                            ? { right: '50%', width: `${Math.min(50, (Math.abs(value) / maxAbs) * 50)}%` }
                            : { left: '50%', width: `${Math.min(50, (value / maxAbs) * 50)}%` }),
                        }}
                      >
                        {isDemo && <div className="ods-demo-hatch h-full w-full opacity-60" />}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-3 w-full overflow-hidden rounded-md bg-surface-subtle">
                    {isNumeric && value > 0 && (
                      <div
                        className="h-full overflow-hidden rounded-md"
                        style={{ ...barStyle, width: `${Math.min(100, (value / maxVal) * 100)}%` }}
                      >
                        {isDemo && <div className="ods-demo-hatch h-full w-full opacity-60" />}
                      </div>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {isDemo && (
          <p className="flex items-center gap-1.5 ods-caption text-intent-demo-fg">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t(
                lang,
                '합성 검산 데이터 결과입니다. 실증적 과학 근거로 승격할 수 없습니다.',
                'Synthetic fixture output only. Cannot be promoted as empirical scientific evidence.',
              )}
            </span>
          </p>
        )}
      </div>

      {Array.isArray(monthlyMedians) && monthlyMedians.length === 12 && (
        <MonthlyMedianChart
          monthlyMedians={monthlyMedians}
          pooledMedian={pooledMedian}
          fallbackMonths={fallbackMonths}
          units={units}
          isDemo={isDemo}
          lang={lang}
        />
      )}
    </div>
  )
}
