import React, { useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, Download, FileJson, ShieldAlert } from 'lucide-react'
import { buildPublicManifestPreview } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { ProjectWorkbench, PublicManifestPreviewResult } from '../types'
import { HashChip, Modal } from './ui'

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
  const [preview, setPreview] = useState<PublicManifestPreviewResult | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setErr(null)
    setPreview(null)
    setCopied(false)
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

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setPreview(null)
    setBusy(true)
    try {
      const res = await buildPublicManifestPreview(wb.project.id, {
        revision: wb.project.revision,
        manifest_id: manifestId.trim(),
        title: title.trim(),
        rights_statement: rightsStatement.trim(),
        candidate_id: candidateId.trim() || null,
        domain: domain.trim() || null,
        question: question.trim() || null,
      })
      setPreview(res)
      notify('success', t(lang, '공개 결과 명세 로컬 미리보기가 생성되었습니다.', 'Local public result manifest preview generated.'))
    } catch (error: any) {
      setErr(error?.message ?? t(lang, '공개 명세 미리보기 생성에 실패했습니다.', 'Failed to generate public manifest preview.'))
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = async () => {
    if (!preview) return
    await navigator.clipboard?.writeText(preview.canonical_json)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const handleDownload = () => {
    if (!preview) return
    const blob = new Blob([preview.canonical_json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${manifestId.trim() || 'public-manifest'}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(lang, '공개 결과 명세 미리보기 (Portal P1)', 'Prepare Public Result Manifest Preview (Portal P1)')}
      subtitle={t(
        lang,
        '로컬 미리보기 전용입니다. 어떠한 데이터도 자동 출판되거나 외부 전송되지 않습니다.',
        'Local preview only. Nothing is published or transmitted externally.',
      )}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/85 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-100"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="leading-5">
            <strong>{t(lang, '자동 출판 금지 고지:', 'Local Preview Only — Not Published:')}</strong>{' '}
            {t(
              lang,
              '이 기능은 개인 경로·액터 이름·초안 본문을 제거한 공개 허용 필드만 조합해 로컬 JSON 미리보기를 생성합니다. 커뮤니티 포털 등재는 연구자의 별도 검토와 수동 PR 제출이 필요합니다.',
              'Nothing is published automatically. This builds a sanitized local JSON preview (stripping local paths, actor names and private drafts). Listing on the community portal requires human review and manual PR submission.',
            )}
          </div>
        </div>

        <form onSubmit={handleGenerate} className="space-y-3.5">
          {err && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{err}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pm-id" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '명세 슬러그 ID (manifest_id, 필수)', 'Manifest Slug ID (Required)')}
              </label>
              <input
                id="pm-id"
                required
                pattern="[a-z][a-z0-9-]{0,63}"
                value={manifestId}
                onChange={(e) => setManifestId(e.target.value)}
                placeholder="camels-kr-han-2026"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pm-domain" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '공개 분야 (domain)', 'Public Domain')}
              </label>
              <input
                id="pm-domain"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pm-title" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '공개 제목 (title, 필수)', 'Public Title (Required)')}
              </label>
              <input
                id="pm-title"
                required
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pm-cand" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '연결 카탈로그 후보 ID (선택)', 'Catalogue Candidate ID (Optional)')}
              </label>
              <input
                id="pm-cand"
                value={candidateId}
                onChange={(e) => setCandidateId(e.target.value)}
                placeholder="optional slug"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div>
              <label htmlFor="pm-question" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '공개 연구 질문 (선택)', 'Public Research Question (Optional)')}
              </label>
              <input
                id="pm-question"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pm-rights" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '사용권 및 공개 적법성 진술 (rights_statement, 필수)', 'Rights Statement (Required)')}
              </label>
              <textarea
                id="pm-rights"
                required
                rows={2}
                maxLength={2000}
                value={rightsStatement}
                onChange={(e) => setRightsStatement(e.target.value)}
                placeholder={t(
                  lang,
                  '예: CC-BY-4.0 공개 관측 자료에 기반하며 개인정보·로컬 경로·기밀 정보가 포함되지 않았음을 확인함.',
                  'e.g., CC-BY-4.0; derived from public observational data with no private paths, PII, or credentials.',
                )}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
            >
              {t(lang, '닫기', 'Close')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              <span>{busy ? t(lang, '생성 중…', 'Generating…') : t(lang, '정제된 명세 미리보기 생성', 'Generate Sanitized Preview')}</span>
            </button>
          </div>
        </form>

        {preview && (
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <HashChip hash={preview.sha256} label="MANIFEST SHA-256" />
                <span className="font-mono text-[11px] text-slate-500">scope: {preview.scope}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? t(lang, '복사됨', 'Copied') : t(lang, 'JSON 복사', 'Copy JSON')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{manifestId.trim() || 'manifest'}.json</span>
                </button>
              </div>
            </div>
            <pre className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-5 text-slate-100 dark:border-slate-800">
              {preview.canonical_json}
            </pre>
          </div>
        )}
      </div>
    </Modal>
  )
}
