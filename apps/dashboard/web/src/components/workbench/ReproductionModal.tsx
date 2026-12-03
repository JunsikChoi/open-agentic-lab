import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { LabRecord, Lang, ReproductionOutcome } from '../../types'
import { REPRODUCTION_OUTCOME_LABEL, shortHash, t } from '../../i18n'
import { AlertBanner, Button, Checkbox, FormField, Modal, Select, TextArea, TextInput } from '../../design-system'
import { REPRO_OUTCOMES } from './claims'
import { checkReproductionDraft, isSha256, runDatasetSha, runMethodSha } from './reproduction'
import type { ReproductionSubmission } from './reproduction'

export interface ReproductionModalProps {
  open: boolean
  onClose: () => void
  analysisRuns: LabRecord[]
  defaultAnalysisRunId: string
  defaultDatasetSha: string
  actor: string
  lang: Lang
  busy: boolean
  onSubmitReport: (report: ReproductionSubmission) => Promise<boolean>
}

/** Mounted only while open, so every opening starts from the selected run's recorded digests. */
function ReproductionForm(props: ReproductionModalProps) {
  const { analysisRuns, defaultAnalysisRunId, defaultDatasetSha, actor, lang, busy, onClose, onSubmitReport } = props
  const initialRunId = defaultAnalysisRunId || analysisRuns[0]?.id || ''
  const initialRun = analysisRuns.find((r) => r.id === initialRunId)
  const [analysisRecordId, setAnalysisRecordId] = useState(initialRunId)
  const [reproducer, setReproducer] = useState(actor)
  const [datasetSha, setDatasetSha] = useState(() => runDatasetSha(initialRun, defaultDatasetSha))
  const [outcome, setOutcome] = useState<ReproductionOutcome>('reproduced')
  const [independentData, setIndependentData] = useState(false)
  const [metricsText, setMetricsText] = useState('')
  const [notes, setNotes] = useState('')
  const [formErr, setFormErr] = useState<string | null>(null)
  const pendingRef = useRef(false)
  const selectedRun = analysisRuns.find((r) => r.id === analysisRecordId)
  // Read-only: the method digest is exactly the selected run's recorded result.method.sha256.
  const methodSha = runMethodSha(selectedRun)
  const methodMissing = !isSha256(methodSha)

  const handleRunChange = (nextRunId: string) => {
    setAnalysisRecordId(nextRunId)
    const run = analysisRuns.find((r) => r.id === nextRunId)
    if (!independentData) setDatasetSha(runDatasetSha(run, defaultDatasetSha))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    // Synchronous guard: a second submit before the busy re-render never sends a second POST.
    if (pendingRef.current || busy) return
    setFormErr(null)
    if (methodMissing) {
      setFormErr(
        t(lang, '선택한 실행에 기록된 방법 SHA-256(result.method.sha256)이 없어 재현 보고서를 기록할 수 없습니다.', 'The selected run has no recorded result.method.sha256, so a reproduction report cannot be recorded.'),
      )
      return
    }
    const original = selectedRun?.payload?.result?.dataset_sha256 as string | undefined
    const checked = checkReproductionDraft(
      { analysisRecordId, reproducer, methodSha, datasetSha, independentData, outcome, metricsText, notes },
      original,
      lang,
    )
    if (!checked.ok) {
      setFormErr(checked.error)
      return
    }
    pendingRef.current = true
    try {
      if (await onSubmitReport(checked.report)) onClose()
    } finally {
      pendingRef.current = false
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {formErr && <AlertBanner tone="danger">{formErr}</AlertBanner>}

      <FormField required label={t(lang, '재현 대상 분석 실행 (Analysis Run)', 'Target Analysis Run')}>
        <Select value={analysisRecordId} onChange={(e) => handleRunChange(e.target.value)} className="ods-mono-data">
          {analysisRuns.map((run) => (
            <option key={run.id} value={run.id}>
              r{run.revision} · {run.payload?.result?.method?.id ?? 'run'} · {shortHash(run.id, 10)}
              {run.id === defaultAnalysisRunId ? ` (${t(lang, '현재 승인/최신', 'current')})` : ''}
            </option>
          ))}
        </Select>
      </FormField>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField required label={t(lang, '재현 수행자 (Reproducer)', 'Reproducer')}>
          <TextInput value={reproducer} onChange={(e) => setReproducer(e.target.value)} />
        </FormField>
        <FormField label={t(lang, '재현 결과 판정 (Outcome)', 'Reproduction Outcome')}>
          <Select value={outcome} onChange={(e) => setOutcome(e.target.value as ReproductionOutcome)}>
            {REPRO_OUTCOMES.map((o) => (
              <option key={o} value={o}>{REPRODUCTION_OUTCOME_LABEL[o][lang]}</option>
            ))}
          </Select>
        </FormField>
        <FormField
          required
          label={t(lang, '방법 SHA-256', 'Method SHA-256')}
          hint={methodMissing ? t(lang, '선택한 실행에 기록된 방법 다이제스트가 없습니다.', 'The selected run has no recorded method digest.') : t(lang, '실행 기록에서 가져온 값 (수정 불가)', 'From the run record (read-only)')}
        >
          <TextInput value={methodSha} readOnly aria-readonly="true" placeholder="64-hex sha256…" className="ods-mono-data" />
        </FormField>
        <FormField required label={t(lang, '데이터셋 SHA-256', 'Dataset SHA-256')}>
          <TextInput value={datasetSha} onChange={(e) => setDatasetSha(e.target.value)} placeholder="64-hex sha256…" className="ods-mono-data" />
        </FormField>
      </div>

      <div className="rounded-lg border border-border-default bg-surface-2 px-3">
        <Checkbox
          checked={independentData}
          onChange={(e) => setIndependentData(e.target.checked)}
          label={t(
            lang,
            '독립적인 외부/보류 데이터셋에서 재현을 수행했습니다 (원본과 다른 데이터 SHA-256 필요 · L3 요건)',
            'Performed on an independent held-out or external dataset (requires distinct dataset SHA-256 · required for L3)',
          )}
        />
      </div>

      <FormField label={t(lang, '측정 지표 JSON (선택 · 모든 값은 숫자)', 'Observed Metrics JSON (Optional · Finite Numbers Only)')}>
        <TextInput
          value={metricsText}
          onChange={(e) => setMetricsText(e.target.value)}
          placeholder='{"monthly_median_mae": 1.12, "pooled_median_mae": 1.48}'
          className="ods-mono-data"
        />
      </FormField>

      <FormField required label={t(lang, '재현 소견 및 환경 메모 (필수)', 'Reproduction Notes & Environment (Required)')}>
        <TextArea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t(
            lang,
            '실행 환경, 데이터 분할 차이, 편차 및 한계점을 구체적으로 기록하세요…',
            'Document execution environment, split differences, discrepancies and limitations…',
          )}
        />
      </FormField>

      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Button variant="secondary" onClick={onClose}>{t(lang, '취소', 'Cancel')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={methodMissing} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
          {t(lang, '재현 보고서 저장', 'Save Reproduction Report')}
        </Button>
      </div>
    </form>
  )
}

export function ReproductionModal(props: ReproductionModalProps) {
  const { open, onClose, lang } = props
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      closeLabel={t(lang, '닫기', 'Close')}
      title={t(lang, '독립 재현 보고서 기록', 'Record Independent Reproduction Report')}
      subtitle={t(
        lang,
        '성공뿐 아니라 부분 재현·실패·상반 결과도 불변 저널에 동일하게 기록합니다.',
        'Record reproduced, partially reproduced, failed or contradictory attempts transparently in the immutable journal.',
      )}
    >
      {open && <ReproductionForm {...props} />}
    </Modal>
  )
}
