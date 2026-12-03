import { CheckCircle2, ShieldCheck } from 'lucide-react'
import type { LabRecord, Lang } from '../../types'
import { fieldName, OUTCOMES_LABEL, STAGES_LABEL, t } from '../../i18n'
import { Button, FormField, KeyValueList, Panel, Select, TextArea } from '../../design-system'
import { AnalysisMetricsChart } from '../Charts'
import { displayValue } from './records'
import type { GateDecision } from './stageConfig'

/** Human gate decision for the submitted artifact or run; the rationale is written to the immutable audit log. */
export function GateReviewPanel({
  stage,
  record,
  lang,
  busy,
  reason,
  outcome,
  onReasonChange,
  onOutcomeChange,
  onInspect,
  onDecide,
}: {
  stage: string
  record: LabRecord
  lang: Lang
  busy: string | null
  reason: string
  outcome: string
  onReasonChange: (value: string) => void
  onOutcomeChange: (value: string) => void
  onInspect: (id: string) => void
  onDecide: (decision: GateDecision) => Promise<boolean>
}) {
  const gate = STAGES_LABEL[stage]?.gate
  const decide = (decision: GateDecision) => onDecide(decision)
  const content = record.kind === 'artifact' ? (record.payload.content as Record<string, unknown> | undefined) : undefined

  return (
    <Panel
      className="ring-1 ring-intent-attention-border"
      title={
        <span className="flex items-center gap-2 text-intent-attention-fg">
          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{gate} · {t(lang, '인간 검토 및 게이트 결정 대기', 'Human Gate Decision Pending')}</span>
        </span>
      }
      subtitle={t(
        lang,
        '제출된 산출물 또는 격리 분석 결과를 직접 검증한 뒤 승인·수정요청·보류·반려를 결정하세요.',
        'Inspect the exact submitted artifact or run result before accepting, requesting changes, pausing or rejecting.',
      )}
      action={
        <Button variant="outline" onClick={() => onInspect(record.id)}>
          {t(lang, '제출 기록 전문 보기', 'Inspect Full Record')}
        </Button>
      }
    >
      <div className="space-y-4">
        {record.kind === 'run' && record.payload.result && (
          <AnalysisMetricsChart result={record.payload.result} evidenceClass={record.payload.evidence_class} lang={lang} />
        )}
        {content && (
          // Long hashes, paths and JSON wrap inside their own cell so 360px viewports never scroll sideways.
          <KeyValueList
            columns={2}
            items={Object.entries(content).map(([k, v]) => ({
              key: k,
              label: fieldName(k, lang),
              value: <span className="line-clamp-3 [overflow-wrap:anywhere]">{displayValue(v)}</span>,
            }))}
          />
        )}

        {stage === 'validation' && (
          <FormField label={t(lang, 'G5 과학적 검증 결과 분류 (승인 시 기록)', 'G5 Scientific Outcome (recorded on accept)')}>
            <Select value={outcome} onChange={(e) => onOutcomeChange(e.target.value)} className="max-w-xs">
              {Object.entries(OUTCOMES_LABEL).map(([code, labels]) => (
                <option key={code} value={code}>{labels[lang]} ({code})</option>
              ))}
            </Select>
          </FormField>
        )}

        <FormField label={t(lang, '검토 사유 (필수 · 감사 로그 영구 기록)', 'Review Rationale (Required · Immutable Audit Log)')}>
          <TextArea
            rows={2}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder={t(lang, '근거 확인 결과와 이 결정의 이유를 명시하세요…', 'Document what you verified and why you made this decision…')}
          />
        </FormField>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            disabled={!!busy}
            loading={busy === 'decide-accepted'}
            onClick={() => void decide('accepted')}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
          >
            {t(lang, `승인 (${gate} 통과)`, `Accept (${gate})`)}
          </Button>
          <Button variant="outline" disabled={!!busy} onClick={() => void decide('changes_requested')}>
            {t(lang, '수정 요청', 'Request Changes')}
          </Button>
          <Button variant="ghost" disabled={!!busy} onClick={() => void decide('paused')}>
            {t(lang, '일시 중지', 'Pause')}
          </Button>
          <Button variant="danger" disabled={!!busy} onClick={() => void decide('rejected')}>
            {t(lang, '반려', 'Reject')}
          </Button>
        </div>
      </div>
    </Panel>
  )
}
