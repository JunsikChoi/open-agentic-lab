import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DataTable, KeyValueList } from '../data'
import type { DataTableColumn } from '../data'
import { Badge, CodeBlock, HashChip, Panel, StatusDot, Surface, statusTone } from '../surface'
import type { BadgeTone } from '../surface'

describe('Surface & Panel primitives', () => {
  it('renders Surface across semantic layers, elements, and padding options', () => {
    const { rerender } = render(<Surface data-testid="surface">Body</Surface>)
    let node = screen.getByTestId('surface')
    expect(node.tagName).toBe('DIV')
    expect(node.className).toContain('bg-surface-1')
    expect(node.className).toContain('min-w-0')

    rerender(
      <Surface data-testid="surface" as="article" layer="elevated" padded>
        Elevated
      </Surface>,
    )
    node = screen.getByTestId('surface')
    expect(node.tagName).toBe('ARTICLE')
    expect(node.className).toContain('bg-elevated')
    expect(node.className).toContain('p-4')

    rerender(
      <Surface data-testid="surface" as="section" layer="subtle">
        Subtle
      </Surface>,
    )
    node = screen.getByTestId('surface')
    expect(node.tagName).toBe('SECTION')
    expect(node.className).toContain('bg-surface-subtle')
  })

  it('renders Panel with title, subtitle, action, layer 2, and noPad support', () => {
    const { rerender } = render(
      <Panel title="Run Summary" subtitle="CAMELS-KR dev split" action={<button type="button">Export</button>}>
        <p>Metrics body</p>
      </Panel>,
    )
    expect(screen.getByRole('heading', { name: 'Run Summary', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('CAMELS-KR dev split')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument()
    const section = screen.getByText('Run Summary').closest('section')
    expect(section?.className).toContain('shadow-[var(--shadow-card)]')
    expect(section?.className).toContain('bg-surface-1')

    rerender(
      <Panel layer={2} noPad data-testid="panel-2">
        <p>Inset body</p>
      </Panel>,
    )
    expect(screen.getByTestId('panel-2').className).toContain('bg-surface-2')
    expect(screen.getByText('Inset body').parentElement?.className).toBe('')
  })
})

describe('Badge, statusTone & StatusDot', () => {
  it('supports all 9 ODS tones and applies .ods-demo-hatch on demo tone', () => {
    const tones: BadgeTone[] = [
      'neutral', 'accent', 'verified', 'info', 'attention', 'danger', 'agent', 'demo', 'holdout',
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
      expect(screen.getByTestId(`badge-${tone}`)).toHaveAttribute('data-tone', tone)
    }
    expect(screen.getByTestId('badge-demo').className).toContain('ods-demo-hatch')
    expect(screen.getByTestId('badge-holdout').className).toContain('bg-intent-holdout-bg')
  })

  it('preserves all statusTone mappings plus holdout, locked, and prototype-safe fallback', () => {
    const groups: Array<[BadgeTone, Array<string | null | undefined>]> = [
      [
        'verified',
        [
          'accepted', 'approved', 'succeeded', 'prepared', 'current_input', 'current_decision',
          'current_export_approval', 'current_lineage', 'fresh', 'reproduced', 'supported',
          'independent_evaluation', 'reproduction_report', 'L3', 'L3_reproduced',
        ],
      ],
      [
        'attention',
        [
          'review_pending', 'changes_requested', 'reserved', 'awaiting_receipt', 'deferred',
          'stale', 'qualified', 'partially_reproduced', 'insufficient',
        ],
      ],
      [
        'danger',
        [
          'failed', 'rejected', 'declined', 'invalid', 'unavailable',
          'stale_discarded', 'contradictory', 'contradicted',
        ],
      ],
      ['agent', ['model_suggestion']],
      ['demo', ['demo', 'synthetic_demo']],
      ['holdout', ['holdout', 'locked']],
      ['info', ['draft', 'development_estimate']],
      ['neutral', ['unknown_status', 'constructor', '__proto__', 'toString', 'hasOwnProperty', null, undefined]],
    ]
    for (const [expected, inputs] of groups) {
      for (const status of inputs) {
        expect(statusTone(status), `status=${String(status)}`).toBe(expected)
      }
    }
  })

  it('sets aria-hidden on decorative StatusDot and renders visible or aria labels accessibly', () => {
    const { rerender } = render(<StatusDot tone="verified" data-testid="dot" />)
    expect(screen.getByTestId('dot')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('dot').className).toContain('bg-intent-verified-solid')

    rerender(<StatusDot tone="danger" aria-label="Pipeline failed" />)
    expect(screen.getByRole('img', { name: 'Pipeline failed' })).not.toHaveAttribute('aria-hidden')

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
    expect(button.className).toContain('min-h-[var(--touch-desktop-min)]')
    expect(button.className).toContain('[@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]')
    expect(screen.getByText('0123456789ab…').className).toContain('ods-mono-data')

    await user.click(button)
    expect(writeText).toHaveBeenCalledWith(fullHash)
    expect(button).toHaveAttribute('data-copy-state', 'copied')
    expect(button).toHaveAttribute('aria-label', 'Copied: SHA256')
    expect(screen.getByRole('status')).toHaveTextContent('Copied 0123456789ab…')
  })

  it('renders CodeBlock with label, maxHeight, and copy button', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    const snippet = 'oal run --study camels-kr --seed 42'

    render(<CodeBlock code={snippet} label="CLI Command" maxHeight={180} />)
    expect(screen.getByText('CLI Command')).toBeInTheDocument()
    const pre = screen.getByText(snippet).closest('pre')
    expect(pre).toHaveStyle({ maxHeight: '180px' })
    expect(pre?.className).toContain('ods-mono-data')

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith(snippet)
    expect(screen.getByRole('button', { name: 'Copied' })).toHaveAttribute('data-copy-state', 'copied')
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })

  it('surfaces explicit failure feedback when clipboard rejects or is unavailable', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'))

    const { unmount } = render(<HashChip hash="abcdef0123456789" label="Digest" />)
    const chipBtn = screen.getByRole('button', { name: /Copy hash Digest/i })
    await user.click(chipBtn)
    expect(chipBtn).toHaveAttribute('data-copy-state', 'failed')
    expect(chipBtn).toHaveAttribute('aria-label', 'Copy failed: Digest')
    expect(screen.getByRole('status')).toHaveTextContent('Copy failed: Digest')
    unmount()

    const originalClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    try {
      render(<CodeBlock code="echo ok" />)
      const copyBtn = screen.getByRole('button', { name: 'Copy' })
      await user.click(copyBtn)
      expect(copyBtn).toHaveAttribute('data-copy-state', 'failed')
      expect(screen.getByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent('Copy failed')
    } finally {
      Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true })
    }
  })

  it('does not schedule timers or update state when writeText settles after unmount', async () => {
    const user = userEvent.setup()
    let resolveWrite!: () => void
    const pending = new Promise<void>((resolve) => {
      resolveWrite = resolve
    })
    vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(pending)
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { unmount } = render(<CodeBlock code="oal status" />)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    const callsBeforeUnmount = setTimeoutSpy.mock.calls.length
    unmount()

    await act(async () => {
      resolveWrite()
      await pending
    })

    expect(setTimeoutSpy.mock.calls.length).toBe(callsBeforeUnmount)
    expect(errorSpy).not.toHaveBeenCalled()
  })
})

describe('DataTable & KeyValueList', () => {
  interface MetricRow {
    id: string
    basin: string
    mae: number | null
  }

  const columns: DataTableColumn<MetricRow>[] = [
    { key: 'basin', header: 'Basin', sortable: true, render: (row) => row.basin },
    {
      key: 'mae',
      header: 'MAE',
      align: 'right',
      mono: true,
      sortable: true,
      render: (row) => (row.mae === null ? '—' : row.mae.toFixed(2)),
    },
    { key: 'id', header: 'ID', mono: true, render: (row) => row.id },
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
    expect(basinHeader).toHaveAttribute('aria-sort', 'none')
    expect(maeHeader).toHaveAttribute('aria-sort', 'none')
    expect(screen.getByRole('columnheader', { name: 'ID' })).not.toHaveAttribute('aria-sort')

    await user.click(within(maeHeader).getByRole('button', { name: 'MAE' }))
    expect(maeHeader).toHaveAttribute('aria-sort', 'ascending')
    let bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows.map((tr) => tr.textContent)).toEqual(['Han3.10r-1', 'Nakdong12.40r-2', 'Geum—r-3'])

    await user.click(within(maeHeader).getByRole('button', { name: 'MAE' }))
    expect(maeHeader).toHaveAttribute('aria-sort', 'descending')
    bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows.map((tr) => tr.textContent)).toEqual(['Nakdong12.40r-2', 'Han3.10r-1', 'Geum—r-3'])

    await user.click(bodyRows[0])
    expect(onRowClick).toHaveBeenCalledWith(rows[0])
    const maeCell = within(bodyRows[0]).getByText('12.40')
    expect(maeCell.className).toContain('ods-mono-data')
    expect(maeCell.className).toContain('text-right')
  })

  it('supports keyboard activation on clickable rows while ignoring interactive descendants', async () => {
    const user = userEvent.setup()
    const onRowClick = vi.fn()
    const onInspect = vi.fn()
    const interactiveColumns: DataTableColumn<MetricRow>[] = [
      ...columns,
      {
        key: 'action',
        header: 'Action',
        render: (row) => (
          <button type="button" onClick={() => onInspect(row.id)}>
            Inspect {row.id}
          </button>
        ),
      },
    ]

    render(<DataTable columns={interactiveColumns} rows={rows.slice(0, 1)} rowKey={(r) => r.id} onRowClick={onRowClick} />)
    const rowEl = screen.getAllByRole('row')[1]
    expect(rowEl).toHaveAttribute('tabindex', '0')

    rowEl.focus()
    await user.keyboard('{Enter}')
    expect(onRowClick).toHaveBeenCalledTimes(1)
    expect(onRowClick).toHaveBeenLastCalledWith(rows[0])

    await user.keyboard(' ')
    expect(onRowClick).toHaveBeenCalledTimes(2)

    const inspectBtn = screen.getByRole('button', { name: 'Inspect r-2' })
    inspectBtn.focus()
    await user.keyboard('{Enter}')
    expect(onInspect).toHaveBeenCalledWith('r-2')
    expect(onRowClick).toHaveBeenCalledTimes(2)
  })

  it('renders loading and empty state slots', () => {
    const { rerender } = render(
      <DataTable columns={columns} rows={[]} rowKey={(r) => r.id} loading loadingState={<span>Loading metrics…</span>} />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Loading metrics…')

    rerender(
      <DataTable columns={columns} rows={[]} rowKey={(r) => r.id} emptyState={<span>No runs recorded yet.</span>} />,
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
    expect(screen.getByText('seasonal-baseline-v1').className).toContain('ods-mono-data')
    expect(screen.getByText('Hydrology').className).toContain('ods-body-sm')
  })
})
