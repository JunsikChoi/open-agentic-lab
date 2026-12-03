import { ExternalLink, Lock, ScanSearch } from 'lucide-react'
import type { LabRecord, Lang, ProjectWorkbench } from '../../types'
import { stageName, STAGES_LABEL, statusName, t } from '../../i18n'
import { Accordion, Badge, FOCUS_RING, KeyValueList } from '../../design-system'
import type { BadgeTone } from '../../design-system'
import type { WorkbenchView } from './derive'

interface HoldoutStatus {
  tone: BadgeTone
  label: string
}

function holdoutStatus(wb: ProjectWorkbench, view: WorkbenchView, lang: Lang): HoldoutStatus {
  const spent = view.reservedEvaluations.some((ev) => ev.status === 'succeeded' && ev.current_lineage)
  if (spent) return { tone: 'neutral', label: t(lang, '사용됨 · 1회 평가 기록', 'Spent · single evaluation recorded') }
  const action = wb.reserved_evaluation_action
  if (action?.eligible) return { tone: 'holdout', label: t(lang, '잠김 · 1회 평가 가능', 'Locked · single use available') }
  if (action) return { tone: 'holdout', label: t(lang, '잠김 · 아직 평가 불가', 'Locked · not yet eligible') }
  return { tone: 'neutral', label: t(lang, '준비된 보류 표본 없음', 'No reserved sample prepared') }
}

function InspectLink({ label, record, onInspect }: { label: string; record: LabRecord | null | undefined; onInspect: (id: string) => void }) {
  if (!record) return null
  return (
    <button
      type="button"
      onClick={() => onInspect(record.id)}
      className={`flex min-h-[var(--touch-desktop-min)] w-full items-center justify-between gap-2 rounded-lg px-2 text-left ods-label-md text-fg-secondary hover:bg-surface-subtle hover:text-fg-primary pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span className="flex shrink-0 items-center gap-1.5 ods-mono-data text-fg-muted">
        r{record.revision}
        <ExternalLink aria-hidden="true" className="h-4 w-4" />
      </span>
    </button>
  )
}

/** Compact evidence and gate context for the active study; collapsible, stacks below the workspace on narrow screens. */
export function InspectorRail({
  wb,
  view,
  lang,
  onInspect,
}: {
  wb: ProjectWorkbench
  view: WorkbenchView
  lang: Lang
  onInspect: (id: string) => void
}) {
  const { project, evidence, stages } = wb
  const gates = stages.filter((s) => s.gate)
  const accepted = gates.filter((s) => s.state === 'accepted').length
  const holdout = holdoutStatus(wb, view, lang)
  const gate = STAGES_LABEL[project.stage]?.gate ?? '—'
  const independent = evidence.independent_reproductions ?? view.reproductions.filter((r) => r.independent_data).length
  const latestHoldout = [...view.reservedEvaluations].sort((a, b) => b.revision - a.revision)[0]
  const latestHoldoutRecord = latestHoldout ? wb.records.find((r) => r.id === latestHoldout.id) : undefined

  return (
    <Accordion
      defaultOpen
      title={
        <span className="inline-flex items-center gap-1.5">
          <ScanSearch aria-hidden="true" className="h-4 w-4 text-fg-muted" />
          {t(lang, '근거 · 게이트 검사기', 'Evidence & Gate Inspector')}
        </span>
      }
      subtitle={t(lang, '현재 리비전 기준의 기록된 상태만 표시합니다.', 'Recorded state for the current revision only.')}
    >
      <div className="space-y-4">
        <KeyValueList
          columns={1}
          items={[
            { key: 'rev', label: t(lang, '현재 리비전', 'Current revision'), value: `r${project.revision}`, mono: true },
            {
              key: 'stage',
              label: t(lang, '현재 게이트', 'Active gate'),
              value: (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="ods-mono-data">{gate}</span>
                  <span>{stageName(project.stage, lang)}</span>
                  <span className="text-fg-muted">· {statusName(project.status, lang)}</span>
                </span>
              ),
            },
            {
              key: 'gates',
              label: t(lang, '승인된 게이트', 'Accepted gates'),
              value: `${accepted} / ${gates.length}`,
              mono: true,
            },
            {
              key: 'evidence',
              label: t(lang, '근거 등급', 'Evidence standing'),
              value: (
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="ods-mono-data">{evidence.level} · {evidence.code}</span>
                  {evidence.synthetic && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
                </span>
              ),
            },
            {
              key: 'repro',
              label: t(lang, '재현 보고서 (독립)', 'Reproductions (independent)'),
              value: `${view.reproductions.length} (${independent})`,
              mono: true,
            },
            {
              key: 'holdout',
              label: t(lang, '보류 표본 상태', 'Holdout status'),
              value: (
                <Badge tone={holdout.tone} icon={holdout.tone === 'holdout' ? <Lock className="h-3 w-3" /> : undefined}>
                  {holdout.label}
                </Badge>
              ),
            },
          ]}
        />
        {(view.activeStageRecord || view.latestAnalysisRun || latestHoldoutRecord) && (
          <div className="space-y-1">
            <div className="ods-caption uppercase tracking-wider text-fg-muted">{t(lang, '빠른 검사', 'Quick inspection')}</div>
            <InspectLink label={t(lang, '현재 단계 제출 기록', 'Active stage submission')} record={view.activeStageRecord} onInspect={onInspect} />
            <InspectLink label={t(lang, '최근 분석 실행 영수증', 'Latest run receipt')} record={view.latestAnalysisRun} onInspect={onInspect} />
            <InspectLink label={t(lang, '최근 보류 평가 기록', 'Latest holdout evaluation')} record={latestHoldoutRecord} onInspect={onInspect} />
          </div>
        )}
      </div>
    </Accordion>
  )
}
