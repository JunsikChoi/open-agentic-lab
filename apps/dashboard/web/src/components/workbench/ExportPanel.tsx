import { useState } from 'react'
import type { FormEvent } from 'react'
import { Download, FileJson, ShieldCheck } from 'lucide-react'
import type { Lang, ProjectWorkbench } from '../../types'
import { EXPORT_KIND_LABEL, t } from '../../i18n'
import { Badge, Button, ConfirmDialog, FormField, KeyValueList, Panel, TextArea } from '../../design-system'
import type { ExportReceipt } from './useWorkbenchActions'

export function ExportKindBadge({ kind, lang }: { kind: string | null; lang: Lang }) {
  if (!kind) return null
  return (
    <Badge tone={kind === 'synthetic_software_walkthrough' ? 'demo' : 'verified'}>
      {EXPORT_KIND_LABEL[kind]?.[lang] ?? kind}
    </Badge>
  )
}

/** Local export only: approval needs a written rationale plus an explicit rights acknowledgement in a ConfirmDialog. */
export function ExportPanel({
  wb,
  exportKind,
  lang,
  busy,
  onApprove,
  onWrite,
  onOpenManifest,
}: {
  wb: ProjectWorkbench
  exportKind: string | null
  lang: Lang
  busy: string | null
  onApprove: (reason: string, revision: number) => Promise<boolean>
  onWrite: () => Promise<ExportReceipt | null>
  onOpenManifest: () => void
}) {
  const [reason, setReason] = useState('')
  const revision = wb.project.revision
  // Revision captured when the dialog opened; a reload to another revision closes it unconfirmed.
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null)
  if (confirmRevision !== null && confirmRevision !== revision) setConfirmRevision(null)
  const synthetic = exportKind === 'synthetic_software_walkthrough'
  const [lastExport, setLastExport] = useState<ExportReceipt | null>(null)
  const kindLabel = exportKind ? (EXPORT_KIND_LABEL[exportKind]?.[lang] ?? exportKind) : null

  const requestApproval = (e: FormEvent) => {
    e.preventDefault()
    if (reason.trim()) setConfirmRevision(revision)
  }
  const write = async () => {
    const saved = await onWrite()
    if (saved) setLastExport(saved)
  }

  return (
    <Panel
      title={t(lang, '로컬 내보내기 준비 및 번들 생성', 'Local Export Readiness & Bundle Generation')}
      subtitle={t(
        lang,
        '로컬 내보내기는 출판이나 동료 심사가 아닙니다. 외부 공개는 연구자의 별도 결정입니다.',
        'Local export is not publication or peer review. External sharing remains a separate human process.',
      )}
      action={<ExportKindBadge kind={exportKind} lang={lang} />}
    >
      {!wb.export.eligible ? (
        <p className="ods-body-sm text-fg-secondary">{wb.export.reason}</p>
      ) : wb.export.can_approve ? (
        <form onSubmit={requestApproval} className="space-y-4">
          {kindLabel && (
            <div className="rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 ods-body-sm text-fg-secondary">
              <span className="font-semibold">{t(lang, '번들 유형', 'Bundle Kind')}:</span> {kindLabel}
            </div>
          )}
          <FormField required label={t(lang, '내보내기 승인 사유', 'Export Authorization Rationale')}>
            <TextArea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t(lang, '초안과 근거, 사용권 확인 결과를 기록하세요…', 'Confirm you inspected the draft, lineage and reuse rights…')}
            />
          </FormField>
          <Button type="submit" variant="primary" disabled={!!busy || !reason.trim()} leftIcon={<ShieldCheck className="h-4 w-4" />}>
            {t(lang, '현재 리비전 로컬 내보내기 승인', 'Authorize Local Export')}
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <div
            data-tone={synthetic ? 'demo' : 'verified'}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3.5 ${
              synthetic
                ? 'ods-demo-hatch border-intent-demo-border text-intent-demo-fg'
                : 'border-intent-verified-border bg-intent-verified-bg text-intent-verified-fg'
            }`}
          >
            <div className="min-w-0 ods-body-sm font-medium">
              {synthetic && <div className="ods-caption font-bold">SYNTHETIC DEMO</div>}
              <div>{t(lang, '현재 리비전의 로컬 내보내기가 승인되었습니다.', 'Local export is authorized for this revision.')}</div>
              {exportKind && <div className="mt-0.5 ods-mono-data [overflow-wrap:anywhere]">kind: {exportKind} · scope: local_export_only</div>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={!!busy} loading={busy === 'export'} onClick={() => void write()} leftIcon={<Download className="h-4 w-4" />}>
                {t(lang, '로컬 JSON 번들 저장', 'Write Local JSON Bundle')}
              </Button>
              {wb.export.can_export && exportKind === 'empirical_local_bundle' && (
                <Button variant="outline" onClick={onOpenManifest} leftIcon={<FileJson className="h-4 w-4" />}>
                  {t(lang, '공개 결과 명세 미리보기', 'Prepare Public Manifest Preview')}
                </Button>
              )}
            </div>
          </div>
          {lastExport && (
            <KeyValueList
              columns={1}
              items={[
                ...(lastExport.kind ? [{ key: 'kind', label: 'kind', value: lastExport.kind, mono: true }] : []),
                { key: 'path', label: 'path', value: <span className="[overflow-wrap:anywhere]">{lastExport.path}</span>, mono: true },
                { key: 'sha', label: 'sha256', value: <span className="[overflow-wrap:anywhere]">{lastExport.sha256}</span>, mono: true },
                { key: 'bytes', label: 'bytes', value: `${lastExport.bytes.toLocaleString()} B`, mono: true },
              ]}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        key={revision}
        open={confirmRevision !== null && confirmRevision === revision}
        onClose={() => setConfirmRevision(null)}
        tone="accent"
        title={`${t(lang, '로컬 내보내기 승인 확인', 'Confirm Local Export Authorization')} · r${revision}`}
        subtitle={t(lang, '로컬 내보내기는 출판이 아니며, 외부 제출은 별도의 인간 결정이 필요합니다.', 'Local export is not publication; any external submission needs a separate human decision.')}
        confirmLabel={t(lang, '내보내기 승인', 'Authorize Export')}
        cancelLabel={t(lang, '취소', 'Cancel')}
        closeLabel={t(lang, '닫기', 'Close')}
        requireCheckLabel={`${t(
          lang,
          '현재 리비전의 로컬 초안에 개인정보·미허가 저작물·기밀 정보가 없음을 직접 확인했습니다.',
          'I confirm I checked privacy, licensing and rights for this exact local draft revision.',
        )} (r${revision})`}
        confirmLoading={busy === 'approve-export'}
        onConfirm={async () => {
          if (confirmRevision !== revision) return setConfirmRevision(null)
          if (await onApprove(reason, revision)) setReason('')
          setConfirmRevision(null)
        }}
      >
        <p className="ods-body-sm text-fg-secondary [overflow-wrap:anywhere]">{reason}</p>
      </ConfirmDialog>
    </Panel>
  )
}
