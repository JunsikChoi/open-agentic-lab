import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Compass,
  Cpu,
  Database,
  FolderKanban,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, roleName, stageName, STAGES_LABEL, statusName, t } from '../i18n'
import { CoverageBars } from '../components/Charts'
import { CreateProjectModal } from '../components/CreateProjectModal'
import { Badge, EmptyState, Panel, statusTone } from '../components/ui'

const STAGES = Object.keys(STAGES_LABEL)

export function WorkspacePage() {
  const { lang, workspace, loading, error, refreshAll } = useLab()
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(false)

  if (loading && !workspace) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
        </div>
      </div>
    )
  }

  if (error || !workspace) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-5 w-5 text-rose-500" />}
        title={t(lang, '로컬 연구소 API에 연결할 수 없습니다', 'Cannot reach local lab API')}
        description={error ?? t(lang, '로컬 서버 상태를 확인한 뒤 다시 시도하세요.', 'Check the local server and try again.')}
      />
    )
  }

  const { projects, inputs, runs, counts } = workspace
  const stageCounts = STAGES.reduce<Record<string, number>>((acc, s) => {
    acc[s] = projects.filter((p) => p.stage === s).length
    return acc
  }, {})

  // Build prioritized attention queue
  const attentionItems: {
    priority: number
    badge: string
    tone: 'attention' | 'danger' | 'info'
    title: string
    subtitle: string
    to: string
  }[] = []

  for (const p of projects) {
    if (p.status === 'review_pending') {
      attentionItems.push({
        priority: 0,
        badge: STAGES_LABEL[p.stage]?.gate ?? p.stage,
        tone: 'attention',
        title: p.title,
        subtitle: `${stageName(p.stage, lang)} · ${actionName(p.next_action, lang)}`,
        to: `/projects/${p.id}`,
      })
    } else if (p.status !== 'paused' && p.status !== 'rejected') {
      attentionItems.push({
        priority: 2,
        badge: stageName(p.stage, lang),
        tone: 'info',
        title: p.title,
        subtitle: actionName(p.next_action, lang),
        to: `/projects/${p.id}`,
      })
    }
  }
  for (const item of inputs) {
    if (item.next_action === 'check_input') {
      attentionItems.push({
        priority: 0,
        badge: t(lang, '원본 점검', 'Checksum'),
        tone: 'danger',
        title: item.title[lang],
        subtitle: actionName(item.next_action, lang),
        to: '/inputs',
      })
    } else if (item.next_action === 'review_candidate') {
      attentionItems.push({
        priority: 1,
        badge: t(lang, '준비 완료', 'Prepared'),
        tone: 'info',
        title: item.title[lang],
        subtitle: actionName(item.next_action, lang),
        to: `/discover?candidate=${encodeURIComponent(item.candidate_id)}`,
      })
    }
  }
  attentionItems.sort((a, b) => a.priority - b.priority)

  const kpis = [
    {
      label: t(lang, '등록된 프로젝트', 'Research Studies'),
      value: counts.projects,
      sub: t(lang, '전체 연구 포트폴리오', 'Active local registry'),
      to: '/projects',
      icon: FolderKanban,
      accent: 'text-blue-600 dark:text-blue-400',
    },
    {
      label: t(lang, '승인 대기 게이트', 'Awaiting Review'),
      value: counts.awaiting_review,
      sub: t(lang, '인간 결정 필요 (G1–G7)', 'Human gates pending'),
      to: '/reviews',
      icon: ShieldAlert,
      accent: counts.awaiting_review > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500',
    },
    {
      label: t(lang, '검증된 로컬 자료', 'Prepared Inputs'),
      value: counts.prepared_inputs,
      sub:
        counts.unlinked_prepared_inputs > 0
          ? t(lang, `미연결 자료 ${counts.unlinked_prepared_inputs}건`, `${counts.unlinked_prepared_inputs} unlinked`)
          : t(lang, 'SHA-256 검증 원본', 'SHA-256 verified files'),
      to: '/inputs',
      icon: Database,
      accent: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: t(lang, '기록된 실행 · 호출', 'Recorded Runs'),
      value: counts.runs,
      sub: t(lang, '격리 분석 및 보조 역할', 'Analysis & role logs'),
      to: '/runs',
      icon: Cpu,
      accent: 'text-violet-600 dark:text-violet-400',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            {t(lang, '로컬 연구 제어실', 'Local Research Control Room')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t(lang, '연구 작업공간', 'Research Workspace')}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '후보 선별부터 가설 동결, 격리 분석, 독립 검증과 로컬 번들 내보내기까지 모든 근거와 결정을 추적합니다.',
              'Track every study from candidate triage through frozen protocols, isolated analyses, validation and local release.',
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/discover"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>{t(lang, '후보 질문 탐색', 'Explore Candidates')}</span>
          </Link>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, '새 프로젝트', 'New Study')}</span>
          </button>
        </div>
      </div>

      {/* KPI State Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <Link
              key={kpi.label}
              to={kpi.to}
              className="group rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs transition hover:border-blue-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-blue-700"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</span>
                <Icon className={`h-4 w-4 ${kpi.accent}`} />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
                {kpi.value}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{kpi.sub}</span>
                <ArrowRight className="h-3 w-3 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
            </Link>
          )
        })}
      </div>

      {/* Two-Column Operational Split */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Attention Queue & Recent Activity */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <Panel
            title={t(lang, '다음 결정 및 주의 대기열', 'Next Actions & Attention Queue')}
            subtitle={t(lang, '현재 연구자의 판단이나 실행이 필요한 항목', 'Items currently awaiting operator action or gate review')}
            action={
              <Link to="/reviews" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                {t(lang, '승인 대기열 →', 'Review queue →')}
              </Link>
            }
          >
            {attentionItems.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title={t(lang, '현재 대기 중인 작업이 없습니다', 'All clear — no pending decisions')}
                description={t(
                  lang,
                  '카탈로그에서 검증 가능한 후보 질문을 살펴보거나 직접 새 연구 프로젝트를 개설하세요.',
                  'Browse source-backed candidate questions or register a custom research study.',
                )}
                action={
                  <>
                    <Link
                      to="/discover"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {t(lang, '5개 후보 질문 보기', 'Browse 5 Candidates')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => setCreateOpen(true)}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      {t(lang, '직접 질문으로 시작', 'Start Custom Study')}
                    </button>
                  </>
                }
              />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {attentionItems.slice(0, 6).map((item, idx) => (
                  <li key={`${item.to}-${idx}`} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge tone={item.tone}>{item.badge}</Badge>
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{item.subtitle}</p>
                    </div>
                    <Link
                      to={item.to}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500"
                    >
                      <span>{t(lang, '열기', 'Open')}</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title={t(lang, '최근 분석 및 에이전트 실행', 'Recent Analysis & Agent Runs')}
            action={
              <Link to="/runs" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                {t(lang, `전체 보기 (${runs.length}) →`, `View all (${runs.length}) →`)}
              </Link>
            }
          >
            {runs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  lang,
                  '아직 기록된 분석 실행이나 보조 역할 호출이 없습니다. 프로젝트 워크벤치에서 명시적으로 실행할 수 있습니다.',
                  'No isolated analyses or role invocations recorded yet. Initiate them explicitly inside a project workbench.',
                )}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {runs.slice(0, 5).map((run) => (
                  <li key={run.record_id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={run.kind === 'agent' ? 'agent' : 'info'}>
                          {run.kind === 'agent' ? roleName(run.role, lang) : t(lang, '격리 분석', 'Analysis')}
                        </Badge>
                        <Link
                          to={`/projects/${run.project_id}`}
                          className="truncate text-xs font-semibold text-slate-800 hover:text-blue-600 dark:text-slate-200 dark:hover:text-blue-400"
                        >
                          {run.project_title}
                        </Link>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {[run.provider, run.model].filter(Boolean).join(' · ') || t(lang, '결정론적 격리 워커', 'Isolated worker')}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Badge tone={statusTone(run.status)}>{statusName(run.status, lang)}</Badge>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {formatDateTime(run.created_at, lang)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        {/* Prepared Input Readiness */}
        <div className="min-w-0 lg:col-span-5">
          <Panel
            title={t(lang, '관측 자료 준비 현황', 'Observational Input Readiness')}
            subtitle={t(lang, '고정된 SHA-256 원본 검증 및 관측 커버리지', 'Pinned SHA-256 source checks and observation coverage')}
            action={
              <Link to="/inputs" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                {t(lang, '상세 보기 →', 'Inspect →')}
              </Link>
            }
          >
            <div className="space-y-4">
              {inputs.map((item) => (
                <div key={item.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title[lang]}
                      </div>
                      <div className="text-xs text-slate-500">
                        {domainName(item.domain, lang)} · {item.source_title}
                      </div>
                    </div>
                    <Badge tone={statusTone(item.state)}>{statusName(item.state, lang)}</Badge>
                  </div>

                  {item.state === 'prepared' ? (
                    <CoverageBars periods={item.periods} lang={lang} />
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/50">
                      {t(
                        lang,
                        '로컬 연구소 디렉토리에 아직 원본 CSV가 준비되지 않았습니다. CLI의 camels-prepare 명령으로 원본을 검증·저장할 수 있습니다.',
                        'Source file not yet prepared in this private lab. Use `oal camels-prepare` to verify and store the pinned CSV.',
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800">
                    <span>
                      {t(lang, '연결된 연구', 'Linked studies')}:{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">{item.projects.length}</strong>
                      {' · '}
                      {t(lang, '분석 실행', 'Runs')}:{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        {item.analysis_run_count ?? t(lang, '미확인', 'Unknown')}
                      </strong>
                    </span>
                    <Link
                      to={`/discover?candidate=${encodeURIComponent(item.candidate_id)}`}
                      className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      {t(lang, '후보 브리프 →', 'Candidate brief →')}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      {/* Pipeline Overview + Research Portfolio */}
      <Panel
        title={t(lang, '단계별 연구 포트폴리오 (G1–G7)', 'Research Portfolio by Stage (G1–G7)')}
        subtitle={t(
          lang,
          '단계는 다음 수행 활동을 뜻하며, 과학적 검증 완료를 의미하지 않습니다.',
          'Stage denotes the next active step, not scientific confirmation.',
        )}
        noPad
      >
        {/* Stage Filter Strip */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-5 py-3 dark:border-slate-800/80">
          {STAGES.map((stage) => (
            <Link
              key={stage}
              to={`/projects?stage=${stage}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-600"
            >
              <span className="font-mono text-[10px] font-bold text-slate-400">{STAGES_LABEL[stage].gate}</span>
              <span>{stageName(stage, lang)}</span>
              <span className="rounded bg-white px-1.5 font-mono text-[11px] font-semibold tabular-nums text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                {stageCounts[stage] ?? 0}
              </span>
            </Link>
          ))}
        </div>

        {/* Portfolio Table */}
        {projects.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<FolderKanban className="h-5 w-5" />}
              title={t(lang, '등록된 연구 프로젝트가 없습니다', 'No research projects registered yet')}
              description={t(
                lang,
                '새 연구를 시작하면 각 단계의 가설, 데이터 명세, 분석 결과 및 인간 승인 이력이 이곳에 체계적으로 기록됩니다.',
                'Open a study from a reviewed candidate or custom question to track its versioned protocol, data, analyses and human gates.',
              )}
              action={
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  {t(lang, '첫 번째 프로젝트 개설', 'Create First Study')}
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '연구 제목 · 질문', 'Study & Question')}</th>
                  <th className="px-4 py-2.5">{t(lang, '분야', 'Domain')}</th>
                  <th className="px-4 py-2.5">{t(lang, '현재 단계', 'Active Stage')}</th>
                  <th className="px-4 py-2.5">{t(lang, '결정 상태', 'Status')}</th>
                  <th className="px-4 py-2.5">{t(lang, '리비전', 'Rev')}</th>
                  <th className="px-5 py-2.5 text-right">{t(lang, '다음 행동', 'Next Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {projects.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => navigate(`/projects/${p.id}`)}
                    className="cursor-pointer transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                  >
                    <td className="max-w-md px-5 py-3.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{p.title}</div>
                      <div className="mt-0.5 line-clamp-1 text-slate-500 dark:text-slate-400">{p.question}</div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {domainName(p.domain, lang)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <Badge tone="info">
                        {STAGES_LABEL[p.stage]?.gate} · {stageName(p.stage, lang)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <Badge tone={statusTone(p.status)}>{statusName(p.status, lang)}</Badge>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-slate-500">r{p.revision}</td>
                    <td className="px-5 py-3.5 text-right text-slate-600 dark:text-slate-300">
                      {actionName(p.next_action, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={async (id) => {
          setCreateOpen(false)
          await refreshAll()
          navigate(`/projects/${id}`)
        }}
      />
    </div>
  )
}
