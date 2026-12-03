import React, { useEffect, useId, useState } from 'react'
import { createProject } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, t } from '../i18n'
import { AlertBanner, Button, FormField, Modal, Select, TextArea, TextInput } from '../design-system'

const FALLBACK_DOMAINS = [
  'hydrology',
  'observational_astronomy',
  'climate_science',
  'environmental_monitoring',
  'energy_data',
]

interface FieldErrors {
  title?: string
  question?: string
}

export function CreateProjectModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (projectId: string) => void
}) {
  const { lang, lab, actor, notify } = useLab()
  const formId = `create-project-${useId()}`
  const [title, setTitle] = useState('')
  const [domain, setDomain] = useState('hydrology')
  const [question, setQuestion] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const domains = lab?.domains ?? FALLBACK_DOMAINS
  const defaultDomain = domains.includes('hydrology') ? 'hydrology' : (domains[0] ?? 'hydrology')

  const resetForm = () => {
    setTitle('')
    setQuestion('')
    setDomain(defaultDomain)
    setErr(null)
    setFieldErrors({})
  }

  // A cancelled or completed draft never leaks into the next opening.
  useEffect(() => {
    if (!open) resetForm()
  }, [open])
  const customIds = new Set((lab?.domain_registry?.custom ?? []).map((d) => d.id))
  const domainOptions = domains.map((d) => ({
    value: d,
    label: `${domainName(d, lang, lab?.domain_registry)} (${d})${customIds.has(d) ? ` · ${t(lang, '사용자 분야', 'Custom')}` : ''}`,
  }))

  const validate = (): FieldErrors => {
    const next: FieldErrors = {}
    if (!title.trim()) next.title = t(lang, '프로젝트 제목을 입력하세요.', 'Enter a project title.')
    if (!question.trim()) {
      next.question = t(lang, '반증 가능한 연구 질문을 입력하세요.', 'Enter a falsifiable research question.')
    }
    return next
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setErr(null)
    const nextErrors = validate()
    setFieldErrors(nextErrors)
    if (nextErrors.title || nextErrors.question) return
    setSubmitting(true)
    try {
      const created = await createProject({
        title: title.trim(),
        domain,
        question: question.trim(),
        actor,
      })
      notify('success', t(lang, '새 연구 프로젝트가 생성되었습니다.', 'New research study created.'))
      resetForm()
      onCreated(created.id)
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : null
      setErr(message ?? t(lang, '프로젝트를 생성하지 못했습니다.', 'Failed to create project.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      closeLabel={t(lang, '닫기', 'Close')}
      title={t(lang, '새 연구 프로젝트 개설', 'Open a New Research Study')}
      subtitle={t(
        lang,
        '허용된 실증 연구 분야에서 반증 가능한 질문으로 프로젝트를 시작합니다.',
        'Start a study with a falsifiable question in a permitted empirical research domain.',
      )}
      footer={
        <>
          <span className="mr-auto min-w-0 ods-caption text-fg-muted">
            {t(lang, '기록자', 'Actor')}: <code className="ods-mono-data text-fg-secondary">{actor}</code>
          </span>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            {t(lang, '취소', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={submitting}>
            {t(lang, '프로젝트 생성', 'Create Study')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {err && (
          <AlertBanner tone="danger" title={t(lang, '생성 실패', 'Could not create study')}>
            {err}
          </AlertBanner>
        )}

        <FormField label={t(lang, '프로젝트 제목', 'Project Title')} required error={fieldErrors.title}>
          <TextInput
            required
            maxLength={200}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }))
            }}
            placeholder={t(lang, '예: CAMELS-KR 한강 유역 월별 중앙값 기준선 검증', 'e.g., CAMELS-KR monthly median baseline check')}
          />
        </FormField>

        <FormField
          label={t(lang, '허용 연구 분야', 'Permitted Domain')}
          hint={t(
            lang,
            '검토된 실증 분야만 선택할 수 있습니다.',
            'Only reviewed empirical domains are available.',
          )}
        >
          <Select value={domain} onChange={(e) => setDomain(e.target.value)} options={domainOptions} />
        </FormField>

        <FormField
          label={t(lang, '연구 질문 (반증 가능하게 서술)', 'Research Question (Falsifiable)')}
          required
          error={fieldErrors.question}
        >
          <TextArea
            required
            rows={3}
            maxLength={1000}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value)
              if (fieldErrors.question) setFieldErrors((prev) => ({ ...prev, question: undefined }))
            }}
            placeholder={t(
              lang,
              '예: 2016–2019 학습 구간의 월별 중앙값 예측이 2020년 개발 평가 구간에서 통합 중앙값 기준선보다 낮은 MAE를 보이는가?',
              'e.g., Does a calendar-month median predictor lower 2020 development MAE relative to a pooled median baseline?',
            )}
          />
        </FormField>
      </form>
    </Modal>
  )
}
