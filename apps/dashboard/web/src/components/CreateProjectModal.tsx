import React, { useState } from 'react'
import { createProject } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, t } from '../i18n'
import { Modal } from './ui'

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
  const [title, setTitle] = useState('')
  const [domain, setDomain] = useState('hydrology')
  const [question, setQuestion] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const domains = lab?.domains ?? [
    'hydrology',
    'observational_astronomy',
    'climate_science',
    'environmental_monitoring',
    'energy_data',
  ]
  const customIds = new Set((lab?.domain_registry?.custom ?? []).map((d) => d.id))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setSubmitting(true)
    try {
      const created = await createProject({
        title: title.trim(),
        domain,
        question: question.trim(),
        actor,
      })
      notify('success', t(lang, '새 연구 프로젝트가 생성되었습니다.', 'New research study created.'))
      setTitle('')
      setQuestion('')
      onCreated(created.id)
    } catch (error: any) {
      setErr(error?.message ?? 'Failed to create project.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(lang, '새 연구 프로젝트 개설', 'Open a New Research Study')}
      subtitle={t(
        lang,
        '허용된 실증 연구 분야에서 반증 가능한 질문으로 프로젝트를 시작합니다.',
        'Start a study with a falsifiable question in a permitted empirical research domain.',
      )}
    >
      <form onSubmit={submit} className="space-y-4">
        {err && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
            {err}
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '허용 연구 분야', 'Permitted Domain')}
          </label>
          <select
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          >
            {domains.map((d) => (
              <option key={d} value={d}>
                {domainName(d, lang, lab?.domain_registry)} ({d}){customIds.has(d) ? ` · ${t(lang, '사용자 분야', 'Custom')}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '프로젝트 제목', 'Project Title')}
          </label>
          <input
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t(lang, '예: CAMELS-KR 한강 유역 월별 중앙값 기준선 검증', 'e.g., CAMELS-KR monthly median baseline check')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '연구 질문 (반증 가능하게 서술)', 'Research Question (Falsifiable)')}
          </label>
          <textarea
            required
            rows={3}
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t(
              lang,
              '예: 2016–2019 학습 구간의 월별 중앙값 예측이 2020년 개발 평가 구간에서 통합 중앙값 기준선보다 낮은 MAE를 보이는가?',
              'e.g., Does a calendar-month median predictor lower 2020 development MAE relative to a pooled median baseline?',
            )}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
          <span className="text-[11px] text-slate-500">
            {t(lang, '기록자', 'Actor')}: <code className="font-mono">{actor}</code>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {t(lang, '취소', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              {submitting ? t(lang, '생성 중…', 'Creating…') : t(lang, '프로젝트 생성', 'Create Study')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
