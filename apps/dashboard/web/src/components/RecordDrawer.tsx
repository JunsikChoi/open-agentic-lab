import { AlertCircle } from 'lucide-react'
import type { LabRecord, Lang } from '../types'
import { formatDateTime, OUTCOMES_LABEL, STANDINGS_LABEL, stageName, t } from '../i18n'
import { AnalysisMetricsChart } from './Charts'
import { Badge, CodeBlock, Drawer, FOCUS_RING, HashChip, statusTone } from '../design-system'
import { collectRecordRefs, recordTitle } from './workbench/records'
import { honestTone } from './workbench/IndependentReproductionCard'
import {
  ArtifactContentSection,
  ProviderRunSection,
  ReferencesSection,
  ReproductionSection,
} from './workbench/RecordDrawerSections'

function RecordInspectorBody({
  record,
  allRecords,
  lang,
  isSynthetic = false,
  onSelectRecord,
}: {
  record: LabRecord
  allRecords: LabRecord[]
  lang: Lang
  isSynthetic?: boolean
  onSelectRecord: (id: string) => void
}) {
  const payload = record.payload ?? {}
  const byId = new Map(allRecords.map((r) => [r.id, r]))
  const refs = collectRecordRefs(payload, byId)
  const isProvider = record.kind === 'provider_run' || record.kind === 'provider_reservation'
  const syntheticRecord = payload.evidence_class === 'demo' || (isSynthetic && record.kind === 'export_approval')

  return (
    <div className="space-y-5">
      <header className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">rev {record.revision}</Badge>
          <Badge tone={honestTone(statusTone(record.standing), syntheticRecord)}>
            {STANDINGS_LABEL[record.standing ?? 'recorded']?.[lang] ?? record.standing}
          </Badge>
          {payload.evidence_class && <Badge tone={statusTone(payload.evidence_class)}>{payload.evidence_class}</Badge>}
        </div>
        <h3 className="mt-2 ods-title-md text-fg-primary [overflow-wrap:anywhere]">{recordTitle(record, lang, true)}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-2 ods-caption text-fg-muted">
          <span>{formatDateTime(record.created_at, lang)}</span>
          {payload.actor && <span className="[overflow-wrap:anywhere]">· {payload.actor}</span>}
          {payload.stage && <span>· {stageName(payload.stage, lang)}</span>}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface-2 p-3">
        <HashChip hash={record.id} label="ID" />
        <HashChip hash={record.sha256} label="SHA-256" />
      </div>

      {(payload.rationale || payload.reason) && (
        <div className="rounded-lg border border-border-default bg-surface-2 p-3.5 ods-body-sm text-fg-primary [overflow-wrap:anywhere]">
          <div className="mb-1 ods-caption font-semibold uppercase tracking-wider text-fg-muted">
            {t(lang, '사유 / 검토 의견', 'Rationale / Reason')}
          </div>
          {payload.rationale || payload.reason}
        </div>
      )}

      {record.kind === 'gate_decision' && payload.outcome && payload.outcome !== 'not_evaluated' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-intent-verified-border bg-intent-verified-bg px-4 py-3">
          <span className="ods-label-md text-intent-verified-fg">{t(lang, '검증 과학적 결과', 'Validation Outcome')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{payload.outcome_scope}</Badge>
            <Badge tone={statusTone(payload.outcome)}>{OUTCOMES_LABEL[payload.outcome]?.[lang] ?? payload.outcome}</Badge>
          </div>
        </div>
      )}

      {isProvider && <ProviderRunSection payload={payload} lang={lang} />}

      {(record.kind === 'run' || record.kind === 'reserved_evaluation') && payload.result && (
        <AnalysisMetricsChart result={payload.result} evidenceClass={payload.evidence_class} lang={lang} />
      )}

      {record.kind === 'reproduction_report' && <ReproductionSection payload={payload} lang={lang} />}

      {payload.status === 'failed' && (payload.error || payload.error_code) && (
        <div className="flex items-start gap-2 rounded-lg border border-intent-danger-border bg-intent-danger-bg p-3.5 ods-body-sm text-intent-danger-fg">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold">{t(lang, '실행 오류', 'Execution Error')}</div>
            <div className="mt-0.5 ods-mono-data [overflow-wrap:anywhere]">{payload.error || payload.error_code}</div>
          </div>
        </div>
      )}

      {record.kind === 'artifact' && payload.content && <ArtifactContentSection content={payload.content} lang={lang} />}

      <ReferencesSection refs={refs} byId={byId} lang={lang} onSelectRecord={onSelectRecord} />

      <details className="min-w-0 rounded-xl border border-border-default">
        <summary
          className={`flex min-h-[var(--touch-desktop-min)] cursor-pointer items-center px-4 ods-label-md text-fg-secondary pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
        >
          {t(lang, '저장된 정규 JSON 원문 보기', 'Inspect Canonical JSON Payload')}
        </summary>
        <CodeBlock
          className="m-3 mt-0"
          code={JSON.stringify(payload, null, 2)}
          label="payload.json"
          maxHeight={288}
          copyLabel={t(lang, '복사', 'Copy')}
          copiedLabel={t(lang, '복사됨', 'Copied')}
          copyFailedLabel={t(lang, '복사 실패', 'Copy failed')}
        />
      </details>
    </div>
  )
}

export function RecordDrawer({
  record,
  allRecords,
  lang,
  isSynthetic = false,
  onClose,
  onSelectRecord,
}: {
  record: LabRecord | null
  allRecords: LabRecord[]
  lang: Lang
  isSynthetic?: boolean
  onClose: () => void
  onSelectRecord: (id: string) => void
}) {
  return (
    <Drawer
      open={record !== null}
      onClose={onClose}
      side="right"
      width="lg"
      title={t(lang, '변경 불가 기록 상세', 'Immutable Record Inspector')}
      subtitle={record ? `${record.kind} · r${record.revision}` : undefined}
      closeLabel={t(lang, '닫기', 'Close')}
    >
      {record && (
        <RecordInspectorBody
          record={record}
          allRecords={allRecords}
          lang={lang}
          isSynthetic={isSynthetic}
          onSelectRecord={onSelectRecord}
        />
      )}
    </Drawer>
  )
}
