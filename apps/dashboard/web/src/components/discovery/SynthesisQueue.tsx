import { ShieldAlert, Sparkles } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { formatDateTime, statusName, t } from '../../i18n'
import type { Lang, SynthesisRun, SynthesizedCandidate } from '../../types'
import { Accordion, Badge, DataTable, EmptyState, Panel, Skeleton, statusTone } from '../../design-system'
import type { DataTableColumn } from '../../design-system'
import type { TriageDecision } from './CandidateModals'
import { SynthesizedCandidateCard } from './SynthesizedCandidateCard'

function runColumns(lang: Lang): DataTableColumn<SynthesisRun>[] {
  const mono = (value: string) => <span className="ods-mono-data text-fg-secondary">{value}</span>
  return [
    {
      key: 'status',
      header: t(lang, '상태', 'Status'),
      render: (run) => <Badge tone={statusTone(run.status)}>{run.error_code ?? statusName(run.status, lang)}</Badge>,
    },
    { key: 'model', header: t(lang, '제공자 · 모델', 'Provider / Model'), render: (run) => mono(`${run.provider} · ${run.model}`) },
    { key: 'snapshot', header: t(lang, '스냅샷', 'Snapshot'), render: (run) => mono(run.snapshot_id) },
    {
      key: 'counts',
      header: t(lang, '후보 / 거부', 'Proposals / Rejected'),
      render: (run) => mono(`${run.candidate_ids.length} / ${run.rejected.length}`),
    },
    { key: 'duration', header: t(lang, '소요 시간', 'Duration'), render: (run) => mono(run.duration_ms != null ? `${run.duration_ms} ms` : '—') },
    {
      key: 'finished',
      header: t(lang, '시각', 'Finished'),
      align: 'right',
      render: (run) => <span className="ods-mono-data text-fg-muted">{formatDateTime(run.finished_at, lang)}</span>,
    },
  ]
}

/** Step 3 triage · review queue of synthesized candidates plus the run log. */
export function SynthesisQueue({
  items,
  runs,
  loading,
  onTriage,
  onAccept,
}: {
  items: SynthesizedCandidate[]
  runs: SynthesisRun[]
  loading: boolean
  onTriage: (cand: SynthesizedCandidate, decision: TriageDecision) => void
  onAccept: (cand: SynthesizedCandidate) => void
}) {
  const { lang } = useLab()
  return (
    <Panel
      id="arxiv-step-triage"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-attention-fg" />
          <span>
            {t(lang, `LLM 합성 연구 후보 검토 대기열 (${items.length})`, `Synthesized Candidates Review Queue (${items.length})`)}
          </span>
        </span>
      }
      subtitle={t(
        lang,
        '모든 합성 후보는 미검증 모델 제안입니다. 원문 arXiv 인용과 4가지 연구자 직접 확인을 거쳐야 G1 프로젝트로 개설할 수 있습니다.',
        'Every synthesized candidate is an unverified model proposal. Opening a G1 project requires verifying cited arXiv papers and completing all 4 written investigator checks.',
      )}
    >
      {loading ? (
        <Skeleton variant="card" lines={2} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title={t(lang, '아직 합성된 연구 후보가 없습니다', 'No synthesized candidates yet')}
          description={t(
            lang,
            '위에서 캐시된 arXiv 스냅샷을 선택하고 로컬 LLM 합성기(또는 오프라인 mock)를 실행해 연구 공백 후보를 생성하세요.',
            'Select a cached arXiv snapshot above and run the local LLM synthesizer (or offline mock) to generate grounded proposals.',
          )}
        />
      ) : (
        <div className="space-y-4">
          {items.map((cand) => (
            <SynthesizedCandidateCard
              key={cand.id}
              cand={cand}
              onTriage={(decision) => onTriage(cand, decision)}
              onAccept={() => onAccept(cand)}
            />
          ))}
        </div>
      )}

      {runs.length > 0 && (
        <Accordion className="mt-5" title={t(lang, `최근 합성 실행 이력 보기 (${runs.length})`, `Recent Synthesis Runs (${runs.length})`)}>
          <DataTable
            columns={runColumns(lang)}
            rows={runs}
            rowKey={(run) => run.request_id}
            caption={t(lang, '최근 합성 실행 이력', 'Recent synthesis runs')}
          />
        </Accordion>
      )}
    </Panel>
  )
}
