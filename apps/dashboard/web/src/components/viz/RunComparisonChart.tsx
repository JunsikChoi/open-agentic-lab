import type { Lang } from '../../types'
import { t } from '../../i18n'
import { AlertBanner, Badge } from '../../design-system'
import {
  DemoHatchPattern,
  DemoStrip,
  LegendSwatch,
  MarkerGlyph,
  VIZ_AXIS,
  VIZ_BASELINE,
  VIZ_GRID,
  seriesColor,
  seriesDash,
  seriesMarker,
  useVizId,
} from './encoding'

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

const fmtTick = (val: number) => {
  const abs = Math.abs(val)
  if (abs >= 100) return val.toFixed(1)
  if (abs >= 1) return val.toFixed(2)
  return val.toFixed(3)
}

export function RunComparisonChart({ runs, lang }: { runs: ComparableRunSeries[]; lang: Lang }) {
  const hatchId = useVizId('run-hatch')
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
  const maxBound = rawMax > 0 ? rawMax * 1.25 : hasNegative ? 0 : 1
  const minBound = hasNegative ? rawMin * 1.25 : 0
  const range = Math.max(maxBound - minBound, 0.0001)

  // Geometry budgeted for 12px labels: each bar is wide enough for a 5-char mono value.
  const padLeft = 64
  const padRight = 20
  const padTop = 30
  const padBottom = hasNegative ? 64 : 50
  const plotH = 190
  const barW = 44
  const innerGap = 8
  const groupW = runs.length * barW + Math.max(0, runs.length - 1) * innerGap
  const groupGap = 40
  const plotW = Math.max(420, metricKeys.length * (groupW + groupGap) + groupGap)
  const svgW = padLeft + plotW + padRight
  const svgH = padTop + plotH + padBottom
  const valueToY = (v: number) => padTop + ((maxBound - v) / range) * plotH
  const zeroY = valueToY(0)
  const tickValues = [0, 0.25, 0.5, 0.75, 1].map((frac) => minBound + (maxBound - minBound) * frac)

  return (
    <div className="min-w-0 space-y-3 rounded-xl border border-border-default bg-surface-1 p-4">
      {hasDemo && <DemoStrip />}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="ods-label-md text-fg-primary">
            {t(lang, '선택 실행 간 측정 지표 나란히 비교 (0 기준선)', 'Side-by-Side Run Metric Comparison (Zero Baseline)')}
          </div>
          <div className="mt-0.5 ods-caption text-fg-muted">
            {unitText
              ? `${t(lang, '축 단위', 'Axis units')}: ${unitText}`
              : t(lang, '축 단위: 각 실행 명세 참조', 'Axis units: see run manifest')}
            {' · '}
            {t(lang, `비교 대상 ${runs.length}건`, `${runs.length} runs compared`)}
          </div>
        </div>
        {hasDemo && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
      </div>

      <ul className="flex flex-wrap items-center gap-2" aria-label={t(lang, '범례', 'Legend')}>
        {runs.map((run, idx) => (
          <li
            key={run.id}
            data-series-index={idx}
            className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 ods-caption"
          >
            <LegendSwatch color={seriesColor(idx)} shape={seriesMarker(idx)} dash={seriesDash(idx)} line />
            <span className="ods-mono-data font-semibold text-fg-primary">r{run.revision}</span>
            <span className="min-w-0 break-all text-fg-secondary">{run.label}</span>
            {run.sampleSize && <span className="ods-mono-data text-fg-muted">({run.sampleSize})</span>}
            {run.evidenceClass === 'demo' && <Badge tone="demo">demo</Badge>}
          </li>
        ))}
      </ul>

      <div className="relative max-w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          width={svgW}
          height={svgH}
          className="block max-w-none"
          role="img"
          aria-label={t(
            lang,
            `${runs.length}개 분석 실행의 측정 지표 비교 막대 차트`,
            `Grouped bar chart comparing metrics across ${runs.length} analysis runs`,
          )}
        >
          <defs>
            <DemoHatchPattern id={hatchId} />
          </defs>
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
                  style={{ stroke: isZero ? VIZ_BASELINE : VIZ_GRID, strokeWidth: isZero ? 1.3 : 1 }}
                  strokeDasharray={isZero ? undefined : '3 3'}
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" className="ods-mono-data fill-fg-muted">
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
              style={{ stroke: VIZ_BASELINE, strokeWidth: 1.4 }}
            />
          )}
          <line x1={padLeft} x2={padLeft} y1={padTop} y2={padTop + plotH} style={{ stroke: VIZ_AXIS }} />
          {unitText && (
            <text x={padLeft} y={16} className="ods-mono-data fill-fg-muted">
              {unitText}
            </text>
          )}

          {metricKeys.map((metric, gIdx) => {
            const groupX = padLeft + groupGap * 0.6 + gIdx * (groupW + groupGap)
            const metricLabel = metric.replace(/_/g, ' ').toUpperCase()
            const maxChars = Math.max(8, Math.floor((groupW + groupGap - 8) / 7))
            return (
              <g key={metric} data-metric={metric}>
                {runs.map((run, rIdx) => {
                  const val = run.metrics[metric]
                  const x = groupX + rIdx * (barW + innerGap)
                  const color = seriesColor(rIdx)
                  const isDemoRun = run.evidenceClass === 'demo'
                  if (typeof val !== 'number' || !Number.isFinite(val)) {
                    return (
                      <text key={run.id} x={x + barW / 2} y={zeroY - 6} textAnchor="middle" className="ods-mono-data fill-fg-muted">
                        —
                      </text>
                    )
                  }
                  const valY = valueToY(val)
                  const isNeg = val < 0
                  const y = val === 0 ? zeroY - 1 : isNeg ? zeroY : valY
                  const barH = val === 0 ? 2 : Math.max(1.5, Math.abs(valY - zeroY))
                  const markerY = isNeg ? y + barH + 7 : y - 7
                  const labelY = isNeg ? Math.min(padTop + plotH + 14, markerY + 16) : Math.max(padTop - 4, markerY - 8)
                  const title = `r${run.revision} · ${metricLabel}: ${val.toFixed(4)} ${run.units}`
                  return (
                    <g key={run.id} data-series-index={rIdx}>
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={barH}
                        rx={3}
                        style={{ fill: color, fillOpacity: 0.88, stroke: color, strokeWidth: 1.5 }}
                        strokeDasharray={seriesDash(rIdx)}
                      >
                        <title>{title}</title>
                      </rect>
                      {isDemoRun && (
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={3}
                          data-demo-hatch="true"
                          style={{ fill: `url(#${hatchId})`, opacity: 0.4 }}
                        />
                      )}
                      <MarkerGlyph shape={seriesMarker(rIdx)} cx={x + barW / 2} cy={markerY} size={9} color={color} />
                      <text x={x + barW / 2} y={labelY} textAnchor="middle" className="ods-mono-data fill-fg-primary">
                        {val === 0 ? '0.000' : Math.abs(val) >= 100 ? val.toFixed(1) : val.toFixed(3)}
                      </text>
                    </g>
                  )
                })}
                <g>
                  <title>{metricLabel}</title>
                  <text
                    x={groupX + groupW / 2}
                    y={padTop + plotH + (hasNegative ? 40 : 26)}
                    textAnchor="middle"
                    className="ods-caption fill-fg-secondary"
                  >
                    {metricLabel.length > maxChars ? `${metricLabel.slice(0, maxChars - 1)}…` : metricLabel}
                  </text>
                </g>
              </g>
            )
          })}
        </svg>
      </div>

      {hasDemo && (
        <AlertBanner tone="demo">
          {t(
            lang,
            '비교 대상 중 하나 이상이 합성 검산 데이터(demo) 실행입니다. 이 수치는 소프트웨어 검증용이며 실증 과학 결과로 해석할 수 없습니다.',
            'One or more compared runs used synthetic fixture (demo) data. Values verify software workflow only and are not empirical scientific evidence.',
          )}
        </AlertBanner>
      )}
    </div>
  )
}
