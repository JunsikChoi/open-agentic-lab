import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Bot, CheckSquare, FlaskConical, GitCompare, Link2, Square } from 'lucide-react'
import type { LabRecord, Lang } from '../types'
import { formatDateTime, roleName, shortHash, STANDINGS_LABEL, statusName, t } from '../i18n'
import { RunComparisonChart, type ComparableRunSeries } from './Charts'
import { Badge, EmptyState, HashChip, Panel, statusTone } from './ui'

function extractUnits(record: LabRecord): string {
  const result = record.payload?.result
  const manifest = result?.manifest
  if (typeof manifest?.units === 'string') return manifest.units
  if (typeof manifest?.units?.observed === 'string') return manifest.units.observed
  const reservedDs = result?.reserved_dataset
  if (typeof reservedDs?.units === 'string') return reservedDs.units
  if (typeof reservedDs?.units?.observed === 'string') return reservedDs.units.observed
  return ''
}

function extractSampleSize(record: LabRecord, lang: Lang): string | null {
  const result = record.payload?.result
  if (!result) return null
  if (typeof result.paired_days === 'number') {
    return `n = ${result.paired_days.toLocaleString()} ${t(lang, '일', 'days')}`
  }
  if (typeof result.coverage?.scored_objects === 'number') {
    const obs = typeof result.coverage?.scored_observations === 'number'
      ? ` (${result.coverage.scored_observations.toLocaleString()} ${t(lang, '관측', 'obs')})`
      : ''
    return `n = ${result.coverage.scored_objects} ${t(lang, '천체', 'objects')}${obs}`
  }
  if (typeof result.row_count === 'number') {
    return `n = ${result.row_count.toLocaleString()} ${t(lang, '행', 'rows')}`
  }
  return null
}

function extractMethodInfo(record: LabRecord): { id: string; sha256: string | null } {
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

function isLowerBetterMetric(metricKey: string): boolean {
  const tokens = metricKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (tokens.some((tok) => NON_ERROR_TOKENS.has(tok))) return false
  return tokens.some((tok) => LOWER_IS_BETTER_TOKENS.has(tok))
}

function formatMetricDelta(
  metricKey: string,
  base: number | undefined,
  curr: number | undefined,
): { text: string; tone: string } {
  if (typeof base !== 'number' || typeof curr !== 'number' || !Number.isFinite(base) || !Number.isFinite(curr)) {
    return { text: '—', tone: 'text-slate-400' }
  }
  const diff = curr - base
  const sign = diff > 0 ? '+' : ''
  const pct = base !== 0 ? ` (${sign}${((diff / Math.abs(base)) * 100).toFixed(1)}%)` : ''
  const directional = isLowerBetterMetric(metricKey)
  const tone =
    !directional || Math.abs(diff) < 1e-12
      ? 'text-slate-500 dark:text-slate-400'
      : diff < 0
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-amber-700 dark:text-amber-400'
  return { text: `${sign}${diff.toFixed(4)}${pct}`, tone }
}

export function RunComparePanel({
  records,
  lang,
  onSelectRecord,
}: {
  records: LabRecord[]
  lang: Lang
  onSelectRecord: (id: string) => void
}) {
  const analysisRuns = useMemo(
    () => [...records].reverse().filter((r) => r.kind === 'run' || r.kind === 'reserved_evaluation'),
    [records],
  )
  const providerRuns = useMemo(
    () => [...records].reverse().filter((r) => r.kind === 'provider_run' || r.kind === 'provider_reservation'),
    [records],
  )

  const [section, setSection] = useState<'analysis' | 'provider'>(() =>
    analysisRuns.length > 0 ? 'analysis' : 'provider',
  )

  const [selectedAnalysisIds, setSelectedAnalysisIds] = useState<string[]>(() =>
    analysisRuns.slice(0, 2).map((r) => r.id),
  )
  const [selectedProviderIds, setSelectedProviderIds] = useState<string[]>(() =>
    providerRuns.slice(0, 2).map((r) => r.id),
  )

  // Keep selections synced if records update (e.g. after running a new analysis)
  useEffect(() => {
    setSelectedAnalysisIds((prev) => {
      const valid = prev.filter((id) => analysisRuns.some((r) => r.id === id))
      if (valid.length >= Math.min(2, analysisRuns.length)) return valid
      return analysisRuns.slice(0, 2).map((r) => r.id)
    })
  }, [analysisRuns])

  useEffect(() => {
    setSelectedProviderIds((prev) => {
      const valid = prev.filter((id) => providerRuns.some((r) => r.id === id))
      if (valid.length >= Math.min(2, providerRuns.length)) return valid
      return providerRuns.slice(0, 2).map((r) => r.id)
    })
  }, [providerRuns])

  useEffect(() => {
    if (section === 'analysis' && analysisRuns.length === 0 && providerRuns.length > 0) {
      setSection('provider')
    } else if (section === 'provider' && providerRuns.length === 0 && analysisRuns.length > 0) {
      setSection('analysis')
    }
  }, [section, analysisRuns.length, providerRuns.length])

  const toggleSelection = (id: string, list: string[], setter: (next: string[]) => void) => {
    if (list.includes(id)) {
      if (list.length <= 1) return
      setter(list.filter((x) => x !== id))
    } else {
      setter([...list, id])
    }
  }

  // Order compared runs chronologically (oldest selected = Baseline Run A, newer = Run B, C...)
  const comparedAnalysis = useMemo(() => {
    const picked = analysisRuns.filter((r) => selectedAnalysisIds.includes(r.id))
    return [...picked].sort((a, b) => a.revision - b.revision)
  }, [analysisRuns, selectedAnalysisIds])

  const comparedProviders = useMemo(() => {
    const picked = providerRuns.filter((r) => selectedProviderIds.includes(r.id))
    return [...picked].sort((a, b) => a.revision - b.revision)
  }, [providerRuns, selectedProviderIds])

  const chartSeries: ComparableRunSeries[] = useMemo(
    () =>
      comparedAnalysis
        .filter((r) => r.payload?.result?.metrics && Object.keys(r.payload.result.metrics).length > 0)
        .map((r) => {
          const method = extractMethodInfo(r)
          return {
            id: r.id,
            revision: r.revision,
            label: method.id,
            metrics: r.payload.result.metrics as Record<string, number>,
            units: extractUnits(r),
            sampleSize: extractSampleSize(r, lang),
            evidenceClass: r.payload?.evidence_class ?? null,
            status: r.payload?.status ?? 'recorded',
          }
        }),
    [comparedAnalysis, lang],
  )

  const allMetricKeys = useMemo(
    () =>
      Array.from(
        new Set(
          comparedAnalysis.flatMap((r) => {
            const m = r.payload?.result?.metrics
            if (!m || typeof m !== 'object') return []
            return Object.keys(m).filter((k) => typeof m[k] === 'number')
          }),
        ),
      ),
    [comparedAnalysis],
  )

  const anyAnalysisDemo = comparedAnalysis.some((r) => r.payload?.evidence_class === 'demo')
  const recordById = useMemo(() => new Map(records.map((r) => [r.id, r])), [records])

  if (analysisRuns.length === 0 && providerRuns.length === 0) {
    return (
      <Panel title={t(lang, '실험 · 실행 비교', 'Experiment & Run Comparison')}>
        <EmptyState
          icon={<GitCompare className="h-5 w-5" />}
          title={t(lang, '비교할 실행 기록이 아직 없습니다', 'No runs available to compare yet')}
          description={t(
            lang,
            'G4 격리 분석이나 제한된 AI 보조 역할을 실행하면, 실패하거나 대체된 과거 리비전을 포함해 모든 실행을 나란히 비교할 수 있습니다.',
            'Run an isolated G4 analysis or bounded assistant role to compare metrics, provenance hashes, tokens, costs and retry chains across revisions.',
          )}
        />
      </Panel>
    )
  }

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSection('analysis')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              section === 'analysis'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>
              {t(lang, `격리 분석 비교 (${analysisRuns.length})`, `Analysis Runs (${analysisRuns.length})`)}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSection('provider')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              section === 'provider'
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>
              {t(lang, `에이전트 호출 비교 (${providerRuns.length})`, `Agent / Provider Runs (${providerRuns.length})`)}
            </span>
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '실패하거나 대체된 과거 리비전을 포함해 불변 기록 2건 이상을 선택해 비교하세요.',
            'Select 2 or more immutable runs — including failed or superseded revisions — to compare side-by-side.',
          )}
        </p>
      </div>

      {/* SECTION A: ISOLATED ANALYSIS RUNS COMPARISON */}
      {section === 'analysis' && (
        <>
          {analysisRuns.length === 0 ? (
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
          ) : (
            <div className="space-y-5">
              {/* Run Selector */}
              <Panel
                title={t(lang, '비교할 분석 실행 선택', 'Select Analysis Runs to Compare')}
                subtitle={t(
                  lang,
                  '가장 낮은 리비전이 기준(Baseline)이 되며, 이후 실행과의 차이(Δ)를 계산합니다.',
                  'The earliest selected revision acts as the baseline; deltas (Δ) are computed for each subsequent run.',
                )}
              >
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {analysisRuns.map((run) => {
                    const checked = selectedAnalysisIds.includes(run.id)
                    const method = extractMethodInfo(run)
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => toggleSelection(run.id, selectedAnalysisIds, setSelectedAnalysisIds)}
                        aria-pressed={checked}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left text-xs transition ${
                          checked
                            ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/35'
                            : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              r{run.revision}
                            </span>
                            <Badge tone={statusTone(run.payload?.status)}>
                              {statusName(run.payload?.status ?? 'recorded', lang)}
                            </Badge>
                            {run.payload?.evidence_class && (
                              <Badge tone={statusTone(run.payload.evidence_class)}>
                                {run.payload.evidence_class}
                              </Badge>
                            )}
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            {method.id}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                            <span>{STANDINGS_LABEL[run.standing ?? 'recorded']?.[lang] ?? run.standing}</span>
                            <span>·</span>
                            <span>{formatDateTime(run.created_at, lang)}</span>
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {analysisRuns.length === 1 && (
                  <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                    {t(
                      lang,
                      '현재 분석 실행이 1건 기록되어 있습니다. 단계를 재개하거나 추가 분석을 실행하면 2건 이상을 나란히 비교하고 정확한 지표 변화량(Δ)을 볼 수 있습니다.',
                      'One analysis run is recorded so far. Reopen and re-run or execute an additional method to compare exact metric deltas (Δ) side-by-side.',
                    )}
                  </p>
                )}
              </Panel>

              {/* Conspicuous Synthetic Demo Banner (when any compared run is demo) */}
              {anyAnalysisDemo && (
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-cyan-300 bg-cyan-50/90 px-4 py-3 text-xs text-cyan-950 dark:border-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-100"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
                  <div>
                    <div className="font-bold tracking-wide">SYNTHETIC DEMO · {t(lang, '합성 검산 데이터 포함', 'Synthetic Fixture Included')}</div>
                    <p className="mt-0.5 leading-5">
                      {t(
                        lang,
                        '선택된 비교 실행 중 demo(합성 데이터) 항목이 포함되어 있습니다. 합성 실행과 실증 실행의 지표는 동일 근거 등급으로 취급할 수 없습니다.',
                        'At least one selected run uses synthetic fixture (demo) data. Synthetic workflow metrics must never be equated with empirical observations.',
                      )}
                    </p>
                  </div>
                </div>
              )}

              {/* Grouped Side-by-Side SVG Bar Chart */}
              {chartSeries.length > 0 && <RunComparisonChart runs={chartSeries} lang={lang} />}

              {/* Metric Diff Table */}
              {allMetricKeys.length > 0 && (
                <Panel
                  title={t(lang, '지표 변화량 비교표 (Metric Diff & Δ)', 'Metric Diff Table (Exact Δ)')}
                  subtitle={t(
                    lang,
                    '기준 실행(가장 이른 리비전) 대비 각 실행의 절대 변화량(Δ)과 상대 변화율(%)을 표시합니다.',
                    'Shows exact values, units, and absolute/relative deltas (Δ) against the earliest selected baseline run.',
                  )}
                  noPad
                >
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                        <tr>
                          <th className="px-5 py-2.5">{t(lang, '측정 지표', 'Metric')}</th>
                          {comparedAnalysis.map((run, idx) => (
                            <th key={run.id} className="px-4 py-2.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-slate-900 dark:text-slate-100">r{run.revision}</span>
                                <span className="text-[10px] font-normal text-slate-400">
                                  {idx === 0 ? t(lang, '(기준)', '(Base)') : `(Δ vs r${comparedAnalysis[0].revision})`}
                                </span>
                              </div>
                            </th>
                          ))}
                          <th className="px-4 py-2.5">{t(lang, '단위', 'Units')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {allMetricKeys.map((metric) => {
                          const baseVal = comparedAnalysis[0]?.payload?.result?.metrics?.[metric] as number | undefined
                          const units =
                            Array.from(new Set(comparedAnalysis.map(extractUnits).filter(Boolean))).join(' / ') || '—'
                          const lowerBetter = isLowerBetterMetric(metric)
                          return (
                            <tr key={metric} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="px-5 py-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                                <div>{metric.replace(/_/g, ' ').toUpperCase()}</div>
                                {lowerBetter && (
                                  <div className="mt-0.5 font-sans text-[10px] font-normal text-slate-400">
                                    {t(lang, '낮을수록 유리', 'lower is better')}
                                  </div>
                                )}
                              </td>
                              {comparedAnalysis.map((run, idx) => {
                                const val = run.payload?.result?.metrics?.[metric] as number | undefined
                                const delta = idx > 0 ? formatMetricDelta(metric, baseVal, val) : null
                                return (
                                  <td key={run.id} className="px-4 py-3 font-mono tabular-nums">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                                      {typeof val === 'number' ? val.toFixed(4) : '—'}
                                    </div>
                                    {delta && (
                                      <div className={`mt-0.5 text-[11px] font-medium ${delta.tone}`}>
                                        Δ {delta.text}
                                      </div>
                                    )}
                                  </td>
                                )
                              })}
                              <td className="px-4 py-3 font-mono text-slate-500">{units}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              )}

              {/* Provenance, Sample Size & Method SHA-256 Comparison Table */}
              <Panel
                title={t(lang, '실행 메타데이터 · 표본 크기 · 방법 다이제스트', 'Run Provenance, Sample Size & Method SHA-256')}
                noPad
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                      <tr>
                        <th className="px-5 py-2.5">{t(lang, '리비전', 'Rev')}</th>
                        <th className="px-4 py-2.5">{t(lang, '방법 ID', 'Method')}</th>
                        <th className="px-4 py-2.5">{t(lang, '상태 · 유효성', 'Status / Standing')}</th>
                        <th className="px-4 py-2.5">{t(lang, '근거 분류', 'Evidence Class')}</th>
                        <th className="px-4 py-2.5">{t(lang, '표본 크기 · 단위', 'Sample / Units')}</th>
                        <th className="px-4 py-2.5">{t(lang, '방법 SHA-256', 'Method SHA-256')}</th>
                        <th className="px-5 py-2.5 text-right">{t(lang, '상세', 'Inspect')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {comparedAnalysis.map((run) => {
                        const method = extractMethodInfo(run)
                        const sample = extractSampleSize(run, lang)
                        const units = extractUnits(run)
                        return (
                          <tr key={run.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                              r{run.revision}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {method.id}
                              {run.payload?.status === 'failed' && (run.payload?.error || run.payload?.error_code) && (
                                <div className="mt-0.5 text-rose-600 dark:text-rose-400">
                                  {run.payload.error || run.payload.error_code}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1">
                                <Badge tone={statusTone(run.payload?.status)}>
                                  {statusName(run.payload?.status ?? 'recorded', lang)}
                                </Badge>
                                <Badge tone={statusTone(run.standing)}>
                                  {STANDINGS_LABEL[run.standing ?? 'recorded']?.[lang] ?? run.standing}
                                </Badge>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {run.payload?.evidence_class ? (
                                <Badge tone={statusTone(run.payload.evidence_class)}>
                                  {run.payload.evidence_class}
                                </Badge>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              <div>{sample ?? t(lang, '미확인', 'Unknown')}</div>
                              {units && <div className="text-slate-400">{units}</div>}
                            </td>
                            <td className="px-4 py-3">
                              {method.sha256 ? (
                                <HashChip hash={method.sha256} />
                              ) : (
                                <span className="font-mono text-[11px] text-slate-400">
                                  {t(lang, '미확인', 'Unknown')}
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => onSelectRecord(run.id)}
                                className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                              >
                                {t(lang, '영수증 →', 'Receipt →')}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          )}
        </>
      )}

      {/* SECTION B: PROVIDER / AGENT RUNS COMPARISON */}
      {section === 'provider' && (
        <>
          {providerRuns.length === 0 ? (
            <Panel title={t(lang, '에이전트 · 모델 호출 비교', 'Agent / Provider Run Comparison')}>
              <EmptyState
                icon={<Bot className="h-5 w-5" />}
                title={t(lang, '기록된 모델 보조 호출이 없습니다', 'No model role invocations recorded')}
                description={t(
                  lang,
                  '제한된 AI 보조 역할을 호출하면 제공자/모델, 소요 시간, 토큰 수, 실제 비용(미확인 시 Unknown), 재시도 체인을 비교할 수 있습니다.',
                  'Invoke a bounded assistant role to compare provider/model, duration, tokens, actual fees (Unknown if unmeasured) and retry chains.',
                )}
              />
            </Panel>
          ) : (
            <div className="space-y-5">
              <Panel
                title={t(lang, '비교할 에이전트 호출 선택', 'Select Agent / Provider Runs to Compare')}
                subtitle={t(
                  lang,
                  '실패·만료(stale)·예약(reserved) 시도와 재시도 체인(retry_of)을 모두 보존합니다.',
                  'Preserves failed, stale and reserved attempts alongside retry_of linkage.',
                )}
              >
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {providerRuns.map((run) => {
                    const checked = selectedProviderIds.includes(run.id)
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => toggleSelection(run.id, selectedProviderIds, setSelectedProviderIds)}
                        aria-pressed={checked}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left text-xs transition ${
                          checked
                            ? 'border-violet-500 bg-violet-50/50 ring-1 ring-violet-500/30 dark:border-violet-500 dark:bg-violet-950/35'
                            : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              r{run.revision}
                            </span>
                            <Badge tone="agent">{roleName(run.payload?.role ?? 'agent', lang)}</Badge>
                            <Badge tone={statusTone(run.payload?.status)}>
                              {statusName(run.payload?.status ?? 'recorded', lang)}
                            </Badge>
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {[run.payload?.provider, run.payload?.model].filter(Boolean).join(' · ') || '—'}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {formatDateTime(run.created_at, lang)}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </Panel>

              <Panel
                title={t(lang, '모델 호출 텔레메트리 및 재시도 체인 비교', 'Provider Run Telemetry & Retry-Chain Comparison')}
                subtitle={t(
                  lang,
                  '제공자가 반환하지 않은 토큰 수나 비용은 $0으로 조작하지 않고 반드시 "미확인 (Unknown)"으로 표시합니다.',
                  'Unreported token counts and provider fees are displayed truthfully as Unknown — never fabricated as $0.',
                )}
                noPad
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                      <tr>
                        <th className="px-5 py-2.5">{t(lang, '리비전 · 유형', 'Rev / Kind')}</th>
                        <th className="px-4 py-2.5">{t(lang, '역할', 'Role')}</th>
                        <th className="px-4 py-2.5">{t(lang, '제공자 · 모델', 'Provider / Model')}</th>
                        <th className="px-4 py-2.5">{t(lang, '상태', 'Status')}</th>
                        <th className="px-4 py-2.5 text-right">{t(lang, '소요 시간', 'Duration')}</th>
                        <th className="px-4 py-2.5 text-right">{t(lang, '입력 / 출력 토큰', 'In / Out Tokens')}</th>
                        <th className="px-4 py-2.5 text-right">{t(lang, '실제 비용', 'Actual Cost')}</th>
                        <th className="px-5 py-2.5">{t(lang, '재시도 연결 (retry_of)', 'Retry Chain')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {comparedProviders.map((run) => {
                        const p = run.payload ?? {}
                        const unknownText = t(lang, '미확인', 'Unknown')
                        const inTok = typeof p.input_tokens === 'number' ? p.input_tokens.toLocaleString() : unknownText
                        const outTok = typeof p.output_tokens === 'number' ? p.output_tokens.toLocaleString() : unknownText
                        const dur = typeof p.duration_ms === 'number' ? `${p.duration_ms.toLocaleString()} ms` : unknownText
                        const cost =
                          typeof p.actual_cost_usd === 'number' ? `USD ${p.actual_cost_usd}` : unknownText
                        const retryOfId = typeof p.retry_of === 'string' ? p.retry_of : null
                        const retryTarget = retryOfId ? recordById.get(retryOfId) : null
                        return (
                          <tr key={run.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-5 py-3">
                              <button
                                type="button"
                                onClick={() => onSelectRecord(run.id)}
                                className="font-mono font-semibold text-blue-600 hover:underline dark:text-blue-400"
                              >
                                r{run.revision} · {shortHash(run.id, 8)}
                              </button>
                              <div className="text-[10px] text-slate-400">{run.kind}</div>
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone="agent">{roleName(p.role ?? 'agent', lang)}</Badge>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              <div>{p.provider ?? unknownText}</div>
                              <div className="text-slate-400">{p.model ?? unknownText}</div>
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={statusTone(p.status)}>{statusName(p.status ?? 'recorded', lang)}</Badge>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {dur}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {inTok} / {outTok}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {cost}
                            </td>
                            <td className="px-5 py-3">
                              {retryOfId ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectRecord(retryOfId)}
                                  className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-[11px] text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
                                >
                                  <Link2 className="h-3 w-3" />
                                  <span>
                                    {retryTarget ? `r${retryTarget.revision} (${shortHash(retryOfId, 6)})` : shortHash(retryOfId, 8)}
                                  </span>
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          )}
        </>
      )}
    </div>
  )
}
