import { useMemo } from 'react'
import { FlaskConical } from 'lucide-react'
import type { LabRecord, Lang } from '../../types'
import { formatDateTime, STANDINGS_LABEL, statusName, t } from '../../i18n'
import { AlertBanner, Badge, EmptyState, HashChip, Panel, statusTone } from '../../design-system'
import { RunComparisonChart } from './RunComparisonChart'
import type { ComparableRunSeries } from './RunComparisonChart'
import { MetricDiffTable } from './MetricDiffTable'
import { extractMethodInfo, extractSampleSize, extractUnits } from './runCompareModel'
import { LINK_BUTTON, SelectCard, TABLE, TBODY, TD, TH, THEAD, TR, TableScroll } from './vizTable'

function standingLabel(run: LabRecord, lang: Lang) {
  return STANDINGS_LABEL[run.standing ?? 'recorded']?.[lang] ?? run.standing
}

export function AnalysisRunsSection({
  runs,
  compared,
  selectedIds,
  onToggle,
  onSelectRecord,
  lang,
}: {
  runs: LabRecord[]
  compared: LabRecord[]
  selectedIds: string[]
  onToggle: (id: string) => void
  onSelectRecord: (id: string) => void
  lang: Lang
}) {
  const chartSeries: ComparableRunSeries[] = useMemo(
    () =>
      compared
        .filter((r) => r.payload?.result?.metrics && Object.keys(r.payload.result.metrics).length > 0)
        .map((r) => ({
          id: r.id,
          revision: r.revision,
          label: extractMethodInfo(r).id,
          metrics: r.payload.result.metrics as Record<string, number>,
          units: extractUnits(r),
          sampleSize: extractSampleSize(r, lang),
          evidenceClass: r.payload?.evidence_class ?? null,
          status: r.payload?.status ?? 'recorded',
        })),
    [compared, lang],
  )

  const metricKeys = useMemo(
    () =>
      Array.from(
        new Set(
          compared.flatMap((r) => {
            const m = r.payload?.result?.metrics
            if (!m || typeof m !== 'object') return []
            return Object.keys(m).filter((k) => typeof m[k] === 'number')
          }),
        ),
      ),
    [compared],
  )

  if (runs.length === 0) {
    return (
      <Panel title={t(lang, '격리 분석 실행 비교', 'Analysis Run Comparison')}>
        <EmptyState
          icon={<FlaskConical className="h-5 w-5" />}
          title={t(lang, '기록된 격리 분석 실행이 없습니다', 'No isolated analysis runs recorded')}
          description={t(
            lang,
            'G4 분석 단계에 도달해 격리 분석을 실행하면 지표 델타와 방법 SHA-256을 비교할 수 있습니다.',
            'Execute an isolated analysis at G4 to compare metrics, units, sample sizes and method SHA-256 digests.',
          )}
        />
      </Panel>
    )
  }

  const anyDemo = compared.some((r) => r.payload?.evidence_class === 'demo')
  const unknownText = t(lang, '미확인', 'Unknown')

  return (
    <div className="space-y-5">
      <Panel
        title={t(lang, '비교할 분석 실행 선택', 'Select Analysis Runs to Compare')}
        subtitle={t(
          lang,
          '가장 낮은 리비전이 기준(Baseline)이 되며, 이후 실행과의 차이(Δ)를 계산합니다.',
          'The earliest selected revision acts as the baseline; deltas (Δ) are computed for each subsequent run.',
        )}
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {runs.map((run) => {
            const method = extractMethodInfo(run)
            return (
              <SelectCard key={run.id} checked={selectedIds.includes(run.id)} onToggle={() => onToggle(run.id)}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="ods-mono-data font-bold text-fg-primary">r{run.revision}</span>
                  <Badge tone={statusTone(run.payload?.status)}>{statusName(run.payload?.status ?? 'recorded', lang)}</Badge>
                  {run.payload?.evidence_class && (
                    <Badge tone={statusTone(run.payload.evidence_class)}>{run.payload.evidence_class}</Badge>
                  )}
                </div>
                <div className="mt-1 truncate ods-mono-data text-fg-secondary">{method.id}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 ods-caption text-fg-muted">
                  <span>{standingLabel(run, lang)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateTime(run.created_at, lang)}</span>
                </div>
              </SelectCard>
            )
          })}
        </div>
        {runs.length === 1 && (
          <p className="mt-3 rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 ods-body-sm text-fg-secondary">
            {t(
              lang,
              '현재 분석 실행이 1건 기록되어 있습니다. 단계를 재개하거나 추가 분석을 실행하면 2건 이상을 나란히 비교하고 정확한 지표 변화량(Δ)을 볼 수 있습니다.',
              'One analysis run is recorded so far. Reopen and re-run or execute an additional method to compare exact metric deltas (Δ) side-by-side.',
            )}
          </p>
        )}
      </Panel>

      {anyDemo && (
        <AlertBanner tone="demo" title={t(lang, '합성 검산 데이터 포함', 'Synthetic Fixture Included')}>
          {t(
            lang,
            '선택된 비교 실행 중 demo(합성 데이터) 항목이 포함되어 있습니다. 합성 실행과 실증 실행의 지표는 동일 근거 등급으로 취급할 수 없습니다.',
            'At least one selected run uses synthetic fixture (demo) data. Synthetic workflow metrics must never be equated with empirical observations.',
          )}
        </AlertBanner>
      )}

      {chartSeries.length > 0 && <RunComparisonChart runs={chartSeries} lang={lang} />}

      {metricKeys.length > 0 && <MetricDiffTable runs={compared} metricKeys={metricKeys} lang={lang} />}

      <Panel
        title={t(lang, '실행 메타데이터 · 표본 크기 · 방법 다이제스트', 'Run Provenance, Sample Size & Method SHA-256')}
        noPad
      >
        <TableScroll>
          <table className={TABLE}>
            <thead className={THEAD}>
              <tr>
                <th className={`${TH} pl-5`}>{t(lang, '리비전', 'Rev')}</th>
                <th className={TH}>{t(lang, '방법 ID', 'Method')}</th>
                <th className={TH}>{t(lang, '상태 · 유효성', 'Status / Standing')}</th>
                <th className={TH}>{t(lang, '근거 분류', 'Evidence Class')}</th>
                <th className={TH}>{t(lang, '표본 크기 · 단위', 'Sample / Units')}</th>
                <th className={TH}>{t(lang, '방법 SHA-256', 'Method SHA-256')}</th>
                <th className={`${TH} pr-5 text-right`}>{t(lang, '상세', 'Inspect')}</th>
              </tr>
            </thead>
            <tbody className={TBODY}>
              {compared.map((run) => {
                const method = extractMethodInfo(run)
                const sample = extractSampleSize(run, lang)
                const units = extractUnits(run)
                const failure = run.payload?.status === 'failed' ? run.payload?.error || run.payload?.error_code : null
                return (
                  <tr key={run.id} className={TR}>
                    <td className={`${TD} pl-5 ods-mono-data font-semibold text-fg-primary`}>r{run.revision}</td>
                    <td className={`${TD} ods-mono-data text-fg-secondary`}>
                      {method.id}
                      {failure && <div className="mt-0.5 text-intent-danger-fg">{failure}</div>}
                    </td>
                    <td className={TD}>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={statusTone(run.payload?.status)}>{statusName(run.payload?.status ?? 'recorded', lang)}</Badge>
                        <Badge tone={statusTone(run.standing)}>{standingLabel(run, lang)}</Badge>
                      </div>
                    </td>
                    <td className={TD}>
                      {run.payload?.evidence_class ? (
                        <Badge tone={statusTone(run.payload.evidence_class)}>{run.payload.evidence_class}</Badge>
                      ) : (
                        <span className="text-fg-muted">—</span>
                      )}
                    </td>
                    <td className={`${TD} ods-mono-data text-fg-secondary`}>
                      <div>{sample ?? unknownText}</div>
                      {units && <div className="text-fg-muted">{units}</div>}
                    </td>
                    <td className={TD}>
                      {method.sha256 ? (
                        <HashChip hash={method.sha256} />
                      ) : (
                        <span className="ods-mono-data text-fg-muted">{unknownText}</span>
                      )}
                    </td>
                    <td className={`${TD} pr-5 text-right`}>
                      <button type="button" onClick={() => onSelectRecord(run.id)} className={LINK_BUTTON}>
                        {t(lang, '영수증 →', 'Receipt →')}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
    </div>
  )
}
