import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, Clock, ExternalLink, XCircle } from 'lucide-react'
import { useLab } from '../../context/LabContext'
import { domainName, formatDateTime, safeHttpsUrl, statusName, t } from '../../i18n'
import type { EnrichedCandidate } from '../../types'
import { FeasibilityChart } from '../Charts'
import { Badge, Button, HashChip, LinkButton, Panel, Surface, statusTone } from '../../design-system'
import type { TriageDecision } from './CandidateModals'

const SECTION_LABEL = 'ods-caption uppercase tracking-wider text-fg-muted'

export function CatalogueInspector({
  candidate,
  onTriage,
  onAccept,
}: {
  candidate: EnrichedCandidate
  onTriage: (decision: TriageDecision) => void
  onAccept: () => void
}) {
  const { lang, lab } = useLab()
  const copy = candidate.localized[lang]
  const sourceUrl = safeHttpsUrl(candidate.source_url)
  const dataUrl = safeHttpsUrl(candidate.data_url)

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone="info" className="max-w-full whitespace-normal! break-words">
            {domainName(candidate.domain, lang, lab?.domain_registry)}
          </Badge>
          <Badge tone={statusTone(candidate.triage_status)}>{statusName(candidate.triage_status, lang)}</Badge>
          <span className="break-all ods-mono-data text-fg-muted">
            {candidate.id} · v{candidate.revision}
          </span>
        </span>
      }
    >
      <div className="space-y-5">
        {/* Actions live in the body (not Panel.action) so they can wrap at 360px. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" leftIcon={<Clock className="h-3.5 w-3.5 text-intent-attention-fg" />} onClick={() => onTriage('deferred')}>
            {t(lang, '보류', 'Defer')}
          </Button>
          <Button size="sm" variant="outline" leftIcon={<XCircle className="h-3.5 w-3.5 text-intent-danger-fg" />} onClick={() => onTriage('declined')}>
            {t(lang, '기각', 'Decline')}
          </Button>
          <Button size="sm" variant="primary" leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={onAccept}>
            {t(lang, '검토 수락 & 연구 시작', 'Accept & Open Study')}
          </Button>
        </div>
        <div>
          <h2 className="break-words ods-title-lg text-fg-primary">{copy.title}</h2>
          <Surface layer={2} className="mt-2 p-3.5">
            <p className="ods-body-sm text-fg-primary">
              <strong className="mr-1.5 text-accent">{t(lang, '연구 질문:', 'Question:')}</strong>
              {copy.question}
            </p>
          </Surface>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <h3 className={SECTION_LABEL}>{t(lang, '과학적 배경', 'Scientific Context')}</h3>
            <p className="ods-body-sm text-fg-secondary">{copy.summary}</p>
          </div>
          <div className="space-y-1.5">
            <h3 className={SECTION_LABEL}>{t(lang, '알려진 연구 공백', 'Known Gap')}</h3>
            <p className="ods-body-sm text-fg-secondary">{copy.known_gap}</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <h3 className={SECTION_LABEL}>{t(lang, '권장 검증 계획', 'Suggested Validation Plan')}</h3>
          <p className="ods-body-sm text-fg-primary">{copy.validation}</p>
        </div>

        <div className="rounded-lg border border-intent-attention-border bg-intent-attention-bg p-3.5">
          <h3 className="ods-caption uppercase tracking-wider text-intent-attention-fg">
            {t(lang, '한계 및 불확실성 (독창성 미검증)', 'Limitations & Unverified Novelty')}
          </h3>
          <p className="mt-1 ods-body-sm text-intent-attention-fg">{copy.uncertainty}</p>
        </div>

        <Surface layer={2} padded>
          <FeasibilityChart criteria={candidate.criteria} score={candidate.score} lang={lang} />
          <p className="mt-2.5 ods-caption text-fg-muted">{copy.score_label}</p>
        </Surface>

        <div className="space-y-2 border-t border-border-subtle pt-4">
          <h3 className={SECTION_LABEL}>{t(lang, '1차 문헌 및 데이터 출처', 'Primary Reference & Data Sources')}</h3>
          <div className="flex flex-wrap items-center gap-2 ods-body-sm">
            {sourceUrl ? (
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 text-accent hover:underline">
                <BookOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{candidate.source_title}</span>
                <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1 text-fg-secondary">
                <BookOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{candidate.source_title}</span>
              </span>
            )}
            <span className="text-fg-muted">({candidate.source_date})</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dataUrl && (
              <LinkButton href={dataUrl} size="sm" variant="outline" rightIcon={<ExternalLink className="h-3 w-3" />}>
                {t(lang, '공식 데이터 저장소', 'Primary Dataset')}
              </LinkButton>
            )}
            <HashChip hash={candidate.sha256} label="BRIEF SHA-256" />
          </div>
        </div>

        {candidate.triage_history.length > 0 && (
          <div className="space-y-2 border-t border-border-subtle pt-4">
            <h3 className={SECTION_LABEL}>
              {t(lang, '로컬 트리아지 이력', 'Private Triage History')} (rev {candidate.triage_revision})
            </h3>
            <ul className="space-y-2">
              {candidate.triage_history.map((entry) => (
                <li key={entry.revision} className="rounded-lg border border-border-subtle bg-surface-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(entry.decision)}>{statusName(entry.decision, lang)}</Badge>
                      <span className="ods-mono-data text-fg-muted">
                        rev {entry.revision} · {entry.actor}
                      </span>
                    </div>
                    <span className="ods-mono-data text-fg-muted">{formatDateTime(entry.created_at, lang)}</span>
                  </div>
                  <p className="mt-1.5 break-words ods-body-sm text-fg-primary">{entry.rationale}</p>
                  {entry.project_id && (
                    <Link to={`/projects/${entry.project_id}`} className="mt-1.5 inline-block ods-label-md text-accent hover:underline">
                      {t(lang, '생성된 프로젝트 워크벤치 열기 →', 'Open created project workbench →')}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )
}
