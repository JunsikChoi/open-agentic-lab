import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  Compass,
  Cpu,
  Database,
  FolderKanban,
  Languages,
  LayoutDashboard,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react'
import { fetchDiscovery } from '../api'
import { useLab } from '../context/LabContext'
import { domainName, stageName, t } from '../i18n'
import type { EnrichedCandidate } from '../types'

interface PaletteItem {
  id: string
  group: 'project' | 'candidate' | 'page' | 'action'
  title: string
  subtitle?: string
  keywords: string
  icon: React.ReactNode
  run: () => void
}

export function CommandPalette({
  open,
  onClose,
  onOpenCreateProject,
}: {
  open: boolean
  onClose: () => void
  onOpenCreateProject: () => void
}) {
  const { lang, setLang, theme, toggleTheme, workspace, refreshAll } = useLab()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [candidates, setCandidates] = useState<EnrichedCandidate[]>([])
  const [loadedCandidates, setLoadedCandidates] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const prevFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      prevFocusRef.current = document.activeElement as HTMLElement | null
      setQuery('')
      setActiveIndex(0)
      const timer = window.setTimeout(() => inputRef.current?.focus(), 10)
      return () => {
        window.clearTimeout(timer)
      }
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false
      prevFocusRef.current?.focus?.()
      prevFocusRef.current = null
    }
  }, [open])

  useEffect(() => {
    if (!open || loadedCandidates) return
    let cancelled = false
    fetchDiscovery()
      .then((res) => {
        if (cancelled) return
        setCandidates(res.items)
        setLoadedCandidates(true)
      })
      .catch(() => {
        // Non-fatal: palette still searches pages, projects, and actions
      })
    return () => {
      cancelled = true
    }
  }, [open, loadedCandidates])

  const allItems = useMemo<PaletteItem[]>(() => {
    const pages: PaletteItem[] = [
      {
        id: 'page-home',
        group: 'page',
        title: t(lang, '작업공간 (Workspace)', 'Workspace Overview'),
        subtitle: '/',
        keywords: 'workspace home overview 작업공간 홈',
        icon: <LayoutDashboard className="h-4 w-4 text-blue-500" />,
        run: () => navigate('/'),
      },
      {
        id: 'page-discover',
        group: 'page',
        title: t(lang, '후보 탐색 (Discovery)', 'Discovery & Candidate Triage'),
        subtitle: '/discover',
        keywords: 'discover candidates crossref triage arxiv llm domains 후보 탐색 카탈로그 논문',
        icon: <Compass className="h-4 w-4 text-blue-500" />,
        run: () => navigate('/discover'),
      },
      {
        id: 'page-discover-arxiv',
        group: 'page',
        title: t(lang, 'arXiv 논문 · LLM 연구 탐색', 'arXiv & LLM Gap Discovery'),
        subtitle: '/discover?tab=arxiv',
        keywords: 'arxiv papers synthesize llm gap world models jepa 논문 연구 후보 합성',
        icon: <Sparkles className="h-4 w-4 text-violet-500" />,
        run: () => navigate('/discover?tab=arxiv'),
      },
      {
        id: 'page-discover-domains',
        group: 'page',
        title: t(lang, '연구 분야 관리 (Custom Domains)', 'Custom Domains Manager'),
        subtitle: '/discover?tab=domains',
        keywords: 'domains custom presets world_models jepa 연구 분야 등록 프리셋',
        icon: <Compass className="h-4 w-4 text-emerald-500" />,
        run: () => navigate('/discover?tab=domains'),
      },
      {
        id: 'page-projects',
        group: 'page',
        title: t(lang, '연구 프로젝트 (Projects)', 'Research Projects'),
        subtitle: '/projects',
        keywords: 'projects studies registry 연구 프로젝트 목록',
        icon: <FolderKanban className="h-4 w-4 text-blue-500" />,
        run: () => navigate('/projects'),
      },
      {
        id: 'page-reviews',
        group: 'page',
        title: t(lang, '승인 대기열 (Reviews)', 'Reviews & Approval Queue'),
        subtitle: '/reviews',
        keywords: 'reviews approvals gates queue 승인 대기열 게이트',
        icon: <ShieldCheck className="h-4 w-4 text-amber-500" />,
        run: () => navigate('/reviews'),
      },
      {
        id: 'page-inputs',
        group: 'page',
        title: t(lang, '관측 · 입력 자료 (Inputs)', 'Inputs & Dataset Manifests'),
        subtitle: '/inputs',
        keywords: 'inputs data camels manifest sha256 관측 자료 데이터',
        icon: <Database className="h-4 w-4 text-emerald-500" />,
        run: () => navigate('/inputs'),
      },
      {
        id: 'page-runs',
        group: 'page',
        title: t(lang, '실행 · 에이전트 (Runs)', 'Analysis & Agent Runs'),
        subtitle: '/runs',
        keywords: 'runs telemetry agent provider llama 실행 에이전트',
        icon: <Cpu className="h-4 w-4 text-violet-500" />,
        run: () => navigate('/runs'),
      },
      {
        id: 'page-activity',
        group: 'page',
        title: t(lang, '감사 로그 (Audit Log)', 'Lab Audit Log'),
        subtitle: '/activity',
        keywords: 'activity audit log journal immutable 감사 로그',
        icon: <Activity className="h-4 w-4 text-slate-500" />,
        run: () => navigate('/activity'),
      },
      {
        id: 'page-settings',
        group: 'page',
        title: t(lang, '연구소 설정 (Settings)', 'Settings & Operational Status'),
        subtitle: '/settings',
        keywords: 'settings config actor llama storage 설정 환경',
        icon: <Settings className="h-4 w-4 text-slate-500" />,
        run: () => navigate('/settings'),
      },
    ]

    const projects: PaletteItem[] = (workspace?.projects ?? []).map((p) => ({
      id: `proj-${p.id}`,
      group: 'project',
      title: p.title,
      subtitle: `${domainName(p.domain, lang)} · ${stageName(p.stage, lang)} · r${p.revision}`,
      keywords: `${p.id} ${p.title} ${p.question} ${p.domain} ${p.stage}`,
      icon: <FolderKanban className="h-4 w-4 text-emerald-500" />,
      run: () => navigate(`/projects/${p.id}`),
    }))

    const candItems: PaletteItem[] = candidates.map((c) => ({
      id: `cand-${c.id}`,
      group: 'candidate',
      title: c.localized[lang].title,
      subtitle: `${domainName(c.domain, lang)} · ${c.score}/100 · ${c.id}`,
      keywords: `${c.id} ${c.title} ${c.localized.ko.title} ${c.localized.en.title} ${c.domain} ${c.source_id}`,
      icon: <Sparkles className="h-4 w-4 text-cyan-500" />,
      run: () => navigate(`/discover?candidate=${encodeURIComponent(c.id)}`),
    }))

    const actions: PaletteItem[] = [
      {
        id: 'act-new-project',
        group: 'action',
        title: t(lang, '새 연구 프로젝트 개설', 'Open a New Research Study'),
        subtitle: t(lang, '모달 열기', 'Open creation modal'),
        keywords: 'new create study project 새 프로젝트 생성',
        icon: <Plus className="h-4 w-4 text-blue-600" />,
        run: () => onOpenCreateProject(),
      },
      {
        id: 'act-theme',
        group: 'action',
        title:
          theme === 'dark'
            ? t(lang, '라이트 테마로 전환', 'Switch to Light Theme')
            : t(lang, '다크 테마로 전환', 'Switch to Dark Theme'),
        subtitle: theme === 'dark' ? 'Light mode' : 'Dark mode',
        keywords: 'theme dark light appearance 테마 다크 라이트',
        icon: theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />,
        run: () => toggleTheme(),
      },
      {
        id: 'act-lang',
        group: 'action',
        title: lang === 'ko' ? 'Switch Language to English (EN)' : '언어를 한국어로 전환 (KO)',
        subtitle: lang === 'ko' ? 'ko → en' : 'en → ko',
        keywords: 'language korean english ko en 언어 한국어 영어',
        icon: <Languages className="h-4 w-4 text-violet-500" />,
        run: () => setLang(lang === 'ko' ? 'en' : 'ko'),
      },
      {
        id: 'act-sync',
        group: 'action',
        title: t(lang, '최신 커밋 상태 다시 불러오기', 'Reload Latest Committed State'),
        subtitle: 'Sync API',
        keywords: 'refresh reload sync 새로고침 동기화',
        icon: <RefreshCw className="h-4 w-4 text-emerald-500" />,
        run: () => {
          void refreshAll()
        },
      },
    ]

    return [...projects, ...candItems, ...pages, ...actions]
  }, [workspace?.projects, candidates, lang, theme, navigate, onOpenCreateProject, toggleTheme, setLang, refreshAll])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.keywords.toLowerCase().includes(q),
    )
  }, [allItems, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  if (!open) return null

  const execute = (item: PaletteItem | undefined) => {
    if (!item) return
    onClose()
    item.run()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      execute(filtered[activeIndex])
    }
  }

  const groupLabel: Record<PaletteItem['group'], string> = {
    project: t(lang, '연구 프로젝트', 'Projects'),
    candidate: t(lang, '후보 질문', 'Candidates'),
    page: t(lang, '화면 이동', 'Navigation'),
    action: t(lang, '빠른 실행', 'Quick Actions'),
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, '빠른 검색 및 명령 팔레트', 'Quick Search & Command Palette')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0f172a]">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              lang,
              '프로젝트, 후보 질문, 페이지 또는 작업 검색…',
              'Jump to project, candidate brief, page or action…',
            )}
            aria-label={t(lang, '명령 팔레트 검색', 'Search command palette')}
            className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none dark:text-slate-100"
          />
          <kbd className="hidden rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 sm:inline">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2" role="listbox">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {t(lang, '일치하는 프로젝트, 후보 또는 명령이 없습니다.', 'No matching projects, candidates or commands.')}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const prev = idx > 0 ? filtered[idx - 1] : null
              const showGroup = !prev || prev.group !== item.group
              const active = idx === activeIndex
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="px-3 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 first:pt-1">
                      {groupLabel[item.group]}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => execute(item)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-blue-50 text-blue-950 dark:bg-blue-500/20 dark:text-blue-100'
                        : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate font-medium">{item.title}</span>
                    </span>
                    {item.subtitle && (
                      <span className="shrink-0 truncate font-mono text-[10px] text-slate-400 max-w-[42%]">
                        {item.subtitle}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[10px] text-slate-400 dark:border-slate-800 dark:bg-slate-900/50">
          <span>
            {t(lang, '↑↓ 이동 · Enter 실행 · Esc 닫기', '↑↓ navigate · Enter select · Esc close')}
          </span>
          <span className="font-mono">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  )
}
