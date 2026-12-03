import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { t } from '../../i18n'
import type { Lang } from '../../types'
import { AlertBanner, Badge, Button, FormField, Modal, TextArea, TextInput } from '../../design-system'

export interface AcceptChecks {
  source: string
  novelty: string
  data_rights: string
  validation: string
}

export const EMPTY_CHECKS: AcceptChecks = { source: '', novelty: '', data_rights: '', validation: '' }

export type TriageDecision = 'deferred' | 'declined'

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/**
 * Four-item human acceptance review. The four check inputs come first in DOM order,
 * followed by exactly one rationale textarea; nothing is accepted without all five.
 */
export function AcceptChecksModal({
  open,
  targetId,
  unverifiedProposal = false,
  onClose,
  lang,
  title,
  subtitle,
  notice,
  sourceLabel,
  submitLabel,
  onSubmit,
}: {
  open: boolean
  /** Candidate / proposal id: the form resets whenever it changes. */
  targetId: string | null
  /** Synthesized LLM output: shows the explicit bilingual UNVERIFIED LLM PROPOSAL label. */
  unverifiedProposal?: boolean
  onClose: () => void
  lang: Lang
  title: string
  subtitle?: string
  /** Honesty notice shown above the checks (e.g. an agent AlertBanner for LLM proposals). */
  notice: ReactNode
  sourceLabel: string
  submitLabel: string
  onSubmit: (input: { checks: AcceptChecks; reason: string }) => Promise<void>
}) {
  const formId = `accept-checks-${useId().replace(/:/g, '')}`
  const [checks, setChecks] = useState<AcceptChecks>(EMPTY_CHECKS)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Synchronous in-flight guard: a second submit before React re-renders is dropped.
  const pendingRef = useRef(false)

  useEffect(() => {
    setChecks(EMPTY_CHECKS)
    setReason('')
    setError(null)
  }, [open, targetId])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pendingRef.current) return
    pendingRef.current = true
    setError(null)
    setSubmitting(true)
    try {
      await onSubmit({
        checks: {
          source: checks.source.trim(),
          novelty: checks.novelty.trim(),
          data_rights: checks.data_rights.trim(),
          validation: checks.validation.trim(),
        },
        reason: reason.trim(),
      })
    } catch (err) {
      setError(errorMessage(err, 'Accept failed'))
    } finally {
      pendingRef.current = false
      setSubmitting(false)
    }
  }

  const items: ReadonlyArray<readonly [keyof AcceptChecks, string]> = [
    ['source', sourceLabel],
    ['novelty', t(lang, '2. 선행 연구 / 독창성 확인 (Novelty)', '2. Prior Work / Novelty Check')],
    ['data_rights', t(lang, '3. 데이터 라이선스 및 사용권 (Data Rights)', '3. Dataset License & Rights')],
    ['validation', t(lang, '4. 검증 방법 타당성 (Validation)', '4. Validation Design Feasibility')],
  ]

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
      closeDisabled={submitting}
      closeLabel={t(lang, '닫기', 'Close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            {t(lang, '취소', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={submitting}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3.5">
        {error && <AlertBanner tone="danger">{error}</AlertBanner>}
        {unverifiedProposal && (
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="agent" className="font-bold" lang="ko">
              미검증 LLM 제안
            </Badge>
            <Badge tone="agent" className="font-bold" lang="en">
              UNVERIFIED LLM PROPOSAL
            </Badge>
          </div>
        )}
        {notice}
        {items.map(([key, label]) => (
          <FormField key={key} label={label} required>
            <TextInput
              value={checks[key]}
              onChange={(e) => setChecks((prev) => ({ ...prev, [key]: e.target.value }))}
              placeholder={t(lang, '직접 확인한 근거를 입력하세요…', 'Record your verification note…')}
            />
          </FormField>
        ))}
        <FormField label={t(lang, '종합 채택 사유 (Rationale)', 'Overall Acceptance Rationale')} required>
          <TextArea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </form>
    </Modal>
  )
}

/** Defer / decline with a required written rationale. */
export function TriageDecisionModal({
  decision,
  targetId,
  onClose,
  lang,
  title,
  subtitle,
  onSubmit,
}: {
  decision: TriageDecision | null
  targetId: string | null
  onClose: () => void
  lang: Lang
  title: string
  subtitle?: string
  onSubmit: (input: { decision: TriageDecision; reason: string }) => Promise<void>
}) {
  const formId = `triage-decision-${useId().replace(/:/g, '')}`
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pendingRef = useRef(false)

  useEffect(() => {
    setReason('')
    setError(null)
  }, [decision, targetId])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!decision || pendingRef.current) return
    pendingRef.current = true
    setError(null)
    setSubmitting(true)
    try {
      await onSubmit({ decision, reason: reason.trim() })
    } catch (err) {
      setError(errorMessage(err, 'Triage failed'))
    } finally {
      pendingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={Boolean(decision)}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      closeDisabled={submitting}
      closeLabel={t(lang, '닫기', 'Close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            {t(lang, '취소', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant={decision === 'declined' ? 'danger' : 'primary'} loading={submitting}>
            {t(lang, '결정 기록', 'Record Decision')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && <AlertBanner tone="danger">{error}</AlertBanner>}
        <FormField label={t(lang, '결정 사유', 'Decision Rationale')} required>
          <TextArea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t(lang, '보류 또는 기각 사유를 기록하세요…', 'Document the reason for this triage decision…')}
          />
        </FormField>
      </form>
    </Modal>
  )
}
