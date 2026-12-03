import type { ReactNode } from 'react'
import { ArrowRight, CheckCircle2, Database, FileCheck, ShieldCheck } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, stageName, statusName, t } from '../i18n'
import { Badge, EmptyState, LinkButton, Panel, statusTone } from '../design-system'

function QueuePanel({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex">{icon}</span>
          <span>{title}</span>
        </span>
      }
      noPad
    >
      <ul className="divide-y divide-border-subtle">{children}</ul>
    </Panel>
  )
}

function QueueRow({ meta, title, detail, action }: { meta: ReactNode; title: string; detail?: string; action: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0 grow basis-64">
        <div className="flex flex-wrap items-center gap-2">{meta}</div>
        <h3 className="mt-1 ods-heading-sm break-words text-fg-primary">{title}</h3>
        {detail && <p className="mt-0.5 ods-caption text-fg-muted">{detail}</p>}
      </div>
      {action}
    </li>
  )
}

export function ReviewsPage() {
  const { lang, reviews } = useLab()

  const gateReviews = reviews?.gate_reviews ?? []
  const exportReviews = reviews?.export_reviews ?? []
  const candidateReviews = reviews?.candidate_reviews ?? []
  const arrow = <ArrowRight className="h-3.5 w-3.5" />

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <p className="ods-caption font-semibold tracking-wider text-intent-attention-fg uppercase">
          {t(lang, '인간 승인 게이트', 'Human Oversight Queue')}
        </p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '승인 및 검토 대기열', 'Reviews & Approval Queue')}</h1>
        <p className="mt-1 max-w-3xl ods-body-md text-fg-secondary">
          {t(
            lang,
            '모든 결정은 특정 리비전과 산출물 SHA-256에 묶이며, 일괄 자동 승인은 허용되지 않습니다.',
            'Every decision binds to a specific revision and artifact SHA-256. Blanket auto-approval is never permitted.',
          )}
        </p>
      </div>

      {!reviews || reviews.total === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5 text-fg-muted" />}
          title={t(lang, '현재 승인을 기다리는 항목이 없습니다', 'No pending human reviews')}
          description={t(
            lang,
            '프로젝트 단계에서 산출물을 제출하거나 격리 분석을 실행하면 이곳의 검토 대기열에 표시됩니다.',
            'Submitted stage artifacts, completed analyses and export-ready drafts will appear here for scoped human review.',
          )}
          action={
            <LinkButton to="/projects" variant="primary">
              {t(lang, '프로젝트 보기', 'View Projects')}
            </LinkButton>
          }
        />
      ) : (
        <div className="space-y-5">
          {gateReviews.length > 0 && (
            <QueuePanel
              icon={<ShieldCheck className="h-4 w-4 text-intent-attention-fg" />}
              title={t(lang, `게이트 결정 대기 (${gateReviews.length})`, `Pending Gate Decisions (${gateReviews.length})`)}
            >
              {gateReviews.map((item) => (
                <QueueRow
                  key={item.project_id}
                  meta={
                    <>
                      <Badge tone="attention">{item.gate}</Badge>
                      <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                      <span className="ods-mono-data text-fg-muted">rev {item.revision}</span>
                    </>
                  }
                  title={item.project_title}
                  detail={`${stageName(item.stage, lang)} · ${formatDateTime(item.updated_at, lang)}`}
                  action={
                    <LinkButton to={`/projects/${item.project_id}`} variant="primary" rightIcon={arrow}>
                      {t(lang, '검토 및 결정', 'Inspect & Decide')}
                    </LinkButton>
                  }
                />
              ))}
            </QueuePanel>
          )}

          {exportReviews.length > 0 && (
            <QueuePanel
              icon={<FileCheck className="h-4 w-4 text-intent-attention-fg" />}
              title={t(lang, `로컬 내보내기 승인 대기 (${exportReviews.length})`, `Local Export Review (${exportReviews.length})`)}
            >
              {exportReviews.map((item) => (
                <QueueRow
                  key={item.project_id}
                  meta={
                    <>
                      <Badge tone="attention">{t(lang, '검토 대기', 'Awaiting review')}</Badge>
                      <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                      <span className="ods-mono-data text-fg-muted">rev {item.revision}</span>
                    </>
                  }
                  title={item.project_title}
                  detail={t(
                    lang,
                    '로컬 내보내기는 게시가 아니며, 외부 제출에는 별도의 인간 결정이 필요합니다.',
                    'Local export is not publication; any external submission needs a separate human decision.',
                  )}
                  action={
                    <LinkButton to={`/projects/${item.project_id}`} variant="secondary" rightIcon={arrow}>
                      {t(lang, '내보내기 검토', 'Review Local Export')}
                    </LinkButton>
                  }
                />
              ))}
            </QueuePanel>
          )}

          {candidateReviews.length > 0 && (
            <QueuePanel
              icon={<Database className="h-4 w-4 text-intent-info-fg" />}
              title={t(
                lang,
                `준비된 입력 자료 확인 (${candidateReviews.length})`,
                `Prepared Inputs Awaiting Triage (${candidateReviews.length})`,
              )}
            >
              {candidateReviews.map((item) => (
                <QueueRow
                  key={item.input_id}
                  meta={
                    <>
                      <Badge tone={item.next_action === 'check_input' ? 'danger' : statusTone(item.state)}>
                        {statusName(item.state, lang)}
                      </Badge>
                      <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                    </>
                  }
                  title={item.title[lang]}
                  detail={actionName(item.next_action, lang)}
                  action={
                    <LinkButton
                      to={item.next_action === 'check_input' ? '/inputs' : `/discover?candidate=${encodeURIComponent(item.candidate_id)}`}
                      variant="secondary"
                      rightIcon={arrow}
                    >
                      {t(lang, '검토 열기', 'Open Review')}
                    </LinkButton>
                  }
                />
              ))}
            </QueuePanel>
          )}
        </div>
      )}
    </div>
  )
}
