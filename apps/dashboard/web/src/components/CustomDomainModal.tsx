import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ShieldCheck } from 'lucide-react'
import { ApiError, registerDomain } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset } from '../types'
import { AlertBanner, Button, Checkbox, FormField, Modal, TextArea, TextInput } from '../design-system'

const FORM_ID = 'custom-domain-form'

interface DomainDraft {
  id: string
  labelEn: string
  labelKo: string
  description: string
  defaultQuery: string
  categoriesText: string
}

const EMPTY_DRAFT: DomainDraft = { id: '', labelEn: '', labelKo: '', description: '', defaultQuery: '', categoriesText: '' }

function draftFrom(source: CustomDomainDefinition | DomainPreset | null): DomainDraft {
  if (!source) return EMPTY_DRAFT
  return {
    id: source.id,
    labelEn: source.label_en,
    labelKo: source.label_ko,
    description: source.description,
    defaultQuery: source.default_query,
    categoriesText: (source.arxiv_categories ?? []).join(', '),
  }
}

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
  const [draft, setDraft] = useState<DomainDraft>(EMPTY_DRAFT)
  const [actorInput, setActorInput] = useState(defaultActor)
  const [rationale, setRationale] = useState('')
  const [safetyAttestation, setSafetyAttestation] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [isConflict, setIsConflict] = useState(false)

  const isRefining = Boolean(editingDomain)
  const setField = (key: keyof DomainDraft) => (value: string) => setDraft((prev) => ({ ...prev, [key]: value }))

  // Reset only when the modal (re)opens or its source changes, never per keystroke.
  useEffect(() => {
    if (!open) return
    setErr(null)
    setIsConflict(false)
    setSafetyAttestation(false)
    setActorInput(defaultActor)
    setRationale('')
    setDraft(draftFrom(editingDomain ?? initialPreset))
  }, [open, initialPreset, editingDomain, defaultActor])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setIsConflict(false)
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
    const categories = draft.categoriesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    setSubmitting(true)
    try {
      const saved = await registerDomain({
        id: draft.id.trim(),
        label_en: draft.labelEn.trim(),
        ...(draft.labelKo.trim() ? { label_ko: draft.labelKo.trim() } : {}),
        description: draft.description.trim(),
        default_query: draft.defaultQuery.trim(),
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
      if (error instanceof ApiError && error.status === 409) setIsConflict(true)
      setErr(error?.message ?? t(lang, '연구 분야 등록에 실패했습니다.', 'Failed to save custom domain.'))
    } finally {
      setSubmitting(false)
    }
  }

  const title = isRefining
    ? t(lang, `사용자 연구 분야 수정 (${editingDomain?.id})`, `Refine Custom Domain (${editingDomain?.id})`)
    : initialPreset
      ? t(lang, `프리셋 연구 분야 등록 (${initialPreset.id})`, `Register Preset Domain (${initialPreset.id})`)
      : t(lang, '새 사용자 연구 분야 등록', 'Register Custom Research Domain')

  const subtitle =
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      subtitle={subtitle}
      closeDisabled={submitting}
      closeLabel={t(lang, '닫기', 'Close')}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="ods-mono-data text-fg-muted">
            {editingDomain ? `expected revision: ${editingDomain.revision}` : 'new custom domain (rev 0 → 1)'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              {t(lang, '취소', 'Cancel')}
            </Button>
            <Button type="submit" form={FORM_ID} variant="primary" loading={submitting} disabled={!safetyAttestation}>
              {isRefining ? t(lang, '분야 리비전 갱신', 'Save Domain Refinement') : t(lang, '연구 분야 등록', 'Register Domain')}
            </Button>
          </div>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        {err && (
          <AlertBanner
            tone={isConflict ? 'attention' : 'danger'}
            title={
              isConflict
                ? t(lang, '리비전 충돌 (409 Conflict)', 'Revision Conflict (409 Conflict)')
                : t(lang, '등록 거부 / 유효성 오류', 'Validation / Safety Refusal')
            }
          >
            {err}
          </AlertBanner>
        )}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <FormField
            label={t(lang, '분야 슬러그 ID (필수)', 'Domain Slug ID (Required)')}
            required
            hint={t(lang, '소문자·숫자·밑줄 2~48자 (예: world_models)', 'Lowercase letters, digits, underscore (2–48 chars)')}
          >
            <TextInput
              id="cd-id"
              className="font-mono"
              disabled={isRefining}
              value={draft.id}
              onChange={(e) => setField('id')(e.target.value)}
              placeholder="world_models"
              pattern="[a-z][a-z0-9_]{1,47}"
            />
          </FormField>
          <FormField label={t(lang, 'arXiv 카테고리 (쉼표 구분, 최대 8개)', 'arXiv Categories (comma-separated, max 8)')}>
            <TextInput
              id="cd-cats"
              className="font-mono"
              value={draft.categoriesText}
              onChange={(e) => setField('categoriesText')(e.target.value)}
              placeholder="cs.AI, cs.LG, cs.CV"
            />
          </FormField>
          <FormField label={t(lang, '영문 표시명 (Label EN, 필수)', 'English Label (Required)')} required>
            <TextInput
              id="cd-label-en"
              maxLength={120}
              value={draft.labelEn}
              onChange={(e) => setField('labelEn')(e.target.value)}
              placeholder="World Models & JEPA"
            />
          </FormField>
          <FormField label={t(lang, '한국어 표시명 (Label KO, 선택)', 'Korean Label (Optional)')}>
            <TextInput
              id="cd-label-ko"
              maxLength={120}
              value={draft.labelKo}
              onChange={(e) => setField('labelKo')(e.target.value)}
              placeholder="AI 월드 모델 (JEPA)"
            />
          </FormField>
        </div>

        <FormField
          label={t(lang, '기본 arXiv / 서지 검색 쿼리 (필수, 최대 300자)', 'Default arXiv / Bibliographic Query (Required, ≤300 chars)')}
          required
        >
          <TextInput
            id="cd-query"
            className="font-mono"
            maxLength={300}
            value={draft.defaultQuery}
            onChange={(e) => setField('defaultQuery')(e.target.value)}
            placeholder="JEPA OR world model predictive architecture LeCun"
          />
        </FormField>

        <FormField label={t(lang, '분야 설명 및 실증 범위 (필수)', 'Domain Description & Empirical Scope (Required)')} required>
          <TextArea
            id="cd-desc"
            rows={2}
            maxLength={2000}
            value={draft.description}
            onChange={(e) => setField('description')(e.target.value)}
            placeholder={t(
              lang,
              '이 분야에서 다룰 검증 가능한 실증 질문의 범위를 설명하세요…',
              'Describe the benign empirical scope and verifiable questions in this domain…',
            )}
          />
        </FormField>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <FormField label={t(lang, '등록 연구자 (Actor, 필수)', 'Investigator Actor (Required)')} required>
            <TextInput
              id="cd-actor"
              className="font-mono"
              maxLength={120}
              value={actorInput}
              onChange={(e) => setActorInput(e.target.value)}
            />
          </FormField>
          <FormField label={t(lang, '메모 (선택)', 'Note (Optional)')}>
            <TextInput
              id="cd-rationale"
              maxLength={1000}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder={t(lang, '필요 시 간단한 메모를 남기세요 (비워두어도 됩니다)', 'Optional local note (leave blank if not needed)')}
            />
          </FormField>
        </div>

        <div className="rounded-xl border border-intent-verified-border bg-intent-verified-bg px-3.5 py-1.5">
          <Checkbox
            checked={safetyAttestation}
            onChange={(e) => setSafetyAttestation(e.target.checked)}
            label={
              <span className="inline-flex items-center gap-1">
                <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-intent-verified-fg" />
                <span>{t(lang, '안전 범위 확인 서약 (필수)', 'Benign Empirical Scope Attestation (Required)')}</span>
              </span>
            }
            description={t(
              lang,
              '이 연구 분야가 무해한 실증 연구 범위임을 직접 확인하며, 병원체·생물공학, 공격적 사이버 활동, 무기·폭발물 또는 위험한 물리 실험을 포함하지 않음을 서약합니다.',
              'I attest this domain covers benign empirical research only and excludes pathogens/bioengineering, offensive cyber activity, weapons, explosives, CBRN, or unsafe physical experimentation.',
            )}
          />
        </div>
      </form>
    </Modal>
  )
}
