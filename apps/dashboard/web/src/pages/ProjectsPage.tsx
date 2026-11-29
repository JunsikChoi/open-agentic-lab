import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FolderKanban, Plus, Search } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, stageName, STAGES_LABEL, statusName, t } from '../i18n'
import { CreateProjectModal } from '../components/CreateProjectModal'
import { Badge, EmptyState, Panel, statusTone } from '../components/ui'

const STAGES = Object.keys(STAGES_LABEL)

export function ProjectsPage() {
  const { lang, workspace, refreshAll } = useLab()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedStage = searchParams.get('stage') ?? ''
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const projects = workspace?.projects ?? []
  const filtered = projects.filter((p) => {
    if (selectedStage && p.stage !== selectedStage) return false
    if (query.trim()) {
      const q = query.trim().toLowerCase()
      return (
        p.title.toLowerCase().includes(q) ||
        p.question.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      )
    }
    return true
  })

  const setStage = (stage: string) => {
    if (!stage) setSearchParams({})
    else setSearchParams({ stage })
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            {t(lang, '연구 레지스트리', 'Research Registry')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t(lang, '연구 프로젝트', 'Research Projects')}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '모든 연구 프로젝트의 현재 단계, 리비전, 승인 상태 및 다음 결정을 관리합니다.',
              'Inspect and manage every study across stages, revisions, gate statuses and next actions.',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t(lang, '새 프로젝트 개설', 'New Research Study')}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, '프로젝트 제목, 질문, ID 검색…', 'Filter by title, question or ID…')}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setStage('')}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              selectedStage === ''
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {t(lang, '전체', 'All')} <span className="ml-1 font-mono opacity-75">{projects.length}</span>
          </button>
          {STAGES.map((stage) => {
            const count = projects.filter((p) => p.stage === stage).length
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setStage(stage)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  selectedStage === stage
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <span className="mr-1 font-mono text-[10px] opacity-70">{STAGES_LABEL[stage].gate}</span>
                {stageName(stage, lang)}
                <span className="ml-1 font-mono opacity-75">{count}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Results */}
      <Panel noPad>
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FolderKanban className="h-5 w-5" />}
              title={
                selectedStage
                  ? t(lang, '이 단계에 있는 프로젝트가 없습니다', 'No studies at this stage')
                  : t(lang, '등록된 연구 프로젝트가 없습니다', 'No research projects yet')
              }
              description={t(
                lang,
                '직접 연구 질문을 입력해 프로젝트를 열거나, 후보 탐색에서 검증된 질문을 채택하세요.',
                'Create a study with your own falsifiable question or accept a reviewed brief from Discovery.',
              )}
              action={
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  {t(lang, '새 프로젝트 개설', 'New Study')}
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">{t(lang, '연구 프로젝트', 'Study')}</th>
                  <th className="px-4 py-3">{t(lang, '분야', 'Domain')}</th>
                  <th className="px-4 py-3">{t(lang, '활성 단계', 'Stage')}</th>
                  <th className="px-4 py-3">{t(lang, '결정 상태', 'Status')}</th>
                  <th className="px-4 py-3">{t(lang, '리비전', 'Rev')}</th>
                  <th className="px-4 py-3">{t(lang, '최근 갱신', 'Updated')}</th>
                  <th className="px-5 py-3 text-right">{t(lang, '다음 행동', 'Next Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => navigate(`/projects/${p.id}`)}
                    className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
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
                    <td className="px-4 py-3.5 whitespace-nowrap font-mono text-[11px] text-slate-400">
                      {formatDateTime(p.updated_at, lang)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-700 dark:text-slate-300">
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
