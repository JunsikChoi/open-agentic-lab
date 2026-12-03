import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, buildPublicManifestPreview, decideGate, fetchProjectWorkbench, submitStageArtifact } from '../../../api'
import { useLab } from '../../../context/LabContext'
import { ProjectWorkbenchPage } from '../../../pages/ProjectWorkbenchPage'
import type { LabRecord, ProjectWorkbench, ReproductionReport } from '../../../types'
import { PublicManifestModal } from '../../PublicManifestModal'
import { RecordDrawer } from '../../RecordDrawer'
import { ExportPanel } from '../ExportPanel'
import { IndependentReproductionCard } from '../IndependentReproductionCard'
import { JournalTab } from '../JournalTab'
import { ReproductionModal } from '../ReproductionModal'
import { ReservedBasinEvaluationCard } from '../ReservedBasinEvaluationCard'
import { StudyHeader } from '../StudyHeader'
import { analysisRun, hypothesisArtifact, labValue, literatureArtifact, makeWorkbench, RESERVED_SHA } from './fixtures'

vi.mock('../../../context/LabContext', () => ({ useLab: vi.fn() }))
vi.mock('../../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api')>()
  return {
    ApiError: actual.ApiError,
    fetchProjectWorkbench: vi.fn(),
    decideGate: vi.fn(),
    submitStageArtifact: vi.fn(),
    buildPublicManifestPreview: vi.fn(),
  }
})

const mockedFetch = vi.mocked(fetchProjectWorkbench)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function withProject(id: string, title: string, extra: Partial<ProjectWorkbench['project']> = {}): ProjectWorkbench {
  const wb = makeWorkbench()
  return { ...wb, project: { ...wb.project, id, title, ...extra } }
}

function Nav() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate('/projects/proj-B')}>go B</button>
}

function renderRoutes(start: string) {
  return render(
    <MemoryRouter initialEntries={[start]}>
      <Nav />
      <Routes>
        <Route path="/projects/:projectId" element={<ProjectWorkbenchPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(useLab).mockReturnValue(labValue() as unknown as ReturnType<typeof useLab>)
})

describe('red-team 1 · project state never crosses routes', () => {
  it('drops a late response for project A after navigating to B, and resets the gate rationale', async () => {
    const user = userEvent.setup()
    const lateA = deferred<ProjectWorkbench>()
    mockedFetch.mockImplementation((id: string) =>
      id === 'proj-A' ? lateA.promise : Promise.resolve(withProject('proj-B', 'Project Bravo')),
    )
    renderRoutes('/projects/proj-A')
    await user.click(screen.getByRole('button', { name: 'go B' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Project Bravo' })).toBeInTheDocument()
    lateA.resolve(withProject('proj-A', 'Project Alpha'))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText('Project Alpha')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Project Bravo')
  })

  it('does not carry a typed rationale from A to B', async () => {
    const user = userEvent.setup()
    mockedFetch.mockImplementation(async (id: string) => withProject(id, id === 'proj-A' ? 'Project Alpha' : 'Project Bravo'))
    renderRoutes('/projects/proj-A')
    await user.type(await screen.findByPlaceholderText(/Document what you verified/), 'Reviewed alpha')
    await user.click(screen.getByRole('button', { name: 'go B' }))
    await screen.findByRole('heading', { level: 1, name: 'Project Bravo' })
    expect(screen.getByPlaceholderText(/Document what you verified/)).toHaveValue('')
  })
})

describe('red-team 2 · 409 reload keeps drafts but never re-targets a rationale', () => {
  it('preserves the unsaved stage draft on Reload Latest State when the stage is unchanged', async () => {
    const user = userEvent.setup()
    const base = makeWorkbench()
    const draft: ProjectWorkbench = {
      ...base,
      project: { ...base.project, stage: 'literature', status: 'draft' },
      active_by_stage: {},
      records: [],
    }
    mockedFetch.mockResolvedValue(draft)
    vi.mocked(submitStageArtifact).mockRejectedValue(new ApiError(409, 'stale_revision', 'stale'))
    render(
      <MemoryRouter initialEntries={['/projects/proj-1']}>
        <Routes><Route path="/projects/:projectId" element={<ProjectWorkbenchPage />} /></Routes>
      </MemoryRouter>,
    )
    const form = (await screen.findByRole('button', { name: 'Submit for Gate Review' })).closest('form') as HTMLFormElement
    for (const input of within(form).getAllByRole('textbox')) await user.type(input, 'typed draft')
    await user.click(screen.getByRole('button', { name: 'Submit for Gate Review' }))
    const alert = await screen.findByRole('alert')

    mockedFetch.mockResolvedValue({ ...draft, project: { ...draft.project, revision: 6 } })
    await user.click(within(alert).getByRole('button', { name: 'Reload Latest State' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByText('rev 6')).toBeInTheDocument()
    for (const input of within(form).getAllByRole('textbox')) expect(input).toHaveValue('typed draft')
  })

  it('clears the gate rationale when the reload brings a different pending artifact', async () => {
    const user = userEvent.setup()
    const wb = makeWorkbench()
    mockedFetch.mockResolvedValue(wb)
    vi.mocked(decideGate).mockRejectedValue(new ApiError(409, 'stale_revision', 'stale'))
    render(
      <MemoryRouter initialEntries={['/projects/proj-1']}>
        <Routes><Route path="/projects/:projectId" element={<ProjectWorkbenchPage />} /></Routes>
      </MemoryRouter>,
    )
    await user.type(await screen.findByPlaceholderText(/Document what you verified/), 'Looked at the old artifact')
    await user.click(screen.getByRole('button', { name: 'Accept (G2)' }))
    const alert = await screen.findByRole('alert')

    const replacement = { ...hypothesisArtifact, id: 'art-hyp-2', revision: 6 }
    mockedFetch.mockResolvedValue({
      ...wb,
      project: { ...wb.project, revision: 6 },
      active_by_stage: { ...wb.active_by_stage, hypothesis: 'art-hyp-2' },
      records: [literatureArtifact, hypothesisArtifact, replacement],
    })
    await user.click(within(alert).getByRole('button', { name: 'Reload Latest State' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByPlaceholderText(/Document what you verified/)).toHaveValue('')
  })
})

describe('red-team 3 · confirmations are bound to their exact target', () => {
  const action = {
    method: 'camels-eval-reserved',
    label_en: 'Score once',
    label_ko: '1회 평가',
    eligible: true,
    reason: null,
    requires_confirmation: 'confirm_reserved_once',
    prepared_reserved_sha256: [RESERVED_SHA],
    evidence_class: 'independent_evaluation',
  }
  const OTHER_SHA = '9'.repeat(64)

  it('closes the holdout dialog and resets the acknowledgement when the digest changes', async () => {
    const user = userEvent.setup()
    const onRun = vi.fn(async () => undefined)
    const props = { evaluations: [], lang: 'en' as const, busy: false, onSelectRecord: vi.fn(), onRunEvaluation: onRun }
    const { rerender } = render(<ReservedBasinEvaluationCard action={action} {...props} />)
    await user.click(screen.getByRole('button', { name: 'Run Single Reserved Evaluation' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('checkbox', { name: /dddddddddddddddd/ }))

    rerender(<ReservedBasinEvaluationCard action={{ ...action, prepared_reserved_sha256: [OTHER_SHA] }} {...props} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Run Single Reserved Evaluation' }))
    const dialog = screen.getByRole('dialog')
    const box = within(dialog).getByRole('checkbox', { name: /9999999999999999/ })
    expect(box).not.toBeChecked()
    await user.click(box)
    await user.click(within(dialog).getByRole('button', { name: 'Run Single Reserved Evaluation' }))
    await waitFor(() => expect(onRun).toHaveBeenCalledWith(OTHER_SHA))
    expect(onRun).toHaveBeenCalledTimes(1)
  })

  it('closes the export dialog when the revision changes and approves the acknowledged revision', async () => {
    const user = userEvent.setup()
    const onApprove = vi.fn(async () => true)
    const base = makeWorkbench()
    const ready = (revision: number): ProjectWorkbench => ({
      ...base,
      project: { ...base.project, stage: 'ready', status: 'draft', revision },
      export: { eligible: true, approved: false, can_approve: true, can_export: false, reason: null },
    })
    const props = { exportKind: 'empirical_local_bundle', lang: 'en' as const, busy: null, onApprove, onWrite: vi.fn(), onOpenManifest: vi.fn() }
    const { rerender } = render(<ExportPanel wb={ready(5)} {...props} />)
    await user.type(screen.getByRole('textbox', { name: /Export Authorization Rationale/ }), 'Checked rights')
    await user.click(screen.getByRole('button', { name: 'Authorize Local Export' }))
    const dialog = screen.getByRole('dialog', { name: /r5/ })
    await user.click(within(dialog).getByRole('checkbox', { name: /\(r5\)/ }))

    rerender(<ExportPanel wb={ready(6)} {...props} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onApprove).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Authorize Local Export' }))
    const next = screen.getByRole('dialog', { name: /r6/ })
    await user.click(within(next).getByRole('checkbox', { name: /\(r6\)/ }))
    await user.click(within(next).getByRole('button', { name: 'Authorize Export' }))
    await waitFor(() => expect(onApprove).toHaveBeenCalledWith('Checked rights', 6))
  })
})

describe('red-team 4 · reproduction digest is read-only and submits once', () => {
  it('keeps the method digest read-only and ignores a second submit while the first is pending', async () => {
    const user = userEvent.setup()
    const pending = deferred<boolean>()
    const onSubmit = vi.fn(() => pending.promise)
    render(
      <ReproductionModal open onClose={vi.fn()} analysisRuns={[analysisRun]} defaultAnalysisRunId="run-1" defaultDatasetSha=""
        actor="tester" lang="en" busy={false} onSubmitReport={onSubmit} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByPlaceholderText('64-hex sha256…')[0]).toHaveAttribute('readonly')
    await user.type(within(dialog).getByRole('textbox', { name: /Reproduction Notes/ }), 'notes')
    const form = dialog.querySelector('form') as HTMLFormElement
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    pending.resolve(true)
  })

  it('refuses submission when the selected run has no recorded method digest', () => {
    const bare = { ...analysisRun, payload: { ...analysisRun.payload, result: {} } }
    render(
      <ReproductionModal open onClose={vi.fn()} analysisRuns={[bare]} defaultAnalysisRunId="run-1" defaultDatasetSha=""
        actor="tester" lang="en" busy={false} onSubmitReport={vi.fn(async () => true)} />,
    )
    expect(screen.getByRole('button', { name: 'Save Reproduction Report' })).toBeDisabled()
  })
})

describe('red-team 5 · synthetic evidence is never styled as verified', () => {
  it('uses demo tones for a synthetic reproduction and a synthetic export callout', () => {
    const rep = {
      id: 'rep-1', revision: 7, created_at: '2026-01-03T00:00:00Z', sha256: 'e'.repeat(64), actor: 'a', reproducer: 'r',
      analysis_record_id: 'run-1', outcome: 'reproduced', independent_data: true, method_sha256: '', dataset_sha256: '',
      method_matches_original: true, dataset_matches_original: false, metrics: {}, original_metrics: null, notes: '',
      evidence_class: 'demo', current_lineage: true,
    } as ReproductionReport
    const { container } = render(
      <IndependentReproductionCard reproductions={[rep]} analysisRuns={[analysisRun]} defaultAnalysisRunId="run-1" defaultDatasetSha=""
        evidenceLevel="L0" isSynthetic actor="a" lang="en" busy={false} onSelectRecord={vi.fn()} onSubmitReport={vi.fn()} />,
    )
    expect(container.querySelector('[data-tone="verified"]')).toBeNull()
    expect(screen.getAllByText('SYNTHETIC DEMO').length).toBeGreaterThan(0)

    const base = makeWorkbench()
    const approved: ProjectWorkbench = {
      ...base,
      project: { ...base.project, stage: 'ready', status: 'draft' },
      export: { eligible: true, approved: true, can_approve: false, can_export: true, reason: null },
    }
    const panel = render(
      <ExportPanel wb={approved} exportKind="synthetic_software_walkthrough" lang="en" busy={null}
        onApprove={vi.fn()} onWrite={vi.fn()} onOpenManifest={vi.fn()} />,
    )
    expect(panel.container.querySelector('[data-tone="verified"]')).toBeNull()

    // Workflow records export_approval without payload.evidence_class; synthetic studies must still avoid verified styling.
    const exportApproval: LabRecord = {
      id: 'exp-1',
      project_id: 'proj-1',
      revision: 7,
      kind: 'export_approval',
      created_at: '2026-01-03T00:00:00Z',
      sha256: 'f'.repeat(64),
      standing: 'current_export_approval',
      payload: { actor: 'reviewer', rationale: 'Walkthrough bundle approved for local review', rights_checked: true },
    }
    const journal = render(<JournalTab records={[exportApproval]} lang="en" isSynthetic onInspect={vi.fn()} />)
    expect(journal.container.querySelector('[data-tone="verified"]')).toBeNull()
    expect(journal.container.querySelector('[data-tone="demo"]')).not.toBeNull()

    render(
      <RecordDrawer record={exportApproval} allRecords={[exportApproval]} lang="en" isSynthetic onClose={vi.fn()} onSelectRecord={vi.fn()} />,
    )
    const drawer = screen.getByRole('dialog', { name: 'Immutable Record Inspector' })
    expect(drawer.querySelector('[data-tone="verified"]')).toBeNull()
    expect(drawer.querySelector('[data-tone="demo"]')).not.toBeNull()

    const syntheticApproved: ProjectWorkbench = {
      ...base,
      project: { ...base.project, stage: 'ready', status: 'approved' },
      evidence: { ...base.evidence, synthetic: true },
    }
    const header = render(
      <MemoryRouter>
        <StudyHeader wb={syntheticApproved} isL3={false} lang="en" onRevise={vi.fn()} onInspect={vi.fn()} />
      </MemoryRouter>,
    )
    expect(header.container.querySelector('[data-tone="verified"]')).toBeNull()
  })
})

describe('red-team 6 · manifest preview is session-bound', () => {
  it('drops a late preview after an edit and names the download after the generated id', async () => {
    const user = userEvent.setup()
    const late = deferred<any>()
    const mocked = vi.mocked(buildPublicManifestPreview)
    mocked.mockReturnValueOnce(late.promise)
    const result = { sha256: 'a'.repeat(64), scope: 'public', canonical_json: '{}' } as any
    render(<PublicManifestModal open onClose={vi.fn()} wb={withProject('proj-1', 'Basin study')} />)
    const idInput = screen.getByRole('textbox', { name: /Manifest Slug ID/ })
    await user.type(screen.getByRole('textbox', { name: /Rights Statement/ }), 'CC-BY-4.0')
    await user.click(screen.getByRole('button', { name: 'Generate Sanitized Preview' }))
    await user.type(idInput, '-x')
    late.resolve(result)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByRole('button', { name: /MANIFEST SHA-256/ })).not.toBeInTheDocument()

    mocked.mockResolvedValueOnce(result)
    await user.click(screen.getByRole('button', { name: 'Generate Sanitized Preview' }))
    expect(await screen.findByRole('button', { name: 'basin-study-x.json' })).toBeInTheDocument()
    await user.type(idInput, 'y')
    expect(screen.queryByRole('button', { name: /\.json$/ })).not.toBeInTheDocument()
  })
})

describe('red-team 7 · journal filter meets the 36px target minimum', () => {
  it('renders the filter segments at md size', () => {
    render(<JournalTab records={[literatureArtifact]} lang="en" onInspect={vi.fn()} />)
    for (const radio of screen.getAllByRole('radio')) expect(radio.closest('[role="radiogroup"]')?.className).toContain('min-h-[var(--btn-height-md)]')
  })
})
