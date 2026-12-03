import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DataTable, KeyValueList } from '../data'
import type { DataTableColumn } from '../data'
import {
  Badge,
  CodeBlock,
  HashChip,
  Panel,
  StatusDot,
  Surface,
  statusTone,
} from '../surface'
import type { BadgeTone } from '../surface'

describe('Surface & Panel primitives', () => {
  it('renders Surface across semantic layers, elements, and padding options', () => {
    const { rerender } = render(
      <Surface data-testid="surface">
        <span>Body</span>
      </Surface>,
    )
    let node = screen.getByTestId('surface')
    expect(node.tagName).toBe('DIV')
    expect(node.className).toContain('bg-surface-1')
    expect(node.className).toContain('min-w-0')

    rerender(
      <Surface data-testid="surface" as="article" layer="elevated" padded>
        <span>Elevated</span>
      </Surface>,
    )
    node = screen.getByTestId('surface')
    expect(node.tagName).toBe('ARTICLE')
    expect(node.className).toContain('bg-elevated')
    expect(node.className).toContain('p-4')

    rerender(
      <Surface data-testid="surface" as="section" layer="subtle">
        <span>Subtle</span>
      </Surface>,
    )
    node = screen.getByTestId('surface')
    expect(node.tagName).toBe('SECTION')
    expect(node.className).toContain('bg-surface-subtle')
  })

  it('renders Panel with title, subtitle, action, layer 2, and noPad support', () => {
    const { rerender } = render(
      <Panel
        title="Run Summary"
        subtitle="CAMELS-KR dev split"
        action={<button type="button">Export</button>}
      >
        <p>Metrics body</p>
      </Panel>,
    )

    expect(screen.getByRole('heading', { name: 'Run Summary', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('CAMELS-KR dev split')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument()
    expect(screen.getByText('Metrics body').parentElement?.className).toContain('p-5')

    const section = screen.getByText('Run Summary').closest('section')
    expect(section?.className).toContain('shadow-[var(--shadow-card)]')
    expect(section?.className).toContain('bg-surface-1')

    rerender(
      <Panel layer={2} noPad data-testid="panel-2">
        <p>Inset body</p>
      </Panel>,
    )
    const panel2 = screen.getByTestId('panel-2')
    expect(panel2.className).toContain('bg-surface-2')
    expect(screen.getByText('Inset body').parentElement?.className).toBe('')
  })
})

describe('Badge, statusTone & StatusDot', () => {
  it('supports all 9 ODS tones and applies .ods-demo-hatch on demo tone', () => {
    const tones: BadgeTone[] = [
      'neutral',
      'accent',
      'verified',
      'info',
      'attention',
      'danger',
      'agent',
      'demo',
      'holdout',
    ]

    render(
      <div>
        {tones.map((tone) => (
          <Badge key={tone} tone={tone} data-testid={`badge-${tone}`}>
            {tone}
          </Badge>
        ))}
      </div>,
    )

    for (const tone of tones) {
      const badge = screen.getByTestId(`badge-${tone}`)
      expect(badge).toHaveAttribute('data-tone', tone)
      expect(badge).toHaveTextContent(tone)
    }

    expect(screen.getByTestId('badge-demo').className).toContain('ods-demo-hatch')
    expect(screen.getByTestId('badge-holdout').className).toContain('bg-intent-holdout-bg')
  })

  it('preserves all statusTone mappings plus holdout and locked', () => {
    const cases: Array<[string | null | undefined, BadgeTone]> = [
      ['accepted', 'verified'],
      ['approved', 'verified'],
      ['succeeded', 'verified'],
      ['prepared', 'verified'],
      ['current_input', 'verified'],
      ['current_decision', 'verified'],
      ['current_export_approval', 'verified'],
      ['current_lineage', 'verified'],
      ['fresh', 'verified'],
      ['reproduced', 'verified'],
      ['supported', 'verified'],
      ['independent_evaluation', 'verified'],
      ['reproduction_report', 'verified'],
      ['L3', 'verified'],
      ['L3_reproduced', 'verified'],
      ['review_pending', 'attention'],
      ['changes_requested', 'attention'],
      ['reserved', 'attention'],
      ['awaiting_receipt', 'attention'],
      ['deferred', 'attention'],
      ['stale', 'attention'],
      ['qualified', 'attention'],
      ['partially_reproduced', 'attention'],
      ['insufficient', 'attention'],
      ['failed', 'danger'],
      ['rejected', 'danger'],
      ['declined', 'danger'],
      ['invalid', 'danger'],
      ['unavailable', 'danger'],
      ['stale_discarded', 'danger'],
      ['contradictory', 'danger'],
      ['contradicted', 'danger'],
      ['model_suggestion', 'agent'],
      ['demo', 'demo'],
      ['synthetic_demo', 'demo'],
      ['holdout', 'holdout'],
      ['locked', 'holdout'],
      ['draft', 'info'],
      ['development_estimate', 'info'],
      ['unknown_status', 'neutral'],
      [null, 'neutral'],
      [undefined, 'neutral'],
    ]

    for (const [status, expected] of cases) {
      expect(statusTone(status), `status=${String(status)}`).toBe(expected)
    }
  })

  it('sets aria-hidden on decorative StatusDot and renders visible or aria labels accessibly', () => {
    const { rerender } = render(<StatusDot tone="verified" data-testid="dot" />)
    expect(screen.getByTestId('dot')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('dot').className).toContain('bg-intent-verified-solid')

    rerender(<StatusDot tone="danger" aria-label="Pipeline failed" />)
    const imgDot = screen.getByRole('img', { name: 'Pipeline failed' })
    expect(imgDot).not.toHaveAttribute('aria-hidden')

    rerender(<StatusDot tone="attention" label="Review pending" />)
    expect(screen.getByText('Review pending')).toBeInTheDocument()
  })
})

describe('HashChip & CodeBlock', () => {
  it('truncates hash to 12 chars in .ods-mono-data and copies full hash with live feedback', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    const fullHash = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'

    render(<HashChip hash={fullHash} label="SHA256" />)

    const button = screen.getByRole('button', { name: /Copy hash SHA256/i })
    expect(button).toHaveAttribute('title', fullHash)
    expect(button.className).toContain('min-h-[var(--btn-height-md)]')

    const monoText = screen.getByText('0123456789ab…')
    expect(monoText.className).toContain('ods-mono-data')

    await user.click(button)

    expect(writeText).toHaveBeenCalledWith(fullHash)
    expect(screen.getByRole('status')).toHaveTextContent('Copied 0123456789ab…')
    expect(button).toHaveAttribute('aria-label', 'Copied: SHA256')
  })

  it('renders CodeBlock with label, maxHeight, and copy button', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    const snippet = 'oal run --study camels-kr --seed 42'

    render(<CodeBlock code={snippet} label="CLI Command" maxHeight={180} />)

    expect(screen.getByText('CLI Command')).toBeInTheDocument()
    const codeEl = screen.getByText(snippet)
    expect(codeEl.closest('pre')).toHaveStyle({ maxHeight: '180px' })
    expect(codeEl.closest('pre')?.className).toContain('ods-mono-data')

    await user.click(screen.getByRole('button', { name: 'Copy' }))

    expect(writeText).toHaveBeenCalledWith(snippet)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })
})

describe('DataTable & KeyValueList', () => {
  interface MetricRow {
    id: string
    basin: string
    mae: number | null
  }

  const columns: DataTableColumn<MetricRow>[] = [
    {
      key: 'basin',
      header: 'Basin',
      sortable: true,
      render: (row) => row.basin,
    },
    {
      key: 'mae',
      header: 'MAE',
      align: 'right',
      mono: true,
      sortable: true,
      render: (row) => (row.mae === null ? '—' : row.mae.toFixed(2)),
    },
    {
      key: 'id',
      header: 'ID',
      mono: true,
      render: (row) => row.id,
    },
  ]

  const rows: MetricRow[] = [
    { id: 'r-2', basin: 'Nakdong', mae: 12.4 },
    { id: 'r-1', basin: 'Han', mae: 3.1 },
    { id: 'r-3', basin: 'Geum', mae: null },
  ]

  it('renders responsive table and toggles client-side sorting with aria-sort', async () => {
    const user = userEvent.setup()
    const onRowClick = vi.fn()

    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        caption="Basin metrics"
        onRowClick={onRowClick}
      />,
    )

    const table = screen.getByRole('table', { name: 'Basin metrics' })
    expect(table.parentElement?.className).toContain('min-w-0')
    expect(table.parentElement?.className).toContain('overflow-x-auto')

    const basinHeader = screen.getByRole('columnheader', { name: 'Basin' })
    const maeHeader = screen.getByRole('columnheader', { name: 'MAE' })
    const idHeader = screen.getByRole('columnheader', { name: 'ID' })

    expect(basinHeader).toHaveAttribute('aria-sort', 'none')
    expect(maeHeader).toHaveAttribute('aria-sort', 'none')
    expect(idHeader).not.toHaveAttribute('aria-sort')

    // Sort by MAE ascending: 3.1, 12.4, null (null stays last)
    await user.click(within(maeHeader).getByRole('button', { name: 'MAE' }))
    expect(maeHeader).toHaveAttribute('aria-sort', 'ascending')
    expect(basinHeader).toHaveAttribute('aria-sort', 'none')

    let bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows.map((tr) => tr.textContent)).toEqual([
      'Han3.10r-1',
      'Nakdong12.40r-2',
      'Geum—r-3',
    ])

    // Toggle MAE descending: 12.4, 3.1, null (null still last)
    await user.click(within(maeHeader).getByRole('button', { name: 'MAE' }))
    expect(maeHeader).toHaveAttribute('aria-sort', 'descending')

    bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows.map((tr) => tr.textContent)).toEqual([
      'Nakdong12.40r-2',
      'Han3.10r-1',
      'Geum—r-3',
    ])

    // Click first sorted row
    await user.click(bodyRows[0])
    expect(onRowClick).toHaveBeenCalledWith(rows[0])

    // Check right alignment and mono typography on MAE cell
    const maeCell = within(bodyRows[0]).getByText('12.40')
    expect(maeCell.className).toContain('ods-mono-data')
    expect(maeCell.className).toContain('text-right')
  })

  it('renders loading and empty state slots', () => {
    const { rerender } = render(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        loading
        loadingState={<span>Loading metrics…</span>}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Loading metrics…')

    rerender(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        emptyState={<span>No runs recorded yet.</span>}
      />,
    )
    expect(screen.getByText('No runs recorded yet.')).toBeInTheDocument()
  })

  it('renders KeyValueList as a <dl> grid with mono styling and column counts', () => {
    const { container } = render(
      <KeyValueList
        columns={3}
        items={[
          { label: 'Method', value: 'seasonal-baseline-v1', mono: true },
          { label: 'Domain', value: 'Hydrology' },
          { label: 'Split', value: 'dev-only' },
        ]}
      />,
    )

    const dl = container.querySelector('dl')
    expect(dl).toBeInTheDocument()
    expect(dl?.className).toContain('lg:grid-cols-3')
    expect(screen.getByText('Method').tagName).toBe('DT')
    const ddMethod = screen.getByText('seasonal-baseline-v1')
    expect(ddMethod.tagName).toBe('DD')
    expect(ddMethod.className).toContain('ods-mono-data')
    expect(screen.getByText('Hydrology').className).toContain('ods-body-sm')
  })
})
