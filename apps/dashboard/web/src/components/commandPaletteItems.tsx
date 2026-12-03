import type { ReactNode } from 'react'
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
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react'
import { domainName, stageName, t } from '../i18n'
import type { EnrichedCandidate, Lang, WorkspaceSnapshot } from '../types'

export type PaletteGroup = 'project' | 'candidate' | 'page' | 'action'

export interface PaletteItem {
  id: string
  group: PaletteGroup
  title: string
  subtitle?: string
  keywords: string
  icon: ReactNode
  run: () => void
}

export interface PaletteItemDeps {
  lang: Lang
  theme: 'light' | 'dark'
  projects: WorkspaceSnapshot['projects']
  candidates: EnrichedCandidate[]
  navigate: (to: string) => void
  onOpenCreateProject: () => void
  toggleTheme: () => void
  setLang: (lang: Lang) => void
  refreshAll: () => Promise<void>
}

const ICON = 'h-4 w-4'

interface PageSpec {
  id: string
  to: string
  ko: string
  en: string
  keywords: string
  icon: ReactNode
}

const PAGES: PageSpec[] = [
  { id: 'page-home', to: '/', ko: '작업공간 (Workspace)', en: 'Workspace Overview', keywords: 'workspace home overview 작업공간 홈', icon: <LayoutDashboard className={`${ICON} text-accent`} /> },
  { id: 'page-discover', to: '/discover', ko: '후보 탐색 (Discovery)', en: 'Discovery & Candidate Triage', keywords: 'discover candidates crossref triage arxiv llm domains 후보 탐색 카탈로그 논문', icon: <Compass className={`${ICON} text-accent`} /> },
  { id: 'page-discover-arxiv', to: '/discover?tab=arxiv', ko: 'arXiv 논문 · LLM 연구 탐색', en: 'arXiv & LLM Gap Discovery', keywords: 'arxiv papers synthesize llm gap world models jepa 논문 연구 후보 합성', icon: <Sparkles className={`${ICON} text-fg-muted`} /> },
  { id: 'page-discover-domains', to: '/discover?tab=domains', ko: '연구 분야 관리 (Custom Domains)', en: 'Custom Domains Manager', keywords: 'domains custom presets world_models jepa 연구 분야 등록 프리셋', icon: <Compass className={`${ICON} text-fg-muted`} /> },
  { id: 'page-projects', to: '/projects', ko: '연구 프로젝트 (Projects)', en: 'Research Projects', keywords: 'projects studies registry 연구 프로젝트 목록', icon: <FolderKanban className={`${ICON} text-accent`} /> },
  { id: 'page-reviews', to: '/reviews', ko: '승인 대기열 (Reviews)', en: 'Reviews & Approval Queue', keywords: 'reviews approvals gates queue 승인 대기열 게이트', icon: <ShieldCheck className={`${ICON} text-intent-attention-fg`} /> },
  { id: 'page-inputs', to: '/inputs', ko: '관측 · 입력 자료 (Inputs)', en: 'Inputs & Dataset Manifests', keywords: 'inputs data camels manifest sha256 관측 자료 데이터', icon: <Database className={`${ICON} text-fg-muted`} /> },
  { id: 'page-runs', to: '/runs', ko: '실행 · 에이전트 (Runs)', en: 'Analysis & Agent Runs', keywords: 'runs telemetry agent provider llama 실행 에이전트', icon: <Cpu className={`${ICON} text-fg-muted`} /> },
  { id: 'page-activity', to: '/activity', ko: '감사 로그 (Audit Log)', en: 'Lab Audit Log', keywords: 'activity audit log journal immutable 감사 로그', icon: <Activity className={`${ICON} text-fg-muted`} /> },
  { id: 'page-settings', to: '/settings', ko: '연구소 설정 (Settings)', en: 'Settings & Operational Status', keywords: 'settings config actor llama storage 설정 환경', icon: <Settings className={`${ICON} text-fg-muted`} /> },
]

/** Builds the ordered palette catalogue: projects, candidate briefs, pages, then quick actions. */
export function buildPaletteItems(deps: PaletteItemDeps): PaletteItem[] {
  const { lang, theme, navigate } = deps

  const projects: PaletteItem[] = deps.projects.map((p) => ({
    id: `proj-${p.id}`,
    group: 'project',
    title: p.title,
    subtitle: `${domainName(p.domain, lang)} · ${stageName(p.stage, lang)} · r${p.revision}`,
    keywords: `${p.id} ${p.title} ${p.question} ${p.domain} ${p.stage}`,
    icon: <FolderKanban className={`${ICON} text-fg-muted`} />,
    run: () => navigate(`/projects/${p.id}`),
  }))

  const candidates: PaletteItem[] = deps.candidates.map((c) => ({
    id: `cand-${c.id}`,
    group: 'candidate',
    title: c.localized[lang].title,
    subtitle: `${domainName(c.domain, lang)} · ${c.score}/100 · ${c.id}`,
    keywords: `${c.id} ${c.title} ${c.localized.ko.title} ${c.localized.en.title} ${c.domain} ${c.source_id}`,
    icon: <Sparkles className={`${ICON} text-fg-muted`} />,
    run: () => navigate(`/discover?candidate=${encodeURIComponent(c.id)}`),
  }))

  const pages: PaletteItem[] = PAGES.map((page) => ({
    id: page.id,
    group: 'page',
    title: t(lang, page.ko, page.en),
    subtitle: page.to,
    keywords: page.keywords,
    icon: page.icon,
    run: () => navigate(page.to),
  }))

  const actions: PaletteItem[] = [
    {
      id: 'act-new-project',
      group: 'action',
      title: t(lang, '새 연구 프로젝트 개설', 'Open a New Research Study'),
      subtitle: t(lang, '모달 열기', 'Open creation modal'),
      keywords: 'new create study project 새 프로젝트 생성',
      icon: <Plus className={`${ICON} text-accent`} />,
      run: () => deps.onOpenCreateProject(),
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
      icon: theme === 'dark' ? <Sun className={`${ICON} text-fg-muted`} /> : <Moon className={`${ICON} text-fg-muted`} />,
      run: () => deps.toggleTheme(),
    },
    {
      id: 'act-lang',
      group: 'action',
      title: lang === 'ko' ? 'Switch Language to English (EN)' : '언어를 한국어로 전환 (KO)',
      subtitle: lang === 'ko' ? 'ko → en' : 'en → ko',
      keywords: 'language korean english ko en 언어 한국어 영어',
      icon: <Languages className={`${ICON} text-fg-muted`} />,
      run: () => deps.setLang(lang === 'ko' ? 'en' : 'ko'),
    },
    {
      id: 'act-sync',
      group: 'action',
      title: t(lang, '최신 커밋 상태 다시 불러오기', 'Reload Latest Committed State'),
      subtitle: 'Sync API',
      keywords: 'refresh reload sync 새로고침 동기화',
      icon: <RefreshCw className={`${ICON} text-fg-muted`} />,
      run: () => {
        void deps.refreshAll()
      },
    },
  ]

  return [...projects, ...candidates, ...pages, ...actions]
}

export function filterPaletteItems(items: PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      (item.subtitle?.toLowerCase().includes(q) ?? false) ||
      item.keywords.toLowerCase().includes(q),
  )
}
