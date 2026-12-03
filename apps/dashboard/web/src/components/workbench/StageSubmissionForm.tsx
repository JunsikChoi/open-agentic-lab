import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { Play } from 'lucide-react'
import type { Lang, ProjectWorkbench, StructuredClaim } from '../../types'
import { fieldName, stageName, STAGES_LABEL, t } from '../../i18n'
import { Badge, Button, FormField, Panel, Select, TextArea, TextInput } from '../../design-system'
import { StructuredClaimsEditor } from './StructuredClaimsEditor'
import { LONG_FIELDS, SELECT_FIELDS, STAGE_FIELDS } from './stageConfig'

type TemplateKind = 'fixture' | 'camels' | 'variable_stars'

const TEMPLATE_BUTTONS: Array<{ kind: TemplateKind; ko: string; en: string }> = [
  { kind: 'fixture', ko: '합성 예시 채우기', en: 'Fill Synthetic Template' },
  { kind: 'camels', ko: 'CAMELS-KR 파일럿 채우기', en: 'Fill CAMELS-KR Template' },
  { kind: 'variable_stars', ko: '변광성 파일럿 채우기', en: 'Fill Variable-Stars Template' },
]

export function StageSubmissionForm({
  wb,
  formState,
  setFormState,
  claims,
  setClaims,
  lang,
  busy,
  onTemplate,
  onSubmit,
}: {
  wb: ProjectWorkbench
  formState: Record<string, string>
  setFormState: Dispatch<SetStateAction<Record<string, string>>>
  claims: StructuredClaim[]
  setClaims: (next: StructuredClaim[]) => void
  lang: Lang
  busy: string | null
  onTemplate: (kind: TemplateKind) => void
  onSubmit: () => Promise<void>
}) {
  const { project, records, templates } = wb
  const setField = (field: string, value: string) => setFormState((prev) => ({ ...prev, [field]: value }))
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void onSubmit()
  }

  return (
    <Panel
      title={`${STAGES_LABEL[project.stage]?.gate} · ${stageName(project.stage, lang)} ${t(lang, '산출물 작성', 'Submission')}`}
      subtitle={t(lang, '모든 필수 필드는 불변 JSON 레코드로 SHA-256 해시와 함께 기록됩니다.', 'All required fields are persisted as an immutable SHA-256 hashed record.')}
      action={
        <>
          {TEMPLATE_BUTTONS.filter((b) => templates[b.kind]).map((b) => (
            <Button key={b.kind} variant={b.kind === 'fixture' ? 'outline' : 'secondary'} onClick={() => onTemplate(b.kind)}>
              {t(lang, b.ko, b.en)}
            </Button>
          ))}
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {STAGE_FIELDS[project.stage].map((field) => {
            const isLong = LONG_FIELDS.has(field)
            const options = SELECT_FIELDS[field]
            const value = formState[field] ?? ''
            return (
              <FormField key={field} required label={fieldName(field, lang)} className={isLong ? 'sm:col-span-2' : ''}>
                {options ? (
                  <Select value={value} onChange={(e) => setField(field, e.target.value)}>
                    {options.map(([v, label]) => (
                      <option key={v} value={v}>{label}</option>
                    ))}
                  </Select>
                ) : isLong ? (
                  <TextArea rows={field === 'draft' ? 5 : 2} value={value} onChange={(e) => setField(field, e.target.value)} />
                ) : (
                  <TextInput value={value} onChange={(e) => setField(field, e.target.value)} className="ods-mono-data" />
                )}
              </FormField>
            )
          })}
        </div>

        {project.stage === 'manuscript' && (
          <StructuredClaimsEditor claims={claims} records={records} lang={lang} onChange={setClaims} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
          <span className="ods-caption text-fg-muted">
            {t(lang, '대상 리비전', 'Target Revision')}: <code className="ods-mono-data">r{project.revision}</code>
          </span>
          <Button type="submit" variant="primary" disabled={!!busy} loading={busy === 'submit'}>
            {t(lang, '산출물 제출 (검토 대기)', 'Submit for Gate Review')}
          </Button>
        </div>
      </form>
    </Panel>
  )
}

export function AnalysisPanel({
  wb,
  lang,
  busy,
  onRun,
}: {
  wb: ProjectWorkbench
  lang: Lang
  busy: string | null
  onRun: (method: string) => void
}) {
  return (
    <Panel
      title={t(lang, 'G4 · 격리 결정론적 분석 실행', 'G4 · Isolated Deterministic Analysis')}
      subtitle={t(
        lang,
        '네트워크 및 비밀이 차단된 Linux seccomp 격리 프로세스에서 승인된 분석 방법만 실행합니다.',
        'Runs only reviewed methods in a secret-free, network-free Linux seccomp worker.',
      )}
    >
      <div className="space-y-3">
        {wb.analysis.methods.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-2 p-4">
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex flex-wrap items-center gap-2">
                <span className="ods-heading-sm text-fg-primary">{lang === 'ko' ? m.label_ko : m.label_en}</span>
                <Badge tone={m.evidence_class === 'demo' ? 'demo' : 'info'}>{m.method_id}</Badge>
              </div>
              {m.reason && <p className="mt-1 ods-body-sm text-fg-secondary [overflow-wrap:anywhere]">{m.reason}</p>}
            </div>
            <Button
              variant="primary"
              disabled={!m.eligible || !!busy}
              loading={busy === `run-${m.id}`}
              onClick={() => onRun(m.id)}
              leftIcon={<Play className="h-4 w-4" />}
            >
              {t(lang, '격리 분석 실행', 'Execute Method')}
            </Button>
          </div>
        ))}
      </div>
    </Panel>
  )
}

