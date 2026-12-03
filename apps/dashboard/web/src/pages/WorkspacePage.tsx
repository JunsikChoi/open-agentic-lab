import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Compass, Cpu, Database, FolderKanban, Plus, ShieldAlert, Sparkles } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, roleName, stageName, STAGES_LABEL, statusName, t } from '../i18n'
import { CoverageBars } from '../components/Charts'
import { CreateProjectModal } from '../components/CreateProjectModal'
import { ActionHero, buildAttentionItems, OnboardingStrip, StagePipeline } from '../components/WorkspaceHero'
import { Badge, Button, EmptyState, FOCUS_RING, LinkButton, Panel, Skeleton, StatusDot, statusTone } from '../design-system'

const STAGES = Object.keys(STAGES_LABEL)
const TEXT_LINK = `inline-flex min-h-[var(--touch-desktop-min)] items-center rounded-md px-1 ods-label-md text-accent hover:underline pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`

export function WorkspacePage() {
  const { lang, workspace, loading, error, refreshAll } = useLab()
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(false)

  if (loading && !workspace) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton variant="card" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton variant="card" className="[&>div]:h-64" />
          <Skeleton variant="card" className="[&>div]:h-64" />
        </div>
      </div>
    )
  }

  if (error || !workspace) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-5 w-5 text-intent-danger-fg" />}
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
  const attentionItems = buildAttentionItems(workspace, lang)
  const nextSteps = attentionItems.filter((item) => item.kind === 'next')
  const openCreate = () => setCreateOpen(true)

  const kpis = [
    { label: t(lang, '등록된 프로젝트', 'Research Studies'), value: counts.projects, sub: t(lang, '전체 연구 포트폴리오', 'Active local registry'), to: '/projects', icon: FolderKanban, tone: 'text-accent' },
    { label: t(lang, '승인 대기 게이트', 'Awaiting Review'), value: counts.awaiting_review, sub: t(lang, '인간 결정 필요 (G1–G7)', 'Human gates pending'), to: '/reviews', icon: ShieldAlert, tone: counts.awaiting_review > 0 ? 'text-intent-attention-fg' : 'text-fg-muted' },
    {
      label: t(lang, '검증된 로컬 자료', 'Prepared Inputs'),
      value: counts.prepared_inputs,
      sub:
        counts.unlinked_prepared_inputs > 0
          ? t(lang, `미연결 자료 ${counts.unlinked_prepared_inputs}건`, `${counts.unlinked_prepared_inputs} unlinked`)
          : t(lang, 'SHA-256 검증 원본', 'SHA-256 verified files'),
      to: '/inputs',
      icon: Database,
      tone: 'text-fg-muted',
    },
    { label: t(lang, '기록된 실행 · 호출', 'Recorded Runs'), value: counts.runs, sub: t(lang, '격리 분석 및 보조 역할', 'Analysis & role logs'), to: '/runs', icon: Cpu, tone: 'text-fg-muted' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="ods-caption font-semibold tracking-wider text-accent uppercase">
            {t(lang, '로컬 연구 제어실', 'Local Research Control Room')}
          </p>
          <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '연구 작업공간', 'Research Workspace')}</h1>
          <p className="mt-1 max-w-3xl ods-body-md text-fg-secondary">
            {t(
              lang,
              '후보 선별부터 가설 동결, 격리 분석, 독립 검증과 로컬 번들 내보내기까지 모든 근거와 결정을 추적합니다.',
              'Track every study from candidate triage through frozen protocols, isolated analyses, validation and local release.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LinkButton to="/discover" variant="secondary" leftIcon={<Compass className="h-4 w-4" />}>
            {t(lang, '후보 질문 탐색', 'Explore Candidates')}
          </LinkButton>
          <Button variant="primary" onClick={openCreate} leftIcon={<Plus className="h-4 w-4" />}>
            {t(lang, '새 연구', 'New Study')}
          </Button>
        </div>
      </div>

      <ActionHero items={attentionItems} lang={lang} />

      {projects.length <= 1 && <OnboardingStrip lang={lang} onCreate={openCreate} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <Link
              key={kpi.to}
              to={kpi.to}
              className={`group min-w-0 rounded-xl border border-border-default bg-surface-1 p-4 shadow-[var(--shadow-card)] transition hover:border-border-strong ${FOCUS_RING}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate ods-label-md text-fg-secondary">{kpi.label}</span>
                <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${kpi.tone}`} />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tracking-tight text-fg-primary tabular-nums">{kpi.value}</div>
              <div className="mt-1 flex items-center justify-between gap-2 ods-caption text-fg-muted">
                <span className="min-w-0 truncate">{kpi.sub}</span>
                <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0 opacity-0 transition group-hover:opacity-100" />
              </div>
            </Link>
          )
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <Panel
            title={t(lang, '다음 수행 단계', 'Next Steps')}
            subtitle={t(lang, '진행 중인 연구의 다음 활동 (검증 완료 아님)', 'Next activity for active studies (not a verification claim)')}
            action={<Link to="/projects" className={TEXT_LINK}>{t(lang, '전체 프로젝트 →', 'All projects →')}</Link>}
          >
            {nextSteps.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title={t(lang, '진행 중인 연구 단계가 없습니다', 'No active study steps')}
                description={t(
                  lang,
                  '카탈로그에서 검증 가능한 후보 질문을 살펴보거나 직접 새 연구 프로젝트를 개설하세요.',
                  'Browse source-backed candidate questions or register a custom research study.',
                )}
                action={
                  <>
                    <LinkButton to="/discover" variant="secondary">{t(lang, '후보 질문 보기', 'Browse Candidates')}</LinkButton>
                    <Button variant="primary" onClick={openCreate}>{t(lang, '직접 질문으로 시작', 'Start Custom Study')}</Button>
                  </>
                }
              />
            ) : (
              <ul className="divide-y divide-border-subtle">
                {nextSteps.slice(0, 6).map((item, idx) => (
                  <li key={`${item.to}-${idx}`} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge tone={item.tone}>{item.badge}</Badge>
                        <span className="truncate ods-heading-sm text-fg-primary">{item.title}</span>
                      </div>
                      <p className="mt-0.5 ods-caption text-fg-muted">{item.subtitle}</p>
                    </div>
                    <LinkButton to={item.to} variant="secondary" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                      {t(lang, '열기', 'Open')}
                    </LinkButton>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title={t(lang, '최근 분석 및 에이전트 실행', 'Recent Analysis & Agent Runs')}
            action={<Link to="/runs" className={TEXT_LINK}>{t(lang, `전체 보기 (${runs.length}) →`, `View all (${runs.length}) →`)}</Link>}
          >
            {runs.length === 0 ? (
              <p className="ods-body-sm text-fg-muted">
                {t(
                  lang,
                  '아직 기록된 분석 실행이나 보조 역할 호출이 없습니다. 프로젝트 워크벤치에서 명시적으로 실행할 수 있습니다.',
                  'No isolated analyses or role invocations recorded yet. Initiate them explicitly inside a project workbench.',
                )}
              </p>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {runs.slice(0, 5).map((run) => (
                  <li key={run.record_id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Badge tone={run.kind === 'agent' ? 'agent' : 'info'}>
                          {run.kind === 'agent' ? roleName(run.role, lang) : t(lang, '격리 분석', 'Analysis')}
                        </Badge>
                        <Link to={`/projects/${run.project_id}`} className={`inline-flex min-h-[var(--touch-desktop-min)] min-w-0 items-center truncate rounded ods-label-md text-fg-primary hover:text-accent pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}>
                          {run.project_title}
                        </Link>
                      </div>
                      <div className="mt-0.5 ods-caption text-fg-muted">
                        {[run.provider, run.model].filter(Boolean).join(' · ') || t(lang, '결정론적 격리 워커', 'Isolated worker')}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Badge tone={statusTone(run.status)}>{statusName(run.status, lang)}</Badge>
                      <div className="mt-0.5 ods-mono-data text-fg-muted">{formatDateTime(run.created_at, lang)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <Panel
            title={t(lang, '관측 자료 준비 현황', 'Observational Input Readiness')}
            subtitle={t(lang, '고정된 SHA-256 원본 검증 및 관측 커버리지', 'Pinned SHA-256 source checks and observation coverage')}
            action={<Link to="/inputs" className={TEXT_LINK}>{t(lang, '상세 보기 →', 'Inspect →')}</Link>}
          >
            <div className="space-y-5">
              {inputs.length === 0 && (
                <p className="ods-body-sm text-fg-muted">{t(lang, '등록된 입력 자료가 없습니다.', 'No inputs registered.')}</p>
              )}
              {inputs.map((item) => (
                <div key={item.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="ods-heading-sm text-fg-primary">{item.title[lang]}</div>
                      <div className="ods-caption text-fg-muted">
                        {domainName(item.domain, lang)} · {item.source_title}
                      </div>
                    </div>
                    <Badge tone={statusTone(item.state)}>{statusName(item.state, lang)}</Badge>
                  </div>
                  {item.state === 'prepared' ? (
                    <CoverageBars periods={item.periods} lang={lang} />
                  ) : (
                    <div className="rounded-lg border border-dashed border-border-strong bg-surface-2 p-3 ods-body-sm text-fg-secondary">
                      {t(
                        lang,
                        '로컬 연구소 디렉토리에 아직 원본 CSV가 준비되지 않았습니다. CLI의 camels-prepare 명령으로 원본을 검증·저장할 수 있습니다.',
                        'Source file not yet prepared in this private lab. Use `oal camels-prepare` to verify and store the pinned CSV.',
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 ods-caption text-fg-muted">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <StatusDot tone={item.projects.length > 0 ? 'info' : 'neutral'} />
                      {t(lang, '연결된 연구', 'Linked studies')}:{' '}
                      <strong className="font-mono text-fg-primary tabular-nums">{item.projects.length}</strong>
                      {' · '}
                      {t(lang, '분석 실행', 'Runs')}:{' '}
                      <strong className="font-mono text-fg-primary tabular-nums">
                        {item.analysis_run_count ?? t(lang, '미확인', 'Unknown')}
                      </strong>
                    </span>
                    <Link to={`/discover?candidate=${encodeURIComponent(item.candidate_id)}`} className={TEXT_LINK}>
                      {t(lang, '후보 브리프 →', 'Candidate brief →')}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      <Panel
        title={t(lang, '단계별 연구 포트폴리오 (G1–G7)', 'Research Portfolio by Stage (G1–G7)')}
        subtitle={t(lang, '단계는 다음 수행 활동을 뜻하며, 과학적 검증 완료를 의미하지 않습니다.', 'Stage denotes the next active step, not scientific confirmation.')}
        noPad
      >
        <div className="border-b border-border-subtle px-5 py-3">
          <StagePipeline lang={lang} counts={stageCounts} />
        </div>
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
              action={<Button variant="primary" onClick={openCreate}>{t(lang, '첫 번째 프로젝트 개설', 'Create First Study')}</Button>}
            />
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-left ods-body-sm">
              <thead className="bg-surface-subtle ods-caption font-semibold tracking-wider text-fg-muted uppercase">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '연구 제목 · 질문', 'Study & Question')}</th>
                  <th className="px-4 py-2.5">{t(lang, '분야', 'Domain')}</th>
                  <th className="px-4 py-2.5">{t(lang, '현재 단계', 'Active Stage')}</th>
                  <th className="px-4 py-2.5">{t(lang, '결정 상태', 'Status')}</th>
                  <th className="px-4 py-2.5">{t(lang, '리비전', 'Rev')}</th>
                  <th className="px-5 py-2.5 text-right">{t(lang, '다음 행동', 'Next Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {projects.slice(0, 8).map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/projects/${p.id}`)} className="cursor-pointer transition hover:bg-surface-subtle">
                    <td className="max-w-md px-5 py-3">
                      <Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()} className={`inline-flex min-h-[var(--touch-desktop-min)] items-center rounded ods-heading-sm text-fg-primary hover:text-accent pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}>
                        {p.title}
                      </Link>
                      <div className="mt-0.5 line-clamp-1 text-fg-muted">{p.question}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-fg-secondary">{domainName(p.domain, lang)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone="neutral">{STAGES_LABEL[p.stage]?.gate} · {stageName(p.stage, lang)}</Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={statusTone(p.status)}>{statusName(p.status, lang)}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-fg-muted tabular-nums">r{p.revision}</td>
                    <td className="px-5 py-3 text-right text-fg-secondary">{actionName(p.next_action, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {projects.length > 8 && (
              <div className="border-t border-border-subtle px-5 py-2 text-right">
                <Link to="/projects" className={TEXT_LINK}>{t(lang, `전체 ${projects.length}개 보기 →`, `View all ${projects.length} →`)}</Link>
              </div>
            )}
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
