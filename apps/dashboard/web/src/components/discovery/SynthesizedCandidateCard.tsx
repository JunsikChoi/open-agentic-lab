import { Link } from 'react-router-dom'
import { Bot, CheckCircle2, Clock, ExternalLink, XCircle } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { domainName, formatDateTime, safeHttpsUrl, statusName, t } from '../../i18n'
import type { ArxivPaper, SynthesizedCandidate } from '../../types'
import { FeasibilityChart } from '../Charts'
import { AlertBanner, Badge, Button, HashChip, Surface, statusTone } from '../../design-system'
import type { TriageDecision } from './CandidateModals'

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'
const WRAP_BADGE = 'max-w-full whitespace-normal! break-words'
const CITATION_CHIP =
  'inline-flex max-w-full items-center gap-1.5 rounded-lg border border-intent-verified-border bg-intent-verified-bg px-2.5 py-1 ods-body-sm text-intent-verified-fg'

function CitationChip({ cid, paper }: { cid: string; paper: ArxivPaper | undefined }) {
  const href = safeHttpsUrl(paper?.url ?? `https://arxiv.org/abs/${encodeURIComponent(cid)}`)
  const content = (
    <>
      <span className="shrink-0 ods-mono-data font-semibold">arXiv:{cid}</span>
      {paper?.title && <span className="truncate">{paper.title}</span>}
    </>
  )
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${CITATION_CHIP} hover:underline`}>
      {content}
      <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
    </a>
  ) : (
    <span className={CITATION_CHIP}>{content}</span>
  )
}

/** One synthesized candidate: always framed as an UNVERIFIED LLM PROPOSAL until a human accepts it. */
export function SynthesizedCandidateCard({
  cand,
  onTriage,
  onAccept,
}: {
  cand: SynthesizedCandidate
  onTriage: (decision: TriageDecision) => void
  onAccept: () => void
}) {
  const { lang, lab } = useLab()
  const paperById = new Map((cand.source_papers ?? []).map((p) => [p.arxiv_id, p]))
  const triageStatus = cand.triage_status ?? 'unreviewed'
  const triageHistory = cand.triage_history ?? []

  const details: ReadonlyArray<readonly [string, string, boolean]> = [
    [t(lang, '요약', 'Summary'), cand.summary, false],
    [t(lang, '지적된 공백', 'Known Gap'), cand.known_gap, false],
    [t(lang, '제안 검증 계획', 'Proposed Validation'), cand.validation, false],
    [t(lang, '불확실성 및 한계', 'Uncertainty & Limitations'), cand.uncertainty, true],
  ]

  return (
    <article className="space-y-4 rounded-xl border border-dashed border-intent-agent-border bg-surface-1 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="agent" icon={<Bot className="h-3 w-3" />} className={`${WRAP_BADGE} font-bold tracking-wide`}>
              {t(lang, '미검증 LLM 제안', 'UNVERIFIED LLM PROPOSAL')}
            </Badge>
            <Badge tone="neutral" className={`${WRAP_BADGE} font-mono`}>
              {cand.provider} · {cand.model}
            </Badge>
            <Badge tone="neutral" className={WRAP_BADGE}>
              {domainName(cand.domain, lang, lab?.domain_registry)}
            </Badge>
            <Badge tone={statusTone(triageStatus)}>{statusName(triageStatus, lang)}</Badge>
            <span className="ods-mono-data font-bold text-fg-secondary">{cand.score}/100</span>
          </div>
          <h3 className="break-words ods-title-md text-fg-primary">{cand.title}</h3>
          <div className="flex flex-wrap items-center gap-2 break-all ods-mono-data text-fg-muted">
            <span>{cand.id}</span>
            <span>· {cand.snapshot_id}</span>
            <span>· {formatDateTime(cand.created_at, lang)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" leftIcon={<Clock className="h-3.5 w-3.5 text-intent-attention-fg" />} onClick={() => onTriage('deferred')}>
            {t(lang, '보류', 'Defer')}
          </Button>
          <Button size="sm" variant="outline" leftIcon={<XCircle className="h-3.5 w-3.5 text-intent-danger-fg" />} onClick={() => onTriage('declined')}>
            {t(lang, '기각', 'Decline')}
          </Button>
          <Button size="sm" variant="primary" leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={onAccept}>
            {t(lang, '수락 → G1 프로젝트 개설', 'Accept → Open Project (G1)')}
          </Button>
        </div>
      </div>

      <AlertBanner tone="agent">
        {t(
          lang,
          '모델이 생성한 제안이며 측정된 관측, 인용 검증, 독립 재현 또는 전문가 검토가 아닙니다. 수락 전에 인용 원문과 4가지 항목을 직접 확인하세요.',
          'Model-generated suggestion, not a measured observation, verified citation, independent replication or expert review. Check the cited papers and all four review items yourself before accepting.',
        )}
      </AlertBanner>

      {cand.ungrounded_citations.length > 0 && (
        <AlertBanner
          tone="danger"
          title={t(
            lang,
            `미검증·환각 인용 ${cand.ungrounded_citations.length}건 자동 제거됨`,
            `${cand.ungrounded_citations.length} Ungrounded Citation(s) Stripped`,
          )}
        >
          <span className="break-all ods-mono-data">{cand.ungrounded_citations.join(', ')}</span>
        </AlertBanner>
      )}

      <Surface layer={2} className="p-3">
        <p className="break-words ods-body-sm text-fg-primary">
          <strong className="mr-1.5 text-accent">{t(lang, '제안 연구 질문:', 'Proposed Question:')}</strong>
          {cand.question}
        </p>
      </Surface>

      <div className="grid gap-3 sm:grid-cols-2">
        {details.map(([label, text, caution]) => (
          <div key={label} className="space-y-1">
            <h4 className={caution ? 'ods-caption uppercase tracking-wider text-intent-attention-fg' : SECTION_LABEL}>{label}</h4>
            <p className="break-words ods-body-sm text-fg-secondary">{text}</p>
          </div>
        ))}
      </div>

      <div className="space-y-2 border-t border-border-subtle pt-3">
        <h4 className={SECTION_LABEL}>
          {t(lang, '스냅샷 검증 인용 논문 (Verified Cited Papers)', 'Verified Snapshot Citations')} ({cand.cited_arxiv_ids.length})
        </h4>
        <div className="flex flex-wrap gap-2">
          {cand.cited_arxiv_ids.map((cid) => (
            <CitationChip key={cid} cid={cid} paper={paperById.get(cid)} />
          ))}
        </div>
      </div>

      <div className="grid gap-4 border-t border-border-subtle pt-3 lg:grid-cols-12">
        <Surface layer={2} className="p-3 lg:col-span-8">
          <FeasibilityChart criteria={cand.suggested_criteria} score={cand.score} lang={lang} />
        </Surface>
        <div className="flex min-w-0 flex-col justify-between gap-2 lg:col-span-4">
          <div className="flex flex-wrap gap-1.5 lg:flex-col lg:items-start">
            <HashChip hash={cand.sha256} label="CANDIDATE SHA" />
            <HashChip hash={cand.snapshot_sha256} label="SNAPSHOT SHA" />
          </div>
          {cand.linked_project_ids && cand.linked_project_ids.length > 0 && (
            <div className="space-y-1">
              <h4 className={SECTION_LABEL}>{t(lang, '개설된 연구', 'Linked Studies')}</h4>
              {cand.linked_project_ids.map((pid) => (
                <Link key={pid} to={`/projects/${pid}`} className="block break-all ods-mono-data font-semibold text-accent hover:underline">
                  {pid} →
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {triageHistory.length > 0 && (
        <div className="space-y-1.5 border-t border-border-subtle pt-3">
          <h4 className={SECTION_LABEL}>
            {t(lang, '트리아지 이력', 'Triage History')} (rev {cand.triage_revision ?? triageHistory.length})
          </h4>
          {triageHistory.map((entry) => (
            <div key={entry.revision} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <Badge tone={statusTone(entry.decision)}>{statusName(entry.decision, lang)}</Badge>
                <span className="ods-mono-data text-fg-muted">
                  r{entry.revision} · {entry.actor}
                </span>
                <span className="break-words ods-body-sm text-fg-primary">— {entry.rationale}</span>
              </div>
              {entry.project_id && (
                <Link to={`/projects/${entry.project_id}`} className="ods-label-md text-accent hover:underline">
                  {t(lang, '프로젝트 열기 →', 'Open study →')}
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  )
}
