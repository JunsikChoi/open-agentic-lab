import React, { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react'
import {
  acceptSynthesizedCandidate,
  ApiError,
  fetchPapers,
  fetchSynthesizedDiscovery,
  searchArxivPapers,
  synthesizeDiscovery,
  triageSynthesizedCandidate,
} from '../api'
import { useLab } from '../context/LabContext'
import { domainName, formatDateTime, safeHttpsUrl, statusName, t } from '../i18n'
import type {
  ArxivSnapshot,
  DomainPreset,
  SynthesisRun,
  SynthesizedCandidate,
} from '../types'
import { FeasibilityChart } from './Charts'
import { Badge, EmptyState, HashChip, Modal, Panel, statusTone } from './ui'

export function DiscoveryArxivTab({
  selectedDomain,
  onSelectDomain,
  onQuickRegisterPreset,
  registeringPresetId = null,
}: {
  selectedDomain: string
  onSelectDomain: (domainId: string) => void
  onQuickRegisterPreset: (preset: DomainPreset) => void | Promise<void>
  registeringPresetId?: string | null
}) {
  const { lang, lab, actor: defaultActor, notify, refreshAll } = useLab()
  const navigate = useNavigate()

  const domains = lab?.domains ?? [
    'hydrology',
    'observational_astronomy',
    'climate_science',
    'environmental_monitoring',
    'energy_data',
  ]
  const registry = lab?.domain_registry
  const worldModelsPreset = registry?.presets.find((p) => p.id === 'world_models') ?? null
  const activeDomain = domains.includes(selectedDomain) ? selectedDomain : domains[0] ?? 'hydrology'

  const activeDomainDef =
    registry?.custom.find((d) => d.id === activeDomain) ??
    registry?.builtin.find((d) => d.id === activeDomain) ??
    null

  // Live arXiv search state
  const [queryText, setQueryText] = useState(activeDomainDef?.default_query ?? '')
  const [maxResults, setMaxResults] = useState(10)
  const [sortBy, setSortBy] = useState<'relevance' | 'submitted' | 'updated'>('relevance')
  const [useDomainCategories, setUseDomainCategories] = useState(true)
  const [searching, setSearching] = useState(false)
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [cooldownHint, setCooldownHint] = useState<string | null>(null)

  // Offline snapshots state
  const [snapshots, setSnapshots] = useState<ArxivSnapshot[]>([])
  const [snapshotsLoading, setSnapshotsLoading] = useState(true)
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null)
  const [selectedArxivIds, setSelectedArxivIds] = useState<string[]>([])
  const [expandedAbstracts, setExpandedAbstracts] = useState<Record<string, boolean>>({})

  // Synthesis form state
  const [synthProvider, setSynthProvider] = useState<'mock' | 'llama.cpp' | 'openai_compat'>('mock')
  const [synthModel, setSynthModel] = useState('')
  const [synthFocus, setSynthFocus] = useState('')
  const [synthActor, setSynthActor] = useState(defaultActor)
  const [synthesizing, setSynthesizing] = useState(false)
  const [synthErr, setSynthErr] = useState<string | null>(null)
  const [lastRun, setLastRun] = useState<SynthesisRun | null>(null)

  // Synthesized candidates queue
  const [synthItems, setSynthItems] = useState<SynthesizedCandidate[]>([])
  const [synthRuns, setSynthRuns] = useState<SynthesisRun[]>([])
  const [synthLoading, setSynthLoading] = useState(true)

  // Accept / Triage modal state for synthesized candidates
  const [activeSynthCandidate, setActiveSynthCandidate] = useState<SynthesizedCandidate | null>(null)
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [triageOpen, setTriageOpen] = useState<'deferred' | 'declined' | null>(null)
  const [reason, setReason] = useState('')
  const [checks, setChecks] = useState({ source: '', novelty: '', data_rights: '', validation: '' })
  const [modalSubmitting, setModalSubmitting] = useState(false)
  const [modalErr, setModalErr] = useState<string | null>(null)

  useEffect(() => {
    setQueryText(activeDomainDef?.default_query ?? '')
    setSearchErr(null)
  }, [activeDomain, activeDomainDef?.default_query])

  useEffect(() => {
    setSynthActor(defaultActor)
  }, [defaultActor])

  const loadOfflineData = useCallback(async () => {
    setSnapshotsLoading(true)
    setSynthLoading(true)
    try {
      const [papersRes, synthRes] = await Promise.all([
        fetchPapers({ domain: activeDomain, limit: 30 }),
        fetchSynthesizedDiscovery(activeDomain),
      ])
      setSnapshots(papersRes.items)
      setSelectedSnapshotId((prev) => {
        if (prev && papersRes.items.some((s) => s.snapshot_id === prev)) return prev
        const firstOk = papersRes.items.find((s) => s.status === 'ok')
        return firstOk?.snapshot_id ?? papersRes.items[0]?.snapshot_id ?? null
      })
      setSynthItems(synthRes.items)
      setSynthRuns(synthRes.runs)
    } catch (err: any) {
      notify('error', err?.message ?? 'Failed to load cached arXiv snapshots')
    } finally {
      setSnapshotsLoading(false)
      setSynthLoading(false)
    }
  }, [activeDomain, notify])

  useEffect(() => {
    loadOfflineData()
  }, [loadOfflineData])

  const selectedSnapshot = snapshots.find((s) => s.snapshot_id === selectedSnapshotId) ?? null

  useEffect(() => {
    if (selectedSnapshot && selectedSnapshot.status === 'ok') {
      setSelectedArxivIds(selectedSnapshot.papers.map((p) => p.arxiv_id))
    } else {
      setSelectedArxivIds([])
    }
  }, [selectedSnapshot?.snapshot_id])

  const handleArxivSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    setSearchErr(null)
    setCooldownHint(null)
    setSearching(true)
    try {
      const snap = await searchArxivPapers({
        domain: activeDomain,
        query: queryText.trim() || null,
        max_results: maxResults,
        categories: useDomainCategories ? null : [],
        sort: sortBy,
      })
      if (snap.next_fetch_at) {
        setCooldownHint(snap.next_fetch_at)
      }
      if (snap.status === 'failed') {
        notify('error', `arXiv: ${snap.error ?? 'failed'}`)
      } else {
        notify(
          'success',
          t(
            lang,
            `arXiv 스냅샷 저장 완료 (${snap.paper_count}편)`,
            `Saved arXiv snapshot (${snap.paper_count} papers).`,
          ),
        )
      }
      await loadOfflineData()
      setSelectedSnapshotId(snap.snapshot_id)
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 409) {
        setSearchErr(err.message)
      } else {
        setSearchErr(err?.message ?? 'arXiv search failed')
      }
      notify('error', err?.message ?? 'arXiv search failed')
    } finally {
      setSearching(false)
    }
  }

  const togglePaper = (arxivId: string) => {
    setSelectedArxivIds((prev) =>
      prev.includes(arxivId) ? prev.filter((id) => id !== arxivId) : [...prev, arxivId],
    )
  }

  const handleSynthesize = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedSnapshot || selectedSnapshot.status !== 'ok') return
    setSynthErr(null)
    setSynthesizing(true)
    try {
      const run = await synthesizeDiscovery({
        domain: activeDomain,
        snapshot_id: selectedSnapshot.snapshot_id,
        arxiv_ids: selectedArxivIds.length > 0 ? selectedArxivIds : null,
        focus: synthFocus.trim() || null,
        provider: synthProvider,
        model: synthProvider === 'mock' ? null : synthModel.trim() || null,
        actor: synthActor.trim() || defaultActor,
      })
      setLastRun(run)
      if (run.status === 'failed') {
        setSynthErr(`Synthesis failed: ${run.error_code ?? 'unknown_error'}`)
        notify('error', `${t(lang, '합성 실패', 'Synthesis failed')}: ${run.error_code ?? 'error'}`)
      } else {
        notify(
          'success',
          t(
            lang,
            `미검증 LLM 연구 후보 ${run.proposals.length}건이 생성되었습니다.`,
            `Synthesized ${run.proposals.length} unverified LLM proposal(s).`,
          ),
        )
      }
      await loadOfflineData()
    } catch (err: any) {
      setSynthErr(err?.message ?? 'Synthesis failed')
      notify('error', err?.message ?? 'Synthesis failed')
    } finally {
      setSynthesizing(false)
    }
  }

  const handleSynthAccept = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeSynthCandidate) return
    setModalErr(null)
    setModalSubmitting(true)
    try {
      const proj = await acceptSynthesizedCandidate(activeSynthCandidate.id, {
        actor: defaultActor,
        reason: reason.trim(),
        sha256: activeSynthCandidate.sha256,
        triage_revision: activeSynthCandidate.triage_revision ?? 0,
        checks: {
          source: checks.source.trim(),
          novelty: checks.novelty.trim(),
          data_rights: checks.data_rights.trim(),
          validation: checks.validation.trim(),
        },
      })
      notify(
        'success',
        t(
          lang,
          '합성 후보가 연구자 검토 후 수락되어 G1 프로젝트가 개설되었습니다.',
          'Synthesized proposal accepted after investigator checks; G1 project opened.',
        ),
      )
      setAcceptOpen(false)
      setReason('')
      setChecks({ source: '', novelty: '', data_rights: '', validation: '' })
      await refreshAll()
      navigate(`/projects/${proj.id}`)
    } catch (err: any) {
      setModalErr(err?.message ?? 'Accept failed')
    } finally {
      setModalSubmitting(false)
    }
  }

  const handleSynthTriage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeSynthCandidate || !triageOpen) return
    setModalErr(null)
    setModalSubmitting(true)
    try {
      await triageSynthesizedCandidate(activeSynthCandidate.id, {
        decision: triageOpen,
        actor: defaultActor,
        reason: reason.trim(),
        sha256: activeSynthCandidate.sha256,
        triage_revision: activeSynthCandidate.triage_revision ?? 0,
      })
      notify('success', t(lang, '후보 트리아지 결정이 기록되었습니다.', 'Candidate triage decision recorded.'))
      setTriageOpen(null)
      setReason('')
      await Promise.all([loadOfflineData(), refreshAll()])
    } catch (err: any) {
      setModalErr(err?.message ?? 'Triage failed')
    } finally {
      setModalSubmitting(false)
    }
  }

  const defaultModelPlaceholder =
    synthProvider === 'mock'
      ? 'mock-synthesis'
      : lab?.provider_settings?.default_model || t(lang, '모델 이름 입력 (예: qwen2.5-7b)', 'Model name (e.g. qwen2.5-7b)')

  return (
    <div className="space-y-6">
      {/* Domain Selector Strip + World Models Preset CTA */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {t(lang, '탐색 대상 연구 분야 선택', 'Select Research Domain')}
          </span>
          {worldModelsPreset && !worldModelsPreset.registered && (
            <button
              type="button"
              disabled={registeringPresetId === worldModelsPreset.id}
              onClick={() => onQuickRegisterPreset(worldModelsPreset)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800 transition hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {registeringPresetId === worldModelsPreset.id
                  ? t(lang, '등록 중…', 'Adding…')
                  : t(
                      lang,
                      'AI 월드 모델 (JEPA) 바로 추가',
                      'Add World Models & JEPA',
                    )}
              </span>
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {domains.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onSelectDomain(d)}
              className={`max-w-full whitespace-normal break-words rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                activeDomain === d
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {domainName(d, lang, registry)}
            </button>
          ))}
        </div>
      </div>

      {/* Live arXiv Search Card */}
      <Panel
        title={
          <span className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-blue-500" />
            <span>{t(lang, 'arXiv 실시간 논문 검색 (스냅샷 저장)', 'Live arXiv Paper Search (Immutable Snapshot)')}</span>
          </span>
        }
        subtitle={t(
          lang,
          '조회된 논문 메타데이터는 오프라인 캐시에 불변 스냅샷으로 저장됩니다. 제목과 초록은 신뢰할 수 없는 참고 텍스트로 처리됩니다.',
          'Retrieved paper metadata is stored as an immutable offline snapshot. Titles and abstracts are treated as untrusted reference text.',
        )}
      >
        <form onSubmit={handleArxivSearch} className="space-y-4">
          {/* Mandatory Live arXiv Disclosure */}
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950 dark:border-blue-900/70 dark:bg-blue-950/35 dark:text-blue-100"
          >
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <div className="min-w-0 leading-5">
              <strong>{t(lang, '외부 네트워크 전송 고지:', 'Live Network Disclosure:')}</strong>{' '}
              {t(
                lang,
                '검색 실행 시 입력한 쿼리 텍스트가 공개 arXiv API(export.arxiv.org)로 1회 실시간 HTTPS 전송됩니다. 비공개 연구 메모나 비밀 정보를 쿼리에 입력하지 마세요.',
                'Clicking Search sends the query text live via one HTTPS request to export.arxiv.org. Never include private study notes or secrets in the search query.',
              )}
            </div>
          </div>

          {searchErr && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{searchErr}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label htmlFor="arxiv-query" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, 'arXiv 검색 쿼리 (최대 300자)', 'arXiv Query (max 300 chars)')}
              </label>
              <input
                id="arxiv-query"
                maxLength={300}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={activeDomainDef?.default_query ?? 'JEPA OR world model'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="arxiv-max" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '최대 건수', 'Max Results')}
              </label>
              <input
                id="arxiv-max"
                type="number"
                min={1}
                max={25}
                value={maxResults}
                onChange={(e) => setMaxResults(Math.min(25, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="arxiv-sort" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '정렬 기준', 'Sort By')}
              </label>
              <select
                id="arxiv-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'relevance' | 'submitted' | 'updated')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="relevance">{t(lang, '관련도순 (relevance)', 'Relevance')}</option>
                <option value="submitted">{t(lang, '최신 제출순 (submitted)', 'Submitted Date')}</option>
                <option value="updated">{t(lang, '최근 수정순 (updated)', 'Last Updated')}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="arxiv-cat-scope"
                  checked={useDomainCategories}
                  onChange={() => setUseDomainCategories(true)}
                />
                <span>
                  {t(lang, '분야 카테고리 제한', 'Domain categories')}{' '}
                  {activeDomainDef?.arxiv_categories?.length ? (
                    <span className="font-mono text-[11px] text-slate-500">
                      ({activeDomainDef.arxiv_categories.join(', ')})
                    </span>
                  ) : null}
                </span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="arxiv-cat-scope"
                  checked={!useDomainCategories}
                  onChange={() => setUseDomainCategories(false)}
                />
                <span>{t(lang, 'arXiv 전체 검색', 'All arXiv')}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {cooldownHint && (
                <span className="font-mono text-[11px] text-slate-400">
                  {t(lang, '다음 조회 가능', 'Next fetch')}: {formatDateTime(cooldownHint, lang)}
                </span>
              )}
              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500 disabled:opacity-50"
              >
                {searching ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                <span>{searching ? t(lang, 'arXiv 조회 중…', 'Searching arXiv…') : t(lang, 'arXiv 실시간 검색', 'Search arXiv Live')}</span>
              </button>
            </div>
          </div>
        </form>
      </Panel>

      {/* Offline Snapshots + Paper Cards + Local LLM Synthesizer */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Cached Snapshots History */}
        <div className="min-w-0 space-y-4 lg:col-span-4">
          <Panel
            title={t(lang, `오프라인 스냅샷 캐시 (${snapshots.length})`, `Offline Snapshot History (${snapshots.length})`)}
            subtitle={t(lang, '네트워크 없이 로컬에 저장된 조회 이력을 열람합니다.', 'Read-only local history including failed fetch attempts.')}
          >
            {snapshotsLoading ? (
              <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/50" />
            ) : snapshots.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title={t(lang, '캐시된 arXiv 스냅샷이 없습니다', 'No cached arXiv snapshots')}
                description={t(
                  lang,
                  '위 검색 패널에서 명시적으로 arXiv 조회를 실행하면 논문 메타데이터 스냅샷이 저장됩니다.',
                  'Run an explicit live arXiv search above to save an immutable paper metadata snapshot.',
                )}
              />
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap) => {
                  const active = snap.snapshot_id === selectedSnapshot?.snapshot_id
                  return (
                    <button
                      key={snap.snapshot_id}
                      type="button"
                      onClick={() => setSelectedSnapshotId(snap.snapshot_id)}
                      className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                        active
                          ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-500/30 dark:border-blue-500 dark:bg-blue-950/35'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {snap.snapshot_id}
                        </span>
                        <Badge tone={snap.status === 'ok' ? 'verified' : 'danger'}>
                          {snap.status === 'ok'
                            ? `${snap.paper_count} ${t(lang, '편', 'papers')}`
                            : snap.error ?? 'failed'}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 break-words font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {snap.query}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400">
                        <span>{snap.sort}</span>
                        <span>{formatDateTime(snap.fetched_at, lang)}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </Panel>

          {/* Local LLM Gap Synthesizer Form */}
          <Panel
            title={
              <span className="flex items-center gap-2 text-violet-700 dark:text-violet-300">
                <Bot className="h-4 w-4" />
                <span>{t(lang, '로컬 LLM 연구 공백 합성기', 'Local LLM Research-Gap Synthesizer')}</span>
              </span>
            }
            subtitle={t(
              lang,
              '선택된 캐시 스냅샷의 논문만을 근거로 미검증 연구 후보를 합성합니다.',
              'Synthesizes unverified proposals grounded strictly in the selected cached papers.',
            )}
          >
            <form onSubmit={handleSynthesize} className="space-y-3">
              {synthErr && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                >
                  {synthErr}
                </div>
              )}

              <div>
                <label htmlFor="synth-provider" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, '추론 제공자 (Provider)', 'Provider')}
                </label>
                <select
                  id="synth-provider"
                  value={synthProvider}
                  onChange={(e) => setSynthProvider(e.target.value as 'mock' | 'llama.cpp' | 'openai_compat')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="mock">mock (offline · USD 0)</option>
                  <option value="llama.cpp">llama.cpp (127.0.0.1:8080)</option>
                  <option value="openai_compat">
                    openai_compat ({lab?.provider_settings?.endpoint_url ?? 'configured endpoint'})
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="synth-model" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, '모델 (선택)', 'Model (Optional)')}
                </label>
                <input
                  id="synth-model"
                  value={synthProvider === 'mock' ? '' : synthModel}
                  onChange={(e) => setSynthModel(e.target.value)}
                  disabled={synthProvider === 'mock'}
                  placeholder={defaultModelPlaceholder}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div>
                <label htmlFor="synth-focus" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, '연구 초점 지시 (선택)', 'Research Focus (Optional)')}
                </label>
                <textarea
                  id="synth-focus"
                  rows={2}
                  maxLength={1000}
                  value={synthFocus}
                  onChange={(e) => setSynthFocus(e.target.value)}
                  placeholder={t(
                    lang,
                    '예: 잠재 공간 예측 손실과 픽셀 복원 손실의 보류 롤아웃 성능 비교',
                    'Compare latent prediction losses vs pixel reconstruction on held-out rollouts',
                  )}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs leading-5 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div>
                <label htmlFor="synth-actor" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, '요청 연구자 (Actor)', 'Actor')}
                </label>
                <input
                  id="synth-actor"
                  required
                  value={synthActor}
                  onChange={(e) => setSynthActor(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                {selectedSnapshot && selectedSnapshot.status === 'ok' ? (
                  <>
                    <span className="font-mono font-semibold">{selectedSnapshot.snapshot_id}</span> ·{' '}
                    {t(
                      lang,
                      `선택 논문 ${selectedArxivIds.length} / ${selectedSnapshot.papers.length}편`,
                      `${selectedArxivIds.length} / ${selectedSnapshot.papers.length} papers selected`,
                    )}
                  </>
                ) : (
                  t(lang, '합성하려면 정상(ok) 상태의 캐시 스냅샷을 선택하세요.', 'Select an OK cached snapshot to synthesize.')
                )}
              </div>

              <button
                type="submit"
                disabled={
                  synthesizing ||
                  !selectedSnapshot ||
                  selectedSnapshot.status !== 'ok' ||
                  selectedArxivIds.length === 0
                }
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {synthesizing
                    ? t(lang, '연구 후보 합성 중…', 'Synthesizing…')
                    : t(lang, '연구 후보 합성', 'Synthesize Research Gaps')}
                </span>
              </button>
            </form>

            {/* Latest Run Receipt */}
            {lastRun && (
              <div className="mt-4 space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3 text-xs dark:border-violet-900/60 dark:bg-violet-950/25">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-violet-900 dark:text-violet-200">
                    {t(lang, '최근 합성 실행 영수증', 'Latest Synthesis Receipt')}
                  </span>
                  <Badge tone={statusTone(lastRun.status)}>{statusName(lastRun.status, lang)}</Badge>
                </div>
                <dl className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  <div>
                    <dt className="text-[10px] text-slate-400">Provider / Model</dt>
                    <dd className="truncate">{lastRun.provider} · {lastRun.model}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">{t(lang, '소요 시간', 'Duration')}</dt>
                    <dd>{lastRun.duration_ms != null ? `${lastRun.duration_ms} ms` : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">{t(lang, '토큰 (입/출)', 'Tokens (in/out)')}</dt>
                    <dd>
                      {lastRun.usage?.input_tokens ?? t(lang, '미확인', 'Unknown')} /{' '}
                      {lastRun.usage?.output_tokens ?? t(lang, '미확인', 'Unknown')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">{t(lang, '비용', 'Cost')}</dt>
                    <dd>
                      {lastRun.usage?.cost_usd != null
                        ? `USD ${lastRun.usage.cost_usd}`
                        : t(lang, '미확인', 'Unknown')}
                    </dd>
                  </div>
                </dl>
                {lastRun.error_code && (
                  <div className="rounded bg-rose-100/80 px-2 py-1 font-mono text-[11px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                    error_code: {lastRun.error_code}
                  </div>
                )}
                {lastRun.rejected.length > 0 && (
                  <div className="rounded bg-amber-100/80 px-2 py-1.5 text-[11px] text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                    {t(lang, `거부된 제안 ${lastRun.rejected.length}건`, `${lastRun.rejected.length} proposal(s) rejected`)}:{' '}
                    {lastRun.rejected.map((r) => `${r.title} (${r.reason})`).join('; ')}
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>

        {/* Right: Selected Snapshot Paper Cards */}
        <div className="min-w-0 lg:col-span-8">
          <Panel
            title={
              selectedSnapshot ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{t(lang, '스냅샷 논문 목록', 'Snapshot Paper Cards')}</span>
                  <span className="font-mono text-xs text-slate-400">{selectedSnapshot.snapshot_id}</span>
                  <Badge tone={selectedSnapshot.status === 'ok' ? 'verified' : 'danger'}>
                    {selectedSnapshot.status === 'ok' ? 'OK' : selectedSnapshot.error ?? 'failed'}
                  </Badge>
                </div>
              ) : (
                t(lang, '스냅샷 논문 목록', 'Snapshot Paper Cards')
              )
            }
            subtitle={
              selectedSnapshot
                ? `${t(lang, '조회 시각', 'Fetched')}: ${formatDateTime(selectedSnapshot.fetched_at, lang)} · ${selectedSnapshot.search_query}`
                : t(lang, '좌측에서 스냅샷을 선택해 논문 메타데이터를 확인하세요.', 'Select a snapshot on the left to inspect paper metadata.')
            }
            action={
              selectedSnapshot && selectedSnapshot.papers.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedArxivIds(selectedSnapshot.papers.map((p) => p.arxiv_id))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {t(lang, '전체 선택', 'Select All')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedArxivIds([])}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {t(lang, '선택 해제', 'Clear')}
                  </button>
                </div>
              ) : undefined
            }
          >
            {!selectedSnapshot ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title={t(lang, '선택된 스냅샷이 없습니다', 'No snapshot selected')}
                description={t(
                  lang,
                  'arXiv 검색을 실행하거나 캐시 목록에서 스냅샷을 선택하세요.',
                  'Run an arXiv search or choose a cached snapshot from the history list.',
                )}
              />
            ) : selectedSnapshot.status === 'failed' ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                <div className="font-semibold">
                  {t(lang, '실패한 arXiv 조회 시도', 'Failed arXiv Fetch Attempt')}:{' '}
                  <span className="font-mono">{selectedSnapshot.error}</span>
                </div>
                <p className="mt-1">
                  {t(
                    lang,
                    '실패 기록도 감사 추적을 위해 보존되며, 합성 입력으로는 사용할 수 없습니다.',
                    'Failed attempts are preserved immutably for audit transparency and cannot be used as synthesis inputs.',
                  )}
                </p>
              </div>
            ) : selectedSnapshot.papers.length === 0 ? (
              <EmptyState
                icon={<Search className="h-5 w-5" />}
                title={t(lang, '이 스냅샷에 반환된 논문이 없습니다', 'No papers returned in this snapshot')}
                description={t(lang, '검색어를 완화하거나 전체 arXiv 범위를 선택해 다시 조회해 보세요.', 'Broaden the query or toggle All arXiv and run a new search.')}
              />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  {selectedSnapshot.sha256 && <HashChip hash={selectedSnapshot.sha256} label="PAPERS SHA-256" />}
                  {selectedSnapshot.total_results != null && (
                    <span className="font-mono">
                      total_results: {selectedSnapshot.total_results.toLocaleString()}
                    </span>
                  )}
                  <Badge tone="neutral">{selectedSnapshot.verification}</Badge>
                </div>

                {selectedSnapshot.papers.map((paper) => {
                  const checked = selectedArxivIds.includes(paper.arxiv_id)
                  const expanded = Boolean(expandedAbstracts[paper.arxiv_id])
                  return (
                    <div
                      key={paper.arxiv_id}
                      className={`rounded-xl border p-4 text-xs transition ${
                        checked
                          ? 'border-blue-300 bg-blue-50/25 dark:border-blue-800/80 dark:bg-blue-950/20'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/40'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => togglePaper(paper.arxiv_id)}
                          aria-pressed={checked}
                          aria-label={`Select paper ${paper.arxiv_id}`}
                          className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400"
                        >
                          {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-400" />}
                        </button>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone="info" className="font-mono">
                                arXiv:{paper.arxiv_id}{paper.version ?? ''}
                              </Badge>
                              {paper.published && (
                                <span className="font-mono text-[11px] text-slate-400">{paper.published}</span>
                              )}
                              {paper.categories.slice(0, 4).map((cat) => (
                                <Badge key={cat} tone="neutral" className="font-mono text-[10px]">
                                  {cat}
                                </Badge>
                              ))}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {safeHttpsUrl(paper.url) && (
                                <a
                                  href={safeHttpsUrl(paper.url)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                                >
                                  <span>arXiv abs</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              {safeHttpsUrl(paper.pdf_url) && (
                                <a
                                  href={safeHttpsUrl(paper.pdf_url)!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:underline dark:text-slate-300"
                                >
                                  <span>PDF</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          {/* Pure React escaped text — never dangerouslySetInnerHTML */}
                          <h4 className="break-words text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                            {paper.title}
                          </h4>

                          <div className="break-words text-[11px] text-slate-500 dark:text-slate-400">
                            {paper.authors.slice(0, 8).join(', ')}
                            {paper.author_count > 8 ? ` (+${paper.author_count - 8})` : ''}
                          </div>

                          {paper.summary && (
                            <div>
                              <p
                                className={`break-words leading-5 text-slate-600 dark:text-slate-300 ${
                                  expanded ? '' : 'line-clamp-2'
                                }`}
                              >
                                {paper.summary}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAbstracts((prev) => ({
                                    ...prev,
                                    [paper.arxiv_id]: !prev[paper.arxiv_id],
                                  }))
                                }
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                              >
                                {expanded ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" />
                                    <span>{t(lang, '초록 접기', 'Collapse abstract')}</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" />
                                    <span>{t(lang, '초록 전체 보기', 'Expand abstract')}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* Synthesized Candidates Review Queue */}
      <Panel
        title={
          <span className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <span>
              {t(
                lang,
                `LLM 합성 연구 후보 검토 대기열 (${synthItems.length})`,
                `Synthesized Candidates Review Queue (${synthItems.length})`,
              )}
            </span>
          </span>
        }
        subtitle={t(
          lang,
          '모든 합성 후보는 미검증 모델 제안입니다. 원문 arXiv 인용과 4가지 연구자 직접 확인을 거쳐야 G1 프로젝트로 개설할 수 있습니다.',
          'Every synthesized candidate is an unverified LLM proposal. Opening a G1 project requires verifying cited arXiv papers and completing all 4 written investigator checks.',
        )}
      >
        {synthLoading ? (
          <div className="h-44 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
        ) : synthItems.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-5 w-5" />}
            title={t(lang, '아직 합성된 연구 후보가 없습니다', 'No synthesized candidates yet')}
            description={t(
              lang,
              '위에서 캐시된 arXiv 스냅샷을 선택하고 로컬 LLM 합성기(또는 오프라인 mock)를 실행해 연구 공백 후보를 생성하세요.',
              'Select a cached arXiv snapshot above and run the local LLM synthesizer (or offline mock) to generate grounded proposals.',
            )}
          />
        ) : (
          <div className="space-y-4">
            {synthItems.map((cand) => {
              const paperById = new Map((cand.source_papers ?? []).map((p) => [p.arxiv_id, p]))
              const triageStatus = cand.triage_status ?? 'unreviewed'
              const triageHistory = cand.triage_history ?? []
              return (
                <article
                  key={cand.id}
                  className="space-y-4 rounded-xl border border-amber-200/90 bg-white p-4 shadow-xs dark:border-amber-900/60 dark:bg-slate-900/40"
                >
                  {/* Top Badges & Action Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone="attention"
                          className="max-w-full whitespace-normal break-words border-amber-400 font-bold tracking-wide"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>{t(lang, '미검증 LLM 제안', 'UNVERIFIED LLM PROPOSAL')}</span>
                        </Badge>
                        <Badge tone="agent">{cand.provider} · {cand.model}</Badge>
                        <Badge tone="neutral" className="max-w-full whitespace-normal break-words">
                          {domainName(cand.domain, lang, registry)}
                        </Badge>
                        <Badge tone={statusTone(triageStatus)}>{statusName(triageStatus, lang)}</Badge>
                        <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                          {cand.score}/100
                        </span>
                      </div>
                      <h3 className="break-words text-base font-bold text-slate-900 dark:text-white">
                        {cand.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                        <span>{cand.id}</span>
                        <span>· {cand.snapshot_id}</span>
                        <span>· {formatDateTime(cand.created_at, lang)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSynthCandidate(cand)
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
                          setActiveSynthCandidate(cand)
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
                          setActiveSynthCandidate(cand)
                          setModalErr(null)
                          setReason('')
                          setChecks({ source: '', novelty: '', data_rights: '', validation: '' })
                          setAcceptOpen(true)
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-500"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t(lang, '수락 → G1 프로젝트 개설', 'Accept → Open Project (G1)')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Conspicuous Ungrounded Citations Warning */}
                  {cand.ungrounded_citations.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50/90 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <div className="min-w-0 break-words">
                        <strong>
                          {t(
                            lang,
                            `미검증·환각 인용 ${cand.ungrounded_citations.length}건 자동 제거됨:`,
                            `${cand.ungrounded_citations.length} Ungrounded Citation(s) Stripped:`,
                          )}
                        </strong>{' '}
                        <span className="font-mono">{cand.ungrounded_citations.join(', ')}</span>
                      </div>
                    </div>
                  )}

                  {/* Question */}
                  <div className="rounded-lg border border-blue-200/70 bg-blue-50/40 p-3 text-xs leading-5 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/25 dark:text-slate-200">
                    <strong className="mr-1.5 text-blue-700 dark:text-blue-300">
                      {t(lang, '제안 연구 질문:', 'Proposed Question:')}
                    </strong>
                    {cand.question}
                  </div>

                  {/* Details Grid */}
                  <div className="grid gap-3 text-xs sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t(lang, '요약', 'Summary')}
                      </div>
                      <p className="break-words leading-5 text-slate-600 dark:text-slate-300">{cand.summary}</p>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t(lang, '지적된 공백', 'Known Gap')}
                      </div>
                      <p className="break-words leading-5 text-slate-600 dark:text-slate-300">{cand.known_gap}</p>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t(lang, '제안 검증 계획', 'Proposed Validation')}
                      </div>
                      <p className="break-words leading-5 text-slate-700 dark:text-slate-200">{cand.validation}</p>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                        {t(lang, '불확실성 및 한계', 'Uncertainty & Limitations')}
                      </div>
                      <p className="break-words leading-5 text-slate-600 dark:text-slate-300">{cand.uncertainty}</p>
                    </div>
                  </div>

                  {/* Verified Cited arXiv Papers */}
                  <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {t(lang, '스냅샷 검증 인용 논문 (Verified Cited Papers)', 'Verified Snapshot Citations')} ({cand.cited_arxiv_ids.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {cand.cited_arxiv_ids.map((cid) => {
                        const paper = paperById.get(cid)
                        const href = safeHttpsUrl(paper?.url ?? `https://arxiv.org/abs/${encodeURIComponent(cid)}`)
                        return href ? (
                          <a
                            key={cid}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs text-emerald-900 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                          >
                            <span className="shrink-0 font-mono font-semibold">arXiv:{cid}</span>
                            {paper?.title && <span className="truncate">{paper.title}</span>}
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span
                            key={cid}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                          >
                            <span className="shrink-0 font-mono font-semibold">arXiv:{cid}</span>
                            {paper?.title && <span className="truncate">{paper.title}</span>}
                          </span>
                        )
                      })}
                    </div>
                  </div>

                  {/* Feasibility Rubric + Digest */}
                  <div className="grid gap-4 border-t border-slate-100 pt-3 dark:border-slate-800 lg:grid-cols-12">
                    <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 lg:col-span-8">
                      <FeasibilityChart criteria={cand.suggested_criteria} score={cand.score} lang={lang} />
                    </div>
                    <div className="flex min-w-0 flex-col justify-between gap-2 lg:col-span-4">
                      <div className="space-y-1.5">
                        <HashChip hash={cand.sha256} label="CANDIDATE SHA" />
                        <HashChip hash={cand.snapshot_sha256} label="SNAPSHOT SHA" />
                      </div>
                      {cand.linked_project_ids && cand.linked_project_ids.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {t(lang, '개설된 연구', 'Linked Studies')}
                          </div>
                          {cand.linked_project_ids.map((pid) => (
                            <Link
                              key={pid}
                              to={`/projects/${pid}`}
                              className="block font-mono text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {pid} →
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Triage History */}
                  {triageHistory.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t(lang, '트리아지 이력', 'Triage History')} (rev {cand.triage_revision ?? triageHistory.length})
                      </div>
                      {triageHistory.map((entry) => (
                        <div
                          key={entry.revision}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/50"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={statusTone(entry.decision)}>{statusName(entry.decision, lang)}</Badge>
                            <span className="font-mono text-[11px] text-slate-500">
                              r{entry.revision} · {entry.actor}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">— {entry.rationale}</span>
                          </div>
                          {entry.project_id && (
                            <Link
                              to={`/projects/${entry.project_id}`}
                              className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {t(lang, '프로젝트 열기 →', 'Open study →')}
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}

        {/* Recent Synthesis Runs Log */}
        {synthRuns.length > 0 && (
          <details className="mt-5 rounded-xl border border-slate-200 dark:border-slate-800">
            <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(lang, `최근 합성 실행 이력 보기 (${synthRuns.length})`, `Recent Synthesis Runs (${synthRuns.length})`)}
            </summary>
            <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-50/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60">
                  <tr>
                    <th className="px-4 py-2">{t(lang, '상태', 'Status')}</th>
                    <th className="px-3 py-2">{t(lang, '제공자 · 모델', 'Provider / Model')}</th>
                    <th className="px-3 py-2">{t(lang, '스냅샷', 'Snapshot')}</th>
                    <th className="px-3 py-2">{t(lang, '후보 / 거부', 'Proposals / Rejected')}</th>
                    <th className="px-3 py-2">{t(lang, '소요 시간', 'Duration')}</th>
                    <th className="px-4 py-2 text-right">{t(lang, '시각', 'Finished')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {synthRuns.map((run) => (
                    <tr key={run.request_id}>
                      <td className="px-4 py-2">
                        <Badge tone={statusTone(run.status)}>{run.error_code ?? statusName(run.status, lang)}</Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">{run.provider} · {run.model}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">{run.snapshot_id}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {run.candidate_ids.length} / {run.rejected.length}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {run.duration_ms != null ? `${run.duration_ms} ms` : '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-[10px] text-slate-400">
                        {formatDateTime(run.finished_at, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </Panel>

      {/* Accept Synthesized Candidate Modal */}
      <Modal
        open={acceptOpen && !!activeSynthCandidate}
        onClose={() => setAcceptOpen(false)}
        title={t(lang, '합성 연구 후보 수락 및 G1 프로젝트 개설', 'Accept Synthesized Proposal & Open G1 Study')}
        subtitle={
          activeSynthCandidate
            ? `${activeSynthCandidate.id} · triage rev ${activeSynthCandidate.triage_revision ?? 0}`
            : ''
        }
      >
        <form onSubmit={handleSynthAccept} className="space-y-3.5">
          {modalErr && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {modalErr}
            </div>
          )}
          <div className="rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            {t(
              lang,
              '미검증 LLM 제안입니다. 아래 4가지 연구자 직접 확인 소견을 기록해야 G1 프로젝트가 개설됩니다.',
              'This is an UNVERIFIED LLM PROPOSAL. Record your own verification across all four required checks to open a G1 project.',
            )}
          </div>
          {(
            [
              ['source', t(lang, '1. 인용 arXiv 원문 확인 (Source)', '1. Primary Source Check (arXiv)')],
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
                placeholder={t(lang, '직접 확인한 근거를 입력하세요…', 'Record your verification note…')}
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
              disabled={modalSubmitting}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {modalSubmitting
                ? t(lang, '처리 중…', 'Saving…')
                : t(lang, '채택 및 G1 프로젝트 개설', 'Accept & Open Project')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Defer / Decline Synthesized Candidate Modal */}
      <Modal
        open={!!triageOpen && !!activeSynthCandidate}
        onClose={() => setTriageOpen(null)}
        title={
          triageOpen === 'deferred'
            ? t(lang, '합성 후보 보류 기록', 'Defer Synthesized Proposal')
            : t(lang, '합성 후보 기각 기록', 'Decline Synthesized Proposal')
        }
        subtitle={
          activeSynthCandidate
            ? `${activeSynthCandidate.id} · triage rev ${activeSynthCandidate.triage_revision ?? 0}`
            : ''
        }
      >
        <form onSubmit={handleSynthTriage} className="space-y-4">
          {modalErr && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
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
              disabled={modalSubmitting}
              className={`rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                triageOpen === 'declined' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-amber-600 hover:bg-amber-500'
              }`}
            >
              {modalSubmitting ? t(lang, '기록 중…', 'Saving…') : t(lang, '결정 기록', 'Record Decision')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
