import { Lock, AlertTriangle } from 'lucide-react'
import type { Lang, ObservationPeriod } from '../types'
import { CRITERIA_LABEL, t } from '../i18n'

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
          <div
            key={`${p.role}-${p.start}`}
            className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {isReserved && <Lock className="h-3.5 w-3.5 text-amber-500" />}
                  <span>{label}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {p.site[lang]} · <span className="font-mono">{p.start} → {p.end}</span>
                </div>
              </div>
              {isReserved ? (
                <span className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  {t(lang, '미열람 보류', 'Uninspected Holdout')}
                </span>
              ) : (
                <div className="text-right font-mono text-xs tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {p.observed_days?.toLocaleString()}
                  </span>
                  <span className="text-slate-400"> / {p.expected_days?.toLocaleString()} d</span>
                  <span className="ml-2 text-blue-600 dark:text-blue-400">({pct}%)</span>
                </div>
              )}
            </div>
            {!isReserved && (
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-500 transition-all"
                  style={{ width: `${pct}%` }}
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
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {t(lang, '5개 축 실행 가능성 루브릭 (동일 가중치)', '5-Dimension Feasibility Rubric (Equal Weight)')}
        </span>
        <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {score}
          <span className="text-xs font-normal text-slate-400"> / 100</span>
        </span>
      </div>
      <div className="space-y-2.5">
        {entries.map(([key, val]) => {
          const pct = (val / 5) * 100
          return (
            <div key={key} className="grid grid-cols-[120px_1fr_36px] items-center gap-3 text-xs">
              <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                {CRITERIA_LABEL[key]?.[lang] ?? key}
              </span>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-blue-600 dark:bg-blue-400"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-right font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {val}/5
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_KO = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월']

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

  const units =
    typeof result.manifest?.units === 'string'
      ? result.manifest.units
      : typeof result.manifest?.units?.observed === 'string'
        ? result.manifest.units.observed
        : typeof result.reserved_dataset?.units === 'string'
          ? result.reserved_dataset.units
          : typeof result.reserved_dataset?.units?.observed === 'string'
            ? result.reserved_dataset.units.observed
            : ''

  const metricPairs = Object.entries(metrics)
  const numericValues = metricPairs
    .map(([, v]) => v)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const hasNegative = numericValues.some((v) => v < 0)
  const maxVal = Math.max(...numericValues, 0.0001)
  const maxAbs = Math.max(...numericValues.map((v) => Math.abs(v)), 0.0001)
  const allErrorMetrics = metricPairs.every(([k]) => {
    const toks = k.toLowerCase().split(/[^a-z0-9]+/)
    if (toks.some((tok) => ['improvement', 'correlation', 'count', 'excluded'].includes(tok))) return false
    return toks.some((tok) => ['mae', 'rmse', 'mse', 'error', 'loss'].includes(tok))
  })
  const monthlyMedians: (number | null)[] | undefined = result.training_monthly_medians ?? result.frozen_monthly_medians
  const pooledMedian: number | undefined = result.training_pooled_median ?? result.frozen_pooled_median
  const fallbackMonths: number[] = result.fallback_months ?? []

  return (
    <div className="space-y-4">
      {/* Metric comparison bars */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {allErrorMetrics
              ? t(lang, '오차 지표 비교 (낮을수록 유리)', 'Error Metric Comparison (Lower is Better)')
              : t(lang, '측정 지표 비교', 'Measured Metric Comparison')}
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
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
          </div>
        </div>
        <div className="space-y-3">
          {metricPairs.map(([key, value], idx) => {
            const isNumeric = typeof value === 'number' && Number.isFinite(value)
            const isBaseline = key.includes('baseline') || key.includes('pooled')
            const barColor = isBaseline
              ? 'bg-slate-500 dark:bg-slate-400'
              : idx === 0
                ? 'bg-blue-600 dark:bg-blue-400'
                : 'bg-emerald-600 dark:bg-emerald-400'
            return (
              <div key={key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {key.replace(/_/g, ' ').toUpperCase()}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {isNumeric
                      ? key.endsWith('_count') || key === 'excluded_observations'
                        ? value.toLocaleString()
                        : value.toFixed(4)
                      : value === null
                        ? '—'
                        : String(value)}{' '}
                    {key.endsWith('_count') || key === 'excluded_observations' || key.includes('correlation') ? '' : units}
                  </span>
                </div>
                {hasNegative ? (
                  <div className="relative h-3 w-full overflow-hidden rounded-md bg-slate-200/80 dark:bg-slate-800">
                    <div className="absolute inset-y-0 left-1/2 w-px bg-slate-400 dark:bg-slate-500" />
                    {isNumeric && value !== 0 && (
                      <div
                        className={`absolute inset-y-0 rounded-sm ${value < 0 ? 'bg-rose-500 dark:bg-rose-400' : barColor}`}
                        style={
                          value < 0
                            ? { right: '50%', width: `${Math.min(50, (Math.abs(value) / maxAbs) * 50)}%` }
                            : { left: '50%', width: `${Math.min(50, (value / maxAbs) * 50)}%` }
                        }
                      />
                    )}
                  </div>
                ) : (
                  <div className="h-3 w-full overflow-hidden rounded-md bg-slate-200/80 dark:bg-slate-800">
                    {isNumeric && value > 0 && (
                      <div
                        className={`h-full rounded-md ${barColor}`}
                        style={{ width: `${Math.min(100, (value / maxVal) * 100)}%` }}
                      />
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {evidenceClass === 'demo' && (
          <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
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

      {/* CAMELS-KR Monthly Median Bar Chart */}
      {Array.isArray(monthlyMedians) && monthlyMedians.length === 12 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t(lang, '학습 구간 월별 중앙값 유량 (2016–2019)', 'Training Monthly Median Streamflow (2016–2019)')}
              </div>
              <div className="text-[11px] text-slate-500">
                {t(lang, '점선: 전체 통합 중앙값 기준선', 'Dashed line: Pooled training median baseline')}
                {pooledMedian !== undefined && ` (${pooledMedian.toFixed(3)} ${units})`}
              </div>
            </div>
            {fallbackMonths.length > 0 && (
              <span className="rounded bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                {t(lang, '결측 월 대체', 'Fallback months')}: {fallbackMonths.join(', ')}
              </span>
            )}
          </div>
          {(() => {
            const numericVals = monthlyMedians.filter((v): v is number => typeof v === 'number')
            const ceiling = Math.max(...numericVals, pooledMedian ?? 0, 0.1) * 1.15
            const chartH = 140
            const barW = 36
            const gap = 12
            const svgW = 12 * (barW + gap) + 24
            const pooledY = pooledMedian !== undefined ? chartH - (pooledMedian / ceiling) * chartH : null
            return (
              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${svgW} ${chartH + 34}`}
                  className="h-44 w-full min-w-[460px]"
                  role="img"
                  aria-label={t(lang, '월별 중앙값 차트', 'Monthly medians bar chart')}
                >
                  {monthlyMedians.map((val, i) => {
                    const monthNum = i + 1
                    const isFallback = val === null
                    const plotVal = isFallback ? (pooledMedian ?? 0) : val
                    const barH = Math.max(2, (plotVal / ceiling) * chartH)
                    const x = 12 + i * (barW + gap)
                    const y = chartH - barH
                    return (
                      <g key={monthNum}>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={4}
                          className={
                            isFallback
                              ? 'fill-amber-400/60 stroke-amber-500'
                              : 'fill-blue-500/85 dark:fill-blue-400/85'
                          }
                          strokeWidth={isFallback ? 1 : 0}
                          strokeDasharray={isFallback ? '3 2' : undefined}
                        />
                        <text
                          x={x + barW / 2}
                          y={Math.max(11, y - 4)}
                          textAnchor="middle"
                          className="fill-slate-600 font-mono text-[9px] dark:fill-slate-300"
                        >
                          {isFallback ? 'FB' : plotVal.toFixed(2)}
                        </text>
                        <text
                          x={x + barW / 2}
                          y={chartH + 18}
                          textAnchor="middle"
                          className="fill-slate-500 text-[10px] dark:fill-slate-400"
                        >
                          {lang === 'ko' ? MONTHS_KO[i] : MONTHS_EN[i]}
                        </text>
                      </g>
                    )
                  })}
                  {pooledY !== null && (
                    <line
                      x1={6}
                      x2={svgW - 6}
                      y1={pooledY}
                      y2={pooledY}
                      className="stroke-emerald-500"
                      strokeWidth={1.5}
                      strokeDasharray="5 4"
                    />
                  )}
                </svg>
              </div>
            )
          })()}
        </div>
      )}
    </div>
  )
}

export interface ComparableRunSeries {
  id: string
  revision: number
  label: string
  metrics: Record<string, number>
  units: string
  sampleSize: string | null
  evidenceClass: string | null
  status: string
}

const COMPARE_PALETTE = [
  '#2563eb', // blue-600
  '#10b981', // emerald-500
  '#8b5cf6', // violet-500
  '#f59e0b', // amber-500
  '#06b6d4', // cyan-500
  '#ec4899', // pink-500
]

export function RunComparisonChart({
  runs,
  lang,
}: {
  runs: ComparableRunSeries[]
  lang: Lang
}) {
  const metricKeys = Array.from(
    new Set(runs.flatMap((r) => Object.keys(r.metrics).filter((k) => typeof r.metrics[k] === 'number'))),
  )
  if (runs.length === 0 || metricKeys.length === 0) return null

  const hasDemo = runs.some((r) => r.evidenceClass === 'demo')
  const distinctUnits = Array.from(new Set(runs.map((r) => r.units).filter(Boolean)))
  const unitText = distinctUnits.length === 1 ? distinctUnits[0] : distinctUnits.join(' / ')

  const allValues = runs.flatMap((r) =>
    metricKeys.map((k) => r.metrics[k]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v)),
  )
  const rawMin = Math.min(0, ...allValues)
  const rawMax = Math.max(0, ...allValues)
  const hasNegative = rawMin < 0
  const maxBound = rawMax > 0 ? rawMax * 1.18 : hasNegative ? 0 : 1
  const minBound = hasNegative ? rawMin * 1.18 : 0
  const range = Math.max(maxBound - minBound, 0.0001)

  const padLeft = 56
  const padRight = 20
  const padTop = 26
  const padBottom = hasNegative ? 56 : 46
  const plotH = 180
  const barW = runs.length <= 2 ? 36 : runs.length === 3 ? 28 : 22
  const innerGap = 6
  const groupW = runs.length * barW + Math.max(0, runs.length - 1) * innerGap
  const groupGap = 44
  const plotW = Math.max(420, metricKeys.length * (groupW + groupGap) + groupGap)
  const svgW = padLeft + plotW + padRight
  const svgH = padTop + plotH + padBottom
  const valueToY = (v: number) => padTop + ((maxBound - v) / range) * plotH
  const zeroY = valueToY(0)
  const tickValues = [0, 0.25, 0.5, 0.75, 1].map((frac) => minBound + (maxBound - minBound) * frac)
  const fmtTick = (val: number) => {
    const abs = Math.abs(val)
    if (abs >= 100) return val.toFixed(1)
    if (abs >= 1) return val.toFixed(2)
    return val.toFixed(3)
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, '선택 실행 간 측정 지표 나란히 비교 (0 기준선)', 'Side-by-Side Run Metric Comparison (Zero Baseline)')}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {unitText
              ? `${t(lang, '축 단위', 'Axis units')}: ${unitText}`
              : t(lang, '축 단위: 각 실행 명세 참조', 'Axis units: see run manifest')}
            {' · '}
            {t(lang, `비교 대상 ${runs.length}건`, `${runs.length} runs compared`)}
          </div>
        </div>
        {hasDemo && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-300 bg-cyan-50 px-2.5 py-1 text-[11px] font-bold tracking-wide text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>SYNTHETIC DEMO</span>
          </span>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        {runs.map((run, idx) => (
          <div
            key={run.id}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/80 bg-slate-50/70 px-2 py-1 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-xs"
              style={{ backgroundColor: COMPARE_PALETTE[idx % COMPARE_PALETTE.length] }}
            />
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">r{run.revision}</span>
            <span className="text-slate-600 dark:text-slate-300">{run.label}</span>
            {run.sampleSize && (
              <span className="font-mono text-[10px] text-slate-400">({run.sampleSize})</span>
            )}
          </div>
        ))}
      </div>

      {/* Grouped SVG Bar Chart */}
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="h-60 w-full min-w-[480px]"
          role="img"
          aria-label={t(
            lang,
            `${runs.length}개 분석 실행의 측정 지표 비교 막대 차트`,
            `Grouped bar chart comparing metrics across ${runs.length} analysis runs`,
          )}
        >
          {/* Y-axis gridlines & labels (strictly 0-anchored) */}
          {tickValues.map((val, tIdx) => {
            const y = valueToY(val)
            const isZero = Math.abs(val) < 1e-9
            return (
              <g key={tIdx}>
                <line
                  x1={padLeft}
                  x2={svgW - padRight}
                  y1={y}
                  y2={y}
                  className={isZero ? 'stroke-slate-300 dark:stroke-slate-700' : 'stroke-slate-200/80 dark:stroke-slate-800'}
                  strokeWidth={isZero ? 1.2 : 1}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                >
                  {fmtTick(val)}
                </text>
              </g>
            )
          })}
          {hasNegative && (
            <line
              x1={padLeft}
              x2={svgW - padRight}
              y1={zeroY}
              y2={zeroY}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeWidth={1.3}
            />
          )}

          {/* Y-axis unit caption */}
          {unitText && (
            <text
              x={padLeft}
              y={13}
              className="fill-slate-500 font-mono text-[10px] font-semibold dark:fill-slate-400"
            >
              {unitText}
            </text>
          )}

          {/* Metric Groups */}
          {metricKeys.map((metric, gIdx) => {
            const groupX = padLeft + groupGap * 0.6 + gIdx * (groupW + groupGap)
            const metricLabel = metric.replace(/_/g, ' ').toUpperCase()
            return (
              <g key={metric}>
                {runs.map((run, rIdx) => {
                  const val = run.metrics[metric]
                  const x = groupX + rIdx * (barW + innerGap)
                  if (typeof val !== 'number' || !Number.isFinite(val)) {
                    return (
                      <text
                        key={run.id}
                        x={x + barW / 2}
                        y={zeroY - 6}
                        textAnchor="middle"
                        className="fill-slate-400 font-mono text-[9px]"
                      >
                        —
                      </text>
                    )
                  }
                  const fill = COMPARE_PALETTE[rIdx % COMPARE_PALETTE.length]
                  if (val === 0) {
                    return (
                      <g key={run.id}>
                        <line x1={x} x2={x + barW} y1={zeroY} y2={zeroY} stroke={fill} strokeWidth={2}>
                          <title>{`r${run.revision} · ${metricLabel}: 0.0000 ${run.units}`}</title>
                        </line>
                        <text
                          x={x + barW / 2}
                          y={Math.max(padTop + 10, zeroY - 5)}
                          textAnchor="middle"
                          className="fill-slate-700 font-mono text-[9px] font-semibold dark:fill-slate-200"
                        >
                          0.000
                        </text>
                      </g>
                    )
                  }
                  const valY = valueToY(val)
                  const isNeg = val < 0
                  const y = isNeg ? zeroY : valY
                  const barH = Math.max(1.5, Math.abs(valY - zeroY))
                  const labelY = isNeg
                    ? Math.min(padTop + plotH + 10, y + barH + 10)
                    : Math.max(padTop + 10, y - 5)
                  return (
                    <g key={run.id}>
                      <rect x={x} y={y} width={barW} height={barH} rx={3} fill={fill} fillOpacity={0.9}>
                        <title>{`r${run.revision} · ${metricLabel}: ${val.toFixed(4)} ${run.units}`}</title>
                      </rect>
                      <text
                        x={x + barW / 2}
                        y={labelY}
                        textAnchor="middle"
                        className="fill-slate-700 font-mono text-[9px] font-semibold dark:fill-slate-200"
                      >
                        {Math.abs(val) >= 100 ? val.toFixed(1) : val.toFixed(3)}
                      </text>
                    </g>
                  )
                })}
                <text
                  x={groupX + groupW / 2}
                  y={padTop + plotH + (hasNegative ? 30 : 20)}
                  textAnchor="middle"
                  className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-300"
                >
                  {metricLabel.length > 22 ? `${metricLabel.slice(0, 21)}…` : metricLabel}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {hasDemo && (
        <div className="flex items-start gap-2 rounded-lg border border-cyan-300/90 bg-cyan-50/80 px-3 py-2 text-[11px] font-medium text-cyan-900 dark:border-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {t(
              lang,
              'SYNTHETIC DEMO 경고: 비교 대상 중 하나 이상이 합성 검산 데이터(demo) 실행입니다. 이 수치는 소프트웨어 검증용이며 실증 과학 결과로 해석할 수 없습니다.',
              'SYNTHETIC DEMO WARNING: One or more compared runs used synthetic fixture (demo) data. Values verify software workflow only and are not empirical scientific evidence.',
            )}
          </span>
        </div>
      )}
    </div>
  )
}
