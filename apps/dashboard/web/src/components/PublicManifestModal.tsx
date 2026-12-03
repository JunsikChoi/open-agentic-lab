import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Download, FileJson, ShieldAlert } from 'lucide-react'
import { buildPublicManifestPreview } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { ProjectWorkbench, PublicManifestPreviewResult } from '../types'
import { AlertBanner, Button, CodeBlock, FormField, HashChip, Modal, TextArea, TextInput } from '../design-system'

function slugifyManifestId(title: string, projectId: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  if (base && /^[a-z]/.test(base)) return base
  return `study-${projectId.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16)}`
}

export function PublicManifestModal({
  open,
  onClose,
  wb,
}: {
  open: boolean
  onClose: () => void
  wb: ProjectWorkbench
}) {
  const { lang, notify } = useLab()
  const [manifestId, setManifestId] = useState('')
  const [title, setTitle] = useState('')
  const [rightsStatement, setRightsStatement] = useState('')
  const [candidateId, setCandidateId] = useState('')
  const [domain, setDomain] = useState('')
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // The manifest id is stored with the result it produced, so the download name can never drift from it.
  const [preview, setPreview] = useState<{ manifestId: string; result: PublicManifestPreviewResult } | null>(null)
  // Bumped on open/close and on every edit: a response from an older session is dropped.
  const sessionRef = useRef(0)
  const edit = (setter: (value: string) => void) => (value: string) => {
    sessionRef.current += 1
    setPreview(null)
    setBusy(false)
    setter(value)
  }

  useEffect(() => {
    sessionRef.current += 1
    setBusy(false)
    if (!open) return
    setErr(null)
    setPreview(null)
    setManifestId(slugifyManifestId(wb.project.title, wb.project.id))
    setTitle(wb.project.title)
    setRightsStatement('')
    const originCandId =
      wb.project.origin?.kind === 'catalogue_candidate' && typeof wb.project.origin?.candidate?.id === 'string'
        ? wb.project.origin.candidate.id
        : ''
    setCandidateId(originCandId)
    setDomain(wb.project.domain)
    setQuestion(wb.project.question)
  }, [open, wb.project.id, wb.project.title, wb.project.domain, wb.project.question, wb.project.origin])

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setPreview(null)
    setBusy(true)
    const session = ++sessionRef.current
    const id = manifestId.trim()
    try {
      const res = await buildPublicManifestPreview(wb.project.id, {
        revision: wb.project.revision,
        manifest_id: id,
        title: title.trim(),
        rights_statement: rightsStatement.trim(),
        candidate_id: candidateId.trim() || null,
        domain: domain.trim() || null,
        question: question.trim() || null,
      })
      if (session !== sessionRef.current) return
      setPreview({ manifestId: id, result: res })
      notify('success', t(lang, '공개 결과 명세 로컬 미리보기가 생성되었습니다.', 'Local public result manifest preview generated.'))
    } catch (error: any) {
      if (session !== sessionRef.current) return
      setErr(error?.message ?? t(lang, '공개 명세 미리보기 생성에 실패했습니다.', 'Failed to generate public manifest preview.'))
    } finally {
      if (session === sessionRef.current) setBusy(false)
    }
  }

  const handleDownload = () => {
    if (!preview) return
    const blob = new Blob([preview.result.canonical_json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${preview.manifestId || 'public-manifest'}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }


  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      closeLabel={t(lang, '닫기', 'Close')}
      title={t(lang, '공개 결과 명세 미리보기 (Portal P1)', 'Prepare Public Result Manifest Preview (Portal P1)')}
      subtitle={t(
        lang,
        '로컬 미리보기 전용입니다. 어떠한 데이터도 자동 출판되거나 외부 전송되지 않습니다.',
        'Local preview only. Nothing is published or transmitted externally.',
      )}
    >
      <div className="space-y-4">
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-intent-attention-border bg-intent-attention-bg p-3.5 ods-body-sm text-intent-attention-fg"
        >
          <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <strong>{t(lang, '자동 출판 금지 고지:', 'Local Preview Only — Not Published:')}</strong>{' '}
            {t(
              lang,
              '이 기능은 개인 경로·액터 이름·초안 본문을 제거한 공개 허용 필드만 조합해 로컬 JSON 미리보기를 생성합니다. 커뮤니티 포털 등재는 연구자의 별도 검토와 수동 PR 제출이 필요합니다.',
              'Nothing is published automatically. This builds a sanitized local JSON preview (stripping local paths, actor names and private drafts). Listing on the community portal requires human review and manual PR submission.',
            )}
          </div>
        </div>

        <form onSubmit={handleGenerate} className="space-y-4">
          {err && <AlertBanner tone="danger">{err}</AlertBanner>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField required label={t(lang, '명세 슬러그 ID (manifest_id, 필수)', 'Manifest Slug ID (Required)')}>
              <TextInput
                pattern="[a-z][a-z0-9-]{0,63}"
                value={manifestId}
                onChange={(e) => edit(setManifestId)(e.target.value)}
                placeholder="camels-kr-han-2026"
                className="ods-mono-data"
              />
            </FormField>
            <FormField label={t(lang, '공개 분야 (domain)', 'Public Domain')}>
              <TextInput value={domain} onChange={(e) => edit(setDomain)(e.target.value)} className="ods-mono-data" />
            </FormField>
            <FormField className="sm:col-span-2" required label={t(lang, '공개 제목 (title, 필수)', 'Public Title (Required)')}>
              <TextInput maxLength={300} value={title} onChange={(e) => edit(setTitle)(e.target.value)} />
            </FormField>
            <FormField label={t(lang, '연결 카탈로그 후보 ID (선택)', 'Catalogue Candidate ID (Optional)')}>
              <TextInput value={candidateId} onChange={(e) => edit(setCandidateId)(e.target.value)} placeholder="optional slug" className="ods-mono-data" />
            </FormField>
            <FormField label={t(lang, '공개 연구 질문 (선택)', 'Public Research Question (Optional)')}>
              <TextInput value={question} onChange={(e) => edit(setQuestion)(e.target.value)} />
            </FormField>
            <FormField
              className="sm:col-span-2"
              required
              label={t(lang, '사용권 및 공개 적법성 진술 (rights_statement, 필수)', 'Rights Statement (Required)')}
            >
              <TextArea
                rows={2}
                maxLength={2000}
                value={rightsStatement}
                onChange={(e) => edit(setRightsStatement)(e.target.value)}
                placeholder={t(
                  lang,
                  '예: CC-BY-4.0 공개 관측 자료에 기반하며 개인정보·로컬 경로·기밀 정보가 포함되지 않았음을 확인함.',
                  'e.g., CC-BY-4.0; derived from public observational data with no private paths, PII, or credentials.',
                )}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>{t(lang, '닫기', 'Close')}</Button>
            <Button type="submit" variant="primary" loading={busy} leftIcon={<FileJson className="h-4 w-4" />}>
              {t(lang, '정제된 명세 미리보기 생성', 'Generate Sanitized Preview')}
            </Button>
          </div>
        </form>

        {preview && (
          <div className="space-y-3 border-t border-border-default pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <HashChip hash={preview.result.sha256} label="MANIFEST SHA-256" />
                <span className="ods-mono-data text-fg-muted">scope: {preview.result.scope}</span>
              </div>
              <Button variant="outline" onClick={handleDownload} leftIcon={<Download className="h-4 w-4" />}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{preview.manifestId || 'manifest'}.json</span>
              </Button>
            </div>
            <CodeBlock
              code={preview.result.canonical_json}
              label="public-manifest.json"
              maxHeight={288}
              copyLabel={t(lang, 'JSON 복사', 'Copy JSON')}
              copiedLabel={t(lang, '복사됨', 'Copied')}
              copyFailedLabel={t(lang, '복사 실패', 'Copy failed')}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}
