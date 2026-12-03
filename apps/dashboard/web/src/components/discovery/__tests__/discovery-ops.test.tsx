import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArxivSnapshot, EvaluationReport, Lang, LabSummary, ProviderSettings, SynthesizedCandidate } from '../../../types'

const api = vi.hoisted(() => ({
  fetchPapers: vi.fn(),
  fetchSynthesizedDiscovery: vi.fn(),
  fetchProviderSettings: vi.fn(),
  saveProviderSettings: vi.fn(),
  runOfflineEvaluation: vi.fn(),
  registerDomain: vi.fn(),
  fetchLab: vi.fn(),
}))

vi.mock('../../../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../api')>()), ...api }))

const lab = vi.hoisted(() => ({ lang: 'en' as Lang, value: null as unknown }))
vi.mock('../../../context/LabContext', () => ({ useLab: () => lab.value }))

import { ApiError } from '../../../api'
import { CustomDomainModal } from '../../CustomDomainModal'
import { DiscoveryArxivTab } from '../../DiscoveryArxivTab'
import { SettingsPage } from '../../../pages/SettingsPage'
import { arxivStepStates } from '../ArxivProgress'

const providerSettings: ProviderSettings = {
  revision: 0,
  updated_at: null,
  updated_by: null,
  endpoint_url: 'http://127.0.0.1:8080',
  endpoint_remote: false,
  allow_remote: false,
  default_model: null,
  max_project_calls: 12,
  max_role_calls: 4,
  timeout_seconds: 60,
  api_key_env: null,
  api_key_present: false,
  explicit: [],
  bounds: { max_project_calls: [1, 100], max_role_calls: [1, 50], timeout_seconds: [5, 180] },
  providers: ['mock', 'llama.cpp', 'openai_compat'],
}

const labSummary = {
  domains: ['hydrology', 'world_models'],
  domain_registry: {
    builtin: [],
    custom: [{ id: 'world_models', label_en: 'World Models & JEPA', label_ko: 'AI 월드 모델 (JEPA)', default_query: 'JEPA', arxiv_categories: ['cs.LG'] }],
    presets: [],
  },
  provider_settings: providerSettings,
  llama_server: { checked: false, reachable: null, endpoint: 'http://127.0.0.1:8080' },
  data_dir: '/tmp/lab',
  schema_version: 1,
} as unknown as LabSummary

const paper = (id: string, title: string) => ({
  arxiv_id: id,
  version: 'v1',
  title,
  authors: ['A. Author'],
  author_count: 1,
  published: '2024-01-01',
  updated: null,
  summary: 'Abstract text.',
  categories: ['cs.LG'],
  url: `https://arxiv.org/abs/${id}`,
  pdf_url: `https://arxiv.org/pdf/${id}`,
})

const snapshot = {
  snapshot_id: 'snap-1',
  domain: 'world_models',
  query: 'JEPA',
  search_query: 'all:JEPA',
  sort: 'relevance',
  fetched_at: '2026-01-01T00:00:00Z',
  status: 'ok',
  error: null,
  sha256: 'a'.repeat(64),
  paper_count: 2,
  total_results: 2,
  papers: [paper('2401.10001', 'Joint-Embedding Predictive Architectures'), paper('2402.20002', 'Latent Rollouts')],
  verification: 'metadata_snapshot',
} as unknown as ArxivSnapshot

const candidate = {
  id: 'synth-1',
  domain: 'world_models',
  snapshot_id: 'snap-1',
  snapshot_sha256: 'b'.repeat(64),
  provider: 'mock',
  model: 'mock-synthesis',
  created_at: '2026-01-01T00:00:00Z',
  title: 'Latent vs pixel objectives',
  question: 'Do latent objectives generalize better?',
  summary: 's',
  known_gap: 'g',
  validation: 'v',
  uncertainty: 'u',
  cited_arxiv_ids: ['2401.10001'],
  ungrounded_citations: [],
  suggested_criteria: {},
  score: 70,
  source_papers: [snapshot.papers[0]],
  sha256: 'c'.repeat(64),
  triage_status: 'unreviewed',
  triage_revision: 0,
  triage_history: [],
} as unknown as SynthesizedCandidate

function setLab(lang: Lang) {
  lab.value = {
    lang,
    lab: labSummary,
    actor: 'tester',
    setActor: vi.fn(),
    notify: vi.fn(),
    refreshAll: vi.fn().mockResolvedValue(undefined),
  }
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
