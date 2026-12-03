import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, decideGate, fetchProjectWorkbench } from '../../../api'
import { useLab } from '../../../context/LabContext'
import { ProjectWorkbenchPage } from '../../../pages/ProjectWorkbenchPage'
import type { LabRecord, StructuredClaim } from '../../../types'
import { RecordDrawer } from '../../RecordDrawer'
import { ReproductionModal } from '../ReproductionModal'
import { ReservedBasinEvaluationCard } from '../ReservedBasinEvaluationCard'
import { StructuredClaimsEditor } from '../StructuredClaimsEditor'
import {
  analysisRun,
  DATASET_SHA,
  hypothesisArtifact,
  labValue,
  literatureArtifact,
  makeWorkbench,
  METHOD_SHA,
  RECORD_SHA,
  RESERVED_SHA,
} from './fixtures'

vi.mock('../../../context/LabContext', () => ({ useLab: vi.fn() }))
vi.mock('../../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api')>()
  return { ApiError: actual.ApiError, fetchProjectWorkbench: vi.fn(), decideGate: vi.fn() }
})

const mockedLab = vi.mocked(useLab)
const mockedFetch = vi.mocked(fetchProjectWorkbench)
const mockedDecide = vi.mocked(decideGate)

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/projects/proj-1']}>
      <Routes>
        <Route path="/projects/:projectId" element={<ProjectWorkbenchPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockedLab.mockReturnValue(labValue() as unknown as ReturnType<typeof useLab>)
  mockedFetch.mockResolvedValue(makeWorkbench())
})

describe('ProjectWorkbenchPage · Workbench 2.0 layout', () => {
  it('renders the study header, G1–G7 gate stepper, split layout and an Unknown provider cost', async () => {
    const { container } = renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Repeatability baseline study' })).toBeInTheDocument()

    const sticky = screen.getByRole('region', { name: 'Study status summary' })
    expect(sticky.className).toContain('[@media(min-width:1024px)_and_(min-height:820px)]:sticky')
    expect(sticky.className).toContain('[@media(min-width:1024px)_and_(min-height:820px)]:top-[var(--header-height)]')
    expect(within(sticky).getByRole('heading', { level: 1 })).toHaveClass('line-clamp-2')
    expect(within(sticky).getByRole('heading', { level: 1 })).toHaveAttribute('title', 'Repeatability baseline study')
    expect(within(sticky).getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(within(sticky).getByRole('button', { name: 'Reopen / Revise Stage' })).toBeInTheDocument()

    const stepper = within(sticky).getByRole('navigation', { name: /Research gate pipeline/ })
    const states = Array.from(stepper.querySelectorAll('[data-state]')).map((el) => el.getAttribute('data-state'))
    expect(states).toEqual(['done', 'attention', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming'])
    expect(within(stepper).getByText('G7')).toBeInTheDocument()

    for (const name of ['Stage Workbench', 'Provenance Graph', 'Manuscript & Export']) {
      expect(screen.getByRole('tab', { name: new RegExp(name) })).toBeInTheDocument()
    }
    expect(container.querySelector('.xl\\:grid-cols-\\[minmax\\(0\\,1fr\\)_360px\\]')).not.toBeNull()
    expect(screen.getByRole('complementary', { name: 'Evidence and gate inspector rail' })).toBeInTheDocument()

    const cost = screen.getByText('Provider Fees').nextElementSibling
    expect(cost?.tagName).toBe('DD')
    expect(cost).toHaveTextContent('Unknown')
    expect(cost).not.toHaveTextContent('0')
    // The evidence label is rendered exactly once (the browser smoke test uses a strict locator).
    expect(screen.getAllByText('Illustrative · synthetic workflow')).toHaveLength(1)
  })

  it('shows 미확인 in Korean and a USD figure only when the cost is known', async () => {
    mockedLab.mockReturnValue(labValue({ lang: 'ko' }) as unknown as ReturnType<typeof useLab>)
    const first = renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('기록된 모델 비용').nextElementSibling).toHaveTextContent('미확인')
    first.unmount()

    mockedLab.mockReturnValue(labValue() as unknown as ReturnType<typeof useLab>)
    const wb = makeWorkbench()
    mockedFetch.mockResolvedValue({ ...wb, accounting: { ...wb.accounting, cost_known: true, total_cost_usd: 0.42 } })
    renderPage()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('Provider Fees').nextElementSibling).toHaveTextContent('USD 0.42')
  })

  it('surfaces a 409 revision conflict in a ConflictBanner and recovers with Reload Latest State', async () => {
    const user = userEvent.setup()
    mockedDecide.mockRejectedValue(new ApiError(409, 'stale_revision', 'expected revision 5, found 6'))
    renderPage()
    await user.type(await screen.findByPlaceholderText(/Document what you verified/), 'Checked the protocol.')
    await user.click(screen.getByRole('button', { name: 'Accept (G2)' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Revision Conflict Detected (409 Conflict')
    expect(alert).toHaveTextContent('expected revision 5, found 6')
    expect(screen.getAllByRole('alert')).toHaveLength(1)

    mockedFetch.mockClear()
    await user.click(within(alert).getByRole('button', { name: 'Reload Latest State' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(mockedFetch).toHaveBeenCalledWith('proj-1')
  })

  it('wraps long submitted values instead of widening the review list', async () => {
    renderPage()
    const pathValue = await screen.findByText(/very\/long/)
    expect(pathValue.className).toContain('[overflow-wrap:anywhere]')
    expect(pathValue.closest('dl')?.className).toContain('grid-cols-1')
  })
})

describe('ReservedBasinEvaluationCard · single-use holdout ConfirmDialog', () => {
  const action = {
    method: 'camels-eval-reserved',
    label_en: 'Score the frozen predictors once',
    label_ko: '동결 예측기 1회 평가',
    eligible: true,
    reason: null,
    requires_confirmation: 'confirm_reserved_once',
    prepared_reserved_sha256: [RESERVED_SHA],
    evidence_class: 'independent_evaluation',
  }

  it('keeps the evaluation behind an explicit acknowledgement checkbox and runs it once', async () => {
    const user = userEvent.setup()
    const onRun = vi.fn(async () => undefined)
    render(
      <ReservedBasinEvaluationCard action={action} evaluations={[]} lang="en" busy={false} onSelectRecord={vi.fn()} onRunEvaluation={onRun} />,
    )
    expect(screen.getByText('Reserved-Basin Holdout Evaluation')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Run Single Reserved Evaluation' }))

    const dialog = screen.getByRole('dialog', { name: 'Confirm Single-Use Holdout Evaluation' })
    expect(within(dialog).getByText('LOCKED HOLDOUT · SINGLE USE')).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Run Single Reserved Evaluation' })
    expect(confirm).toBeDisabled()
    await user.click(confirm)
    expect(onRun).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole('checkbox', { name: /confirm_reserved_once/ }))
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onRun).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledWith(RESERVED_SHA)
  })

  it('cannot be opened when the action is not eligible', () => {
    render(
      <ReservedBasinEvaluationCard
        action={{ ...action, eligible: false }}
        evaluations={[]}
        lang="en"
        busy={false}
        onSelectRecord={vi.fn()}
        onRunEvaluation={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'Run Single Reserved Evaluation' })).toBeDisabled()
  })
})

function ClaimsHarness({ records }: { records: LabRecord[] }) {
  const [claims, setClaims] = useState<StructuredClaim[]>([])
  return <StructuredClaimsEditor claims={claims} records={records} lang="en" onChange={setClaims} />
}

describe('Multi-claim editor and reproduction report', () => {
  it('never reuses claim IDs after removal and keeps typing focus stable', async () => {
    const user = userEvent.setup()
    const { container } = render(<ClaimsHarness records={[literatureArtifact, analysisRun]} />)
    const add = screen.getByRole('button', { name: 'Add Claim' })
    await user.click(add)
    await user.click(add)
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[0])
    await user.click(add)
    expect(screen.getByText('#1 · claim-2')).toBeInTheDocument()
    expect(screen.getByText('#2 · claim-3')).toBeInTheDocument()

    const cards = container.querySelectorAll('div.space-y-3.rounded-lg.border')
    expect(cards).toHaveLength(2)
    expect(cards[1].querySelectorAll('select')[1]).toHaveValue('supported')

    const text = screen.getAllByPlaceholderText(/Write a specific, traceable claim/)[0]
    await user.type(text, 'Lower MAE')
    expect(text).toHaveValue('Lower MAE')
    expect(text).toHaveFocus()

    await user.selectOptions(screen.getByLabelText('Select supporting evidence for claim-2'), 'run-1')
    expect(within(cards[0] as HTMLElement).getByText(/r4 · oal\.fixture\.mae/, { selector: 'span' })).toBeInTheDocument()
  })

  it('prefills the method digest from result.method.sha256 and rejects non-finite metrics', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => true)
    render(
      <ReproductionModal
        open
        onClose={vi.fn()}
        analysisRuns={[analysisRun]}
        defaultAnalysisRunId="run-1"
        defaultDatasetSha=""
        actor="tester"
        lang="en"
        busy={false}
        onSubmitReport={onSubmit}
      />,
    )
    const dialog = screen.getByRole('dialog', { name: 'Record Independent Reproduction Report' })
    const [methodInput, datasetInput] = within(dialog).getAllByPlaceholderText('64-hex sha256…')
    expect(methodInput).toHaveValue(METHOD_SHA)
    expect(methodInput).not.toHaveValue(RECORD_SHA)
    expect(datasetInput).toHaveValue(DATASET_SHA)

    await user.type(within(dialog).getByPlaceholderText(/monthly_median_mae/), '{{"mae": "nope"}')
    await user.type(within(dialog).getByRole('textbox', { name: /Reproduction Notes/ }), 'Re-ran locally.')
    await user.click(within(dialog).getByRole('button', { name: 'Save Reproduction Report' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('must be a finite number')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('leaves the method digest empty when the run has no method hash', () => {
    const bare: LabRecord = { ...analysisRun, payload: { ...analysisRun.payload, result: { dataset_sha256: DATASET_SHA } } }
    render(
      <ReproductionModal
        open
        onClose={vi.fn()}
        analysisRuns={[bare]}
        defaultAnalysisRunId="run-1"
        defaultDatasetSha=""
        actor="tester"
        lang="en"
        busy={false}
        onSubmitReport={vi.fn(async () => true)}
      />,
    )
    expect(screen.getAllByPlaceholderText('64-hex sha256…')[0]).toHaveValue('')
  })
})

describe('RecordDrawer', () => {
  it('is an ODS dialog named Immutable Record Inspector with a focus trap and Escape close', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <>
        <button type="button">outside</button>
        <RecordDrawer record={hypothesisArtifact} allRecords={[literatureArtifact, hypothesisArtifact]} lang="en" onClose={onClose} onSelectRecord={vi.fn()} />
      </>,
    )
    const drawer = screen.getByRole('dialog', { name: 'Immutable Record Inspector' })
    expect(drawer).toHaveAttribute('aria-modal', 'true')
    expect(within(drawer).getByText('hypothesis protocol')).toBeInTheDocument()

    for (let i = 0; i < 12; i++) {
      await user.tab()
      expect(drawer.contains(document.activeElement)).toBe(true)
    }
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
