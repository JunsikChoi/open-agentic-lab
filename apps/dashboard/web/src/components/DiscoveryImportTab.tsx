import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, FileJson, ShieldCheck, Upload } from 'lucide-react'
import { importPublicBrief } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, safeHttpsUrl, t } from '../i18n'
import type { EnrichedCandidate, ImportedPublicBriefResult } from '../types'
import { FeasibilityChart } from './Charts'
import { Badge, HashChip, Panel } from './ui'

const RELATION_LABEL: Record<string, { ko: string; en: string; tone: 'verified' | 'info' | 'attention' }> = {
  identical_to_installed: { ko: '설치된 카탈로그와 동일', en: 'Identical to Installed', tone: 'verified' },
  not_in_installed_release: { ko: '설치된 릴리스에 없는 신규 브리프', en: 'Not in Installed Release', tone: 'info' },
  newer_than_installed: { ko: '설치된 버전보다 최신 리비전', en: 'Newer than Installed', tone: 'attention' },
  older_than_installed: { ko: '설치된 버전보다 이전 리비전', en: 'Older than Installed', tone: 'attention' },
}

export function DiscoveryImportTab({
  sampleCandidate,
}: {
  sampleCandidate?: EnrichedCandidate | null
}) {
  const { lang, lab, notify } = useLab()
  const [rawJson, setRawJson] = useState('')
  const [validating, setValidating] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [result, setResult] = useState<ImportedPublicBriefResult | null>(null)

  const handleLoadSample = () => {
    if (!sampleCandidate) return
    const briefEnvelope = {
      schema_version: 1,
      kind: 'public_problem_brief',
      id: sampleCandidate.id,
      domain: sampleCandidate.domain,
      status: sampleCandidate.status,
      title: sampleCandidate.title,
      question: sampleCandidate.question,
      summary: sampleCandidate.summary,
      known_gap: sampleCandidate.known_gap,
      validation: sampleCandidate.validation,
      resource_estimate: sampleCandidate.resource_estimate,
      uncertainty: sampleCandidate.uncertainty,
      source_title: sampleCandidate.source_title,
      source_url: sampleCandidate.source_url,
      source_id: sampleCandidate.source_id,
      source_date: sampleCandidate.source_date,
      source_status: sampleCandidate.source_status,
      data_url: sampleCandidate.data_url,
      additional_data_urls: sampleCandidate.additional_data_urls,
      score: sampleCandidate.score,
      score_label: sampleCandidate.score_label,
      criteria: sampleCandidate.criteria,
      revision: sampleCandidate.revision,
      sha256: sampleCandidate.sha256,
      catalogued_on: sampleCandidate.catalogued_on,
    }
    setRawJson(JSON.stringify(briefEnvelope, null, 2))
    setErr(null)
    setResult(null)
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      setRawJson(text)
      setErr(null)
      setResult(null)
    } catch {
      setErr(t(lang, '선택한 JSON 파일을 읽을 수 없습니다.', 'Could not read selected JSON file.'))
    }
  }

  const handleValidate = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setResult(null)
    let parsed: unknown
    try {
      parsed = JSON.parse(rawJson)
    } catch {
      setErr(t(lang, '유효한 JSON 형식이 아닙니다.', 'Input is not valid JSON.'))
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setErr(t(lang, '최상위 값은 JSON 객체여야 합니다.', 'Top-level value must be a JSON object.'))
      return
    }
    setValidating(true)
    try {
      const report = await importPublicBrief(parsed as Record<string, unknown>)
      setResult(report)
      notify(
        'success',
        t(lang, '공개 브리프 검증 완료 (데이터 전용, 권한 부여 없음).', 'Public brief validated (data-only, zero permissions granted).'),
      )
    } catch (error: any) {
      setErr(error?.message ?? t(lang, '공개 브리프 검증에 실패했습니다.', 'Public brief validation failed.'))
    } finally {
      setValidating(false)
    }
  }

  const relInfo = result
    ? RELATION_LABEL[result.relation] ?? { ko: result.relation, en: result.relation, tone: 'info' as const }
    : null

  return (
    <div className="space-y-5">
      <Panel
        title={
          <span className="flex items-center gap-2">
            <FileJson className="h-4 w-4 text-emerald-500" />
            <span>{t(lang, '공개 문제 브리프 검증 · 가져오기 (Portal P1)', 'Validate & Import Public Problem Brief (Portal P1)')}</span>
          </span>
        }
        subtitle={t(
          lang,
          '외부 커뮤니티 포털에서 받은 schema_version: 1 공개 문제 브리프 JSON을 데이터 전용으로 검증합니다. 어떤 코드도 실행되거나 권한이 확장되지 않습니다.',
          'Validates an untrusted schema_version: 1 public problem brief JSON as pure data. Nothing is executed, persisted, or granted additional permissions.',
        )}
        action={
          sampleCandidate ? (
            <button
              type="button"
              onClick={handleLoadSample}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t(lang, '현재 카탈로그 샘플 불러오기', 'Load Installed Sample Brief')}
            </button>
          ) : undefined
        }
      >
        <form onSubmit={handleValidate} className="space-y-4">
          {err && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{err}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="import-brief-json" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '공개 문제 브리프 JSON (schema_version: 1)', 'Public Problem Brief JSON (schema_version: 1)')}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Upload className="h-3.5 w-3.5" />
              <span>{t(lang, '.json 파일 불러오기', 'Upload .json File')}</span>
              <input type="file" accept=".json,application/json" onChange={handleFileChange} className="sr-only" />
            </label>
          </div>

          <textarea
            id="import-brief-json"
            rows={10}
            required
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{"schema_version": 1, "kind": "public_problem_brief", ...}'
            className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs leading-5 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {t(
                lang,
                '마크업·스크립트·로컬 경로·SHA-256 불일치·허용 범위 외 분야는 서버에서 거부됩니다.',
                'Markup, scripts, local paths, SHA-256 mismatches and out-of-scope domains are rejected by the server.',
              )}
            </span>
            <button
              type="submit"
              disabled={validating || !rawJson.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{validating ? t(lang, '검증 중…', 'Validating…') : t(lang, '데이터 전용 검증 실행', 'Validate Brief (Data-Only)')}</span>
            </button>
          </div>
        </form>
      </Panel>

      {/* Validation Report */}
      {result && relInfo && (
        <Panel
          title={
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span>{t(lang, '데이터 전용 브리프 검증 결과', 'Data-Only Brief Validation Report')}</span>
              <Badge tone={relInfo.tone}>{relInfo[lang]}</Badge>
            </div>
          }
          subtitle={`${result.brief.id} · rev ${result.brief.revision}${
            result.installed_revision != null
              ? ` · ${t(lang, '설치된 리비전', 'installed rev')} ${result.installed_revision}`
              : ''
          }`}
        >
          <div className="space-y-5">
            {/* Security / Isolation Guarantee Strip */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
              <Badge tone="verified">data_only: {String(result.data_only)}</Badge>
              <Badge tone="verified">
                permissions_granted: [{result.permissions_granted.length}]
              </Badge>
              <Badge tone="verified">executable_content: {result.executable_content}</Badge>
              <Badge tone="info" className="max-w-full whitespace-normal break-words">
                {t(lang, '필수 연구자 검토', 'Required review')}: {result.required_review.join(', ')}
              </Badge>
            </div>

            {/* Brief Preview (pure escaped text) */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="info" className="max-w-full whitespace-normal break-words">
                  {domainName(result.brief.domain, lang, lab?.domain_registry)}
                </Badge>
                <HashChip hash={result.brief.sha256} label="SHA-256" />
                <span className="font-mono text-xs text-slate-500">catalogued: {result.brief.catalogued_on}</span>
              </div>

              <div>
                <h3 className="break-words text-base font-bold text-slate-900 dark:text-white">
                  {result.brief.title}
                </h3>
                <p className="mt-1.5 break-words rounded-lg border border-blue-200/70 bg-blue-50/40 p-3 text-xs leading-5 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/25 dark:text-slate-200">
                  {result.brief.question}
                </p>
              </div>

              <div className="grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t(lang, '요약', 'Summary')}
                  </div>
                  <p className="mt-0.5 break-words leading-5 text-slate-600 dark:text-slate-300">
                    {result.brief.summary}
                  </p>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t(lang, '알려진 연구 공백', 'Known Gap')}
                  </div>
                  <p className="mt-0.5 break-words leading-5 text-slate-600 dark:text-slate-300">
                    {result.brief.known_gap}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <FeasibilityChart criteria={result.brief.criteria} score={result.brief.score} lang={lang} />
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                {safeHttpsUrl(result.brief.source_url) ? (
                  <a
                    href={safeHttpsUrl(result.brief.source_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <span>{result.brief.source_title}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="font-medium text-slate-600 dark:text-slate-300">{result.brief.source_title}</span>
                )}
                {safeHttpsUrl(result.brief.data_url) && (
                  <a
                    href={safeHttpsUrl(result.brief.data_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 hover:underline dark:text-slate-300"
                  >
                    <span>{t(lang, '데이터 출처', 'Data URL')}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  )
}
