import type { GraphEdge, GraphNode } from '../../types'
import type { MarkerShape } from './encoding'

// Pure model for the provenance DAG: layout, relation/node encodings, filter groups and
// keyboard navigation. Relations mirror research_core.workbench.build_provenance_graph.

export const STAGE_ORDER = ['origin', 'literature', 'hypothesis', 'data', 'analysis', 'validation', 'manuscript', 'review', 'ready']

export interface EdgeStyle {
  color: string
  dash?: string
  marker: MarkerShape
  ko: string
  en: string
}

export const EDGE_STYLES: Record<string, EdgeStyle> = {
  derived_from: { color: 'var(--viz-series-2)', marker: 'triangle', ko: '기반 입력', en: 'derived_from' },
  informs: { color: 'var(--viz-series-1)', dash: '4 2 1 2', marker: 'triangle', ko: '에이전트 참조', en: 'informs' },
  supersedes: { color: 'var(--viz-series-7)', dash: '3 3', marker: 'bar', ko: '대체 이력', en: 'supersedes' },
  reviewed_by: { color: 'var(--viz-series-3)', dash: '1 3', marker: 'circle', ko: '인간 심사', en: 'reviewed_by' },
  supports: { color: 'var(--viz-series-5)', dash: '8 3', marker: 'square', ko: '주장 근거', en: 'supports' },
  approves: { color: 'var(--viz-series-3)', marker: 'diamond', ko: '내보내기 승인', en: 'approves' },
  contradicts: { color: 'var(--viz-series-6)', dash: '6 3', marker: 'cross', ko: '반박 근거', en: 'contradicts' },
  reproduces: { color: 'var(--viz-series-4)', dash: '8 3 2 3', marker: 'diamond', ko: '독립 재현', en: 'reproduces' },
  evaluated_by: { color: 'var(--viz-series-8)', dash: '5 2', marker: 'square', ko: '예비 표본 평가', en: 'evaluated_by' },
  completes: { color: 'var(--viz-series-4)', dash: '1 2', marker: 'circle', ko: '응답 완료', en: 'completes' },
}

export const FALLBACK_EDGE_STYLE: EdgeStyle = { color: 'var(--viz-axis)', dash: '2 2', marker: 'triangle', ko: '관계', en: 'relation' }

export function edgeStyle(relation: string): EdgeStyle {
  return EDGE_STYLES[relation] ?? FALLBACK_EDGE_STYLE
}

export function edgeLabel(relation: string, lang: 'ko' | 'en'): string {
  return EDGE_STYLES[relation]?.[lang] ?? relation
}

/* ---------------------------------------------------------------- node encoding */

export type NodeFamily = 'evidence' | 'run' | 'agent' | 'decision' | 'reproduction'

export function nodeFamily(node: GraphNode): NodeFamily {
  if (node.kind === 'reproduction_report') return 'reproduction'
  if (node.kind === 'provider_run' || node.kind === 'provider_reservation') return 'agent'
  if (node.kind === 'gate_decision' || node.kind === 'export_approval') return 'decision'
  if (node.kind === 'run' || node.kind === 'reserved_evaluation') return 'run'
  return 'evidence'
}

export const FAMILY_GLYPH: Record<NodeFamily, MarkerShape> = {
  evidence: 'circle',
  run: 'square',
  agent: 'triangle',
  decision: 'diamond',
  reproduction: 'cross',
}

export const FAMILY_LABEL: Record<NodeFamily, { ko: string; en: string }> = {
  evidence: { ko: '근거 기록', en: 'Evidence record' },
  run: { ko: '분석 실행', en: 'Analysis run' },
  agent: { ko: '모델 호출', en: 'Provider run' },
  decision: { ko: '인간 결정', en: 'Human decision' },
  reproduction: { ko: '재현 보고', en: 'Reproduction report' },
}

export interface NodeTone {
  fill: string
  stroke: string
  dash?: string
  hatch?: boolean
  muted?: boolean
}

const tone = (intent: string, dash?: string): NodeTone => ({
  fill: `var(--intent-${intent}-bg)`,
  stroke: `var(--intent-${intent}-solid, var(--intent-${intent}-border))`,
  dash,
})

export function isHistorical(node: GraphNode): boolean {
  return node.standing === 'historical' || node.standing === 'historical_decision' || node.standing === 'historical_lineage'
}

export function isDemoNode(node: GraphNode, isSyntheticStudy = false): boolean {
  return (
    node.evidence_class === 'demo' ||
    (isSyntheticStudy && (node.kind === 'export_approval' || node.standing === 'current_export_approval'))
  )
}

/** Status/intent tone; demo always wins with hatch + dashed border so it cannot read as evidence. */
export function nodeTone(node: GraphNode, isSyntheticStudy = false): NodeTone {
  if (isHistorical(node)) return { fill: 'var(--bg-surface-subtle)', stroke: 'var(--border-default)', dash: '3 3', muted: true }
  if (isDemoNode(node, isSyntheticStudy)) return { fill: 'var(--intent-demo-bg)', stroke: 'var(--intent-demo-solid)', dash: '5 3', hatch: true }
  const family = nodeFamily(node)
  if (node.kind === 'reserved_evaluation') return node.status === 'succeeded' ? tone('holdout') : tone('danger')
  if (family === 'reproduction') {
    if (node.status === 'reproduced') return tone('verified')
    if (node.status === 'contradictory' || node.status === 'failed') return tone('danger')
    return tone('attention')
  }
  if (family === 'agent') return tone('agent', '4 3')
  if (family === 'decision') {
    return node.status === 'accepted' || node.kind === 'export_approval' ? tone('verified') : tone('attention')
  }
  return { fill: 'var(--bg-surface-1)', stroke: 'var(--viz-series-2)' }
}

/** L3 is only ever shown for caller-qualified, non-synthetic nodes. */
export function showsL3(node: GraphNode, l3QualifiedIds?: Set<string>, isSyntheticStudy = false): boolean {
  return Boolean(l3QualifiedIds?.has(node.id)) && !isSyntheticStudy && !isDemoNode(node, isSyntheticStudy)
}

/* ---------------------------------------------------------------- filters */

export type RelationFilter = 'all' | 'evidence' | 'runs' | 'decisions' | 'claims'

export const FILTER_GROUPS: Record<Exclude<RelationFilter, 'all'>, { relations: string[]; families: NodeFamily[]; ko: string; en: string }> = {
  evidence: { relations: ['derived_from', 'informs', 'supports', 'contradicts'], families: ['evidence'], ko: '근거', en: 'Evidence' },
  runs: { relations: ['evaluated_by', 'completes', 'reproduces'], families: ['run', 'agent', 'reproduction'], ko: '실행', en: 'Runs' },
  decisions: { relations: ['reviewed_by', 'approves', 'supersedes'], families: ['decision'], ko: '결정', en: 'Decisions' },
  claims: { relations: ['supports', 'contradicts', 'reproduces'], families: ['reproduction'], ko: '주장', en: 'Claims' },
}

export const FILTER_ORDER: RelationFilter[] = ['all', 'evidence', 'runs', 'decisions', 'claims']

export function applyFilter(nodes: GraphNode[], edges: GraphEdge[], filter: RelationFilter) {
  if (filter === 'all') {
    return { nodeIds: new Set(nodes.map((n) => n.id)), edgeIdx: new Set(edges.map((_, i) => i)) }
  }
  const group = FILTER_GROUPS[filter]
  const edgeIdx = new Set<number>()
  const nodeIds = new Set<string>(nodes.filter((n) => group.families.includes(nodeFamily(n))).map((n) => n.id))
  edges.forEach((e, i) => {
    if (group.relations.includes(e.relation)) {
      edgeIdx.add(i)
      nodeIds.add(e.from)
      nodeIds.add(e.to)
    }
  })
  return { nodeIds, edgeIdx }
}

/* ---------------------------------------------------------------- layout */

export const NODE_W = 200
export const NODE_H = 60
export const COL_W = 236
export const ROW_H = 84
export const PAD_X = 24
export const PAD_Y = 48

export interface GraphLayout {
  activeCols: string[]
  columns: string[][]
  positions: Map<string, { x: number; y: number; col: number; row: number }>
  width: number
  height: number
}

export function computeLayout(nodes: GraphNode[]): GraphLayout {
  const byStage = new Map<string, GraphNode[]>()
  for (const node of nodes) {
    const col = STAGE_ORDER.includes(node.stage) ? node.stage : 'origin'
    if (!byStage.has(col)) byStage.set(col, [])
    byStage.get(col)!.push(node)
  }
  const activeCols = STAGE_ORDER.filter((s) => byStage.has(s))
  const positions: GraphLayout['positions'] = new Map()
  const columns: string[][] = []
  let maxRows = 1
  activeCols.forEach((stage, col) => {
    const items = byStage.get(stage) ?? []
    maxRows = Math.max(maxRows, items.length)
    columns.push(items.map((n) => n.id))
    items.forEach((node, row) => positions.set(node.id, { x: PAD_X + col * COL_W, y: PAD_Y + row * ROW_H, col, row }))
  })
  return {
    activeCols,
    columns,
    positions,
    width: Math.max(680, PAD_X * 2 + activeCols.length * COL_W),
    height: Math.max(240, PAD_Y + maxRows * ROW_H + 28),
  }
}

/** Transitive upstream + downstream lineage of one node. */
export function lineage(edges: GraphEdge[], id: string) {
  const nodes = new Set<string>([id])
  const edgeIdx = new Set<number>()
  const walk = (dir: 'up' | 'down') => {
    const seen = new Set<string>([id])
    const queue = [id]
    while (queue.length > 0) {
      const cur = queue.shift()!
      edges.forEach((e, idx) => {
        const [near, far] = dir === 'up' ? [e.to, e.from] : [e.from, e.to]
        if (near !== cur) return
        edgeIdx.add(idx)
        nodes.add(far)
        if (!seen.has(far)) {
          seen.add(far)
          queue.push(far)
        }
      })
    }
    return seen.size - 1
  }
  const upstreamCount = walk('up')
  const downstreamCount = walk('down')
  return { nodes, edges: edgeIdx, upstreamCount, downstreamCount }
}

/* ---------------------------------------------------------------- keyboard navigation */

export type NavKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'

/** Next focus target among visible nodes: Left/Right across stage columns, Up/Down within one. */
export function nextNodeId(layout: GraphLayout, visible: Set<string>, currentId: string, key: NavKey): string {
  const cols = layout.columns.map((ids) => ids.filter((id) => visible.has(id)))
  const flat = cols.flat()
  if (flat.length === 0) return currentId
  if (key === 'Home') return flat[0]
  if (key === 'End') return flat[flat.length - 1]
  const col = cols.findIndex((ids) => ids.includes(currentId))
  if (col < 0) return flat[0]
  const row = cols[col].indexOf(currentId)
  if (key === 'ArrowUp') return cols[col][Math.max(0, row - 1)]
  if (key === 'ArrowDown') return cols[col][Math.min(cols[col].length - 1, row + 1)]
  const step = key === 'ArrowRight' ? 1 : -1
  for (let c = col + step; c >= 0 && c < cols.length; c += step) {
    if (cols[c].length > 0) return cols[c][Math.min(row, cols[c].length - 1)]
  }
  return currentId
}
