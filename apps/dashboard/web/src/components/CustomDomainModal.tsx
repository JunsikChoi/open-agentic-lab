import React, { useEffect, useState } from 'react'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { ApiError, registerDomain } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset } from '../types'
import { Modal } from './ui'

export function CustomDomainModal({
  open,
  onClose,
  initialPreset = null,
  editingDomain = null,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  initialPreset?: DomainPreset | null
  editingDomain?: CustomDomainDefinition | null
  onSaved: (domain: CustomDomainDefinition) => void | Promise<void>
}) {
  const { lang, actor: defaultActor, notify, refreshAll } = useLab()
  const [id, setId] = useState('')
  const [labelEn, setLabelEn] = useState('')
  const [labelKo, setLabelKo] = useState('')
  const [description, setDescription] = useState('')
  const [defaultQuery, setDefaultQuery] = useState('')
  const [categoriesText, setCategoriesText] = useState('')
  const [actorInput, setActorInput] = useState(defaultActor)
  const [rationale, setRationale] = useState('')
  const [safetyAttestation, setSafetyAttestation] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [isConflict, setIsConflict] = useState(false)

  const isRefining = Boolean(editingDomain)

  useEffect(() => {
    if (!open) return
    setErr(null)
    setIsConflict(false)
    setSafetyAttestation(false)
    setActorInput(defaultActor)
    if (editingDomain) {
      setId(editingDomain.id)
      setLabelEn(editingDomain.label_en)
      setLabelKo(editingDomain.label_ko)
      setDescription(editingDomain.description)
      setDefaultQuery(editingDomain.default_query)
      setCategoriesText((editingDomain.arxiv_categories ?? []).join(', '))
      setRationale('')
    } else if (initialPreset) {
      setId(initialPreset.id)
      setLabelEn(initialPreset.label_en)
      setLabelKo(initialPreset.label_ko)
      setDescription(initialPreset.description)
      setDefaultQuery(initialPreset.default_query)
      setCategoriesText((initialPreset.arxiv_categories ?? []).join(', '))
      setRationale('')
    } else {
      setId('')
      setLabelEn('')
      setLabelKo('')
      setDescription('')
      setDefaultQuery('')
      setCategoriesText('')
      setRationale('')
    }
  }, [open, initialPreset, editingDomain, defaultActor])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setIsConflict(false)

    const categories = categoriesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    if (!safetyAttestation) {
      setErr(
        t(
          lang,
          '무해한 실증 연구 범위 확인(안전 서약)에 명시적으로 체크해야 등록할 수 있습니다.',
          'You must explicitly check the benign empirical research safety attestation before registering.',
        ),
      )
      return
    }

    setSubmitting(true)
    try {
      const saved = await registerDomain({
        id: id.trim(),
        label_en: labelEn.trim(),
        ...(labelKo.trim() ? { label_ko: labelKo.trim() } : {}),
        description: description.trim(),
        default_query: defaultQuery.trim(),
        arxiv_categories: categories,
        actor: actorInput.trim(),
        rationale: rationale.trim(),
        safety_attestation: true,
        revision: editingDomain ? editingDomain.revision : 0,
      })
      notify(
        'success',
        isRefining
          ? t(lang, `연구 분야 '${saved.id}'(rev ${saved.revision})가 갱신되었습니다.`, `Domain '${saved.id}' updated to rev ${saved.revision}.`)
          : t(lang, `새 연구 분야 '${saved.id}'가 등록되었습니다.`, `Custom domain '${saved.id}' registered.`),
      )
      await refreshAll()
      await onSaved(saved)
    } catch (error: any) {
      if (error instanceof ApiError && error.status === 409) {
        setIsConflict(true)
      }
      setErr(error?.message ?? t(lang, '연구 분야 등록에 실패했습니다.', 'Failed to save custom domain.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isRefining
          ? t(lang, `사용자 연구 분야 수정 (${editingDomain?.id})`, `Refine Custom Domain (${editingDomain?.id})`)
          : initialPreset
            ? t(lang, `프리셋 연구 분야 등록 (${initialPreset.id})`, `Register Preset Domain (${initialPreset.id})`)
            : t(lang, '새 사용자 연구 분야 등록', 'Register Custom Research Domain')
      }
      subtitle={
        isRefining && editingDomain
          ? t(
              lang,
              `현재 리비전 rev ${editingDomain.revision}에서 새 리비전을 불변 기록으로 추가합니다.`,
              `Appends a new immutable revision on top of rev ${editingDomain.revision}.`,
            )
          : t(
              lang,
              '고위험·미검토 분야(생물공학/병원체, 공격적 사이버, 무기 등)는 서버에서 자동 거부됩니다.',
              'Restricted domains (pathogens, bioengineering, offensive cyber, weapons, unsafe experiments) are refused by the server.',
            )
      }
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {err && (
          <div
            role="alert"
            className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
              isConflict
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 break-words">
              <div className="font-semibold">
                {isConflict
                  ? t(lang, '리비전 충돌 (409 Conflict)', 'Revision Conflict (409 Conflict)')
                  : t(lang, '등록 거부 / 유효성 오류', 'Validation / Safety Refusal')}
              </div>
              <p className="mt-0.5 leading-5">{err}</p>
            </div>
          </div>
        )}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="cd-id" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '분야 슬러그 ID (필수)', 'Domain Slug ID (Required)')}
            </label>
            <input
              id="cd-id"
              required
              disabled={isRefining}
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="world_models"
              pattern="[a-z][a-z0-9_]{1,47}"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:disabled:bg-slate-800"
            />
            <p className="mt-0.5 text-[10px] text-slate-400">
              {t(lang, '소문자·숫자·밑줄 2~48자 (예: world_models)', 'Lowercase letters, digits, underscore (2–48 chars)')}
            </p>
          </div>

          <div>
            <label htmlFor="cd-cats" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, 'arXiv 카테고리 (쉼표 구분, 최대 8개)', 'arXiv Categories (comma-separated, max 8)')}
            </label>
            <input
              id="cd-cats"
              value={categoriesText}
              onChange={(e) => setCategoriesText(e.target.value)}
              placeholder="cs.AI, cs.LG, cs.CV"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label htmlFor="cd-label-en" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '영문 표시명 (Label EN, 필수)', 'English Label (Required)')}
            </label>
            <input
              id="cd-label-en"
              required
              maxLength={120}
              value={labelEn}
              onChange={(e) => setLabelEn(e.target.value)}
              placeholder="World Models & JEPA"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label htmlFor="cd-label-ko" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '한국어 표시명 (Label KO, 선택)', 'Korean Label (Optional)')}
            </label>
            <input
              id="cd-label-ko"
              maxLength={120}
              value={labelKo}
              onChange={(e) => setLabelKo(e.target.value)}
              placeholder="AI 월드 모델 (JEPA)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor="cd-query" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '기본 arXiv / 서지 검색 쿼리 (필수, 최대 300자)', 'Default arXiv / Bibliographic Query (Required, ≤300 chars)')}
          </label>
          <input
            id="cd-query"
            required
            maxLength={300}
            value={defaultQuery}
            onChange={(e) => setDefaultQuery(e.target.value)}
            placeholder="JEPA OR world model predictive architecture LeCun"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div>
          <label htmlFor="cd-desc" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '분야 설명 및 실증 범위 (필수)', 'Domain Description & Empirical Scope (Required)')}
          </label>
          <textarea
            id="cd-desc"
            required
            rows={2}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t(
              lang,
              '이 분야에서 다룰 검증 가능한 실증 질문의 범위를 설명하세요…',
              'Describe the benign empirical scope and verifiable questions in this domain…',
            )}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="cd-actor" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '등록 연구자 (Actor, 필수)', 'Investigator Actor (Required)')}
            </label>
            <input
              id="cd-actor"
              required
              maxLength={120}
              value={actorInput}
              onChange={(e) => setActorInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label htmlFor="cd-rationale" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '등록 / 수정 사유 (Rationale, 필수)', 'Registration / Refinement Rationale (Required)')}
            </label>
            <input
              id="cd-rationale"
              required
              maxLength={1000}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder={t(lang, '예: 잠재 예측 월드 모델 실증 문헌 탐색을 위해 추가', 'e.g., Added for empirical literature exploration on latent world models')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-emerald-300/80 bg-emerald-50/70 p-3.5 text-xs text-emerald-950 dark:border-emerald-800/80 dark:bg-emerald-950/35 dark:text-emerald-100">
          <input
            type="checkbox"
            checked={safetyAttestation}
            onChange={(e) => setSafetyAttestation(e.target.checked)}
            className="mt-0.5 rounded border-emerald-500"
          />
          <span className="leading-5">
            <strong className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t(lang, '안전 범위 확인 서약 (필수):', 'Benign Empirical Scope Attestation (Required):')}</span>
            </strong>{' '}
            {t(
              lang,
              '이 연구 분야가 무해한 실증 연구 범위임을 직접 확인하며, 병원체·생물공학, 공격적 사이버 활동, 무기·폭발물 또는 위험한 물리 실험을 포함하지 않음을 서약합니다.',
              'I attest this domain covers benign empirical research only and excludes pathogens/bioengineering, offensive cyber activity, weapons, explosives, CBRN, or unsafe physical experimentation.',
            )}
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <span className="font-mono text-[11px] text-slate-500">
            {editingDomain ? `expected revision: ${editingDomain.revision}` : 'new custom domain (rev 0 → 1)'}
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
              disabled={submitting || !safetyAttestation}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? t(lang, '저장 중…', 'Saving…')
                : isRefining
                  ? t(lang, '분야 리비전 갱신', 'Save Domain Refinement')
                  : t(lang, '연구 분야 등록', 'Register Domain')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
