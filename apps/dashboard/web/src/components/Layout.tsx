import React, { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  Activity,
  CheckCircle2,
  Compass,
  Cpu,
  Database,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import { CommandPalette } from './CommandPalette'
import { CreateProjectModal } from './CreateProjectModal'

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    lang,
    setLang,
    theme,
    toggleTheme,
    actor,
    setActor,
    reviews,
    refreshAll,
    toasts,
    dismissToast,
  } = useLab()
  const navigate = useNavigate()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [editingActor, setEditingActor] = useState(false)
  const [actorDraft, setActorDraft] = useState(actor)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleRefresh = async () => {
    setRefreshing(true)
    await refreshAll()
    setTimeout(() => setRefreshing(false), 300)
  }

  const navItems = [
    { to: '/', end: true, icon: LayoutDashboard, label: t(lang, '작업공간', 'Workspace') },
    { to: '/discover', end: false, icon: Compass, label: t(lang, '후보 탐색', 'Discovery') },
    { to: '/projects', end: false, icon: FolderKanban, label: t(lang, '연구 프로젝트', 'Projects') },
    {
      to: '/reviews',
      end: false,
      icon: ShieldCheck,
      label: t(lang, '승인 대기열', 'Reviews'),
      badge: reviews?.total ?? 0,
    },
    { to: '/inputs', end: false, icon: Database, label: t(lang, '관측 · 입력 자료', 'Inputs & Data') },
    { to: '/runs', end: false, icon: Cpu, label: t(lang, '실행 · 에이전트', 'Runs & Agents') },
    { to: '/activity', end: false, icon: Activity, label: t(lang, '감사 로그', 'Audit Log') },
    { to: '/settings', end: false, icon: Settings, label: t(lang, '연구소 설정', 'Settings') },
  ]

  const renderNav = (onClick?: () => void) => (
    <nav className="flex flex-col gap-1 px-3 py-3" aria-label={t(lang, '연구소 메뉴', 'Lab navigation')}>
      {navItems.map((item) => {
        const Icon = item.icon
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onClick}
            className={({ isActive }) =>
              `group flex items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              <Icon className="h-4 w-4 shrink-0 opacity-80" />
              <span>{item.label}</span>
            </span>
            {item.badge !== undefined && item.badge > 0 && (
              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-700 dark:bg-amber-400/20 dark:text-amber-300">
                {item.badge}
              </span>
            )}
          </NavLink>
        )
      })}
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 dark:bg-[#090d16] dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        {t(lang, '본문 바로가기', 'Skip to content')}
      </a>

      {/* Desktop Left Sidebar Rail */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-[#0c1220] lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-200/80 px-4 dark:border-slate-800/80">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs dark:bg-blue-600">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-tight">Open Agentic Lab</div>
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>{t(lang, '로컬 제어실 · 127.0.0.1', 'Local Control Room')}</span>
            </div>
          </div>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, '새 연구 프로젝트', 'New Research Study')}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNav()}</div>

        {/* Bottom Operator Card */}
        <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/80">
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>{t(lang, '현재 연구자 (Actor)', 'Local Investigator')}</span>
              {!editingActor && (
                <button
                  type="button"
                  onClick={() => {
                    setActorDraft(actor)
                    setEditingActor(true)
                  }}
                  className="text-blue-600 hover:underline dark:text-blue-400"
                >
                  {t(lang, '변경', 'Edit')}
                </button>
              )}
            </div>
            {editingActor ? (
              <form
                className="mt-1.5 flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  setActor(actorDraft)
                  setEditingActor(false)
                }}
              >
                <input
                  value={actorDraft}
                  onChange={(e) => setActorDraft(e.target.value)}
                  maxLength={120}
                  autoFocus
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white"
                >
                  OK
                </button>
              </form>
            ) : (
              <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                <User className="h-3.5 w-3.5 text-slate-400" />
                <span className="truncate font-mono">{actor}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="flex w-64 flex-col bg-white shadow-xl dark:bg-[#0c1220]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <span className="text-sm font-bold">Open Agentic Lab</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg p-1 text-slate-500"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-3 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false)
                  setCreateOpen(true)
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white dark:bg-blue-600"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t(lang, '새 연구 프로젝트', 'New Research Study')}</span>
              </button>
            </div>
            {renderNav(() => setMobileNavOpen(false))}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/85 px-3 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0c1220]/85 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="shrink-0 rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-semibold tracking-tight lg:hidden">Open Agentic Lab</span>
            <span className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 md:inline-flex">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {t(
                  lang,
                  '증거 우선 · 인간 승인 게이트 (G1–G7)',
                  'Evidence-First · Human-Gated (G1–G7)',
                )}
              </span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={t(lang, '빠른 검색 열기 (Ctrl+K)', 'Open quick search (Ctrl+K)')}
              title={t(lang, '빠른 검색 · 명령 팔레트 (Ctrl+K / ⌘K)', 'Quick Search · Command Palette (Ctrl+K / ⌘K)')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 sm:px-2.5"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t(lang, '빠른 이동…', 'Quick jump…')}</span>
              <kbd className="hidden rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] text-slate-400 dark:border-slate-700 dark:bg-slate-800 sm:inline">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              aria-label={t(lang, '최신 커밋 상태 새로고침', 'Reload latest committed state')}
              title={t(lang, '최신 커밋 상태 새로고침', 'Reload latest committed state')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 sm:px-2.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t(lang, '새로고침', 'Sync')}</span>
            </button>

            <div
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 dark:border-slate-700 dark:bg-slate-900"
              role="group"
              aria-label={t(lang, '언어 선택', 'Language')}
            >
              {(['ko', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`rounded-md px-1.5 py-1 text-[11px] font-semibold transition sm:px-2 ${
                    lang === code
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {code === 'ko' ? '한국어' : 'EN'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t(lang, '테마 전환', 'Toggle theme')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg ${
                toast.kind === 'error'
                  ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
                  : toast.kind === 'success'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
                    : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              <span>{toast.message}</span>
              <button type="button" onClick={() => dismissToast(toast.id)} className="opacity-60 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenCreateProject={() => setCreateOpen(true)}
      />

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
