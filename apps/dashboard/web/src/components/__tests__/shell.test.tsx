import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { createProject, fetchActivity, fetchDiscovery } from '../../api'
import { ActivityPage } from '../../pages/ActivityPage'
import { useLab } from '../../context/LabContext'
import type { EnrichedCandidate } from '../../types'
import { CreateProjectModal } from '../CreateProjectModal'
import { Layout, SIDEBAR_STORAGE_KEY } from '../Layout'

vi.mock('../../context/LabContext', () => ({ useLab: vi.fn() }))
vi.mock('../../api', () => ({ fetchDiscovery: vi.fn(), createProject: vi.fn(), fetchActivity: vi.fn() }))

const project = {
  id: 'proj-basin',
  title: 'Basin Baseline Study',
  question: 'Does a monthly median beat a pooled median?',
  domain: 'hydrology',
  stage: 'literature',
  status: 'draft',
  revision: 2,
  next_action: 'submit_stage',
  updated_at: '2026-01-01T00:00:00Z',
}

function labValue(overrides: Record<string, unknown> = {}) {
  return {
    lang: 'en',
    setLang: vi.fn(),
    theme: 'light',
    toggleTheme: vi.fn(),
    actor: 'local-tester',
    setActor: vi.fn(),
    lab: {
      domains: ['hydrology', 'world_models'],
      domain_registry: {
        builtin: [],
        presets: [],
        custom: [{ id: 'world_models', label_en: 'World Models & JEPA', label_ko: '월드 모델 & JEPA' }],
      },
    },
    workspace: { projects: [project], inputs: [], runs: [], manifests: [], counts: {} },
    reviews: { total: 0, gate_reviews: [], export_reviews: [], candidate_reviews: [] },
    loading: false,
    error: null,
    refreshAll: vi.fn(async () => undefined),
    notify: vi.fn(),
    toasts: [],
    dismissToast: vi.fn(),
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>
}

function renderShell(path = '/') {
  const user = userEvent.setup()
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <Layout>
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </Layout>
    </MemoryRouter>,
  )
  return { user, ...utils }
}

const candidate = {
  id: 'cand-1',
  title: 'Snowmelt timing',
  domain: 'hydrology',
  score: 80,
  source_id: 'src-1',
  localized: { en: { title: 'Snowmelt timing shift' }, ko: { title: '융설 시기 변화' } },
} as unknown as EnrichedCandidate

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(useLab).mockReturnValue(labValue() as unknown as ReturnType<typeof useLab>)
  vi.mocked(fetchDiscovery).mockResolvedValue({ items: [], nextCursor: null })
})

afterEach(() => {
  document.body.style.overflow = ''
})

describe('Layout shell', () => {
  it('collapses the sidebar rail and persists the choice in localStorage', async () => {
    const { user, unmount } = renderShell()
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('oal-sidebar-rail')).toHaveAttribute('data-collapsed', 'false')

    await user.click(toggle)
    const expand = screen.getByRole('button', { name: 'Expand sidebar' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('true')
    const rail = document.getElementById('oal-sidebar-rail') as HTMLElement
    expect(rail).toHaveAttribute('data-collapsed', 'true')
    // Collapsed rail keeps accessible names and exposes tooltips.
    expect(within(rail).getByRole('link', { name: 'Reviews' })).toHaveAttribute('title', 'Reviews')
    expect(within(rail).getByRole('button', { name: 'New Research Study' })).toHaveAttribute('title', 'New Research Study')

    unmount()
    renderShell()
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('false')
  })

  it('keeps the skip link, main landmark and smoke-test header controls', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
    expect(document.getElementById('main-content')).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '한국어' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getAllByRole('button', { name: 'Toggle theme' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /New Research Study/ })).toHaveLength(1)
  })

  it('renders breadcrumb context for a project route', () => {
    renderShell('/projects/proj-basin')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'Workspace' })).toHaveAttribute('href', '/')
    expect(within(crumbs).getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    expect(within(crumbs).getByText('Basin Baseline Study').closest('[aria-current]')).toHaveAttribute('aria-current', 'page')
  })

  it('renders breadcrumb for a top-level page', () => {
    renderShell('/activity')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('Audit Log')).toHaveAttribute('aria-current', 'page')
  })

  it('opens the mobile navigation as an ODS drawer with focus trap, Escape close and focus restore', async () => {
    const { user } = renderShell()
    const menu = screen.getByRole('button', { name: 'Open menu' })
    await user.click(menu)
    const drawer = screen.getByRole('dialog', { name: 'Open Agentic Lab' })
    expect(drawer).toHaveAttribute('aria-modal', 'true')
    expect(drawer.contains(document.activeElement)).toBe(true)

    for (let i = 0; i < 14; i += 1) {
      await user.tab()
      expect(drawer.contains(document.activeElement)).toBe(true)
    }
    expect(within(drawer).getByRole('link', { name: 'Settings' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Open Agentic Lab' })).not.toBeInTheDocument()
    expect(menu).toHaveFocus()
  })
})

describe('CommandPalette', () => {
  it('opens with Ctrl+K and keeps first-open typing when fetchDiscovery resolves late', async () => {
    const pending = deferred<{ items: EnrichedCandidate[]; nextCursor: string | null }>()
    vi.mocked(fetchDiscovery).mockReturnValue(pending.promise)
    const { user } = renderShell('/reviews')

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const palette = screen.getByRole('dialog', { name: 'Quick Search & Command Palette' })
    expect(palette).toHaveAttribute('aria-modal', 'true')
    const input = within(palette).getByRole('combobox')
    expect(input).toHaveFocus()

    await user.keyboard('Sett')
    await act(async () => {
      pending.resolve({ items: [candidate], nextCursor: null })
      await pending.promise
    })
    expect(input).toHaveValue('Sett')
    expect(input).toHaveFocus()

    await user.keyboard('ings')
    expect(input).toHaveValue('Settings')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('location')).toHaveTextContent('/settings')
    expect(screen.queryByRole('dialog', { name: 'Quick Search & Command Palette' })).not.toBeInTheDocument()
  })

  it('moves the active option with ArrowDown and runs it with Enter', async () => {
    const { user } = renderShell()
    await user.keyboard('{Control>}k{/Control}')
    const palette = screen.getByRole('dialog', { name: 'Quick Search & Command Palette' })
    await user.keyboard('Discover')
    const options = within(palette).getAllByRole('option')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowDown}')
    expect(within(palette).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    expect(within(palette).getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'false')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('location')).toHaveTextContent('/discover?tab=arxiv')
  })

  it('closes on Escape and restores focus to the opener', async () => {
    const { user } = renderShell()
    const trigger = screen.getByRole('button', { name: 'Open quick search (Ctrl+K)' })
    await user.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Quick Search & Command Palette' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Quick Search & Command Palette' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('uses the Korean dialog label when lang is ko', async () => {
    vi.mocked(useLab).mockReturnValue(labValue({ lang: 'ko' }) as unknown as ReturnType<typeof useLab>)
    renderShell()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(screen.getByRole('dialog', { name: '빠른 검색 및 명령 팔레트' })).toBeInTheDocument()
    await waitFor(() => expect(fetchDiscovery).toHaveBeenCalled())
  })
})

describe('CreateProjectModal', () => {
  function renderModal(onCreated = vi.fn()) {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <CreateProjectModal open onClose={vi.fn()} onCreated={onCreated} />
      </MemoryRouter>,
    )
    return { user, onCreated }
  }

  it('validates required fields before calling the API', async () => {
    const { user } = renderModal()
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Create Study' }))
    expect(within(dialog).getByText('Enter a project title.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a falsifiable research question.')).toBeInTheDocument()
    expect(dialog.querySelector('input')).toHaveAttribute('aria-invalid', 'true')
    expect(createProject).not.toHaveBeenCalled()
  })

  it('keeps sequential typing in place and submits trimmed values', async () => {
    vi.mocked(createProject).mockResolvedValue({ id: 'proj-new' } as Awaited<ReturnType<typeof createProject>>)
    const { user, onCreated } = renderModal()
    const dialog = screen.getByRole('dialog')
    const titleInput = dialog.querySelector('input') as HTMLInputElement
    const question = dialog.querySelector('textarea') as HTMLTextAreaElement
    const select = dialog.querySelector('select') as HTMLSelectElement

    expect(titleInput).toHaveFocus()
    const labels = Array.from(select.options).map((o) => o.textContent)
    expect(labels.some((l) => l?.includes('World Models & JEPA') && l.includes('(world_models)'))).toBe(true)

    await user.type(titleInput, '  Snowmelt Study ')
    expect(titleInput).toHaveValue('  Snowmelt Study ')
    expect(titleInput).toHaveFocus()
    await user.selectOptions(select, 'world_models')
    await user.type(question, 'Does snowmelt shift earlier?')
    expect(question).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Create Study' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('proj-new'))
    expect(createProject).toHaveBeenCalledWith({
      title: 'Snowmelt Study',
      domain: 'world_models',
      question: 'Does snowmelt shift earlier?',
      actor: 'local-tester',
    })
  })

  it('shows an AlertBanner when the API rejects', async () => {
    vi.mocked(createProject).mockRejectedValue(new Error('Domain not permitted'))
    const { user, onCreated } = renderModal()
    const dialog = screen.getByRole('dialog')
    await user.type(dialog.querySelector('input') as HTMLInputElement, 'T')
    await user.type(dialog.querySelector('textarea') as HTMLTextAreaElement, 'Q?')
    await user.click(within(dialog).getByRole('button', { name: 'Create Study' }))
    expect(await within(dialog).findByText('Domain not permitted')).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
  })
})

describe('Red-team regressions', () => {
  const selected = (palette: HTMLElement) => within(palette).getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')

  it('keeps the initial page highlight when candidates load in a zero-project workspace', async () => {
    const pending = deferred<{ items: EnrichedCandidate[]; nextCursor: string | null }>()
    vi.mocked(fetchDiscovery).mockReturnValue(pending.promise)
    vi.mocked(useLab).mockReturnValue(labValue({ workspace: { projects: [], inputs: [], runs: [], counts: { projects: 0, inputs: 0, runs: 0 } } }) as unknown as ReturnType<typeof useLab>)
    const { user } = renderShell('/activity')
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const palette = screen.getByRole('dialog', { name: 'Quick Search & Command Palette' })
    expect(selected(palette)).toHaveTextContent('Workspace Overview')
    await act(async () => { pending.resolve({ items: [candidate], nextCursor: null }); await pending.promise })
    expect(within(palette).getByText('Snowmelt timing shift')).toBeInTheDocument()
    expect(selected(palette)).toHaveTextContent('Workspace Overview')
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/)
  })

  it('renders a malformed project URL without crashing the breadcrumb', () => {
    renderShell('/projects/%ZZ')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('%ZZ').closest('[aria-current]')).toHaveAttribute('aria-current', 'page')
  })

  it('gives breadcrumb links the desktop and coarse touch-target minimums', () => {
    renderShell('/activity')
    const link = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Workspace' })
    expect(link.className).toContain('min-h-[var(--touch-desktop-min)]')
    expect(link.className).toContain('pointer-coarse:min-h-[var(--touch-coarse-min)]')
  })

  it('resets the create-study draft, domain and errors after cancel', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <MemoryRouter>
          <button onClick={() => setOpen(true)}>Reopen</button>
          <CreateProjectModal open={open} onClose={() => setOpen(false)} onCreated={vi.fn()} />
        </MemoryRouter>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    let dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Create Study' }))
    expect(within(dialog).getByText('Enter a project title.')).toBeInTheDocument()
    await user.type(dialog.querySelector('input') as HTMLInputElement, 'Abandoned draft')
    await user.selectOptions(dialog.querySelector('select') as HTMLSelectElement, 'world_models')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reopen' }))
    dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('input')).toHaveValue('')
    expect(dialog.querySelector('textarea')).toHaveValue('')
    expect(dialog.querySelector('select')).toHaveValue('hydrology')
    expect(within(dialog).queryByText('Enter a project title.')).not.toBeInTheDocument()
  })

  it('cancels actor editing with Escape and never submits a blank actor', async () => {
    const setActor = vi.fn()
    vi.mocked(useLab).mockReturnValue(labValue({ setActor }) as unknown as ReturnType<typeof useLab>)
    const { user } = renderShell()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const field = screen.getByRole('textbox', { name: 'Investigator name' })
    await user.clear(field)
    await user.type(field, '   ')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.keyboard('{Enter}')
    expect(setActor).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Investigator name' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
    expect(setActor).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('textbox', { name: 'Investigator name' })).toHaveValue('local-tester')
    screen.getByRole('button', { name: 'Cancel' }).focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Investigator name' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const again = screen.getByRole('textbox', { name: 'Investigator name' })
    await user.clear(again)
    await user.type(again, ' alice ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(setActor).toHaveBeenCalledWith('alice')
  })

  it('shows audit-log load failures with Retry and labels the 120-event window truthfully', async () => {
    vi.mocked(fetchActivity).mockRejectedValueOnce(new Error('journal offline'))
    const events = Array.from({ length: 120 }, (_, i) => ({
      id: `ev-${i}`, created_at: '2026-01-01T00:00:00Z', project_id: 'p', project_title: `Study ${i}`, domain: 'hydrology',
      revision: 1, label: 'Created', evidence_class: null, stage: null, actor: 'op', sha256: 'a'.repeat(64),
    }))
    vi.mocked(fetchActivity).mockResolvedValue({ items: events } as unknown as Awaited<ReturnType<typeof fetchActivity>>)
    const user = userEvent.setup()
    render(<MemoryRouter><ActivityPage /></MemoryRouter>)

    expect(await screen.findByText('Could not load the audit log')).toBeInTheDocument()
    expect(screen.getByText(/journal offline/)).toBeInTheDocument()
    expect(screen.queryByText('No audit events recorded yet')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Showing the latest 120 events only')).toBeInTheDocument()
    expect(screen.getByText(/Older journal records may exist beyond this window/)).toBeInTheDocument()
    expect(screen.getByText(/up to the latest 120 events/)).toBeInTheDocument()
    expect(fetchActivity).toHaveBeenCalledWith(120)
  })
})
