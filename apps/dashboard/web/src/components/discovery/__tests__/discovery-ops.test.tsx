import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EnrichedCandidate, EvaluationReport, ImportedPublicBriefResult, Lang, WorkspaceSnapshot } from '../../../types'

const api = vi.hoisted(() => ({
  fetchPapers: vi.fn(),
  fetchSynthesizedDiscovery: vi.fn(),
  fetchProviderSettings: vi.fn(),
  saveProviderSettings: vi.fn(),
  runOfflineEvaluation: vi.fn(),
  registerDomain: vi.fn(),
  fetchLab: vi.fn(),
  importPublicBrief: vi.fn(),
  synthesizeDiscovery: vi.fn(),
}))

vi.mock('../../../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../api')>()), ...api }))

const lab = vi.hoisted(() => ({ lang: 'en' as Lang, value: null as unknown }))
vi.mock('../../../context/LabContext', () => ({ useLab: () => lab.value }))

import { ApiError } from '../../../api'
import { CustomDomainModal } from '../../CustomDomainModal'
import { DiscoveryArxivTab } from '../../DiscoveryArxivTab'
import { SettingsPage } from '../../../pages/SettingsPage'
import { DiscoveryImportTab } from '../../DiscoveryImportTab'
import { InputsPage } from '../../../pages/InputsPage'
import { RunsPage } from '../../../pages/RunsPage'
import { arxivStepStates } from '../ArxivProgress'
import { AcceptChecksModal } from '../CandidateModals'
import { candidate, labSummary, providerSettings, snapshot, snapshotFor } from './fixtures'

const emptyWorkspace = { inputs: [], manifests: [], runs: [] } as unknown as WorkspaceSnapshot

function setLab(lang: Lang, extra: Record<string, unknown> = {}) {
  lab.value = {
    lang,
    lab: labSummary,
    workspace: emptyWorkspace,
    loading: false,
    error: null,
    actor: 'tester',
    setActor: vi.fn(),
    notify: vi.fn(),
    refreshAll: vi.fn().mockResolvedValue(undefined),
    ...extra,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const renderInRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)

beforeEach(() => {
  setLab('en')
  api.fetchPapers.mockResolvedValue({ items: [snapshot] })
  api.fetchSynthesizedDiscovery.mockResolvedValue({ items: [candidate], runs: [] })
  api.fetchProviderSettings.mockResolvedValue(providerSettings)
})

describe('Discovery 2.0 arXiv tab', () => {
  const renderTab = () =>
    renderInRouter(<DiscoveryArxivTab selectedDomain="world_models" onSelectDomain={vi.fn()} onQuickRegisterPreset={vi.fn()} />)

  it('renders the 3-step stepper, sticky selection bar and unverified proposal markers', async () => {
    const user = userEvent.setup()
    renderTab()
    const stepper = screen.getByRole('navigation', { name: 'Discovery 2.0 progress' })
    expect(within(stepper).getAllByRole('button')).toHaveLength(3)
    expect(within(stepper).getByRole('button', { name: /1\. Domain & arXiv Search/ })).toBeInTheDocument()

    const bar = await screen.findByRole('region', { name: 'Paper selection bar' })
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('bottom-3')
    expect(await within(bar).findByText('2 / 2')).toBeInTheDocument()

    await user.click(within(bar).getByRole('button', { name: 'Clear' }))
    expect(within(bar).getByText('0 / 2')).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Continue to Gap Synthesis' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Synthesize Research Gaps/ })).toBeDisabled()

    await user.click(within(bar).getByRole('button', { name: 'Select All' }))
    expect(within(bar).getByText('2 / 2')).toBeInTheDocument()
    // The sticky CTA must never share the synthesize button's accessible name.
    expect(screen.getAllByRole('button', { name: /Synthesize Research Gaps/ })).toHaveLength(1)

    expect((await screen.findAllByText('UNVERIFIED LLM PROPOSAL')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('arXiv:2401.10001v1')).toBeInTheDocument()
    expect(document.getElementById('synth-focus')?.tagName).toBe('TEXTAREA')
  })

  it('localizes the proposal badge in Korean while the agent banner keeps its fixed marker', async () => {
    setLab('ko')
    renderTab()
    expect(await screen.findByText('미검증 LLM 제안')).toBeInTheDocument()
    expect(screen.getAllByText('UNVERIFIED LLM PROPOSAL').length).toBeGreaterThanOrEqual(1)
  })

  it('opens the 4-item acceptance modal with four inputs and one textarea', async () => {
    const user = userEvent.setup()
    renderTab()
    await user.click(await screen.findByRole('button', { name: 'Accept → Open Project (G1)' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelectorAll('input')).toHaveLength(4)
    expect(dialog.querySelectorAll('textarea')).toHaveLength(1)
    expect(within(dialog).getByRole('button', { name: 'Accept & Open Project' })).toBeInTheDocument()
  })

  it('never marks step 3 done and flags pending review or failure', () => {
    expect(arxivStepStates({ hasOkSnapshot: false, selectedCount: 0, lastRunFailed: false, pendingReviewCount: 0 })).toEqual([
      'current',
      'upcoming',
      'upcoming',
    ])
    expect(arxivStepStates({ hasOkSnapshot: true, selectedCount: 2, lastRunFailed: false, pendingReviewCount: 0 })).toEqual([
      'done',
      'done',
      'current',
    ])
    expect(arxivStepStates({ hasOkSnapshot: true, selectedCount: 2, lastRunFailed: false, pendingReviewCount: 1 })[2]).toBe('attention')
    expect(arxivStepStates({ hasOkSnapshot: true, selectedCount: 2, lastRunFailed: true, pendingReviewCount: 1 })[2]).toBe('blocked')
  })
})

describe('CustomDomainModal', () => {
  it('types into #cd-actor sequentially and gates Register Domain on the attestation checkbox', async () => {
    const user = userEvent.setup()
    renderInRouter(<CustomDomainModal open onClose={vi.fn()} onSaved={vi.fn()} />)
    const dialog = screen.getByRole('dialog')
    const actor = dialog.querySelector<HTMLInputElement>('#cd-actor')!
    await user.clear(actor)
    await user.type(actor, 'e2e-domain-reviewer')
    expect(actor).toHaveValue('e2e-domain-reviewer')
    expect(actor).toHaveFocus()

    const submit = within(dialog).getByRole('button', { name: 'Register Domain' })
    expect(submit).toBeDisabled()
    const boxes = dialog.querySelectorAll('input[type="checkbox"]')
    expect(boxes).toHaveLength(1)
    await user.click(boxes[0] as HTMLInputElement)
    expect(submit).toBeEnabled()
  })
})

describe('SettingsPage', () => {
  it('shows a 409 ConflictBanner and recovers by reloading the latest revision', async () => {
    const user = userEvent.setup()
    api.saveProviderSettings.mockRejectedValue(new ApiError(409, 'stale_revision', 'expected revision 0, current 1'))
    renderInRouter(<SettingsPage />)
    expect(await screen.findByRole('heading', { name: 'Settings & Operational Status' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save Provider Settings' }))
    expect(await screen.findByText('expected revision 0, current 1')).toBeInTheDocument()
    expect(screen.getByText(/Revision Conflict Detected/)).toBeInTheDocument()

    api.fetchProviderSettings.mockResolvedValue({ ...providerSettings, revision: 1 })
    await user.click(screen.getByRole('button', { name: 'Reload Latest State' }))
    await waitFor(() => expect(screen.queryByText(/Revision Conflict Detected/)).not.toBeInTheDocument())
    expect(screen.getByText(/Revision r1/)).toBeInTheDocument()
  })

  it('renders the 12 / 12 offline safeguards evaluation result', async () => {
    const user = userEvent.setup()
    const report: EvaluationReport = {
      suite: 'oal-offline-safeguards/v1',
      passed: 12,
      total: 12,
      all_passed: true,
      network: 'disabled',
      scope: 'application safeguards',
      checks: Array.from({ length: 12 }, (_, i) => ({
        id: `chk-${i}`,
        category: 'schema',
        name: `Check ${i}`,
        passed: true,
        detail: 'ok',
      })),
    }
    api.runOfflineEvaluation.mockResolvedValue(report)
    renderInRouter(<SettingsPage />)
    await user.click(screen.getByRole('button', { name: 'Run Safeguards Eval' }))
    expect(await screen.findByText('12 / 12 Passed')).toBeInTheDocument()
    expect(screen.getByText('oal-offline-safeguards/v1')).toBeInTheDocument()
    expect(screen.getAllByText('PASS')).toHaveLength(12)
  })
})

describe('Red-team regressions', () => {
  const tab = (domain: string) => (
    <MemoryRouter>
      <DiscoveryArxivTab selectedDomain={domain} onSelectDomain={vi.fn()} onQuickRegisterPreset={vi.fn()} />
    </MemoryRouter>
  )

  it('drops a stale domain response and clears selection when the domain switches', async () => {
    const slowA = deferred<{ items: unknown[] }>()
    api.fetchPapers.mockImplementation(({ domain }: { domain: string }) =>
      domain === 'hydrology' ? slowA.promise : Promise.resolve({ items: [snapshotFor('world_models', 'snap-b', 'Domain B paper')] }),
    )
    api.fetchSynthesizedDiscovery.mockResolvedValue({ items: [], runs: [] })
    const { rerender } = render(tab('hydrology'))
    rerender(tab('world_models'))
    expect(await screen.findByText('Domain B paper')).toBeInTheDocument()
    slowA.resolve({ items: [snapshotFor('hydrology', 'snap-a', 'Domain A paper')] })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Domain A paper')).not.toBeInTheDocument()
    expect(screen.getAllByText('snap-b').length).toBeGreaterThan(0)
    expect(screen.queryByText('snap-a')).not.toBeInTheDocument()
  })

  it('never leaves Domain A papers selectable after Domain B fails to load', async () => {
    api.fetchPapers.mockImplementation(({ domain }: { domain: string }) =>
      domain === 'hydrology' ? Promise.resolve({ items: [snapshotFor('hydrology', 'snap-a', 'Domain A paper')] }) : Promise.reject(new Error('offline')),
    )
    api.fetchSynthesizedDiscovery.mockResolvedValue({ items: [], runs: [] })
    const { rerender } = render(tab('hydrology'))
    expect(await screen.findByText('Domain A paper')).toBeInTheDocument()
    rerender(tab('world_models'))
    await waitFor(() => expect(screen.queryByText('Domain A paper')).not.toBeInTheDocument())
    expect(screen.queryByRole('region', { name: 'Paper selection bar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Synthesize Research Gaps/ })).toBeDisabled()
    expect(api.synthesizeDiscovery).not.toHaveBeenCalled()
  })

  it('resets checks per target, guards double submit and labels LLM proposals in EN and KO', async () => {
    const user = userEvent.setup()
    const pending = deferred<void>()
    const onSubmit = vi.fn(() => pending.promise)
    const props = { open: true, onClose: vi.fn(), lang: 'en' as Lang, title: 'Accept', notice: null, sourceLabel: '1. Source', submitLabel: 'Accept & Open Project', onSubmit }
    const { rerender } = render(<AcceptChecksModal {...props} targetId="cand-1" unverifiedProposal />)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('UNVERIFIED LLM PROPOSAL')).toBeInTheDocument()
    expect(within(dialog).getByText('미검증 LLM 제안')).toBeInTheDocument()
    const inputs = () => Array.from(screen.getByRole('dialog').querySelectorAll('input'))
    for (const input of inputs()) await user.type(input, 'checked')
    await user.type(screen.getByRole('dialog').querySelector('textarea')!, 'why')

    const form = screen.getByRole('dialog').querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    pending.resolve()

    rerender(<AcceptChecksModal {...props} targetId="cand-2" unverifiedProposal />)
    await waitFor(() => expect(inputs().every((i) => i.value === '')).toBe(true))
    expect(screen.getByRole('dialog').querySelector('textarea')).toHaveValue('')
  })

  it('ignores a slow validation of edited JSON and clears the report on every edit', async () => {
    const user = userEvent.setup()
    const report = { relation: 'identical_to_installed', data_only: true, permissions_granted: [], executable_content: 'none', required_review: [], installed_revision: 1, brief: { id: 'b', revision: 1, domain: 'hydrology', sha256: 'd'.repeat(64), catalogued_on: '2026', title: 'Brief', question: 'q', summary: 's', known_gap: 'g', criteria: {}, score: 1, source_title: 'src', source_url: '', data_url: '' } } as unknown as ImportedPublicBriefResult
    const slow = deferred<ImportedPublicBriefResult>()
    api.importPublicBrief.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(report)
    render(<DiscoveryImportTab sampleCandidate={{ id: 'x' } as unknown as EnrichedCandidate} />)
    const area = screen.getByRole('textbox')
    fireEvent.change(area, { target: { value: '{"brief":"A"}' } })
    await user.click(screen.getByRole('button', { name: 'Validate Brief (Data-Only)' }))
    fireEvent.change(area, { target: { value: '{"brief":"B"}' } })
    slow.resolve(report)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Data-Only Brief Validation Report')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Validate Brief (Data-Only)' }))
    expect(await screen.findByText('Data-Only Brief Validation Report')).toBeInTheDocument()
    fireEvent.change(area, { target: { value: '{"brief":"C"}' } })
    expect(screen.queryByText('Data-Only Brief Validation Report')).not.toBeInTheDocument()
  })

  it.each([
    ['RunsPage', () => <RunsPage />, 'No runs recorded yet'],
    ['InputsPage', () => <InputsPage />, 'No dataset manifests submitted'],
  ])('%s shows load errors with Retry instead of a false empty state', async (_name, page, emptyText) => {
    const user = userEvent.setup()
    setLab('en', { workspace: null, loading: false, error: 'API unreachable' })
    const { unmount } = renderInRouter(page())
    expect(screen.getByText('API unreachable')).toBeInTheDocument()
    expect(screen.queryByText(emptyText)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect((lab.value as { refreshAll: ReturnType<typeof vi.fn> }).refreshAll).toHaveBeenCalled()
    unmount()

    setLab('en', { workspace: null, loading: true, error: null })
    renderInRouter(page())
    expect(screen.queryByText(emptyText)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('drops stale rejection errors when a modal reopens or changes target, and shows loading while retrying workspace load', async () => {
    const user = userEvent.setup()
    let rejectRun: (err: Error) => void = () => {}
    const onSubmit = vi.fn(() => new Promise<void>((_, rej) => { rejectRun = rej }))
    const props = { open: true, onClose: vi.fn(), lang: 'en' as Lang, title: 'Accept', notice: null, sourceLabel: '1. Source', submitLabel: 'Accept & Open Project', onSubmit }
    const { rerender, unmount } = render(<AcceptChecksModal {...props} targetId="cand-1" unverifiedProposal />)
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
    rerender(<AcceptChecksModal {...props} open={false} targetId="cand-1" unverifiedProposal />)
    rerender(<AcceptChecksModal {...props} open targetId="cand-2" unverifiedProposal />)
    rejectRun(new Error('stale session error'))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('stale session error')).not.toBeInTheDocument()
    unmount()

    const retryPending = deferred<void>()
    setLab('en', { workspace: null, loading: false, error: 'API unreachable', refreshAll: vi.fn(() => retryPending.promise) })
    renderInRouter(<RunsPage />)
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.queryByText('The local API did not respond.')).not.toBeInTheDocument()
    retryPending.resolve()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument())
  })
})
