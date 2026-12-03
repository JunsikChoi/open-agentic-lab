import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Bot, FlaskConical, GitCompare } from 'lucide-react'
import type { LabRecord, Lang } from '../types'
import { t } from '../i18n'
import { Button, EmptyState, Panel } from '../design-system'
import { AnalysisRunsSection } from './viz/AnalysisRunsSection'
import { ProviderRunsSection } from './viz/ProviderRunsSection'

type Section = 'analysis' | 'provider'

/**
 * Reconcile a selection after `records` refreshes.
 * - Once the user has chosen runs, any surviving selected id is kept as-is (even a single run).
 * - Before any user choice, the default "two most recent" selection follows new runs.
 * - The default is only restored when nothing selected survives.
 */
function reconcileSelection(prev: string[], runs: LabRecord[], userChosen: boolean): string[] {
  const valid = prev.filter((id) => runs.some((r) => r.id === id))
  const fallback = runs.slice(0, 2).map((r) => r.id)
  if (valid.length === 0) return fallback
  if (userChosen) return valid.length === prev.length ? prev : valid
  return valid.length >= Math.min(2, runs.length) ? valid : fallback
}

function toggleId(list: string[], id: string): string[] {
  if (list.includes(id)) return list.length <= 1 ? list : list.filter((x) => x !== id)
  return [...list, id]
}

/** Selected runs in chronological order (oldest = baseline). */
function pickCompared(runs: LabRecord[], selected: string[]): LabRecord[] {
  return runs.filter((r) => selected.includes(r.id)).sort((a, b) => a.revision - b.revision)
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

  const [section, setSection] = useState<Section>(() => (analysisRuns.length > 0 ? 'analysis' : 'provider'))
  const [selectedAnalysisIds, setSelectedAnalysisIds] = useState<string[]>(() =>
    analysisRuns.slice(0, 2).map((r) => r.id),
  )
  const [selectedProviderIds, setSelectedProviderIds] = useState<string[]>(() =>
    providerRuns.slice(0, 2).map((r) => r.id),
  )

  const analysisChosen = useRef(false)
  const providerChosen = useRef(false)

  useEffect(() => {
    setSelectedAnalysisIds((prev) => reconcileSelection(prev, analysisRuns, analysisChosen.current))
  }, [analysisRuns])

  useEffect(() => {
    setSelectedProviderIds((prev) => reconcileSelection(prev, providerRuns, providerChosen.current))
  }, [providerRuns])

  useEffect(() => {
    if (section === 'analysis' && analysisRuns.length === 0 && providerRuns.length > 0) setSection('provider')
    else if (section === 'provider' && providerRuns.length === 0 && analysisRuns.length > 0) setSection('analysis')
  }, [section, analysisRuns.length, providerRuns.length])

  const comparedAnalysis = useMemo(() => pickCompared(analysisRuns, selectedAnalysisIds), [analysisRuns, selectedAnalysisIds])
  const comparedProviders = useMemo(() => pickCompared(providerRuns, selectedProviderIds), [providerRuns, selectedProviderIds])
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

  const sectionButton = (value: Section, icon: ReactNode, label: string) => (
    <Button
      size="md"
      variant={section === value ? 'primary' : 'ghost'}
      aria-pressed={section === value}
      onClick={() => setSection(value)}
      leftIcon={icon}
      className="max-w-full whitespace-normal! text-left"
    >
      {label}
    </Button>
  )

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border-default bg-surface-1 p-1"
          role="group"
          aria-label={t(lang, '비교 대상 전환', 'Comparison view')}
        >
          {sectionButton(
            'analysis',
            <FlaskConical className="h-4 w-4" />,
            t(lang, `격리 분석 비교 (${analysisRuns.length})`, `Analysis Runs (${analysisRuns.length})`),
          )}
          {sectionButton(
            'provider',
            <Bot className="h-4 w-4" />,
            t(lang, `에이전트 호출 비교 (${providerRuns.length})`, `Agent / Provider Runs (${providerRuns.length})`),
          )}
        </div>
        <p className="min-w-0 ods-body-sm text-fg-muted">
          {t(
            lang,
            '실패하거나 대체된 과거 리비전을 포함해 불변 기록 2건 이상을 선택해 비교하세요.',
            'Select 2 or more immutable runs — including failed or superseded revisions — to compare side-by-side.',
          )}
        </p>
      </div>

      {section === 'analysis' ? (
        <AnalysisRunsSection
          runs={analysisRuns}
          compared={comparedAnalysis}
          selectedIds={selectedAnalysisIds}
          onToggle={(id) => {
            analysisChosen.current = true
            setSelectedAnalysisIds((prev) => toggleId(prev, id))
          }}
          onSelectRecord={onSelectRecord}
          lang={lang}
        />
      ) : (
        <ProviderRunsSection
          runs={providerRuns}
          compared={comparedProviders}
          selectedIds={selectedProviderIds}
          recordById={recordById}
          onToggle={(id) => {
            providerChosen.current = true
            setSelectedProviderIds((prev) => toggleId(prev, id))
          }}
          onSelectRecord={onSelectRecord}
          lang={lang}
        />
      )}
    </div>
  )
}
