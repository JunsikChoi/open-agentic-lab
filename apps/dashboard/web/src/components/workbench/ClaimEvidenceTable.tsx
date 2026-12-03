import { FileCheck2, ShieldAlert } from 'lucide-react'
import type { LabRecord, Lang, StructuredClaim } from '../../types'
import { CLAIM_STATUS_LABEL, CLAIM_TYPE_LABEL, shortHash, t } from '../../i18n'
import { Badge, statusTone } from '../../design-system'
import { recordShortLabel } from './claims'
import { RecordChip } from './RecordChip'
import type { ChipTone } from './RecordChip'

function RefList({
  ids,
  tone,
  byId,
  lang,
  onSelectRecord,
}: {
  ids: string[]
  tone: ChipTone
  byId: Map<string, LabRecord>
  lang: Lang
  onSelectRecord: (id: string) => void
}) {
  if (ids.length === 0) return <span className="text-fg-muted">—</span>
  const Icon = tone === 'support' ? FileCheck2 : ShieldAlert
  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => {
        const rec = byId.get(id)
        return (
          <RecordChip
            key={id}
            tone={tone}
            icon={<Icon className="h-3.5 w-3.5" />}
            label={rec ? recordShortLabel(rec, lang) : shortHash(id, 8)}
            onClick={() => onSelectRecord(id)}
          />
        )
      })}
    </div>
  )
}

export function ClaimEvidenceTable({
  claims,
  allRecords,
  lang,
  onSelectRecord,
}: {
  claims: StructuredClaim[]
  allRecords: LabRecord[]
  lang: Lang
  onSelectRecord: (id: string) => void
}) {
  if (claims.length === 0) return null
  const byId = new Map(allRecords.map((r) => [r.id, r]))
  const notSpecified = t(lang, '미지정', 'Not specified')
  const th = 'px-3 py-2.5 text-left ods-caption font-semibold uppercase tracking-wider text-fg-muted'

  return (
    <div className="min-w-0 space-y-2.5">
      <div>
        <h3 className="ods-heading-sm text-fg-primary">
          {t(lang, `주장-근거 추적 검토표 (${claims.length})`, `Claim-Evidence Review Table (${claims.length})`)}
        </h3>
        <p className="mt-0.5 ods-caption text-fg-muted">
          {t(
            lang,
            '모든 주장은 지지 근거 및 반박 근거 기록에 직접 연결되며, 기록 칩을 클릭해 원문과 SHA-256을 검증할 수 있습니다.',
            'Every claim maps directly to supporting and counter-evidence records. Click any record chip to inspect its immutable payload.',
          )}
        </p>
      </div>

      <div className="min-w-0 overflow-x-auto rounded-xl border border-border-default">
        <table className="w-full min-w-[640px] border-collapse ods-body-sm">
          <thead className="bg-surface-subtle">
            <tr>
              <th className={th}>{t(lang, '주장 (Claim)', 'Claim')}</th>
              <th className={th}>{t(lang, '유형', 'Type')}</th>
              <th className={th}>{t(lang, '지지 근거', 'Supporting')}</th>
              <th className={th}>{t(lang, '반박 · 상반 근거', 'Counter-Evidence')}</th>
              <th className={th}>{t(lang, '근거 상태', 'Coverage')}</th>
              <th className={th}>{t(lang, '한계 및 조건', 'Limitations')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {claims.map((claim) => (
              <tr key={claim.id} className="align-top hover:bg-surface-2">
                <td className="max-w-xs px-3 py-3">
                  <div className="flex flex-wrap items-center gap-1.5 ods-mono-data text-fg-muted">
                    <span>{claim.id}</span>
                    {claim.source === 'legacy_claim' && <Badge tone="neutral">legacy</Badge>}
                  </div>
                  <p className="mt-0.5 font-medium text-fg-primary [overflow-wrap:anywhere]">{claim.text}</p>
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  {claim.claim_type ? (
                    <Badge tone={claim.claim_type === 'causal' || claim.claim_type === 'novelty' ? 'attention' : 'info'}>
                      {CLAIM_TYPE_LABEL[claim.claim_type]?.[lang] ?? claim.claim_type}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">{notSpecified}</Badge>
                  )}
                </td>
                <td className="px-3 py-3">
                  <RefList ids={claim.evidence_ids ?? []} tone="support" byId={byId} lang={lang} onSelectRecord={onSelectRecord} />
                </td>
                <td className="px-3 py-3">
                  <RefList ids={claim.counter_evidence_ids ?? []} tone="counter" byId={byId} lang={lang} onSelectRecord={onSelectRecord} />
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  {claim.status ? (
                    <Badge tone={statusTone(claim.status)}>{CLAIM_STATUS_LABEL[claim.status]?.[lang] ?? claim.status}</Badge>
                  ) : (
                    <Badge tone="neutral">{notSpecified}</Badge>
                  )}
                </td>
                <td className="max-w-xs px-3 py-3 text-fg-secondary [overflow-wrap:anywhere]">{claim.limitations || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
