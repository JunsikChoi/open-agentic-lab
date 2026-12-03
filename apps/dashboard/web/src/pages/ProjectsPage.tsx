import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FolderKanban, Plus, Search } from 'lucide-react'
import { useLab } from '../context/LabContext'
import { actionName, domainName, formatDateTime, stageName, STAGES_LABEL, statusName, t } from '../i18n'
import { CreateProjectModal } from '../components/CreateProjectModal'
import { Badge, Button, EmptyState, FOCUS_RING, Panel, Surface, TextInput, statusTone } from '../design-system'

const STAGES = Object.keys(STAGES_LABEL)
const FILTER_BTN = `inline-flex min-h-[var(--touch-desktop-min)] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 ods-label-md transition pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`
const filterTone = (active: boolean) =>
  active
    ? 'border-accent bg-intent-accent-bg text-intent-accent-fg'
    : 'border-border-default bg-surface-2 text-fg-secondary hover:border-border-strong hover:bg-surface-subtle hover:text-fg-primary'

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
        <div className="min-w-0">
          <p className="ods-caption font-semibold tracking-wider text-accent uppercase">
            {t(lang, '연구 레지스트리', 'Research Registry')}
          </p>
          <h1 className="mt-1 ods-display-lg text-fg-primary">{t(lang, '연구 프로젝트', 'Research Projects')}</h1>
          <p className="mt-1 max-w-3xl ods-body-md text-fg-secondary">
            {t(
              lang,
              '모든 연구 프로젝트의 현재 단계, 리비전, 승인 상태 및 다음 결정을 관리합니다.',
              'Inspect and manage every study across stages, revisions, gate statuses and next actions.',
            )}
          </p>
        </div>
        <Button variant="primary" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
          {t(lang, '새 프로젝트 개설', 'Open Study')}
        </Button>
      </div>

      <Surface layer={1} className="space-y-3 p-3.5">
        <TextInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          leftSlot={<Search aria-hidden="true" className="h-4 w-4" />}
          aria-label={t(lang, '프로젝트 검색', 'Filter projects')}
          placeholder={t(lang, '프로젝트 제목, 질문, ID 검색…', 'Filter by title, question or ID…')}
          className="max-w-md"
        />
        <div role="group" aria-label={t(lang, '단계 필터', 'Stage filter')} className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setStage('')} aria-pressed={selectedStage === ''} className={`${FILTER_BTN} ${filterTone(selectedStage === '')}`}>
            {t(lang, '전체', 'All')} <span className="font-mono tabular-nums opacity-80">{projects.length}</span>
          </button>
          {STAGES.map((stage) => {
            const count = projects.filter((p) => p.stage === stage).length
            const active = selectedStage === stage
            return (
              <button key={stage} type="button" onClick={() => setStage(stage)} aria-pressed={active} className={`${FILTER_BTN} ${filterTone(active)}`}>
                <span className="font-mono ods-caption opacity-80">{STAGES_LABEL[stage].gate}</span>
                {stageName(stage, lang)}
                <span className="font-mono tabular-nums opacity-80">{count}</span>
              </button>
            )
          })}
        </div>
      </Surface>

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
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  {t(lang, '새 프로젝트 개설', 'Create a Study')}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-left ods-body-sm">
              <thead className="bg-surface-subtle ods-caption font-semibold tracking-wider text-fg-muted uppercase">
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
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/projects/${p.id}`)} className="cursor-pointer transition hover:bg-surface-subtle">
                    <td className="max-w-md px-5 py-3">
                      <Link
                        to={`/projects/${p.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className={`inline-flex min-h-[var(--touch-desktop-min)] items-center rounded ods-heading-sm text-fg-primary hover:text-accent pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
                      >
                        {p.title}
                      </Link>
                      <div className="mt-0.5 line-clamp-1 text-fg-muted">{p.question}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-fg-secondary">{domainName(p.domain, lang)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone="neutral">
                        {STAGES_LABEL[p.stage]?.gate} · {stageName(p.stage, lang)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={statusTone(p.status)}>{statusName(p.status, lang)}</Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-fg-muted tabular-nums">r{p.revision}</td>
                    <td className="px-4 py-3 whitespace-nowrap ods-mono-data text-fg-muted">{formatDateTime(p.updated_at, lang)}</td>
                    <td className="px-5 py-3 text-right text-fg-secondary">{actionName(p.next_action, lang)}</td>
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
