import { useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { CheckCircle2, ExternalLink, FileJson, ShieldCheck, Upload } from 'lucide-react'
import { importPublicBrief } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, safeHttpsUrl, t } from '../i18n'
import type { EnrichedCandidate, ImportedPublicBriefResult, Lang } from '../types'
import { FeasibilityChart } from './Charts'
import { AlertBanner, Badge, Button, FormField, HashChip, Panel, Surface, TextArea } from '../design-system'

const RELATION_LABEL: Record<string, { ko: string; en: string; tone: 'verified' | 'info' | 'attention' }> = {
  identical_to_installed: { ko: '설치된 카탈로그와 동일', en: 'Identical to Installed', tone: 'verified' },
  not_in_installed_release: { ko: '설치된 릴리스에 없는 신규 브리프', en: 'Not in Installed Release', tone: 'info' },
  newer_than_installed: { ko: '설치된 버전보다 최신 리비전', en: 'Newer than Installed', tone: 'attention' },
  older_than_installed: { ko: '설치된 버전보다 이전 리비전', en: 'Older than Installed', tone: 'attention' },
}

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'

function briefEnvelope(c: EnrichedCandidate) {
  return {
    schema_version: 1,
    kind: 'public_problem_brief',
    id: c.id,
    domain: c.domain,
    status: c.status,
    title: c.title,
    question: c.question,
    summary: c.summary,
    known_gap: c.known_gap,
    validation: c.validation,
    resource_estimate: c.resource_estimate,
    uncertainty: c.uncertainty,
    source_title: c.source_title,
    source_url: c.source_url,
    source_id: c.source_id,
    source_date: c.source_date,
    source_status: c.source_status,
    data_url: c.data_url,
    additional_data_urls: c.additional_data_urls,
    score: c.score,
    score_label: c.score_label,
    criteria: c.criteria,
    revision: c.revision,
    sha256: c.sha256,
    catalogued_on: c.catalogued_on,
  }
}

function ValidationReport({ result, lang }: { result: ImportedPublicBriefResult; lang: Lang }) {
  const { lab } = useLab()
  const relInfo = RELATION_LABEL[result.relation] ?? { ko: result.relation, en: result.relation, tone: 'info' as const }
  const brief = result.brief
  const sourceUrl = safeHttpsUrl(brief.source_url)
  const dataUrl = safeHttpsUrl(brief.data_url)
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-intent-verified-fg" />
          <span>{t(lang, '데이터 전용 브리프 검증 결과', 'Data-Only Brief Validation Report')}</span>
          <Badge tone={relInfo.tone}>{relInfo[lang]}</Badge>
        </span>
      }
      subtitle={`${brief.id} · rev ${brief.revision}${
        result.installed_revision != null ? ` · ${t(lang, '설치된 리비전', 'installed rev')} ${result.installed_revision}` : ''
      }`}
    >
      <div className="space-y-5">
        {/* Isolation guarantees: each literal stays in its own element. */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-intent-verified-border bg-intent-verified-bg p-3">
          <Badge tone="verified" className="font-mono">data_only: {String(result.data_only)}</Badge>
          <Badge tone="verified" className="font-mono">permissions_granted: [{result.permissions_granted.length}]</Badge>
          <Badge tone="verified" className="font-mono">executable_content: {result.executable_content}</Badge>
          <Badge tone="info" className="max-w-full whitespace-normal! break-words">
            {t(lang, '필수 연구자 검토', 'Required review')}: {result.required_review.join(', ')}
          </Badge>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info" className="max-w-full whitespace-normal! break-words">
              {domainName(brief.domain, lang, lab?.domain_registry)}
            </Badge>
            <HashChip hash={brief.sha256} label="SHA-256" />
            <span className="ods-mono-data text-fg-muted">catalogued: {brief.catalogued_on}</span>
          </div>

          <div>
            {/* Untrusted portal text is rendered as escaped React text only. */}
            <h3 className="break-words ods-title-md text-fg-primary">{brief.title}</h3>
            <Surface layer={2} className="mt-1.5 p-3">
              <p className="break-words ods-body-sm text-fg-primary">{brief.question}</p>
            </Surface>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <h4 className={SECTION_LABEL}>{t(lang, '요약', 'Summary')}</h4>
              <p className="mt-0.5 break-words ods-body-sm text-fg-secondary">{brief.summary}</p>
            </div>
            <div>
              <h4 className={SECTION_LABEL}>{t(lang, '알려진 연구 공백', 'Known Gap')}</h4>
              <p className="mt-0.5 break-words ods-body-sm text-fg-secondary">{brief.known_gap}</p>
            </div>
          </div>

          <Surface layer={2} padded>
            <FeasibilityChart criteria={brief.criteria} score={brief.score} lang={lang} />
          </Surface>

          <div className="flex flex-wrap items-center gap-3 ods-body-sm">
            {sourceUrl ? (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 items-center gap-1 break-words text-accent hover:underline"
              >
                <span>{brief.source_title}</span>
                <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <span className="break-words text-fg-secondary">{brief.source_title}</span>
            )}
            {dataUrl && (
              <a
                href={dataUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 ods-mono-data text-fg-secondary hover:underline"
              >
                <span>{t(lang, '데이터 출처', 'Data URL')}</span>
                <ExternalLink aria-hidden="true" className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </Panel>
  )
}

export function DiscoveryImportTab({ sampleCandidate }: { sampleCandidate?: EnrichedCandidate | null }) {
  const { lang, notify } = useLab()
  const [rawJson, setRawJson] = useState('')
  const [validating, setValidating] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [result, setResult] = useState<ImportedPublicBriefResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // Validation request sequence: any edit invalidates an in-flight validation of the old JSON.
  const validationSeqRef = useRef(0)

  const resetReport = () => {
    validationSeqRef.current += 1
    setErr(null)
    setResult(null)
    setValidating(false)
  }

  /** Every content change clears the report so it can never describe edited JSON. */
  const updateJson = (next: string) => {
    setRawJson(next)
    resetReport()
  }

  const handleLoadSample = () => {
    if (!sampleCandidate) return
    updateJson(JSON.stringify(briefEnvelope(sampleCandidate), null, 2))
  }

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      updateJson(await file.text())
    } catch {
      setErr(t(lang, '선택한 JSON 파일을 읽을 수 없습니다.', 'Could not read selected JSON file.'))
    }
  }

  const handleValidate = async (e: FormEvent) => {
    e.preventDefault()
    resetReport()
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
    const seq = validationSeqRef.current
    setValidating(true)
    try {
      const report = await importPublicBrief(parsed as Record<string, unknown>)
      if (seq !== validationSeqRef.current) return
      setResult(report)
      notify(
        'success',
        t(lang, '공개 브리프 검증 완료 (데이터 전용, 권한 부여 없음).', 'Public brief validated (data-only, zero permissions granted).'),
      )
    } catch (error: any) {
      if (seq !== validationSeqRef.current) return
      setErr(error?.message ?? t(lang, '공개 브리프 검증에 실패했습니다.', 'Public brief validation failed.'))
    } finally {
      if (seq === validationSeqRef.current) setValidating(false)
    }
  }

  return (
    <div className="space-y-5">
      <Panel
        title={
          <span className="flex items-center gap-2">
            <FileJson aria-hidden="true" className="h-4 w-4 shrink-0 text-intent-verified-fg" />
            <span className="break-words">
              {t(lang, '공개 문제 브리프 검증 · 가져오기 (Portal P1)', 'Validate & Import Public Problem Brief (Portal P1)')}
            </span>
          </span>
        }
        subtitle={t(
          lang,
          '외부 커뮤니티 포털에서 받은 schema_version: 1 공개 문제 브리프 JSON을 데이터 전용으로 검증합니다. 어떤 코드도 실행되거나 권한이 확장되지 않습니다.',
          'Validates an untrusted schema_version: 1 public problem brief JSON as pure data. Nothing is executed, persisted, or granted additional permissions.',
        )}
        action={
          sampleCandidate ? (
            <Button size="sm" variant="secondary" onClick={handleLoadSample}>
              {t(lang, '현재 카탈로그 샘플 불러오기', 'Load Installed Sample Brief')}
            </Button>
          ) : undefined
        }
      >
        <form onSubmit={handleValidate} className="space-y-4">
          {err && <AlertBanner tone="danger">{err}</AlertBanner>}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <Button size="sm" variant="outline" leftIcon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
              {t(lang, '.json 파일 불러오기', 'Upload .json File')}
            </Button>
          </div>

          <FormField
            label={t(lang, '공개 문제 브리프 JSON (schema_version: 1)', 'Public Problem Brief JSON (schema_version: 1)')}
            hint={t(
              lang,
              '마크업·스크립트·로컬 경로·SHA-256 불일치·허용 범위 외 분야는 서버에서 거부됩니다.',
              'Markup, scripts, local paths, SHA-256 mismatches and out-of-scope domains are rejected by the server.',
            )}
          >
            <TextArea
              id="import-brief-json"
              mono
              rows={10}
              required
              value={rawJson}
              onChange={(e) => updateJson(e.target.value)}
              placeholder='{"schema_version": 1, "kind": "public_problem_brief", ...}'
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              loading={validating}
              disabled={!rawJson.trim()}
              leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
            >
              {t(lang, '데이터 전용 검증 실행', 'Validate Brief (Data-Only)')}
            </Button>
          </div>
        </form>
      </Panel>

      {result && <ValidationReport result={result} lang={lang} />}
    </div>
  )
}
