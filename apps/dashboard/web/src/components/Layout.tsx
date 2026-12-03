import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  FlaskConical,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Sun,
  User,
} from 'lucide-react'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import { Breadcrumb, Button, Drawer, FOCUS_RING, IconButton, StatusDot, TextInput, ToastStack } from '../design-system'
import { CommandPalette } from './CommandPalette'
import { CreateProjectModal } from './CreateProjectModal'
import { ShellNavList, shellBreadcrumb, shellNavItems } from './ShellNav'

export const SIDEBAR_STORAGE_KEY = 'oal_sidebar_collapsed'
const SIDEBAR_ID = 'oal-sidebar-rail'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, value ? 'true' : 'false')
  } catch {
    // Storage may be unavailable (private mode); the rail still toggles for this session.
  }
}

const TARGET = 'min-h-[var(--touch-desktop-min)] min-w-[var(--touch-desktop-min)] pointer-coarse:min-h-[var(--touch-coarse-min)] pointer-coarse:min-w-[var(--touch-coarse-min)]'
const HEADER_BTN = `inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-2 ods-label-md text-fg-secondary transition hover:border-border-strong hover:bg-surface-subtle hover:text-fg-primary ${TARGET} ${FOCUS_RING}`

export function Layout({ children }: { children: React.ReactNode }) {
  const { lang, setLang, theme, toggleTheme, actor, setActor, reviews, workspace, refreshAll, toasts, dismissToast } = useLab()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [editingActor, setEditingActor] = useState(false)
  const [actorDraft, setActorDraft] = useState(actor)
  const editActorRef = useRef<HTMLButtonElement | null>(null)
  const restoreEditFocus = useRef(false)
  const [refreshing, setRefreshing] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)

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

  useEffect(() => {
    if (!editingActor && restoreEditFocus.current) {
      restoreEditFocus.current = false
      editActorRef.current?.focus()
    }
  }, [editingActor])

  const stopEditingActor = () => {
    setActorDraft(actor)
    restoreEditFocus.current = true
    setEditingActor(false)
  }
  const actorDraftValid = actorDraft.trim().length > 0

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      writeCollapsed(!prev)
      return !prev
    })
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refreshAll()
    } finally {
      window.setTimeout(() => setRefreshing(false), 300)
    }
  }

  const openCreate = useCallback(() => setCreateOpen(true), [])
  const closePalette = useCallback(() => setPaletteOpen(false), [])

  const navItems = shellNavItems(lang, reviews?.total ?? 0)
  const crumbs = shellBreadcrumb(location.pathname, lang, workspace?.projects)
  const createLabel = t(lang, '새 연구 프로젝트', 'New Research Study')
  const collapseLabel = collapsed ? t(lang, '사이드바 펼치기', 'Expand sidebar') : t(lang, '사이드바 접기', 'Collapse sidebar')

  return (
    <div className="flex min-h-screen bg-canvas text-fg-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-lg focus:bg-accent focus:inline-flex focus:min-h-[var(--touch-desktop-min)] focus:items-center focus:px-3 focus:text-on-accent ods-label-md"
      >
        {t(lang, '본문 바로가기', 'Skip to content')}
      </a>

      {/* Desktop collapsible sidebar rail */}
      <aside
        id={SIDEBAR_ID}
        data-collapsed={collapsed ? 'true' : 'false'}
        aria-label={t(lang, '연구소 사이드바', 'Lab sidebar')}
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border-default bg-surface-1 transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[var(--sidebar-collapsed)]' : 'w-[var(--sidebar-expanded)]'
        }`}
      >
        <div className={`flex h-[var(--header-height)] shrink-0 items-center gap-2.5 border-b border-border-default ${collapsed ? 'justify-center px-2' : 'px-4'}`}>
          <div aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent">
            <FlaskConical className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate ods-heading-sm">Open Agentic Lab</div>
              <StatusDot tone="verified" label={t(lang, '로컬 제어실 · 127.0.0.1', 'Local Control Room')} />
            </div>
          )}
        </div>

        <div className={collapsed ? 'flex justify-center px-2 pt-3' : 'px-3 pt-3'}>
          <Button
            variant="primary"
            onClick={openCreate}
            title={collapsed ? createLabel : undefined}
            className={collapsed ? 'w-full px-0' : 'w-full'}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            <span className={collapsed ? 'sr-only' : undefined}>{createLabel}</span>
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <ShellNavList items={navItems} lang={lang} collapsed={collapsed} />
        </div>

        <div className="flex flex-col gap-2 border-t border-border-default p-3">
          {collapsed ? (
            <div className="flex justify-center" title={`${t(lang, '현재 연구자', 'Local Investigator')}: ${actor}`}>
              <User aria-hidden="true" className="h-4 w-4 text-fg-muted" />
              <span className="sr-only">{actor}</span>
            </div>
          ) : (
            <div className="rounded-lg border border-border-default bg-surface-2 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="ods-caption font-semibold tracking-wider text-fg-muted uppercase">
                  {t(lang, '현재 연구자 (Actor)', 'Local Investigator')}
                </span>
                {!editingActor && (
                  <Button
                    ref={editActorRef}
                    variant="ghost"
                    onClick={() => {
                      setActorDraft(actor)
                      setEditingActor(true)
                    }}
                  >
                    {t(lang, '변경', 'Edit')}
                  </Button>
                )}
              </div>
              {editingActor ? (
                <form
                  className="mt-1.5 flex flex-col gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    // Never submit a blank actor: LabContext would silently fall back to "investigator".
                    if (!actorDraftValid) return
                    setActor(actorDraft.trim())
                    restoreEditFocus.current = true
                    setEditingActor(false)
                  }}
                >
                  <TextInput
                    value={actorDraft}
                    onChange={(e) => setActorDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        e.stopPropagation()
                        stopEditingActor()
                      }
                    }}
                    maxLength={120}
                    autoFocus
                    invalid={!actorDraftValid}
                    aria-label={t(lang, '연구자 이름', 'Investigator name')}
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button variant="ghost" className="px-3" onClick={stopEditingActor}>
                      {t(lang, '취소', 'Cancel')}
                    </Button>
                    <Button type="submit" variant="primary" className="px-3" disabled={!actorDraftValid}>
                      {t(lang, '저장', 'Save')}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="mt-1 flex min-w-0 items-center gap-1.5">
                  <User aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                  <span className="truncate ods-mono-data text-fg-primary">{actor}</span>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls={SIDEBAR_ID}
            aria-label={collapseLabel}
            title={collapseLabel}
            className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 ods-label-md text-fg-secondary hover:bg-surface-subtle hover:text-fg-primary ${TARGET} ${FOCUS_RING} ${collapsed ? 'justify-center' : ''}`}
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" className="h-4 w-4" /> : <PanelLeftClose aria-hidden="true" className="h-4 w-4" />}
            {!collapsed && <span aria-hidden="true">{t(lang, '접기', 'Collapse')}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile navigation drawer: ODS focus trap, Escape and focus restore */}
      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        side="left"
        width="sm"
        title="Open Agentic Lab"
        subtitle={t(lang, '로컬 제어실 · 127.0.0.1', 'Local Control Room')}
        closeLabel={t(lang, '메뉴 닫기', 'Close navigation')}
      >
        <div className="-m-5 flex flex-col">
          <div className="px-3 pt-3">
            <Button
              variant="primary"
              className="w-full"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setMobileNavOpen(false)
                setCreateOpen(true)
              }}
            >
              {createLabel}
            </Button>
          </div>
          <ShellNavList items={navItems} lang={lang} onNavigate={() => setMobileNavOpen(false)} />
        </div>
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[var(--header-height)] shrink-0 items-center justify-between gap-2 border-b border-border-default bg-surface-1 px-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <IconButton
              aria-label={t(lang, '메뉴 열기', 'Open menu')}
              icon={<Menu className="h-5 w-5" />}
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden"
            />
            <span className="min-w-0 truncate ods-heading-sm sm:hidden">OAL</span>
            <Breadcrumb
              items={crumbs}
              ariaLabel={t(lang, '현재 위치', 'Breadcrumb')}
              className="hidden max-h-[var(--header-height)] overflow-hidden sm:block [&_ol]:flex-nowrap"
            />
            <span className="ml-1 hidden shrink-0 items-center gap-1.5 rounded-full border border-border-default bg-surface-2 px-2.5 py-1 ods-caption text-fg-secondary xl:inline-flex">
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-intent-verified-solid" />
              <span>{t(lang, '증거 우선 · 인간 승인 게이트 (G1–G7)', 'Evidence-First · Human-Gated (G1–G7)')}</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={t(lang, '빠른 검색 열기 (Ctrl+K)', 'Open quick search (Ctrl+K)')}
              title={t(lang, '빠른 검색 · 명령 팔레트 (Ctrl+K / ⌘K)', 'Quick Search · Command Palette (Ctrl+K / ⌘K)')}
              className={`${HEADER_BTN} bg-surface-2 sm:px-2.5`}
            >
              <Search aria-hidden="true" className="h-4 w-4" />
              <span className="hidden md:inline">{t(lang, '빠른 이동…', 'Quick jump…')}</span>
              <kbd className="hidden rounded border border-border-default bg-surface-1 px-1 ods-caption font-mono text-fg-muted sm:inline">⌘K</kbd>
            </button>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              aria-label={t(lang, '최신 커밋 상태 새로고침', 'Reload latest committed state')}
              title={t(lang, '최신 커밋 상태 새로고침', 'Reload latest committed state')}
              className={`${HEADER_BTN} sm:px-2.5`}
            >
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} />
              <span className="hidden md:inline">{t(lang, '새로고침', 'Sync')}</span>
            </button>

            <div
              role="group"
              aria-label={t(lang, '언어 선택', 'Language')}
              className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border-default bg-surface-subtle"
            >
              {(['ko', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  aria-pressed={lang === code}
                  className={`inline-flex cursor-pointer items-center justify-center px-1.5 ods-caption font-semibold transition sm:px-2 ${TARGET} ${FOCUS_RING} ${
                    lang === code
                      ? 'bg-surface-1 text-fg-primary shadow-[var(--shadow-card)]'
                      : 'text-fg-muted hover:text-fg-primary'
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
              title={theme === 'dark' ? t(lang, '라이트 테마로 전환', 'Switch to light theme') : t(lang, '다크 테마로 전환', 'Switch to dark theme')}
              className={HEADER_BTN}
            >
              {theme === 'dark' ? <Sun aria-hidden="true" className="h-4 w-4" /> : <Moon aria-hidden="true" className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[var(--content-max-width)] min-w-0 flex-1 p-4 focus:outline-none sm:p-6 lg:p-8"
        >
          {children}
        </main>
      </div>

      <ToastStack toasts={toasts} onDismiss={dismissToast} dismissLabel={t(lang, '알림 닫기', 'Dismiss notification')} />

      <CommandPalette open={paletteOpen} onClose={closePalette} onOpenCreateProject={openCreate} />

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
