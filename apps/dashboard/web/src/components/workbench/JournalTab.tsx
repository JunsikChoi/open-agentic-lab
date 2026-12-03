import { useState } from 'react'
import type { LabRecord, Lang } from '../../types'
import { formatDateTime, shortHash, STANDINGS_LABEL, t } from '../../i18n'
import { Badge, FOCUS_RING, Panel, SegmentedControl, statusTone } from '../../design-system'
import { recordTitle } from './records'
import { honestTone } from './IndependentReproductionCard'
import type { JournalFilter } from './stageConfig'

const RUN_KINDS = new Set(['run', 'reserved_evaluation', 'provider_run', 'provider_reservation', 'reproduction_report'])
const DECISION_KINDS = new Set(['gate_decision', 'revision', 'export_approval'])

function matches(filter: JournalFilter, r: LabRecord): boolean {
  if (filter === 'all') return true
  if (filter === 'artifacts') return r.kind === 'artifact'
  if (filter === 'runs') return RUN_KINDS.has(r.kind)
  return DECISION_KINDS.has(r.kind)
}

export function JournalTab({
  records,
  lang,
  isSynthetic = false,
  onInspect,
}: {
  records: LabRecord[]
  lang: Lang
  isSynthetic?: boolean
  onInspect: (id: string) => void
}) {
  const [filter, setFilter] = useState<JournalFilter>('all')
  const rows = [...records].reverse().filter((r) => matches(filter, r))
  return (
    <Panel
      title={t(lang, '불변 연구 저널', 'Immutable Project Journal')}
      action={
        <SegmentedControl<JournalFilter>
          size="md"
          aria-label={t(lang, '저널 필터', 'Journal filter')}
          value={filter}
          onChange={setFilter}
          className="max-w-full flex-wrap"
          options={[
            { value: 'all', label: t(lang, '전체', 'All') },
            { value: 'artifacts', label: t(lang, '산출물', 'Artifacts') },
            { value: 'runs', label: t(lang, '실행 · 에이전트', 'Runs') },
            { value: 'decisions', label: t(lang, '게이트 결정', 'Decisions') },
          ]}
        />
      }
      noPad
    >
      <ul className="divide-y divide-border-subtle">
        {rows.map((r) => {
          const why = r.payload.rationale || r.payload.reason
          const syntheticRecord = r.payload.evidence_class === 'demo' || (isSynthetic && r.kind === 'export_approval')
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onInspect(r.id)}
                className={`flex w-full min-w-0 flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-surface-2 ${FOCUS_RING}`}
              >
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="ods-mono-data font-semibold text-fg-muted">r{r.revision}</span>
                    <span className="ods-heading-sm text-fg-primary [overflow-wrap:anywhere]">{recordTitle(r, lang)}</span>
                    <Badge tone={honestTone(statusTone(r.standing), syntheticRecord)}>{STANDINGS_LABEL[r.standing ?? 'recorded']?.[lang] ?? r.standing}</Badge>
                    {r.payload.evidence_class && <Badge tone={statusTone(r.payload.evidence_class)}>{r.payload.evidence_class}</Badge>}
                  </div>
                  <div className="mt-0.5 ods-caption text-fg-muted [overflow-wrap:anywhere]">
                    {formatDateTime(r.created_at, lang)}
                    {r.payload.actor ? ` · ${r.payload.actor}` : ''}
                    {why ? ` — ${why}` : ''}
                  </div>
                </div>
                <span className="ods-mono-data text-fg-muted">{shortHash(r.sha256, 10)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
