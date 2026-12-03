import { Lock } from 'lucide-react'
import type { Lang, ObservationPeriod } from '../types'
import { CRITERIA_LABEL, t } from '../i18n'
import { Badge } from '../design-system'
import { seriesColor } from './viz/encoding'

// Public chart barrel. Heavier charts live in ./viz/*; named exports here stay stable for callers.
export { AnalysisMetricsChart } from './viz/AnalysisMetricsChart'
export { RunComparisonChart } from './viz/RunComparisonChart'
export type { ComparableRunSeries } from './viz/RunComparisonChart'

const PERIOD_LABELS: Record<string, { ko: string; en: string }> = {
  training: { ko: '학습 구간 (Training)', en: 'Training Window' },
  development_test: { ko: '개발 평가 (Development)', en: 'Development Check' },
  reserved: { ko: '독립 평가 (잠금 · 미열람)', en: 'Reserved Evaluation (Locked)' },
}

export function CoverageBars({ periods, lang }: { periods: ObservationPeriod[]; lang: Lang }) {
  return (
    <div className="space-y-3">
      {periods.map((p) => {
        const label = PERIOD_LABELS[p.role]?.[lang] ?? p.role.replace(/_/g, ' ')
        const isReserved = p.role === 'reserved' || p.observed_days === null || p.expected_days === null
        const pct =
          !isReserved && p.expected_days && p.expected_days > 0
            ? Math.min(100, Math.round(((p.observed_days ?? 0) / p.expected_days) * 1000) / 10)
            : 0
        return (
          <div key={`${p.role}-${p.start}`} className="rounded-lg border border-border-subtle bg-surface-2 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 ods-label-md text-fg-primary">
                  {isReserved && <Lock className="h-3.5 w-3.5 text-intent-holdout-fg" aria-hidden="true" />}
                  <span>{label}</span>
                </div>
                <div className="mt-0.5 ods-caption text-fg-muted">
                  {p.site[lang]} · <span className="ods-mono-data">{p.start} → {p.end}</span>
                </div>
              </div>
              {isReserved ? (
                <Badge tone="holdout">{t(lang, '미열람 보류', 'Uninspected Holdout')}</Badge>
              ) : (
                <div className="text-right ods-mono-data">
                  <span className="font-semibold text-fg-primary">{p.observed_days?.toLocaleString()}</span>
                  <span className="text-fg-muted"> / {p.expected_days?.toLocaleString()} d</span>
                  <span className="ml-2 text-intent-info-fg">({pct}%)</span>
                </div>
              )}
            </div>
            {!isReserved && (
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label={`${label}: ${pct}%`}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${pct}%`, backgroundColor: seriesColor(1) }}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function FeasibilityChart({
  criteria,
  score,
  lang,
}: {
  criteria: Record<string, number>
  score: number
  lang: Lang
}) {
  const entries = Object.entries(criteria)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="ods-caption text-fg-muted">
          {t(lang, '5개 축 실행 가능성 루브릭 (동일 가중치)', '5-Dimension Feasibility Rubric (Equal Weight)')}
        </span>
        <span className="font-mono text-lg font-bold tabular-nums text-fg-primary">
          {score}
          <span className="ods-caption font-normal text-fg-muted"> / 100</span>
        </span>
      </div>
      <div className="space-y-2.5">
        {entries.map(([key, val]) => {
          const pct = (val / 5) * 100
          return (
            <div key={key} className="grid grid-cols-[minmax(0,7.5rem)_1fr_2.5rem] items-center gap-3">
              <span className="truncate ods-label-md text-fg-secondary">{CRITERIA_LABEL[key]?.[lang] ?? key}</span>
              <div className="h-2 overflow-hidden rounded-full bg-surface-subtle">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: seriesColor(0) }} />
              </div>
              <span className="text-right ods-mono-data font-semibold text-fg-primary">{val}/5</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
