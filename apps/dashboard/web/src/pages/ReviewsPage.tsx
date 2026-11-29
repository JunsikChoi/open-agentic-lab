import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Database, FileCheck, ShieldCheck } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, stageName, t } from '../i18n'
import { Badge, EmptyState, Panel, statusTone } from '../components/ui'

export function ReviewsPage() {
  const { lang, reviews } = useLab()

  const gateReviews = reviews?.gate_reviews ?? []
  const exportReviews = reviews?.export_reviews ?? []
  const candidateReviews = reviews?.candidate_reviews ?? []

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
          {t(lang, '인간 승인 게이트', 'Human Oversight Queue')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '승인 및 검토 대기열', 'Reviews & Approval Queue')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '모든 결정은 특정 리비전과 산출물 SHA-256에 묶이며, 일괄 자동 승인은 허용되지 않습니다.',
            'Every decision binds to a specific revision and artifact SHA-256. Blanket auto-approval is never permitted.',
          )}
        </p>
      </div>

      {(!reviews || reviews.total === 0) ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-500" />}
          title={t(lang, '현재 승인을 기다리는 항목이 없습니다', 'No pending human reviews')}
          description={t(
            lang,
            '프로젝트 단계에서 산출물을 제출하거나 격리 분석을 실행하면 이곳의 검토 대기열에 표시됩니다.',
            'Submitted stage artifacts, completed analyses and export-ready drafts will appear here for scoped human review.',
          )}
          action={
            <Link
              to="/projects"
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              {t(lang, '프로젝트 보기', 'View Projects')}
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {gateReviews.length > 0 && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-amber-500" />
                  <span>{t(lang, `게이트 결정 대기 (${gateReviews.length})`, `Pending Gate Decisions (${gateReviews.length})`)}</span>
                </span>
              }
              noPad
            >
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {gateReviews.map((item) => (
                  <li key={item.project_id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="attention">{item.gate}</Badge>
                        <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                        <span className="font-mono text-[11px] text-slate-400">rev {item.revision}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.project_title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {stageName(item.stage, lang)} · {formatDateTime(item.updated_at, lang)}
                      </p>
                    </div>
                    <Link
                      to={`/projects/${item.project_id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
                    >
                      <span>{t(lang, '검토 및 결정', 'Inspect & Decide')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {exportReviews.length > 0 && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <FileCheck className="h-4 w-4 text-emerald-500" />
                  <span>{t(lang, `로컬 내보내기 승인 대기 (${exportReviews.length})`, `Local Export Review (${exportReviews.length})`)}</span>
                </span>
              }
              noPad
            >
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {exportReviews.map((item) => (
                  <li key={item.project_id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="verified">READY</Badge>
                        <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                        <span className="font-mono text-[11px] text-slate-400">rev {item.revision}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.project_title}
                      </h3>
                    </div>
                    <Link
                      to={`/projects/${item.project_id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <span>{t(lang, '내보내기 검토', 'Review Local Export')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {candidateReviews.length > 0 && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-blue-500" />
                  <span>{t(lang, `준비된 입력 자료 확인 (${candidateReviews.length})`, `Prepared Inputs Awaiting Triage (${candidateReviews.length})`)}</span>
                </span>
              }
              noPad
            >
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {candidateReviews.map((item) => (
                  <li key={item.input_id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone={statusTone(item.state)}>{item.state}</Badge>
                        <Badge tone="neutral">{domainName(item.domain, lang)}</Badge>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title[lang]}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">{actionName(item.next_action, lang)}</p>
                    </div>
                    <Link
                      to={
                        item.next_action === 'check_input'
                          ? '/inputs'
                          : `/discover?candidate=${encodeURIComponent(item.candidate_id)}`
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <span>{t(lang, '검토 열기', 'Open Review')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </div>
  )
}
