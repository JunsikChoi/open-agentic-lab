import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, Cpu, FlaskConical, RefreshCw } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { formatDateTime, roleName, stageName, statusName, t } from '../i18n'
import type { Lang, WorkspaceRun } from '../types'
import { AlertBanner, Badge, Button, DataTable, EmptyState, Panel, SegmentedControl, Skeleton, Surface, statusTone } from '../design-system'
import type { DataTableColumn } from '../design-system'

type RunFilter = 'all' | 'analysis' | 'agent'

/** Honest evidence label: model suggestions and synthetic fixtures always carry their explicit markers. */
function evidenceLabel(evidenceClass: string, lang: Lang): string {
  if (evidenceClass === 'model_suggestion') return t(lang, '미검증 LLM 제안', 'UNVERIFIED LLM PROPOSAL')
  if (evidenceClass === 'demo' || evidenceClass === 'synthetic_demo') return 'SYNTHETIC DEMO'
  return evidenceClass
}

function runColumns(lang: Lang): DataTableColumn<WorkspaceRun>[] {
  return [
    {
      key: 'kind',
      header: t(lang, '유형 / 역할', 'Type / Role'),
      render: (run) => (
        <Badge tone={run.kind === 'agent' ? 'agent' : 'info'} icon={run.kind === 'agent' ? <Bot className="h-3 w-3" /> : <FlaskConical className="h-3 w-3" />}>
          {run.kind === 'agent' ? roleName(run.role, lang) : t(lang, '격리 분석', 'Analysis')}
        </Badge>
      ),
    },
    {
      key: 'project',
      header: t(lang, '프로젝트', 'Study'),
      render: (run) => (
        <Link to={`/projects/${run.project_id}`} className="ods-label-md text-accent hover:underline">
          {run.project_title}
        </Link>
      ),
    },
    {
      key: 'provider',
      header: t(lang, '제공자 · 모델', 'Provider / Model'),
      mono: true,
      render: (run) => (
        <span className="ods-mono-data text-fg-secondary">
          {[run.provider, run.model].filter(Boolean).join(' · ') || 'linux-seccomp-worker'}
        </span>
      ),
    },
    {
      key: 'evidence',
      header: t(lang, '근거 분류', 'Evidence Class'),
      render: (run) =>
        run.evidence_class ? (
          <Badge tone={statusTone(run.evidence_class)} className="font-semibold">
            {evidenceLabel(run.evidence_class, lang)}
          </Badge>
        ) : (
          <span className="text-fg-muted">—</span>
        ),
    },
    {
      key: 'cost',
      header: t(lang, '비용', 'Cost'),
      // WorkspaceRun carries no cost field: never infer USD 0, always show the honest unknown.
      render: () => (
        <Badge tone="neutral" title={t(lang, '작업공간 기록에 비용 정보가 없습니다', 'No cost recorded in the workspace snapshot')}>
          {t(lang, '미확인', 'Unknown')}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: t(lang, '상태', 'Status'),
      render: (run) => <Badge tone={statusTone(run.status)}>{statusName(run.status, lang)}</Badge>,
    },
    {
      key: 'created',
      header: t(lang, '기록 시각', 'Recorded At'),
      align: 'right',
      render: (run) => <span className="ods-mono-data text-fg-muted">{formatDateTime(run.created_at, lang)}</span>,
    },
  ]
}

/** Never show "nothing recorded" while the workspace is still loading or failed to load. */
function WorkspaceLoadState({ lang, loading, error, onRetry }: { lang: Lang; loading: boolean; error: string | null; onRetry: () => void }) {
  if (loading) return <Skeleton variant="card" lines={2} />
  return (
    <AlertBanner
      tone="danger"
      title={t(lang, '작업공간 데이터를 불러오지 못했습니다', 'Workspace data could not be loaded')}
      action={
        <Button size="sm" variant="outline" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRetry}>
          {t(lang, '다시 시도', 'Retry')}
        </Button>
      }
    >
      {error ?? t(lang, '로컬 API 응답이 없습니다.', 'The local API did not respond.')}
    </AlertBanner>
  )
}

export function RunsPage() {
  const { lang, workspace, lab, loading, error, refreshAll } = useLab()
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    try {
      await refreshAll()
    } finally {
      setRetrying(false)
    }
  }
  const [filter, setFilter] = useState<RunFilter>('all')
  const runs = workspace?.runs ?? []
  const filtered = runs.filter((r) => filter === 'all' || r.kind === filter)

  return (
    <div className="space-y-6">
      <header>
        <p className="ods-caption uppercase tracking-wider text-accent">
          {t(lang, '실행 관측성 및 예산', 'Run Telemetry & Role Budgets')}
        </p>
        <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '격리 분석 및 에이전트 실행', 'Analysis & Agent Runs')}</h1>
        <p className="mt-1 ods-body-md text-fg-secondary">
          {t(
            lang,
            '모든 결정론적 계산과 모델 보조 호출의 상태, 근거 유형, 모델 식별자 및 기록 시각을 추적합니다.',
            'Audit every isolated computation and bounded model invocation across studies with status, provider and timestamps.',
          )}
        </p>
      </header>

      {workspace && (error || retrying) && <WorkspaceLoadState lang={lang} loading={retrying} error={error} onRetry={retry} />}

      <Panel
        title={t(lang, `실행 이력 (${filtered.length})`, `Recorded Runs (${filtered.length})`)}
        subtitle={t(
          lang,
          '비용은 기록되지 않은 경우 0으로 추정하지 않고 미확인으로 표시합니다.',
          'Costs that were not recorded are shown as Unknown, never assumed to be zero.',
        )}
        action={
          <SegmentedControl<RunFilter>
            size="sm"
            aria-label={t(lang, '실행 유형 필터', 'Run type filter')}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t(lang, '전체', 'All') },
              { value: 'analysis', label: t(lang, '격리 분석', 'Analysis') },
              { value: 'agent', label: t(lang, 'AI 보조 역할', 'Agent Roles') },
            ]}
          />
        }
      >
        {!workspace ? (
          <WorkspaceLoadState lang={lang} loading={loading || retrying} error={error} onRetry={retry} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Cpu className="h-5 w-5" />}
            title={t(lang, '기록된 실행 이력이 없습니다', 'No runs recorded yet')}
            description={t(
              lang,
              '각 프로젝트 워크벤치에서 격리 분석을 실행하거나 보조 역할을 명시적으로 호출할 수 있습니다.',
              'Invoke an isolated analysis method or bounded assistant role inside any project workbench.',
            )}
          />
        ) : (
          <DataTable
            columns={runColumns(lang)}
            rows={filtered}
            rowKey={(run) => run.record_id}
            caption={t(lang, '실행 이력', 'Recorded runs')}
          />
        )}
      </Panel>

      <Panel
        title={t(lang, '제한된 보조 역할 카탈로그 및 호출 한도', 'Bounded Assistance Role Catalog & Quotas')}
        subtitle={
          lab
            ? t(
                lang,
                `프로젝트당 최대 ${lab.quotas.max_project_calls}회 · 역할당 최대 ${lab.quotas.max_role_calls}회 · 출력 최대 ${lab.quotas.max_suggestion_chars}자`,
                `Max ${lab.quotas.max_project_calls} calls/project · Max ${lab.quotas.max_role_calls} calls/role · Max ${lab.quotas.max_suggestion_chars} chars`,
              )
            : undefined
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {(lab?.roles ?? []).map((role) => (
            <Surface key={role.id} layer={2} padded>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone="agent">{roleName(role.id, lang)}</Badge>
                <span className="ods-mono-data break-all text-fg-muted">{role.mock_model}</span>
              </div>
              <div className="mt-2 ods-label-md text-fg-primary">
                {t(lang, '대상 단계', 'Stage')}: {stageName(role.stage, lang)} ← {t(lang, '승인 입력', 'Accepted Input')}:{' '}
                {stageName(role.input_stage, lang)}
              </div>
              <p className="mt-1.5 ods-body-sm text-fg-secondary">{role.instruction}</p>
            </Surface>
          ))}
        </div>
      </Panel>
    </div>
  )
}
