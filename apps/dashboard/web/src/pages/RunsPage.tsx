import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, Cpu, FlaskConical } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { formatDateTime, roleName, stageName, statusName, t } from '../i18n'
import { Badge, EmptyState, Panel, statusTone } from '../components/ui'

export function RunsPage() {
  const { lang, workspace, lab } = useLab()
  const [filter, setFilter] = useState<'all' | 'analysis' | 'agent'>('all')
  const runs = workspace?.runs ?? []
  const filtered = runs.filter((r) => filter === 'all' || r.kind === filter)

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
          {t(lang, '실행 관측성 및 예산', 'Run Telemetry & Role Budgets')}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t(lang, '격리 분석 및 에이전트 실행', 'Analysis & Agent Runs')}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t(
            lang,
            '모든 결정론적 계산과 모델 보조 호출의 상태, 근거 유형, 모델 식별자 및 기록 시각을 추적합니다.',
            'Audit every isolated computation and bounded model invocation across studies with status, provider and timestamps.',
          )}
        </p>
      </div>

      {/* Run History Table */}
      <Panel
        title={t(lang, `실행 이력 (${filtered.length})`, `Recorded Runs (${filtered.length})`)}
        action={
          <div className="flex gap-1">
            {(
              [
                ['all', t(lang, '전체', 'All')],
                ['analysis', t(lang, '격리 분석', 'Analysis')],
                ['agent', t(lang, 'AI 보조 역할', 'Agent Roles')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  filter === k
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
        noPad
      >
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Cpu className="h-5 w-5" />}
              title={t(lang, '기록된 실행 이력이 없습니다', 'No runs recorded yet')}
              description={t(
                lang,
                '각 프로젝트 워크벤치에서 격리 분석을 실행하거나 보조 역할을 명시적으로 호출할 수 있습니다.',
                'Invoke an isolated analysis method or bounded assistant role inside any project workbench.',
              )}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-2.5">{t(lang, '유형 / 역할', 'Type / Role')}</th>
                  <th className="px-4 py-2.5">{t(lang, '프로젝트', 'Study')}</th>
                  <th className="px-4 py-2.5">{t(lang, '제공자 · 모델', 'Provider / Model')}</th>
                  <th className="px-4 py-2.5">{t(lang, '근거 분류', 'Evidence Class')}</th>
                  <th className="px-4 py-2.5">{t(lang, '상태', 'Status')}</th>
                  <th className="px-5 py-2.5 text-right">{t(lang, '기록 시각', 'Recorded At')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((run) => (
                  <tr key={run.record_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3">
                      <Badge tone={run.kind === 'agent' ? 'agent' : 'info'}>
                        {run.kind === 'agent' ? <Bot className="h-3 w-3" /> : <FlaskConical className="h-3 w-3" />}
                        <span>{run.kind === 'agent' ? roleName(run.role, lang) : t(lang, '격리 분석', 'Analysis')}</span>
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/projects/${run.project_id}`}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {run.project_title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {[run.provider, run.model].filter(Boolean).join(' · ') || 'linux-seccomp-worker'}
                    </td>
                    <td className="px-4 py-3">
                      {run.evidence_class ? (
                        <Badge tone={statusTone(run.evidence_class)}>{run.evidence_class}</Badge>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(run.status)}>{statusName(run.status, lang)}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[11px] text-slate-400">
                      {formatDateTime(run.created_at, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Role Catalog & Guardrails */}
      <Panel
        title={t(lang, '제한된 보조 역할 카탈로그 및 호출 한도', 'Bounded Assistance Role Catalog & Quotas')}
        subtitle={
          lab
            ? t(
                lang,
                `프로젝트당 최대 ${lab.quotas.max_project_calls}회 · 역할당 최대 ${lab.quotas.max_role_calls}회 · 출력 최대 ${lab.quotas.max_suggestion_chars}자`,
                `Max ${lab.quotas.max_project_calls} calls/project · Max ${lab.quotas.max_role_calls} calls/role · Max ${lab.quotas.max_suggestion_chars} chars`,
              )
            : ''
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {(lab?.roles ?? []).map((role) => (
            <div
              key={role.id}
              className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <div className="flex items-center justify-between gap-2">
                <Badge tone="agent">{roleName(role.id, lang)}</Badge>
                <span className="font-mono text-[11px] text-slate-400">{role.mock_model}</span>
              </div>
              <div className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                {t(lang, '대상 단계', 'Stage')}: {stageName(role.stage, lang)} ← {t(lang, '승인 입력', 'Accepted Input')}:{' '}
                {stageName(role.input_stage, lang)}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-500 dark:text-slate-400">{role.instruction}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  )
}
