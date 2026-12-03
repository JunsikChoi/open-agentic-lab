import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { GraphEdge, GraphNode, LabRecord } from '../../../types'
import { AnalysisMetricsChart, RunComparisonChart } from '../../Charts'
import type { ComparableRunSeries } from '../../Charts'
import { RunComparePanel } from '../../RunComparePanel'
import { ProvenanceGraph } from '../../ProvenanceGraph'

// Regression tests for the oal-qbo.9 red-team findings: DAG a11y, zoom minimums,
// numerical safety, negative/missing monthly medians, selection persistence, unit mismatch.

const BAD = /NaN|Infinity/

function attrs(root: Element): string[] {
  return Array.from(root.querySelectorAll('*')).flatMap((el) => Array.from(el.attributes).map((a) => a.value))
}

function expectNoBadNumbers(root: Element) {
  for (const v of attrs(root)) expect(v).not.toMatch(BAD)
  expect(root.textContent ?? '').not.toMatch(BAD)
}

function run(id: string, revision: number, metrics: Record<string, number>, units = 'mm/d'): LabRecord {
  return {
    id,
    revision,
    kind: 'run',
    project_id: 'p1',
    sha256: 'c'.repeat(64),
    created_at: '2026-01-01T00:00:00Z',
    payload: { status: 'succeeded', result: { metrics, manifest: { units } } },
  }
}

function node(id: string, stage: string, kind: string): GraphNode {
  return { id, kind, stage, revision: 1, label: id, status: null, standing: 'current_input', evidence_class: null, actor: null, created_at: '', sha256: 'd'.repeat(64) }
}

describe('ProvenanceGraph accessibility + zoom minimums', () => {
  const nodes = [node('root', 'origin', 'project_created'), node('run', 'analysis', 'run')]
  const edges: GraphEdge[] = [{ from: 'root', to: 'run', relation: 'derived_from' }]

  it('keeps role="img" non-interactive and exposes every node as a real sibling <button>', () => {
    const onSelect = vi.fn()
    render(<ProvenanceGraph nodes={nodes} edges={edges} lang="en" selectedId={null} onSelect={onSelect} />)
    const img = screen.getByRole('img', { name: 'Research provenance graph' })
    expect(img.querySelectorAll('button, [role="button"], [tabindex]')).toHaveLength(0)

    const btn = screen.getByRole('button', { name: /^Analysis run: run · rev 1/ })
    expect(btn.tagName).toBe('BUTTON')
    expect(img.contains(btn)).toBe(false)
    expect(img.parentElement!.contains(btn)).toBe(true)
    fireEvent.keyDown(btn, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('run')
  })

  it('never renders node targets below 60px or the SVG below its natural size', () => {
    render(<ProvenanceGraph nodes={nodes} edges={edges} lang="en" selectedId={null} onSelect={vi.fn()} />)
    const svg = screen.getByRole('img', { name: 'Research provenance graph' })
    const naturalW = Number(svg.getAttribute('viewBox')!.split(' ')[2])
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(120)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(Number(svg.getAttribute('width'))).toBeGreaterThanOrEqual(naturalW)
    for (const b of document.querySelectorAll<HTMLElement>('[data-node-id]')) {
      expect(parseFloat(b.style.height)).toBeGreaterThanOrEqual(60)
    }
    vi.restoreAllMocks()
  })
})

describe('numerical safety', () => {
  const huge: ComparableRunSeries[] = [
    { id: 'a', revision: 1, label: 'm', metrics: { score: -1e308, broken: Number.NaN }, units: 'K', sampleSize: null, evidenceClass: null, status: 'succeeded' },
    { id: 'b', revision: 2, label: 'm', metrics: { score: 1e308, broken: Number.POSITIVE_INFINITY }, units: 'K', sampleSize: null, evidenceClass: null, status: 'succeeded' },
  ]

  it('RunComparisonChart keeps finite geometry for [-1e308, 1e308] and hides non-finite values', () => {
    const { container } = render(<RunComparisonChart runs={huge} lang="en" />)
    expectNoBadNumbers(container)
    const bars = container.querySelectorAll('g[data-metric="score"] g[data-series-index] > rect:first-child')
    expect(bars).toHaveLength(2)
    for (const b of bars) expect(Number(b.getAttribute('height'))).toBeGreaterThan(10)
    expect(container.querySelectorAll('g[data-metric="broken"] text').length).toBeGreaterThan(0)
  })

  it('MetricDiffTable never prints Infinity/NaN: overflowing deltas and invalid values show —', () => {
    const records = [run('r-a', 1, { score: -1e308, broken: Number.NaN }), run('r-b', 2, { score: 1e308, broken: 1 })]
    render(<RunComparePanel records={records} lang="en" onSelectRecord={vi.fn()} />)
    const table = screen.getByText('Metric Diff Table (Exact Δ)').closest('section')!
    expectNoBadNumbers(table)
    expect(table.querySelector('[data-delta-direction="overflow"]')!.textContent).toContain('difference exceeds numeric range')
  })

  it('MonthlyMedianChart renders NaN/Infinity months as missing and negatives below a real zero line', () => {
    const medians = [1, 2, Number.NaN, -2, 3, Number.POSITIVE_INFINITY, 4, 5, 6, 7, 8, 9]
    const { container } = render(
      <AnalysisMetricsChart
        lang="en"
        result={{ metrics: { prediction_mae: 0.1 }, training_monthly_medians: medians, training_pooled_median: 3 }}
      />,
    )
    expectNoBadNumbers(container)
    expect(container.querySelectorAll('g[data-missing="true"]')).toHaveLength(2)
    const zeroY = Number(container.querySelector('[data-zero-line="true"]')!.getAttribute('y1'))
    const neg = container.querySelector('g[data-negative="true"] rect')!
    const pos = container.querySelector('g[data-month="1"] rect')!
    expect(Number(neg.getAttribute('y'))).toBeCloseTo(zeroY)
    expect(Number(pos.getAttribute('y')) + Number(pos.getAttribute('height'))).toBeCloseTo(zeroY)
    // Valid months keep distinct heights (not flattened by the invalid month).
    const h = (m: number) => Number(container.querySelector(`g[data-month="${m}"] rect`)!.getAttribute('height'))
    expect(h(12)).toBeGreaterThan(h(1))
  })
})

describe('RunComparePanel selection + units', () => {
  it('keeps a surviving single-run user selection when records refresh', () => {
    const recs = [run('r11', 11, { mae: 1 }), run('r12', 12, { mae: 2 }), run('r13', 13, { mae: 3 })]
    const { rerender } = render(<RunComparePanel records={recs} lang="en" onSelectRecord={vi.fn()} />)
    const card = (rev: number) => screen.getByRole('button', { name: new RegExp(`^r${rev} `) })
    expect(card(13).getAttribute('aria-pressed')).toBe('true')
    expect(card(12).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(card(11))
    fireEvent.click(card(13))
    fireEvent.click(card(12))
    expect(card(11).getAttribute('aria-pressed')).toBe('true')
    expect(card(12).getAttribute('aria-pressed')).toBe('false')

    rerender(<RunComparePanel records={[...recs]} lang="en" onSelectRecord={vi.fn()} />)
    expect(card(11).getAttribute('aria-pressed')).toBe('true')
    expect(card(12).getAttribute('aria-pressed')).toBe('false')
    expect(card(13).getAttribute('aria-pressed')).toBe('false')
  })

  it('refuses raw deltas and shared axes across differing units', () => {
    const recs = [run('u1', 1, { length: 1 }, 'm'), run('u2', 2, { length: 100 }, 'cm')]
    const { rerender } = render(<RunComparePanel records={recs} lang="en" onSelectRecord={vi.fn()} />)
    const row = document.querySelector('tr[data-unit-mismatch="true"]')!
    expect(row.textContent).toContain('Unit mismatch')
    expect(row.textContent).toContain('1.0000 m')
    expect(row.textContent).toContain('100.0000 cm')
    expect(row.textContent).toContain('Δ not computed (unit mismatch)')
    expect(row.textContent).not.toMatch(/\+99|9900/)
    expect(document.querySelector('[data-unit-mismatch-list="true"]')!.textContent).toContain('r1 = 1.00 m')
    expect(document.querySelector('svg[aria-label^="Grouped bar chart"]')).toBeNull()

    rerender(<RunComparePanel records={recs} lang="ko" onSelectRecord={vi.fn()} />)
    expect(screen.getAllByText('단위 불일치').length).toBeGreaterThan(0)
  })

  it('refuses a shared chart axis across disjoint metrics with different units and reports relative delta overflow', () => {
    const unitRecs = [
      run('run-1', 1, { length: 1 }, 'm'),
      run('run-2', 2, { width: 100 }, 'cm'),
    ]
    const { rerender } = render(<RunComparePanel records={unitRecs} lang="en" onSelectRecord={vi.fn()} />)
    expect(document.querySelector('svg[aria-label^="Grouped bar chart"]')).toBeNull()
    expect(document.querySelector('[data-unit-mismatch-list="true"]')!.textContent).toContain('LENGTH')
    expect(document.querySelector('[data-unit-mismatch-list="true"]')!.textContent).toContain('WIDTH')

    const overflowRecs = [
      run('run-a', 1, { mae: 1e-308 }, 'mm/day'),
      run('run-b', 2, { mae: 1e308 }, 'mm/day'),
    ]
    rerender(<RunComparePanel records={overflowRecs} lang="en" onSelectRecord={vi.fn()} />)
    expect(screen.getByText(/% exceeds numeric range/)).toBeInTheDocument()
  })

  it('never styles synthetic-study export_approval nodes as verified in ProvenanceGraph or ProvenanceTable', () => {
    const expNode: GraphNode = {
      id: 'exp-1',
      kind: 'export_approval',
      stage: 'ready',
      revision: 7,
      label: 'Export Approval',
      status: 'approved',
      standing: 'current_export_approval',
      evidence_class: null,
      actor: 'reviewer',
      created_at: '2026-01-03T00:00:00Z',
      sha256: 'e'.repeat(64),
    }
    const expiredExpNode: GraphNode = {
      ...expNode,
      id: 'exp-2',
      revision: 6,
      standing: 'expired_export_approval',
    }
    const { container } = render(
      <ProvenanceGraph nodes={[expNode, expiredExpNode]} edges={[]} lang="en" selectedId={null} isSynthetic onSelect={vi.fn()} />,
    )
    const shape = container.querySelector('[data-node-shape="exp-1"]')!
    expect(shape).toHaveAttribute('data-demo', 'true')
    expect(shape.querySelector('rect')?.getAttribute('style')).toContain('--intent-demo-bg')
    expect(shape.querySelector('rect')?.getAttribute('style')).not.toContain('--intent-verified')

    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect(container.querySelector('[data-tone="verified"]')).toBeNull()
    expect(screen.getByText('current_export_approval').closest('[data-tone]')).toHaveAttribute('data-tone', 'demo')
    expect(screen.getByText('expired_export_approval').closest('[data-tone]')).toHaveAttribute('data-tone', 'demo')
    expect(screen.getAllByText('SYNTHETIC DEMO').length).toBe(2)
  })
})
