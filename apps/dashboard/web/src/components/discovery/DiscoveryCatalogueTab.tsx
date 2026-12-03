import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { acceptCandidate, triageCandidate } from '../../api'
import { useLab } from '../../context/LabContext'
import { domainName, statusName, t } from '../../i18n'
import type { EnrichedCandidate } from '../../types'
import { AlertBanner, Badge, Button, EmptyState, Skeleton, Surface, TextInput, statusTone } from '../../design-system'
import { AcceptChecksModal, TriageDecisionModal } from './CandidateModals'
import type { TriageDecision } from './CandidateModals'
import { CatalogueInspector } from './CatalogueInspector'
import { DiscoveryCrossrefPanel } from './DiscoveryCrossrefPanel'
import { DomainPills, Pill } from './DomainPills'
import type { CatalogueState } from './useCatalogueCandidates'

type SubView = 'candidates' | 'crossref'

const SUBVIEW_BUTTON =
  'inline-flex min-h-[var(--touch-desktop-min)] items-center rounded-md px-3 ods-label-md transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

function CandidateListItem({ item, active, onSelect }: { item: EnrichedCandidate; active: boolean; onSelect: () => void }) {
  const { lang, lab } = useLab()
  const copy = item.localized[lang]
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={`w-full rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${
        active ? 'border-accent bg-intent-accent-bg' : 'border-border-default bg-surface-1 hover:border-border-strong'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone="neutral" className="max-w-full whitespace-normal! break-words">
            {domainName(item.domain, lang, lab?.domain_registry)}
          </Badge>
          <Badge tone={statusTone(item.triage_status)}>{statusName(item.triage_status, lang)}</Badge>
        </div>
        <span className="shrink-0 ods-mono-data font-bold text-accent">
          {item.score}
          <span className="ods-caption font-normal text-fg-muted">/100</span>
        </span>
      </div>
      <h3 className="mt-2 break-words ods-heading-sm text-fg-primary">{copy.title}</h3>
      <p className="mt-1 line-clamp-2 ods-body-sm text-fg-secondary">{copy.question}</p>
      <div className="mt-2.5 flex items-center justify-between gap-2 ods-mono-data text-fg-muted">
        <span className="truncate">{item.source_id}</span>
        <span className="shrink-0">
          v{item.revision} · {item.source_date}
        </span>
      </div>
    </button>
  )
}

export function DiscoveryCatalogueTab({
  catalogue,
  domains,
  onOpenArxiv,
}: {
  catalogue: CatalogueState
  domains: readonly string[]
  onOpenArxiv: (domainId: string) => void
}) {
  const { lang, lab, actor, notify, refreshAll } = useLab()
  const navigate = useNavigate()
  const [, setSearchParams] = useSearchParams()
  const [subView, setSubView] = useState<SubView>('candidates')
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [triage, setTriage] = useState<TriageDecision | null>(null)
  const { items, selected, loading, query, domain } = catalogue

  const registry = lab?.domain_registry
  const isCustomDomainSelected = Boolean(domain && (registry?.custom ?? []).some((d) => d.id === domain))

  const handleAccept = async ({ checks, reason }: { checks: Parameters<typeof acceptCandidate>[1]['checks']; reason: string }) => {
    if (!selected) return
    const proj = await acceptCandidate(selected.id, {
      actor,
      reason,
      sha256: selected.sha256,
      triage_revision: selected.triage_revision,
      checks,
    })
    notify('success', t(lang, '후보 검토가 수락되고 프로젝트가 개설되었습니다.', 'Candidate accepted and project opened.'))
    setAcceptOpen(false)
    await refreshAll()
    navigate(`/projects/${proj.id}`)
  }

  const handleTriage = async ({ decision, reason }: { decision: TriageDecision; reason: string }) => {
    if (!selected) return
    await triageCandidate(selected.id, {
      decision,
      actor,
      reason,
      sha256: selected.sha256,
      triage_revision: selected.triage_revision,
    })
    notify('success', t(lang, '후보 심사 결정이 기록되었습니다.', 'Candidate triage decision recorded.'))
    setTriage(null)
    await Promise.all([catalogue.loadCandidates(), refreshAll()])
  }

  const subViews: { id: SubView; label: string }[] = [
    { id: 'candidates', label: t(lang, '버전 관리 후보 카탈로그', 'Curated Candidate Catalogue') },
    { id: 'crossref', label: t(lang, 'Crossref 서지 캐시', 'Crossref Metadata Cache') },
  ]

  const customName = domainName(domain, lang, registry)

  return (
    <div className="space-y-4">
      {/* Sub-view switch stays role="button" + aria-pressed (not tabs) for the Crossref entry point. */}
      <div
        role="group"
        aria-label={t(lang, '카탈로그 보기 선택', 'Catalogue view')}
        className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border-default bg-surface-subtle p-1"
      >
        {subViews.map((view) => {
          const active = subView === view.id
          return (
            <button
              key={view.id}
              type="button"
              aria-pressed={active}
              onClick={() => setSubView(view.id)}
              className={`${SUBVIEW_BUTTON} ${
                active ? 'bg-surface-1 text-fg-primary shadow-[var(--shadow-card)]' : 'text-fg-secondary hover:text-fg-primary'
              }`}
            >
              {view.label}
            </button>
          )
        })}
      </div>

      {subView === 'crossref' ? (
        <DiscoveryCrossrefPanel domains={domains} />
      ) : (
        <>
          <Surface layer={1} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-48 flex-1">
              <TextInput
                type="search"
                aria-label={t(lang, '후보 검색', 'Search candidates')}
                leftSlot={<Search aria-hidden="true" className="h-3.5 w-3.5" />}
                value={query}
                onChange={(e) => catalogue.setQuery(e.target.value)}
                placeholder={t(lang, '한국어 또는 영문 키워드, DOI 검색…', 'Search Korean/English keywords or DOI…')}
              />
            </div>
            <DomainPills
              domains={domains}
              value={domain}
              onSelect={catalogue.setDomain}
              lang={lang}
              registry={registry}
              ariaLabel={t(lang, '분야 필터', 'Domain filter')}
              leading={
                <Pill
                  active={domain === ''}
                  onClick={() => {
                    catalogue.setDomain('')
                    setSearchParams({})
                  }}
                >
                  {t(lang, '전체 분야', 'All Domains')}
                </Pill>
              }
            />
          </Surface>

          {loading ? (
            <Skeleton variant="card" lines={3} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title={
                isCustomDomainSelected
                  ? t(lang, `'${customName}' 사용자 분야에는 기본 공개 브리프가 없습니다`, `No bundled public briefs for custom domain '${customName}'`)
                  : t(lang, '일치하는 후보 질문이 없습니다', 'No matching candidates')
              }
              description={
                isCustomDomainSelected
                  ? t(
                      lang,
                      '기본 공개 카탈로그는 5개 내장 분야를 다룹니다. 사용자 등록 분야는 "arXiv 논문 · LLM 연구 탐색" 탭에서 실시간 논문 검색 및 LLM 연구 공백 합성을 이용하세요.',
                      'The curated catalogue covers built-in domains, while arXiv paper search & local LLM gap synthesis cover every built-in and custom domain.',
                    )
                  : t(lang, '검색어나 분야 필터를 초기화해 전체 카탈로그를 확인하세요.', 'Clear your search query or domain filter to view all catalogued briefs.')
              }
              action={
                <>
                  {isCustomDomainSelected && (
                    <Button size="sm" variant="secondary" onClick={() => onOpenArxiv(domain)}>
                      {t(lang, 'arXiv · LLM 연구 탐색으로 이동 →', 'Open arXiv & LLM Discovery →')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      catalogue.setQuery('')
                      catalogue.setDomain('')
                    }}
                  >
                    {t(lang, '필터 초기화', 'Clear filters')}
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="min-w-0 space-y-2.5 lg:col-span-5">
                {items.map((item) => (
                  <CandidateListItem
                    key={item.id}
                    item={item}
                    active={selected?.id === item.id}
                    onSelect={() => catalogue.setSelectedId(item.id)}
                  />
                ))}
              </div>
              {selected && (
                <div className="min-w-0 lg:col-span-7">
                  <CatalogueInspector candidate={selected} onTriage={setTriage} onAccept={() => setAcceptOpen(true)} />
                </div>
              )}
            </div>
          )}
        </>
      )}

      <AcceptChecksModal
        open={acceptOpen && Boolean(selected)}
        targetId={selected?.id ?? null}
        onClose={() => setAcceptOpen(false)}
        lang={lang}
        title={t(lang, '후보 질문 검토 수락 및 프로젝트 생성', 'Accept Reviewed Candidate & Open Study')}
        subtitle={selected ? `${selected.id} · v${selected.revision} · triage rev ${selected.triage_revision}` : undefined}
        notice={
          <AlertBanner tone="info">
            {t(
              lang,
              '후보 채택 시 연구자가 직접 확인한 4가지 필수 검토 소견을 기록해야 합니다.',
              'Accepting a candidate requires written investigator notes across all four verification checks.',
            )}
          </AlertBanner>
        }
        sourceLabel={t(lang, '1. 1차 출처 확인 (Source)', '1. Primary Source Check')}
        submitLabel={t(lang, '채택 및 프로젝트 개설', 'Accept & Create Project')}
        onSubmit={handleAccept}
      />

      <TriageDecisionModal
        decision={selected ? triage : null}
        targetId={selected?.id ?? null}
        onClose={() => setTriage(null)}
        lang={lang}
        title={triage === 'declined' ? t(lang, '후보 기각 기록', 'Decline Candidate') : t(lang, '후보 보류 기록', 'Defer Candidate')}
        subtitle={selected ? `${selected.id} · triage rev ${selected.triage_revision}` : undefined}
        onSubmit={handleTriage}
      />
    </div>
  )
}
