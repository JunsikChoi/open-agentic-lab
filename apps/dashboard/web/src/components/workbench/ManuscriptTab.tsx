import { FileText } from 'lucide-react'
import type { LabRecord, Lang, StructuredClaim } from '../../types'
import { stageName, t } from '../../i18n'
import { Button, EmptyState, Panel } from '../../design-system'
import { ClaimEvidenceTable } from './ClaimEvidenceTable'
import { ExportKindBadge } from './ExportPanel'

export function ManuscriptTab({
  manuscript,
  claims,
  records,
  exportKind,
  lang,
  onInspect,
}: {
  manuscript: LabRecord | undefined
  claims: StructuredClaim[]
  records: LabRecord[]
  exportKind: string | null
  lang: Lang
  onInspect: (id: string) => void
}) {
  const content = manuscript?.payload?.content
  const basisId = manuscript?.payload?.claim_basis?.id
  return (
    <Panel
      title={t(lang, '원고 초안 및 주장-근거 연결', 'Manuscript Draft & Claim Traceability')}
      subtitle={t(lang, '로컬 초안이며 외부 투고나 동료 심사를 의미하지 않습니다.', 'Local draft only; never an external submission or peer-reviewed paper.')}
      action={<ExportKindBadge kind={exportKind} lang={lang} />}
    >
      {manuscript && content ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-intent-info-border bg-intent-info-bg p-4">
            <div className="ods-caption font-semibold uppercase tracking-wider text-intent-info-fg">
              {t(lang, '지정된 핵심 주장 (Claim)', 'Designated Claim')}
            </div>
            <p className="mt-1 ods-heading-sm text-fg-primary [overflow-wrap:anywhere]">{content.claim}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 ods-caption text-fg-secondary">
              <span>{t(lang, '근거 단계', 'Basis stage')}: {stageName(content.basis_stage, lang)}</span>
              {basisId && (
                <Button variant="ghost" size="md" onClick={() => onInspect(basisId)}>
                  {t(lang, '연결된 근거 기록 보기 →', 'Inspect pinned basis artifact →')}
                </Button>
              )}
            </div>
          </div>

          <ClaimEvidenceTable claims={claims} allRecords={records} lang={lang} onSelectRecord={onInspect} />

          <div className="rounded-xl border border-border-subtle bg-surface-2 p-5">
            <div className="mb-2 ods-caption font-semibold uppercase tracking-wider text-fg-muted">{t(lang, '초안 본문', 'Draft Body')}</div>
            <div className="whitespace-pre-wrap ods-body-md text-fg-primary [overflow-wrap:anywhere]">{content.draft}</div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-lg border border-border-default p-3.5">
              <div className="ods-label-md text-fg-secondary">{t(lang, '한계점 (Limitations)', 'Limitations')}</div>
              <p className="mt-1 ods-body-sm text-fg-primary [overflow-wrap:anywhere]">{content.limitations}</p>
            </div>
            <div className="min-w-0 rounded-lg border border-border-default p-3.5">
              <div className="ods-label-md text-fg-secondary">{t(lang, 'AI 보조 공개 내역', 'AI Disclosure')}</div>
              <p className="mt-1 ods-body-sm text-fg-primary [overflow-wrap:anywhere]">{content.ai_disclosure}</p>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={t(lang, '제출된 원고 초안이 없습니다', 'No manuscript draft submitted yet')}
          description={t(
            lang,
            'G1–G5 단계를 완료한 뒤 원고 단계(G6)에서 주장, 근거 단계, 한계점 및 AI 사용 내역을 제출하세요.',
            'Complete gates G1–G5 first, then submit the traceable draft, claim, limitations and AI disclosure at G6.',
          )}
        />
      )}
    </Panel>
  )
}
