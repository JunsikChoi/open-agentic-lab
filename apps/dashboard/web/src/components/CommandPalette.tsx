import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { fetchDiscovery } from '../api'
import { useLab } from '../context/LabContext'
import { t } from '../i18n'
import type { EnrichedCandidate } from '../types'
import { useFocusTrap } from '../design-system'
import { buildPaletteItems, filterPaletteItems, type PaletteGroup, type PaletteItem } from './commandPaletteItems'

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  onOpenCreateProject: () => void
}

/**
 * Ctrl+K quick search. The candidate catalogue is fetched once and cached here; the dialog
 * body mounts fresh on every open, so its query starts empty and a late `fetchDiscovery()`
 * resolution only appends candidates — it never resets the query or moves focus.
 */
export function CommandPalette({ open, onClose, onOpenCreateProject }: CommandPaletteProps) {
  const [candidates, setCandidates] = useState<EnrichedCandidate[]>([])
  const [loadedCandidates, setLoadedCandidates] = useState(false)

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
        // Non-fatal: palette still searches pages, projects, and actions.
      })
    return () => {
      cancelled = true
    }
  }, [open, loadedCandidates])

  if (!open) return null
  return <PaletteDialog candidates={candidates} onClose={onClose} onOpenCreateProject={onOpenCreateProject} />
}

function PaletteDialog({
  candidates,
  onClose,
  onOpenCreateProject,
}: {
  candidates: EnrichedCandidate[]
  onClose: () => void
  onOpenCreateProject: () => void
}) {
  const { lang, setLang, theme, toggleTheme, workspace, refreshAll } = useLab()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const panelRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const baseId = useId()
  const listId = `${baseId}-list`
  const optionId = (index: number) => `${baseId}-opt-${index}`

  // Focus trap: focuses the search input on open, cycles Tab, closes on Escape, restores focus on close.
  useFocusTrap(panelRef, true, onClose)

  const projects = workspace?.projects
  const allItems = useMemo<PaletteItem[]>(
    () =>
      buildPaletteItems({
        lang,
        theme,
        projects: projects ?? [],
        candidates,
        navigate,
        onOpenCreateProject,
        toggleTheme,
        setLang,
        refreshAll,
      }),
    [projects, candidates, lang, theme, navigate, onOpenCreateProject, toggleTheme, setLang, refreshAll],
  )
  const filtered = useMemo(() => filterPaletteItems(allItems, query), [allItems, query])
  // Pin selection by stable item id from the very first render (and on query change) so late candidate inserts never shift it.
  const [activeId, setActiveId] = useState<string | null>(() => filtered[0]?.id ?? null)
  const foundIndex = activeId === null ? -1 : filtered.findIndex((item) => item.id === activeId)
  const safeIndex = foundIndex >= 0 ? foundIndex : 0
  useEffect(() => {
    if (foundIndex === -1 && filtered.length > 0) setActiveId(filtered[0].id)
  }, [foundIndex, filtered])
  const moveActive = (delta: number) => {
    if (filtered.length === 0) return
    const next = filtered[(safeIndex + delta + filtered.length) % filtered.length]
    setActiveId(next.id)
  }

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(`[data-index="${safeIndex}"]`)
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [safeIndex])

  const execute = (item: PaletteItem | undefined) => {
    if (!item) return
    onClose()
    item.run()
  }

  // Escape is owned by useFocusTrap; this handles list navigation only.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      moveActive(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      moveActive(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      execute(filtered[safeIndex])
    }
  }

  const groupLabel: Record<PaletteGroup, string> = {
    project: t(lang, '연구 프로젝트', 'Projects'),
    candidate: t(lang, '후보 질문', 'Candidates'),
    page: t(lang, '화면 이동', 'Navigation'),
    action: t(lang, '빠른 실행', 'Quick Actions'),
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-scrim px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t(lang, '빠른 검색 및 명령 팔레트', 'Quick Search & Command Palette')}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border-default bg-elevated text-fg-primary shadow-[var(--shadow-modal)] focus:outline-none"
      >
        <div className="flex items-center gap-2.5 border-b border-border-default px-4">
          <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />
          <input
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={filtered.length > 0 ? optionId(safeIndex) : undefined}
            value={query}
            onChange={(e) => {
              const nextQuery = e.target.value
              setQuery(nextQuery)
              setActiveId(filterPaletteItems(allItems, nextQuery)[0]?.id ?? null)
            }}
            placeholder={t(
              lang,
              '프로젝트, 후보 질문, 페이지 또는 작업 검색…',
              'Jump to project, candidate brief, page or action…',
            )}
            aria-label={t(lang, '명령 팔레트 검색', 'Search command palette')}
            className="min-h-[var(--btn-height-lg)] w-full min-w-0 bg-transparent ods-body-md text-fg-primary placeholder:text-fg-muted focus:outline-none"
          />
          <kbd className="hidden rounded border border-border-default bg-surface-subtle px-1.5 py-0.5 ods-caption font-mono text-fg-muted sm:inline">
            ESC
          </kbd>
        </div>

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={t(lang, '검색 결과', 'Results')}
          className="min-h-0 flex-1 overflow-y-auto p-2"
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center ods-body-sm text-fg-muted">
              {t(lang, '일치하는 프로젝트, 후보 또는 명령이 없습니다.', 'No matching projects, candidates or commands.')}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const prev = idx > 0 ? filtered[idx - 1] : null
              const showGroup = !prev || prev.group !== item.group
              const active = idx === safeIndex
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div role="presentation" className="px-3 pt-2.5 pb-1 ods-caption font-semibold tracking-wider text-fg-muted uppercase first:pt-1">
                      {groupLabel[item.group]}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    id={optionId(idx)}
                    data-index={idx}
                    tabIndex={-1}
                    aria-selected={active}
                    onMouseEnter={() => setActiveId(item.id)}
                    onClick={() => execute(item)}
                    className={`flex min-h-[var(--touch-desktop-min)] w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left ods-body-sm transition pointer-coarse:min-h-[var(--touch-coarse-min)] ${
                      active ? 'bg-intent-accent-bg text-fg-primary' : 'text-fg-secondary hover:bg-surface-subtle'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span aria-hidden="true" className="shrink-0">{item.icon}</span>
                      <span className={`truncate font-medium ${active ? 'text-accent' : ''}`}>{item.title}</span>
                    </span>
                    {item.subtitle && (
                      <span className="max-w-[42%] shrink-0 truncate ods-mono-data text-fg-muted">{item.subtitle}</span>
                    )}
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border-subtle bg-surface-2 px-4 py-2 ods-caption text-fg-muted">
          <span>{t(lang, '↑↓ 이동 · Enter 실행 · Esc 닫기', '↑↓ navigate · Enter select · Esc close')}</span>
          <span className="font-mono">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  )
}
