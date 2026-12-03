import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GraphEdge, GraphNode, LabRecord } from '../../../types'
import { AnalysisMetricsChart, CoverageBars, FeasibilityChart, RunComparisonChart } from '../../Charts'
import type { ComparableRunSeries } from '../../Charts'
import { RunComparePanel } from '../../RunComparePanel'
import { ProvenanceGraph } from '../../ProvenanceGraph'

const HEX = /#[0-9a-fA-F]{3,8}\b/

function attributeValues(root: Element): string[] {
  return Array.from(root.querySelectorAll('*')).flatMap((el) => Array.from(el.attributes).map((a) => a.value))
}

function rec(over: Partial<LabRecord> & Pick<LabRecord, 'id' | 'revision' | 'kind'>): LabRecord {
  return { project_id: 'p1', sha256: 'a'.repeat(64), created_at: '2026-01-01T00:00:00Z', payload: {}, ...over }
}

const series: ComparableRunSeries[] = [
  { id: 'r1', revision: 1, label: 'oal.fixture.mae', metrics: { prediction_mae: 0.5, baseline_mae: 0.7 }, units: 'mm/d', sampleSize: 'n = 10 rows', evidenceClass: 'demo', status: 'succeeded' },
  { id: 'r2', revision: 2, label: 'oal.fixture.mae', metrics: { prediction_mae: 0.25, baseline_mae: 0.7 }, units: 'mm/d', sampleSize: null, evidenceClass: null, status: 'succeeded' },
]

describe('Charts (ODS --viz-* tokens + dual encoding)', () => {
  it('RunComparisonChart uses only var(--viz-*) colours, distinct markers/dashes and a demo hatch', () => {
    const { container } = render(<RunComparisonChart runs={series} lang="en" />)
    const svg = container.querySelector('svg[role="img"]')!
    expect(svg).toBeTruthy()
    for (const v of attributeValues(container)) expect(v).not.toMatch(HEX)

    const bars = svg.querySelectorAll('g[data-series-index] > rect:first-child')
    const fills = Array.from(bars).map((b) => (b as SVGElement).style.fill)
    expect(fills.every((f) => f.startsWith('var(--viz-series-'))).toBe(true)
    expect(new Set(fills).size).toBe(2)

    const markers = Array.from(svg.querySelectorAll('[data-marker]')).map((m) => m.getAttribute('data-marker'))
    expect(new Set(markers)).toEqual(new Set(['circle', 'square']))
    const dashes = Array.from(bars).map((b) => b.getAttribute('stroke-dasharray'))
    expect(dashes[0]).toBeNull()
    expect(dashes).toContain('6 3')

    expect(svg.querySelector('pattern[id^="viz-run-hatch"]')).toBeTruthy()
    expect(svg.querySelectorAll('[data-demo-hatch="true"]').length).toBe(2)
    expect(container.querySelector('[data-demo-strip="true"]')).toBeTruthy()
    expect(screen.getAllByText('SYNTHETIC DEMO').length).toBeGreaterThan(0)
  })

  it('AnalysisMetricsChart, CoverageBars and FeasibilityChart render without raw hex or sub-12px classes', () => {
    const result = {
      metrics: { prediction_mae: 0.4, baseline_mae: 0.6 },
      manifest: { units: 'mm/d' },
      training_monthly_medians: [1, 2, null, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      training_pooled_median: 5,
      fallback_months: [3],
    }
    const { container } = render(
      <>
        <AnalysisMetricsChart result={result} evidenceClass="demo" lang="en" />
        <CoverageBars
          lang="en"
          periods={[
            { role: 'training', site: { ko: '가', en: 'A' }, start: '2016', end: '2019', observed_days: 50, expected_days: 100 },
            { role: 'reserved', site: { ko: '나', en: 'B' }, start: '2020', end: '2021', observed_days: null, expected_days: null },
          ] as never}
        />
        <FeasibilityChart criteria={{ data: 4, scope: 3 }} score={70} lang="en" />
      </>,
    )
    for (const v of attributeValues(container)) {
      expect(v).not.toMatch(HEX)
      expect(v).not.toMatch(/text-\[(8|9|10|11)(\.\d+)?px\]/)
    }
    expect(container.querySelector('[data-bar-role="baseline"]')).toBeTruthy()
    expect(container.querySelector('[data-bar-role="primary"]')).toBeTruthy()
    expect(screen.getByText('FB')).toBeTruthy()
    expect(screen.getAllByText('SYNTHETIC DEMO').length).toBeGreaterThan(0)
    expect(screen.getByText('Uninspected Holdout')).toBeTruthy()
    expect(screen.getByRole('meter', { name: /Training Window: 50%/ })).toBeTruthy()
  })
})

const analysisRecords: LabRecord[] = [
  rec({ id: 'run-a', revision: 3, kind: 'run', payload: { status: 'succeeded', evidence_class: 'demo', result: { metrics: { prediction_mae: 0.5 }, row_count: 10 } } }),
  rec({ id: 'run-b', revision: 5, kind: 'run', payload: { status: 'succeeded', evidence_class: 'demo', result: { metrics: { prediction_mae: 0.25 }, row_count: 10 } } }),
  rec({ id: 'prov-1', revision: 6, kind: 'provider_reservation', payload: { role: 'critic', provider: 'mock', status: 'reserved' } }),
  rec({ id: 'prov-2', revision: 7, kind: 'provider_run', payload: { role: 'critic', provider: 'mock', model: 'm1', status: 'succeeded', actual_cost_usd: 0.01, retry_of: 'prov-1' } }),
]

describe('RunComparePanel', () => {
  it('renders SYNTHETIC DEMO, the exact Δ table with lower-is-better and a dual-encoded delta', () => {
    render(<RunComparePanel records={analysisRecords} lang="en" onSelectRecord={vi.fn()} />)
    expect(screen.getAllByText('SYNTHETIC DEMO').length).toBeGreaterThan(0)
    expect(screen.getByText('Metric Diff Table (Exact Δ)')).toBeTruthy()
    expect(screen.getAllByText('lower is better').length).toBeGreaterThan(0)
    const delta = document.querySelector('[data-delta-direction="better"]')!
    expect(delta.textContent).toContain('-0.2500 (-50.0%)')
    expect(delta.textContent).toContain('better')
  })

  it('shows truthful Unknown / 미확인 provider cost in <td> and inspects via tbody button', () => {
    const onSelect = vi.fn()
    const { rerender } = render(<RunComparePanel records={analysisRecords} lang="en" onSelectRecord={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: /Agent \/ Provider Runs/ }))
    expect(screen.getByText('Provider Run Telemetry & Retry-Chain Comparison')).toBeTruthy()
    const tbody = document.querySelector('tbody')!
    const unknownCost = tbody.querySelector('td[data-cost-known="false"]')!
    expect(unknownCost.tagName).toBe('TD')
    expect(unknownCost.textContent).toBe('Unknown')
    expect(tbody.querySelector('td[data-cost-known="true"]')!.textContent).toBe('USD 0.01')

    tbody.querySelector('button')!.click()
    expect(onSelect).toHaveBeenCalledWith('prov-1')

    rerender(<RunComparePanel records={analysisRecords} lang="ko" onSelectRecord={onSelect} />)
    expect(document.querySelector('tbody td[data-cost-known="false"]')!.textContent).toBe('미확인')
  })

  it('renders an ODS empty state when there is nothing to compare', () => {
    render(<RunComparePanel records={[]} lang="en" onSelectRecord={vi.fn()} />)
    expect(screen.getByText('No runs available to compare yet')).toBeTruthy()
  })
})

function node(id: string, stage: string, kind: string, over: Partial<GraphNode> = {}): GraphNode {
  return { id, kind, stage, revision: 1, label: id, status: null, standing: 'current_input', evidence_class: null, actor: null, created_at: '', sha256: 'b'.repeat(64), ...over }
}

const gNodes: GraphNode[] = [
  node('root', 'origin', 'project_created'),
  node('lit', 'literature', 'artifact'),
  node('hyp', 'literature', 'artifact', { revision: 2 }),
  node('run', 'analysis', 'run', { status: 'succeeded' }),
  node('gate', 'analysis', 'gate_decision', { status: 'accepted' }),
  node('repro', 'validation', 'reproduction_report', { status: 'reproduced', evidence_class: 'demo' }),
]
const gEdges: GraphEdge[] = [
  { from: 'root', to: 'lit', relation: 'derived_from' },
  { from: 'lit', to: 'run', relation: 'derived_from' },
  { from: 'run', to: 'gate', relation: 'reviewed_by' },
  { from: 'run', to: 'repro', relation: 'reproduces' },
]

function renderGraph(onSelect = vi.fn(), l3 = new Set(['repro'])) {
  const utils = render(
    <ProvenanceGraph nodes={gNodes} edges={gEdges} lang="en" selectedId={null} l3QualifiedIds={l3} onSelect={onSelect} />,
  )
  const nodeEl = (id: string) => utils.container.querySelector(`[data-node-id="${id}"]`) as SVGGElement
  return { ...utils, onSelect, nodeEl }
}

describe('ProvenanceGraph', () => {
  afterEach(() => vi.restoreAllMocks())

  it('exposes the graph image, tokens only, dual-encoded edges and never stamps L3 on synthetic nodes', () => {
    const { container } = renderGraph()
    const svg = screen.getByRole('img', { name: 'Research provenance graph' })
    for (const v of attributeValues(container)) expect(v).not.toMatch(HEX)
    const texts = Array.from(svg.querySelectorAll('text')).filter((t) => t.textContent?.includes('L3'))
    expect(texts).toHaveLength(0)
    const reviewed = svg.querySelector('path[data-relation="reviewed_by"]')!
    expect(reviewed.getAttribute('stroke-dasharray')).toBe('1 3')
    expect((reviewed as SVGElement).style.stroke).toBe('var(--viz-series-3)')
    expect(svg.querySelector('[data-node-shape="repro"]')!.getAttribute('data-demo')).toBe('true')
    expect(svg.querySelector('pattern[id$="-hatch"]')).toBeTruthy()
  })

  it('stamps L3 only on qualified non-synthetic nodes', () => {
    renderGraph(vi.fn(), new Set(['run']))
    const svg = screen.getByRole('img', { name: 'Research provenance graph' })
    expect(Array.from(svg.querySelectorAll('text')).filter((t) => t.textContent === 'L3')).toHaveLength(1)
  })

  it('moves a roving tab stop with arrow keys and opens the record on Enter / Space', () => {
    const { nodeEl, onSelect } = renderGraph()
    expect(nodeEl('root').getAttribute('tabindex')).toBe('0')
    expect(nodeEl('lit').getAttribute('tabindex')).toBe('-1')
    expect(nodeEl('root').getAttribute('aria-label')).toMatch(/Evidence record: root · rev 1 .* outgoing 1 \(derived_from\)/)

    fireEvent.keyDown(nodeEl('root'), { key: 'ArrowRight' })
    expect(nodeEl('lit').getAttribute('tabindex')).toBe('0')
    expect(nodeEl('root').getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(nodeEl('lit'))
    fireEvent.keyDown(nodeEl('lit'), { key: 'ArrowDown' })
    expect(nodeEl('hyp').getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(nodeEl('hyp'), { key: 'ArrowRight' })
    expect(nodeEl('gate').getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(nodeEl('gate'), { key: 'ArrowUp' })
    expect(nodeEl('run').getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(nodeEl('run'), { key: 'ArrowLeft' })
    expect(nodeEl('lit').getAttribute('tabindex')).toBe('0')

    fireEvent.keyDown(nodeEl('lit'), { key: 'Enter' })
    expect(onSelect).toHaveBeenLastCalledWith('lit')
    fireEvent.keyDown(nodeEl('lit'), { key: ' ' })
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('zooms in to 120%, resets to 100%, never zooms below 100% and fits to view', () => {
    const { nodeEl } = renderGraph()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('120%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom to 100%' }))
    expect(screen.getByText('100%')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement).disabled).toBe(true)

    // Narrow viewport: Fit stays at 100% (never shrinks targets/text) instead of 40%.
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(screen.getByText('100%')).toBeTruthy()
    expect(parseFloat(nodeEl('root').style.height)).toBeGreaterThanOrEqual(44)

    // Wide viewport: Fit grows up to the 200% ceiling.
    width.mockReturnValue(4000)
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(screen.getByText('200%')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('filters by relation group and skips filtered nodes in keyboard navigation', () => {
    const { nodeEl } = renderGraph()
    fireEvent.keyDown(nodeEl('root'), { key: 'ArrowRight' })
    const pill = screen.getByRole('button', { name: 'Decisions' })
    pill.focus()
    fireEvent.click(pill)
    expect(pill.getAttribute('aria-pressed')).toBe('true')
    // Filtering moves the tab stop but must not steal DOM focus from the pill.
    expect(document.activeElement).toBe(pill)
    // Decisions: reviewed_by edge keeps run + gate; evidence nodes are filtered out.
    expect(nodeEl('root').getAttribute('tabindex')).toBe('-1')
    expect(nodeEl('run').getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(nodeEl('run'), { key: 'ArrowLeft' })
    expect(nodeEl('run').getAttribute('tabindex')).toBe('0')
    fireEvent.keyDown(nodeEl('run'), { key: 'ArrowDown' })
    expect(nodeEl('gate').getAttribute('tabindex')).toBe('0')
  })

  it('switches to the Table view and inspects a row', () => {
    const { onSelect } = renderGraph()
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    const rows = document.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(gNodes.length)
    fireEvent.click(rows[0])
    expect(onSelect).toHaveBeenCalledWith('root')
    const reproRow = Array.from(rows).find((r) => r.textContent?.includes('repro'))!
    expect(within(reproRow as HTMLElement).queryByText('L3')).toBeNull()
    expect(within(reproRow as HTMLElement).getByText('SYNTHETIC DEMO')).toBeTruthy()
  })
})
