import { Plus, Trash2 } from 'lucide-react'
import type { LabRecord, Lang, StructuredClaim } from '../../types'
import { CLAIM_STATUS_LABEL, CLAIM_TYPE_LABEL, shortHash, stageName, t } from '../../i18n'
import { Button, FOCUS_RING, FormField, Select, TextArea, TextInput } from '../../design-system'
import { CLAIM_STATUSES, CLAIM_TYPES, isEvidenceEligibleRecord, nextUniqueClaimId, recordShortLabel } from './claims'
import { RemovableChip } from './RecordChip'
import type { ChipTone } from './RecordChip'

type RefField = 'evidence_ids' | 'counter_evidence_ids'

const REMOVE_BUTTON = `inline-flex min-h-[var(--touch-desktop-min)] items-center gap-1.5 rounded-lg px-2.5 ods-label-md text-intent-danger-fg hover:bg-intent-danger-bg pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`

function RefSelector({
  claim,
  field,
  label,
  ariaLabel,
  requiredNote,
  missingNote,
  records,
  byId,
  lang,
  onAdd,
  onRemove,
}: {
  claim: StructuredClaim
  field: RefField
  label: string
  ariaLabel: string
  requiredNote: string | null
  missingNote: string | null
  records: LabRecord[]
  byId: Map<string, LabRecord>
  lang: Lang
  onAdd: (id: string) => void
  onRemove: (id: string) => void
}) {
  const tone: ChipTone = field === 'evidence_ids' ? 'support' : 'counter'
  const ids = claim[field]
  return (
    <FormField
      label={
        <>
          {label}
          {requiredNote && <span className="ml-1 text-intent-attention-fg">({requiredNote})</span>}
        </>
      }
      hint={missingNote ?? undefined}
    >
      <Select aria-label={ariaLabel} value="" onChange={(e) => onAdd(e.target.value)}>
        <option value="">{t(lang, '-- 근거 기록 선택 --', '-- Select evidence record --')}</option>
        {records.map((rec) => (
          <option key={rec.id} value={rec.id}>
            {recordShortLabel(rec, lang)} ({rec.payload?.stage ? stageName(rec.payload.stage, lang) : rec.kind})
          </option>
        ))}
      </Select>
      {ids.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {ids.map((id) => {
            const rec = byId.get(id)
            return (
              <RemovableChip
                key={id}
                tone={tone}
                label={rec ? recordShortLabel(rec, lang) : shortHash(id, 8)}
                removeLabel={tone === 'support' ? 'Remove supporting evidence' : 'Remove counter evidence'}
                onRemove={() => onRemove(id)}
              />
            )
          })}
        </div>
      )}
    </FormField>
  )
}

export function StructuredClaimsEditor({
  claims,
  records,
  lang,
  onChange,
}: {
  claims: StructuredClaim[]
  records: LabRecord[]
  lang: Lang
  onChange: (next: StructuredClaim[]) => void
}) {
  const selectable = records.filter(isEvidenceEligibleRecord)
  const byId = new Map(selectable.map((r) => [r.id, r]))

  const addClaim = () =>
    onChange([
      ...claims,
      {
        id: nextUniqueClaimId(claims),
        text: '',
        claim_type: 'descriptive',
        evidence_ids: [],
        counter_evidence_ids: [],
        status: 'supported',
        limitations: '',
      },
    ])
  const updateClaim = (index: number, patch: Partial<StructuredClaim>) =>
    onChange(claims.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  const removeClaim = (index: number) => onChange(claims.filter((_, i) => i !== index))
  const addRef = (index: number, field: RefField, id: string) => {
    if (!id || claims[index][field].includes(id)) return
    updateClaim(index, { [field]: [...claims[index][field], id] })
  }
  const removeRef = (index: number, field: RefField, id: string) =>
    updateClaim(index, { [field]: claims[index][field].filter((x) => x !== id) })
  const required = t(lang, '1건 이상 필수', '≥1 required')

  return (
    <div className="min-w-0 space-y-3 rounded-xl border border-border-default bg-surface-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="ods-label-md text-fg-primary">
            {t(lang, '구조화 다중 주장 목록 (선택)', 'Structured Multi-Claim Entries (Optional)')}
          </div>
          <p className="mt-0.5 ods-caption text-fg-muted">
            {t(
              lang,
              '문헌–검증 단계 문서, 성공한 분석·예비 평가, 재현 보고서만 근거로 인용할 수 있습니다. 비워두면 기본 단일 주장 형식으로 제출됩니다.',
              'Only literature–validation documents, succeeded runs/reserved evaluations, and reproduction reports may be cited as evidence. Leave empty to submit the standard single-claim format.',
            )}
          </p>
        </div>
        <Button variant="outline" leftIcon={<Plus className="h-4 w-4" />} onClick={addClaim}>
          {t(lang, '주장 추가', 'Add Claim')}
        </Button>
      </div>

      {claims.map((claim, idx) => {
        const needsSupport = (claim.status === 'supported' || claim.status === 'qualified') && claim.evidence_ids.length === 0
        const needsCounter = claim.status === 'contradicted' && claim.counter_evidence_ids.length === 0
        return (
          // Keep `space-y-3 rounded-lg border` on this <div>: the browser smoke test locates claim cards by it.
          <div key={claim.id} className="min-w-0 space-y-3 rounded-lg border border-border-default bg-surface-1 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="ods-mono-data font-semibold text-fg-secondary">#{idx + 1} · {claim.id}</span>
              <button type="button" onClick={() => removeClaim(idx)} className={REMOVE_BUTTON}>
                <Trash2 aria-hidden="true" className="h-4 w-4" />
                <span>{t(lang, '삭제', 'Remove')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField className="sm:col-span-2" required label={t(lang, '주장 내용 (필수)', 'Claim Text (Required)')}>
                <TextArea
                  rows={2}
                  value={claim.text}
                  onChange={(e) => updateClaim(idx, { text: e.target.value })}
                  placeholder={t(lang, '구체적이고 검증 가능한 주장을 작성하세요…', 'Write a specific, traceable claim…')}
                />
              </FormField>
              <FormField label={t(lang, '주장 유형', 'Claim Type')}>
                <Select value={claim.claim_type ?? 'descriptive'} onChange={(e) => updateClaim(idx, { claim_type: e.target.value })}>
                  {CLAIM_TYPES.map((ct) => (
                    <option key={ct} value={ct}>{CLAIM_TYPE_LABEL[ct][lang]}</option>
                  ))}
                </Select>
              </FormField>
              <FormField label={t(lang, '근거 상태', 'Coverage Status')}>
                <Select value={claim.status ?? 'supported'} onChange={(e) => updateClaim(idx, { status: e.target.value })}>
                  {CLAIM_STATUSES.map((cs) => (
                    <option key={cs} value={cs}>{CLAIM_STATUS_LABEL[cs][lang]}</option>
                  ))}
                </Select>
              </FormField>
              <RefSelector
                claim={claim}
                field="evidence_ids"
                label={t(lang, '지지 근거 기록 추가', 'Link Supporting Evidence')}
                ariaLabel={t(lang, `${claim.id} 지지 근거 선택`, `Select supporting evidence for ${claim.id}`)}
                requiredNote={claim.status === 'supported' || claim.status === 'qualified' ? required : null}
                missingNote={needsSupport ? t(lang, '지지 근거 기록을 1건 이상 연결하세요.', 'Link at least one supporting evidence record.') : null}
                records={selectable}
                byId={byId}
                lang={lang}
                onAdd={(id) => addRef(idx, 'evidence_ids', id)}
                onRemove={(id) => removeRef(idx, 'evidence_ids', id)}
              />
              <RefSelector
                claim={claim}
                field="counter_evidence_ids"
                label={t(lang, '반박·상반 근거 기록 추가', 'Link Counter-Evidence')}
                ariaLabel={t(lang, `${claim.id} 반박 근거 선택`, `Select counter-evidence for ${claim.id}`)}
                requiredNote={claim.status === 'contradicted' ? required : null}
                missingNote={needsCounter ? t(lang, '반박·상반 근거 기록을 1건 이상 연결하세요.', 'Link at least one counter-evidence record.') : null}
                records={selectable}
                byId={byId}
                lang={lang}
                onAdd={(id) => addRef(idx, 'counter_evidence_ids', id)}
                onRemove={(id) => removeRef(idx, 'counter_evidence_ids', id)}
              />
              <FormField
                className="sm:col-span-2"
                required
                label={t(lang, '해당 주장의 한계 및 교란 요인 (필수)', 'Claim Limitations & Confounders (Required)')}
              >
                <TextInput
                  value={claim.limitations ?? ''}
                  onChange={(e) => updateClaim(idx, { limitations: e.target.value })}
                  placeholder={t(lang, '적용 범위와 불확실성을 명시하세요…', 'State uncertainty, scope limits and confounders…')}
                />
              </FormField>
            </div>
          </div>
        )
      })}
    </div>
  )
}
