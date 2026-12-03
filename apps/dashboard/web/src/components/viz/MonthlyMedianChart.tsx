import type { Lang } from '../../types'
import { t } from '../../i18n'
import { Badge } from '../../design-system'
import { DemoHatchPattern, DemoStrip, LegendSwatch, VIZ_BASELINE, VIZ_GRID, seriesColor, useVizId } from './encoding'

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_KO = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월']

/** Training-window monthly median bars with a dashed pooled-median baseline. */
export function MonthlyMedianChart({
  monthlyMedians,
  pooledMedian,
  fallbackMonths,
  units,
  isDemo,
  lang,
}: {
  monthlyMedians: (number | null)[]
  pooledMedian: number | undefined
  fallbackMonths: number[]
  units: string
  isDemo: boolean
  lang: Lang
}) {
  const hatchId = useVizId('monthly-hatch')
  const fallbackId = useVizId('monthly-fallback')
  const numericVals = monthlyMedians.filter((v): v is number => typeof v === 'number')
  const ceiling = Math.max(...numericVals, pooledMedian ?? 0, 0.1) * 1.15
  const chartH = 150
  const barW = 40
  const gap = 10
  const topPad = 20
  const svgW = 12 * (barW + gap) + 24
  const svgH = topPad + chartH + 34
  const pooledY = pooledMedian !== undefined ? topPad + chartH - (pooledMedian / ceiling) * chartH : null
  const barColor = seriesColor(1)

  return (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface-1 p-4">
      {isDemo && <DemoStrip />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="ods-label-md text-fg-primary">
            {t(lang, '학습 구간 월별 중앙값 유량 (2016–2019)', 'Training Monthly Median Streamflow (2016–2019)')}
          </div>
          <div className="ods-caption text-fg-muted">
            {t(lang, '점선: 전체 통합 중앙값 기준선', 'Dashed line: Pooled training median baseline')}
            {pooledMedian !== undefined && ` (${pooledMedian.toFixed(3)} ${units})`}
          </div>
        </div>
        {fallbackMonths.length > 0 && (
          <Badge tone="attention">
            {t(lang, '결측 월 대체', 'Fallback months')}: {fallbackMonths.join(', ')}
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 ods-caption text-fg-secondary">
        <span className="inline-flex items-center gap-1.5">
          <LegendSwatch color={barColor} shape="square" />
          {t(lang, '월별 중앙값', 'Monthly median')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <LegendSwatch color={VIZ_BASELINE} shape="bar" dash="5 4" line />
          {t(lang, '통합 중앙값', 'Pooled median')}
        </span>
        {fallbackMonths.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <LegendSwatch color="var(--intent-attention-solid)" shape="triangle" />
            {t(lang, 'FB = 대체값', 'FB = fallback value')}
          </span>
        )}
      </div>
      <div className="relative max-w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          width={svgW}
          height={svgH}
          className="block max-w-none"
          role="img"
          aria-label={t(lang, '월별 중앙값 차트', 'Monthly medians bar chart')}
        >
          <defs>
            <DemoHatchPattern id={hatchId} />
            <pattern id={fallbackId} patternUnits="userSpaceOnUse" width={6} height={6}>
              <rect width={6} height={6} style={{ fill: 'var(--intent-attention-bg)' }} />
              <circle cx={3} cy={3} r={1.2} style={{ fill: 'var(--intent-attention-solid)' }} />
            </pattern>
          </defs>
          <line x1={6} x2={svgW - 6} y1={topPad + chartH} y2={topPad + chartH} style={{ stroke: VIZ_GRID }} />
          {monthlyMedians.map((val, i) => {
            const isFallback = val === null
            const plotVal = isFallback ? (pooledMedian ?? 0) : val
            const barH = Math.max(2, (plotVal / ceiling) * chartH)
            const x = 12 + i * (barW + gap)
            const y = topPad + chartH - barH
            return (
              <g key={i} data-month={i + 1}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={3}
                  style={
                    isFallback
                      ? { fill: `url(#${fallbackId})`, stroke: 'var(--intent-attention-solid)', strokeWidth: 1.2 }
                      : { fill: barColor, fillOpacity: 0.9 }
                  }
                  strokeDasharray={isFallback ? '3 2' : undefined}
                />
                {isDemo && !isFallback && (
                  <rect x={x} y={y} width={barW} height={barH} rx={3} style={{ fill: `url(#${hatchId})`, opacity: 0.55 }} />
                )}
                <text
                  x={x + barW / 2}
                  y={Math.max(14, y - 5)}
                  textAnchor="middle"
                  className="ods-mono-data fill-fg-secondary"
                >
                  {isFallback ? 'FB' : plotVal.toFixed(2)}
                </text>
                <text x={x + barW / 2} y={topPad + chartH + 20} textAnchor="middle" className="ods-caption fill-fg-muted">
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
              style={{ stroke: VIZ_BASELINE, strokeWidth: 1.5 }}
              strokeDasharray="5 4"
            />
          )}
        </svg>
      </div>
    </div>
  )
}
