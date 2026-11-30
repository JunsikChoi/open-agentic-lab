import React, { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileJson,
  Globe,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { acceptCandidate, fetchDiscovery, fetchMetadata, refreshMetadata, registerDomain, triageCandidate } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, safeHttpsUrl, statusName, t } from '../i18n'
import type { CustomDomainDefinition, DomainPreset, EnrichedCandidate, MetadataSummary } from '../types'
import { FeasibilityChart } from '../components/Charts'
import { CustomDomainModal } from '../components/CustomDomainModal'
import { DiscoveryArxivTab } from '../components/DiscoveryArxivTab'
import { DiscoveryDomainsTab } from '../components/DiscoveryDomainsTab'
import { DiscoveryImportTab } from '../components/DiscoveryImportTab'
import { Badge, EmptyState, HashChip, Modal, Panel, statusTone } from '../components/ui'

type DiscoveryTab = 'catalogue' | 'arxiv' | 'domains' | 'import'

function parseTabParam(raw: string | null): DiscoveryTab {
  if (raw === 'arxiv' || raw === 'domains' || raw === 'import' || raw === 'catalogue') {
    return raw
  }
  return 'catalogue'
}

export function DiscoveryPage() {
  const { lang, lab, actor, notify, refreshAll } = useLab()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [query, setQuery] = useState(searchParams.get('q') ?? '')
  const [domain, setDomain] = useState(searchParams.get('domain') ?? '')
  const [items, setItems] = useState<EnrichedCandidate[]>([])
  const [allSampleCandidate, setAllSampleCandidate] = useState<EnrichedCandidate | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('candidate'))
  const [loading, setLoading] = useState(true)
  const [mainTab, setMainTab] = useState<DiscoveryTab>(() => parseTabParam(searchParams.get('tab')))
  const [catalogueSubView, setCatalogueSubView] = useState<'candidates' | 'crossref'>('candidates')
  const [arxivDomain, setArxivDomain] = useState(searchParams.get('domain') || 'hydrology')

  // Crossref state
  const [metaDomain, setMetaDomain] = useState('hydrology')
  const [metadata, setMetadata] = useState<MetadataSummary | null>(null)
  const [metaLoading, setMetaLoading] = useState(false)
  const [metaRefreshing, setMetaRefreshing] = useState(false)

  // Catalogue modals
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [triageOpen, setTriageOpen] = useState<'deferred' | 'declined' | null>(null)
  const [reason, setReason] = useState('')
  const [checks, setChecks] = useState({ source: '', novelty: '', data_rights: '', validation: '' })
  const [submitting, setSubmitting] = useState(false)
  const [modalErr, setModalErr] = useState<string | null>(null)

  // Custom Domain Modal state
  const [domainModalOpen, setDomainModalOpen] = useState(false)
  const [domainPreset, setDomainPreset] = useState<DomainPreset | null>(null)
  const [editingDomain, setEditingDomain] = useState<CustomDomainDefinition | null>(null)
  const [quickRegisteringPresetId, setQuickRegisteringPresetId] = useState<string | null>(null)

  // Sync mainTab if URL query changes (e.g. via CommandPalette or sidebar)
  useEffect(() => {
    setMainTab(parseTabParam(searchParams.get('tab')))
  }, [searchParams])

  const switchTab = (next: DiscoveryTab) => {
    setMainTab(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'catalogue') {
      nextParams.delete('tab')
    } else {
      nextParams.set('tab', next)
    }
    setSearchParams(nextParams, { replace: true })
  }

  const loadCandidates = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchDiscovery({ q: query, domain: domain || undefined })
      setItems(res.items)
      if (res.items.length > 0) {
        setAllSampleCandidate((prev) => prev ?? res.items[0])
        setSelectedId((prev) => (prev && res.items.some((i) => i.id === prev) ? prev : res.items[0].id))
      } else {
        setSelectedId(null)
      }
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load candidates')
    } finally {
      setLoading(false)
    }
  }, [query, domain, notify])

  useEffect(() => {
    const timer = setTimeout(loadCandidates, 120)
    return () => clearTimeout(timer)
  }, [loadCandidates])

  const loadMetadata = useCallback(async (dom: string) => {
    setMetaLoading(true)
    try {
      const res = await fetchMetadata(dom)
      setMetadata(res)
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load metadata cache')
    } finally {
      setMetaLoading(false)
    }
  }, [notify])

  useEffect(() => {
    if (mainTab === 'catalogue' && catalogueSubView === 'crossref') {
      loadMetadata(metaDomain)
    }
  }, [mainTab, catalogueSubView, metaDomain, loadMetadata])

  const handleRefreshMetadata = async () => {
    setMetaRefreshing(true)
    try {
      const res = await refreshMetadata(metaDomain)
      setMetadata(res)
      if (res.last_error) {
        notify('error', `Crossref: ${res.last_error}`)
      } else {
        notify('success', t(lang, 'Crossref 서지 스냅샷이 갱신되었습니다.', 'Crossref metadata snapshot updated.'))
      }
    } catch (err: any) {
      notify('error', err?.message ?? 'Refresh failed')
    } finally {
      setMetaRefreshing(false)
    }
  }

  const selected = items.find((i) => i.id === selectedId) ?? items[0] ?? null
  const domains = lab?.domains ?? [
    'hydrology',
    'observational_astronomy',
    'climate_science',
    'environmental_monitoring',
    'energy_data',
  ]
  const customDomainIds = new Set((lab?.domain_registry?.custom ?? []).map((d) => d.id))
  const isCustomDomainSelected = Boolean(domain && customDomainIds.has(domain))

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    setModalErr(null)
    setSubmitting(true)
    try {
      const proj = await acceptCandidate(selected.id, {
        actor,
        reason: reason.trim(),
        sha256: selected.sha256,
        triage_revision: selected.triage_revision,
        checks: {
          source: checks.source.trim(),
          novelty: checks.novelty.trim(),
          data_rights: checks.data_rights.trim(),
          validation: checks.validation.trim(),
        },
      })
      notify('success', t(lang, '후보 검토가 수락되고 프로젝트가 개설되었습니다.', 'Candidate accepted and project opened.'))
      setAcceptOpen(false)
      setReason('')
      setChecks({ source: '', novelty: '', data_rights: '', validation: '' })
      await refreshAll()
      navigate(`/projects/${proj.id}`)
    } catch (err: any) {
      setModalErr(err?.message ?? 'Accept failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleTriage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected || !triageOpen) return
    setModalErr(null)
    setSubmitting(true)
    try {
      await triageCandidate(selected.id, {
        decision: triageOpen,
        actor,
        reason: reason.trim(),
        sha256: selected.sha256,
        triage_revision: selected.triage_revision,
      })
      notify('success', t(lang, '후보 심사 결정이 기록되었습니다.', 'Candidate triage decision recorded.'))
      setTriageOpen(null)
      setReason('')
      await Promise.all([loadCandidates(), refreshAll()])
    } catch (err: any) {
      setModalErr(err?.message ?? 'Triage failed')
    } finally {
      setSubmitting(false)
    }
  }

  const openNewDomainModal = () => {
    setDomainPreset(null)
    setEditingDomain(null)
    setDomainModalOpen(true)
  }

  const openPresetModal = (preset: DomainPreset) => {
    setEditingDomain(null)
    setDomainPreset(preset)
    setDomainModalOpen(true)
  }

  const quickRegisterPreset = async (preset: DomainPreset, opts?: { jumpToArxiv?: boolean }) => {
    setQuickRegisteringPresetId(preset.id)
    try {
      const saved = await registerDomain({
        id: preset.id,
        label_en: preset.label_en,
        label_ko: preset.label_ko,
        description: preset.description,
        default_query: preset.default_query,
        arxiv_categories: preset.arxiv_categories,
        actor,
        safety_attestation: true,
        revision: 0,
      })
      await refreshAll()
      notify(
        'success',
        t(
          lang,
          `프리셋 연구 분야 '${saved.label_ko}'가 바로 등록되었습니다.`,
          `Starter domain '${saved.label_en}' registered.`,
        ),
      )
      if (opts?.jumpToArxiv || mainTab === 'arxiv') {
        setArxivDomain(saved.id)
      }
    } catch (err: any) {
      notify('error', err?.message ?? t(lang, '프리셋 등록에 실패했습니다.', 'Failed to register preset domain.'))
    } finally {
      setQuickRegisteringPresetId(null)
    }
  }

  const openRefineModal = (dom: CustomDomainDefinition) => {
    setDomainPreset(null)
    setEditingDomain(dom)
    setDomainModalOpen(true)
  }

  const tabs: { id: DiscoveryTab; icon: React.ComponentType<{ className?: string }>; label: string }[] = [
    { id: 'catalogue', icon: BookOpen, label: t(lang, '공개 후보 목록', 'Public Catalogue') },
    { id: 'arxiv', icon: Globe, label: t(lang, 'arXiv 논문 · LLM 연구 탐색', 'arXiv & LLM Gap Discovery') },
    { id: 'domains', icon: Layers, label: t(lang, '연구 분야 관리', 'Custom Domains') },
    { id: 'import', icon: FileJson, label: t(lang, '공개 브리프 검증', 'Import Public Brief') },
  ]

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            {t(lang, '열린 문제 탐색기 2.0', 'Open Problem Discovery Engine 2.0')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t(lang, '연구 후보 탐색 및 트리아지', 'Discovery & Candidate Triage')}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '공개 카탈로그, 실시간 arXiv 논문 탐색, 로컬 LLM 연구 공백 합성, 사용자 연구 분야 관리 및 Portal 브리프 검증을 수행합니다.',
              'Browse curated briefs, explore live arXiv snapshots, synthesize grounded LLM proposals, manage custom domains and validate Portal briefs.',
            )}
          </p>
        </div>
      </div>

      {/* Primary Discovery 2.0 Sub-tabs */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2 dark:border-slate-800"
        role="tablist"
        aria-label={t(lang, '탐색 모드 탭', 'Discovery modes')}
      >
        {tabs.map((tabItem) => {
          const Icon = tabItem.icon
          const active = mainTab === tabItem.id
          return (
            <button
              key={tabItem.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(tabItem.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tabItem.label}</span>
            </button>
          )
        })}
      </div>

      {/* TAB 1: PUBLIC CATALOGUE + CROSSREF */}
      {mainTab === 'catalogue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setCatalogueSubView('candidates')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  catalogueSubView === 'candidates'
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {t(lang, '버전 관리 후보 카탈로그', 'Curated Candidate Catalogue')}
              </button>
              <button
                type="button"
                onClick={() => setCatalogueSubView('crossref')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  catalogueSubView === 'crossref'
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {t(lang, 'Crossref 서지 캐시', 'Crossref Metadata Cache')}
              </button>
            </div>
          </div>

          {catalogueSubView === 'candidates' ? (
            <>
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t(lang, '한국어 또는 영문 키워드, DOI 검색…', 'Search Korean/English keywords or DOI…')}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:focus:bg-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDomain('')
                      setSearchParams({})
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      domain === ''
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {t(lang, '전체 분야', 'All Domains')}
                  </button>
                  {domains.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDomain(d)}
                      className={`max-w-full whitespace-normal break-words rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        domain === d
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {domainName(d, lang, lab?.domain_registry)}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2-Pane Split View */}
              {loading ? (
                <div className="h-96 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
              ) : items.length === 0 ? (
                <EmptyState
                  icon={<Search className="h-5 w-5" />}
                  title={
                    isCustomDomainSelected
                      ? t(
                          lang,
                          `'${domainName(domain, lang, lab?.domain_registry)}' 사용자 분야에는 기본 공개 브리프가 없습니다`,
                          `No bundled public briefs for custom domain '${domainName(domain, lang, lab?.domain_registry)}'`,
                        )
                      : t(lang, '일치하는 후보 질문이 없습니다', 'No matching candidates')
                  }
                  description={
                    isCustomDomainSelected
                      ? t(
                          lang,
                          '기본 공개 카탈로그는 5개 내장 분야를 다룹니다. 사용자 등록 분야는 "arXiv 논문 · LLM 연구 탐색" 탭에서 실시간 논문 검색 및 LLM 연구 공백 합성을 이용하세요.',
                          'The curated catalogue covers built-in domains, while arXiv paper search & local LLM gap synthesis cover every built-in and custom domain.',
                        )
                      : t(
                          lang,
                          '검색어나 분야 필터를 초기화해 전체 카탈로그를 확인하세요.',
                          'Clear your search query or domain filter to view all catalogued briefs.',
                        )
                  }
                  action={
                    <>
                      {isCustomDomainSelected && (
                        <button
                          type="button"
                          onClick={() => {
                            setArxivDomain(domain)
                            switchTab('arxiv')
                          }}
                          className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                        >
                          {t(lang, 'arXiv · LLM 연구 탐색으로 이동 →', 'Open arXiv & LLM Discovery →')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('')
                          setDomain('')
                        }}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        {t(lang, '필터 초기화', 'Clear filters')}
                      </button>
                    </>
                  }
                />
              ) : (
                <div className="grid gap-5 lg:grid-cols-12">
                  {/* Left Ranked List */}
                  <div className="min-w-0 space-y-2.5 lg:col-span-5">
                    {items.map((item) => {
                      const copy = item.localized[lang]
                      const active = selected?.id === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`w-full rounded-xl border p-4 text-left transition ${
                            active
                              ? 'border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/30'
                              : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111827] dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone="neutral">{domainName(item.domain, lang, lab?.domain_registry)}</Badge>
                              <Badge tone={statusTone(item.triage_status)}>{statusName(item.triage_status, lang)}</Badge>
                            </div>
                            <span className="font-mono text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                              {item.score}
                              <span className="text-[10px] font-normal text-slate-400">/100</span>
                            </span>
                          </div>
                          <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                            {copy.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
                            {copy.question}
                          </p>
                          <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
                            <span className="truncate">{item.source_id}</span>
                            <span className="shrink-0">v{item.revision} · {item.source_date}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  {/* Right Inspector */}
                  {selected && (
                    <div className="min-w-0 lg:col-span-7">
                      <Panel
                        title={
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="info">{domainName(selected.domain, lang, lab?.domain_registry)}</Badge>
                            <Badge tone={statusTone(selected.triage_status)}>
                              {statusName(selected.triage_status, lang)}
                            </Badge>
                            <span className="font-mono text-xs text-slate-400">
                              {selected.id} · v{selected.revision}
                            </span>
                          </div>
                        }
                        action={
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setModalErr(null)
                                setReason('')
                                setTriageOpen('deferred')
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Clock className="h-3.5 w-3.5 text-amber-500" />
                              <span>{t(lang, '보류', 'Defer')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModalErr(null)
                                setReason('')
                                setTriageOpen('declined')
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-rose-950/40"
                            >
                              <XCircle className="h-3.5 w-3.5 text-rose-500" />
                              <span>{t(lang, '기각', 'Decline')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModalErr(null)
                                setAcceptOpen(true)
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{t(lang, '검토 수락 & 연구 시작', 'Accept & Open Study')}</span>
                            </button>
                          </div>
                        }
                      >
                        <div className="space-y-5">
                          <div>
                            <h2 className="text-lg font-bold leading-snug text-slate-900 dark:text-white">
                              {selected.localized[lang].title}
                            </h2>
                            <p className="mt-2 rounded-lg border border-blue-200/70 bg-blue-50/40 p-3.5 text-xs leading-6 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/25 dark:text-slate-200">
                              <strong className="mr-1.5 text-blue-700 dark:text-blue-300">
                                {t(lang, '연구 질문:', 'Question:')}
                              </strong>
                              {selected.localized[lang].question}
                            </p>
                          </div>

                          <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {t(lang, '과학적 배경', 'Scientific Context')}
                              </h4>
                              <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                                {selected.localized[lang].summary}
                              </p>
                            </div>
                            <div className="space-y-1.5">
                              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {t(lang, '알려진 연구 공백', 'Known Gap')}
                              </h4>
                              <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                                {selected.localized[lang].known_gap}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                              {t(lang, '권장 검증 계획', 'Suggested Validation Plan')}
                            </h4>
                            <p className="text-xs leading-5 text-slate-700 dark:text-slate-200">
                              {selected.localized[lang].validation}
                            </p>
                          </div>

                          <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/60 dark:bg-amber-950/20">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                              {t(lang, '한계 및 불확실성 (독창성 미검증)', 'Limitations & Unverified Novelty')}
                            </h4>
                            <p className="mt-1 text-xs leading-5 text-amber-900/90 dark:text-amber-200/90">
                              {selected.localized[lang].uncertainty}
                            </p>
                          </div>

                          {/* 5-Axis Rubric */}
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                            <FeasibilityChart criteria={selected.criteria} score={selected.score} lang={lang} />
                            <p className="mt-2.5 text-[11px] text-slate-500">{selected.localized[lang].score_label}</p>
                          </div>

                          {/* Sources & Snapshot Hash */}
                          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                              {t(lang, '1차 문헌 및 데이터 출처', 'Primary Reference & Data Sources')}
                            </h4>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {safeHttpsUrl(selected.source_url) ? (
                                <a
                                  href={safeHttpsUrl(selected.source_url)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                                >
                                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                                  <span className="break-words">{selected.source_title}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                                  <span className="break-words">{selected.source_title}</span>
                                </span>
                              )}
                              <span className="text-slate-400">({selected.source_date})</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {safeHttpsUrl(selected.data_url) && (
                                <a
                                  href={safeHttpsUrl(selected.data_url)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                  <span>{t(lang, '공식 데이터 저장소', 'Primary Dataset')}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              <HashChip hash={selected.sha256} label="BRIEF SHA-256" />
                            </div>
                          </div>

                          {/* Private Triage History */}
                          {selected.triage_history.length > 0 && (
                            <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {t(lang, '로컬 트리아지 이력', 'Private Triage History')} (rev {selected.triage_revision})
                              </h4>
                              <ul className="space-y-2">
                                {selected.triage_history.map((entry) => (
                                  <li
                                    key={entry.revision}
                                    className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <Badge tone={statusTone(entry.decision)}>{statusName(entry.decision, lang)}</Badge>
                                        <span className="font-mono text-[11px] text-slate-500">
                                          rev {entry.revision} · {entry.actor}
                                        </span>
                                      </div>
                                      <span className="font-mono text-[11px] text-slate-400">
                                        {formatDateTime(entry.created_at, lang)}
                                      </span>
                                    </div>
                                    <p className="mt-1.5 text-slate-700 dark:text-slate-300">{entry.rationale}</p>
                                    {entry.project_id && (
                                      <Link
                                        to={`/projects/${entry.project_id}`}
                                        className="mt-1.5 inline-block font-semibold text-blue-600 hover:underline dark:text-blue-400"
                                      >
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
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Crossref Metadata Cache Sub-view */
            <Panel
              title={t(lang, 'Crossref 제한 서지 조회 캐시', 'Bounded Crossref Bibliographic Lookup')}
              subtitle={t(
                lang,
                '개인 연구 질문이나 비밀을 전송하지 않고, 검토된 분야별 고정 공개 쿼리 1페이지(최대 5건)만 조회합니다.',
                'Sends only the reviewed public domain phrase (max 5 works) without transmitting private questions or credentials.',
              )}
              action={
                <button
                  type="button"
                  disabled={metaRefreshing}
                  onClick={handleRefreshMetadata}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${metaRefreshing ? 'animate-spin' : ''}`} />
                  <span>{t(lang, '제한 새로고침 (1페이지)', 'Bounded Refresh (1 page)')}</span>
                </button>
              }
            >
              <div className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {domains.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setMetaDomain(d)}
                      className={`max-w-full whitespace-normal break-words rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        metaDomain === d
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {domainName(d, lang, lab?.domain_registry)}
                    </button>
                  ))}
                </div>

                {metaLoading || !metadata ? (
                  <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={statusTone(metadata.status)}>{statusName(metadata.status, lang)}</Badge>
                          <span className="break-words font-mono text-[11px] text-slate-500">
                            query: "{metadata.query}"
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t(lang, '마지막 성공 시각', 'Last fetched')}: {formatDateTime(metadata.fetched_at, lang)}
                          {metadata.last_error && (
                            <span className="ml-2 text-rose-600 dark:text-rose-400">
                              · {t(lang, '최근 오류', 'Last error')}: {metadata.last_error}
                            </span>
                          )}
                        </div>
                      </div>
                      {metadata.response_sha256 && <HashChip hash={metadata.response_sha256} label="RESP SHA-256" />}
                    </div>

                    {metadata.items.length === 0 ? (
                      <EmptyState
                        icon={<Sparkles className="h-5 w-5" />}
                        title={t(lang, '캐시된 서지 스냅샷이 없습니다', 'No cached Crossref snapshot yet')}
                        description={t(
                          lang,
                          '오프라인 읽기 모드가 기본입니다. 상단의 "제한 새로고침"을 눌러 명시적으로 Crossref API를 1회 조회할 수 있습니다.',
                          'Reading the cache stays offline by default. Click "Bounded Refresh" above to explicitly fetch one page from Crossref.',
                        )}
                      />
                    ) : (
                      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {metadata.items.map((row) => (
                          <li key={row.doi} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                            <div className="min-w-0">
                              <div className="break-words font-semibold text-slate-900 dark:text-slate-100">
                                {row.title ?? '(Untitled work)'}
                              </div>
                              <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                                DOI: {row.doi} {row.year ? `· ${row.year}` : ''}
                              </div>
                            </div>
                            <a
                              href={`https://doi.org/${row.doi}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                            >
                              <span>DOI</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* TAB 2: arXiv & LLM GAP DISCOVERY */}
      {mainTab === 'arxiv' && (
        <DiscoveryArxivTab
          selectedDomain={arxivDomain}
          onSelectDomain={setArxivDomain}
          onQuickRegisterPreset={(preset) => quickRegisterPreset(preset, { jumpToArxiv: true })}
          registeringPresetId={quickRegisteringPresetId}
        />
      )}

      {/* TAB 3: CUSTOM DOMAINS */}
      {mainTab === 'domains' && (
        <DiscoveryDomainsTab
          onOpenNewDomain={openNewDomainModal}
          onQuickRegisterPreset={(preset) => quickRegisterPreset(preset)}
          onOpenPreset={openPresetModal}
          registeringPresetId={quickRegisteringPresetId}
          onOpenRefine={openRefineModal}
          onJumpToArxiv={(domId) => {
            setArxivDomain(domId)
            switchTab('arxiv')
          }}
        />
      )}

      {/* TAB 4: IMPORT PUBLIC BRIEF (PORTAL P1) */}
      {mainTab === 'import' && (
        <DiscoveryImportTab sampleCandidate={allSampleCandidate ?? items[0] ?? null} />
      )}

      {/* Custom Domain Register / Refine Modal */}
      <CustomDomainModal
        open={domainModalOpen}
        onClose={() => setDomainModalOpen(false)}
        initialPreset={domainPreset}
        editingDomain={editingDomain}
        onSaved={(saved) => {
          setDomainModalOpen(false)
          if (mainTab === 'arxiv') {
            setArxivDomain(saved.id)
          }
        }}
      />

      {/* Accept Catalogue Candidate Modal */}
      <Modal
        open={acceptOpen && !!selected}
        onClose={() => setAcceptOpen(false)}
        title={t(lang, '후보 질문 검토 수락 및 프로젝트 생성', 'Accept Reviewed Candidate & Open Study')}
        subtitle={selected ? `${selected.id} · v${selected.revision} · triage rev ${selected.triage_revision}` : ''}
      >
        <form onSubmit={handleAccept} className="space-y-3.5">
          {modalErr && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {modalErr}
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              '후보 채택 시 연구자가 직접 확인한 4가지 필수 검토 소견을 기록해야 합니다.',
              'Accepting a candidate requires written investigator notes across all four verification checks.',
            )}
          </p>
          {(
            [
              ['source', t(lang, '1. 1차 출처 확인 (Source)', '1. Primary Source Check')],
              ['novelty', t(lang, '2. 선행 연구 / 독창성 확인 (Novelty)', '2. Prior Work / Novelty Check')],
              ['data_rights', t(lang, '3. 데이터 라이선스 및 사용권 (Data Rights)', '3. Dataset License & Rights')],
              ['validation', t(lang, '4. 검증 방법 타당성 (Validation)', '4. Validation Design Feasibility')],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</label>
              <input
                required
                value={checks[key]}
                onChange={(e) => setChecks((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder={t(lang, '직접 검토한 내용을 입력하세요…', 'Record your verification note…')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          ))}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '종합 채택 사유 (Rationale)', 'Overall Acceptance Rationale')}
            </label>
            <textarea
              required
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAcceptOpen(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
            >
              {t(lang, '취소', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {submitting ? t(lang, '처리 중…', 'Saving…') : t(lang, '채택 및 프로젝트 개설', 'Accept & Create Project')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Defer / Decline Catalogue Candidate Modal */}
      <Modal
        open={!!triageOpen && !!selected}
        onClose={() => setTriageOpen(null)}
        title={
          triageOpen === 'deferred'
            ? t(lang, '후보 보류 기록', 'Defer Candidate')
            : t(lang, '후보 기각 기록', 'Decline Candidate')
        }
        subtitle={selected ? `${selected.id} · triage rev ${selected.triage_revision}` : ''}
      >
        <form onSubmit={handleTriage} className="space-y-4">
          {modalErr && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
              {modalErr}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t(lang, '결정 사유', 'Decision Rationale')}
            </label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t(lang, '보류 또는 기각 사유를 기록하세요…', 'Document the reason for this triage decision…')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTriageOpen(null)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
            >
              {t(lang, '취소', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                triageOpen === 'declined' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-amber-600 hover:bg-amber-500'
              }`}
            >
              {submitting ? t(lang, '기록 중…', 'Saving…') : t(lang, '결정 기록', 'Record Decision')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
