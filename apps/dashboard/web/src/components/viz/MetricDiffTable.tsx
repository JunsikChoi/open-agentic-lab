import type { LabRecord, Lang } from '../../types'
import { t } from '../../i18n'
import { Badge, Panel } from '../../design-system'
import {
  extractUnits,
  formatMetricDelta,
  formatMetricValue,
  isLowerBetterMetric,
  metricUnits,
  metricValue,
} from './runCompareModel'
import type { DeltaDirection } from './runCompareModel'
import { TABLE, TBODY, TD, TH, THEAD, TR, TableScroll } from './vizTable'

// Delta direction is dual-encoded: colour token + arrow glyph + text word.
const DIRECTION_STYLE: Record<DeltaDirection, { className: string; glyph: string; ko: string; en: string }> = {
  none: { className: 'text-fg-muted', glyph: '', ko: '', en: '' },
  neutral: { className: 'text-fg-secondary', glyph: '', ko: '', en: '' },
  better: { className: 'text-intent-verified-fg', glyph: '▼', ko: '개선', en: 'better' },
  worse: { className: 'text-intent-attention-fg', glyph: '▲', ko: '악화', en: 'worse' },
  overflow: { className: 'text-intent-attention-fg', glyph: '', ko: '차이가 표현 범위 초과', en: 'difference exceeds numeric range' },
}

export function MetricDiffTable({
  runs,
  metricKeys,
  lang,
}: {
  runs: LabRecord[]
  metricKeys: string[]
  lang: Lang
}) {
  const baseline = runs[0]
  return (
    <Panel
      title={t(lang, '지표 변화량 비교표 (Metric Diff & Δ)', 'Metric Diff Table (Exact Δ)')}
      subtitle={t(
        lang,
        '기준 실행(가장 이른 리비전) 대비 각 실행의 절대 변화량(Δ)과 상대 변화율(%)을 표시합니다. 단위가 다른 지표는 Δ를 계산하지 않습니다.',
        'Shows exact values, units, and absolute/relative deltas (Δ) against the earliest selected baseline run. Deltas are never computed across differing units.',
      )}
      noPad
    >
      <TableScroll>
        <table className={TABLE}>
          <thead className={THEAD}>
            <tr>
              <th className={`${TH} pl-5`}>{t(lang, '측정 지표', 'Metric')}</th>
              {runs.map((run, idx) => (
                <th key={run.id} className={TH}>
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="ods-mono-data text-fg-primary">r{run.revision}</span>
                    <span className="font-normal normal-case text-fg-muted">
                      {idx === 0 ? t(lang, '(기준)', '(Base)') : `(Δ vs r${baseline.revision})`}
                    </span>
                  </span>
                </th>
              ))}
              <th className={TH}>{t(lang, '단위', 'Units')}</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {metricKeys.map((metric) => {
              const baseVal = metricValue(baseline, metric)
              const units = metricUnits(runs, (r) => metricValue(r, metric) !== undefined, extractUnits)
              const mismatch = units.length > 1
              return (
                <tr key={metric} className={TR} data-unit-mismatch={mismatch ? 'true' : undefined}>
                  <td className={`${TD} pl-5`}>
                    <div className="ods-mono-data font-semibold text-fg-primary">
                      {metric.replace(/_/g, ' ').toUpperCase()}
                    </div>
                    {isLowerBetterMetric(metric) && (
                      <div className="mt-0.5 ods-caption text-fg-muted">{t(lang, '낮을수록 유리', 'lower is better')}</div>
                    )}
                    {mismatch && (
                      <Badge tone="attention" className="mt-1">
                        {t(lang, '단위 불일치', 'Unit mismatch')}
                      </Badge>
                    )}
                  </td>
                  {runs.map((run, idx) => {
                    const val = metricValue(run, metric)
                    const runUnit = extractUnits(run)
                    if (mismatch) {
                      return (
                        <td key={run.id} className={`${TD} ods-mono-data`}>
                          <div className="font-semibold text-fg-primary">
                            {formatMetricValue(val)} {val !== undefined ? runUnit || t(lang, '단위 미확인', 'unit unknown') : ''}
                          </div>
                          {idx > 0 && (
                            <div className="mt-0.5 text-intent-attention-fg" data-delta-direction="unit-mismatch">
                              {t(lang, 'Δ 계산 안 함 (단위 불일치)', 'Δ not computed (unit mismatch)')}
                            </div>
                          )}
                        </td>
                      )
                    }
                    const delta = idx > 0 ? formatMetricDelta(metric, baseVal, val) : null
                    const style = delta ? DIRECTION_STYLE[delta.direction] : null
                    return (
                      <td key={run.id} className={`${TD} ods-mono-data`}>
                        <div className="font-semibold text-fg-primary">{formatMetricValue(val)}</div>
                        {delta && style && (
                          <div className={`mt-0.5 ${style.className}`} data-delta-direction={delta.direction}>
                            Δ {delta.text}
                            {delta.pctOverflow && (
                              <span className="ml-1 whitespace-nowrap text-intent-attention-fg">
                                ({t(lang, '% 수치 범위 초과', '% exceeds numeric range')})
                              </span>
                            )}
                            {(style.glyph || delta.direction === 'overflow') && (
                              <span className="ml-1 whitespace-nowrap">
                                {style.glyph && <span aria-hidden="true">{style.glyph} </span>}
                                {lang === 'ko' ? style.ko : style.en}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    )
                  })}
                  <td className={`${TD} ods-mono-data text-fg-muted`}>
                    {units.length === 0 ? '—' : units.join(' ≠ ')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </Panel>
  )
}
