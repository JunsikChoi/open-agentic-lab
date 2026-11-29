import { useMemo, useState } from 'react'
import { GitBranch, RotateCcw, Table2, ZoomIn, ZoomOut } from 'lucide-react'
import type { GraphEdge, GraphNode, Lang } from '../types'
import { shortHash, stageName, t } from '../i18n'
import { Badge, statusTone } from './ui'

const STAGE_ORDER = ['origin', 'literature', 'hypothesis', 'data', 'analysis', 'validation', 'manuscript', 'review', 'ready']

const EDGE_COLORS: Record<string, string> = {
  derived_from: '#3b82f6',
  reviewed_by: '#10b981',
  supports: '#0ea5e9',
  reproduces: '#14b8a6',
  evaluated_by: '#ea580c',
  contradicts: '#e11d48',
  supersedes: '#f59e0b',
  informs: '#8b5cf6',
  approves: '#059669',
  completes: '#6366f1',
}

const EDGE_LABELS: Record<string, { ko: string; en: string }> = {
  derived_from: { ko: '기반 입력', en: 'derived_from' },
  reviewed_by: { ko: '인간 심사', en: 'reviewed_by' },
  supports: { ko: '주장 근거', en: 'supports' },
  reproduces: { ko: '독립 재현', en: 'reproduces' },
  evaluated_by: { ko: '예비 표본 평가', en: 'evaluated_by' },
  contradicts: { ko: '반박 근거', en: 'contradicts' },
  supersedes: { ko: '대체 이력', en: 'supersedes' },
  informs: { ko: '에이전트 참조', en: 'informs' },
  approves: { ko: '내보내기 승인', en: 'approves' },
  completes: { ko: '응답 완료', en: 'completes' },
}

export function ProvenanceGraph({
  nodes,
  edges,
  lang,
  selectedId,
  l3QualifiedIds,
  onSelect,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  lang: Lang
  selectedId: string | null
  l3QualifiedIds?: Set<string>
  onSelect: (id: string) => void
}) {
  const [mode, setMode] = useState<'graph' | 'table'>('graph')
  const [zoom, setZoom] = useState<number>(1)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const layout = useMemo(() => {
    const colW = 215
    const rowH = 82
    const nodeW = 178
    const nodeH = 58
    const padX = 24
    const padY = 44

    const byStage = new Map<string, GraphNode[]>()
    for (const node of nodes) {
      const col = STAGE_ORDER.includes(node.stage) ? node.stage : 'origin'
      if (!byStage.has(col)) byStage.set(col, [])
      byStage.get(col)!.push(node)
    }

    const activeCols = STAGE_ORDER.filter((s) => byStage.has(s))
    const positions = new Map<string, { x: number; y: number }>()
    let maxRows = 1

    activeCols.forEach((stage, colIdx) => {
      const items = byStage.get(stage) ?? []
      maxRows = Math.max(maxRows, items.length)
      items.forEach((node, rowIdx) => {
        positions.set(node.id, {
          x: padX + colIdx * colW,
          y: padY + rowIdx * rowH,
        })
      })
    })

    const width = Math.max(680, padX * 2 + activeCols.length * colW)
    const height = Math.max(240, padY + maxRows * rowH + 28)
    return { activeCols, positions, width, height, nodeW, nodeH, colW, padX }
  }, [nodes])

  // Compute transitive upstream & downstream connected nodes/edges for hover highlight
  const highlight = useMemo(() => {
    if (!hoveredId) return null
    const connectedNodes = new Set<string>([hoveredId])
    const connectedEdgeIdx = new Set<number>()

    // Upstream BFS
    const upQueue = [hoveredId]
    const visitedUp = new Set<string>([hoveredId])
    while (upQueue.length > 0) {
      const cur = upQueue.shift()!
      edges.forEach((e, idx) => {
        if (e.to === cur) {
          connectedEdgeIdx.add(idx)
          connectedNodes.add(e.from)
          if (!visitedUp.has(e.from)) {
            visitedUp.add(e.from)
            upQueue.push(e.from)
          }
        }
      })
    }

    // Downstream BFS
    const downQueue = [hoveredId]
    const visitedDown = new Set<string>([hoveredId])
    while (downQueue.length > 0) {
      const cur = downQueue.shift()!
      edges.forEach((e, idx) => {
        if (e.from === cur) {
          connectedEdgeIdx.add(idx)
          connectedNodes.add(e.to)
          if (!visitedDown.has(e.to)) {
            visitedDown.add(e.to)
            downQueue.push(e.to)
          }
        }
      })
    }

    return {
      nodes: connectedNodes,
      edges: connectedEdgeIdx,
      upstreamCount: visitedUp.size - 1,
      downstreamCount: visitedDown.size - 1,
    }
  }, [hoveredId, edges])

  const presentRelations = useMemo(() => {
    const used = new Set(edges.map((e) => e.relation))
    const base = ['derived_from', 'reviewed_by', 'supports', 'reproduces', 'evaluated_by', 'contradicts', 'supersedes', 'informs']
    return Array.from(new Set([...base, ...Array.from(used)])).filter((r) => EDGE_COLORS[r])
  }, [edges])

  const nodeColor = (node: GraphNode) => {
    if (node.standing === 'historical' || node.standing === 'historical_decision' || node.standing === 'historical_lineage') {
      return 'fill-slate-100 stroke-slate-300 opacity-75 dark:fill-slate-900 dark:stroke-slate-700'
    }
    if (node.kind === 'reserved_evaluation') {
      if (node.status === 'succeeded') {
        return 'fill-orange-50 stroke-orange-500 dark:fill-orange-950/60 dark:stroke-orange-400'
      }
      return 'fill-rose-50 stroke-rose-500 dark:fill-rose-950/70 dark:stroke-rose-400'
    }
    if (node.kind === 'reproduction_report') {
      if (node.evidence_class === 'demo') {
        return 'fill-cyan-50 stroke-cyan-500 dark:fill-cyan-950/70 dark:stroke-cyan-500'
      }
      if (node.status === 'reproduced') {
        return 'fill-teal-50 stroke-teal-500 dark:fill-teal-950/70 dark:stroke-teal-400'
      }
      if (node.status === 'contradictory' || node.status === 'failed') {
        return 'fill-rose-50 stroke-rose-500 dark:fill-rose-950/70 dark:stroke-rose-400'
      }
      return 'fill-amber-50 stroke-amber-400 dark:fill-amber-950/70 dark:stroke-amber-400'
    }
    if (node.kind === 'provider_run' || node.kind === 'provider_reservation') {
      return 'fill-violet-50 stroke-violet-400 dark:fill-violet-950/70 dark:stroke-violet-500'
    }
    if (node.kind === 'gate_decision' || node.kind === 'export_approval') {
      if (node.status === 'accepted' || node.kind === 'export_approval') {
        return 'fill-emerald-50 stroke-emerald-500 dark:fill-emerald-950/70 dark:stroke-emerald-500'
      }
      return 'fill-amber-50 stroke-amber-400 dark:fill-amber-950/70 dark:stroke-amber-500'
    }
    if (node.evidence_class === 'demo') {
      return 'fill-cyan-50 stroke-cyan-500 dark:fill-cyan-950/70 dark:stroke-cyan-500'
    }
    return 'fill-white stroke-blue-500 dark:fill-slate-900 dark:stroke-blue-400'
  }

  const zoomOut = () => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))
  const zoomReset = () => setZoom(1)
  const zoomIn = () => setZoom((z) => Math.min(1.6, Math.round((z + 0.2) * 10) / 10))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Legend */}
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          {presentRelations.map((rel) => (
            <span key={rel} className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: EDGE_COLORS[rel] }} />
              <span>{EDGE_LABELS[rel]?.[lang] ?? rel}</span>
            </span>
          ))}
        </div>

        {/* Controls: Zoom + View Mode */}
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'graph' && (
            <div
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              role="group"
              aria-label={t(lang, '그래프 확대/축소', 'Graph zoom controls')}
            >
              <button
                type="button"
                onClick={zoomOut}
                disabled={zoom <= 0.6}
                aria-label={t(lang, '축소', 'Zoom out')}
                title={t(lang, '축소', 'Zoom out')}
                className="rounded-md px-2 py-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={zoomReset}
                aria-label={t(lang, '확대율 초기화 (100%)', 'Reset zoom to 100%')}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>{Math.round(zoom * 100)}%</span>
                {zoom !== 1 && <RotateCcw className="h-2.5 w-2.5 opacity-60" />}
              </button>
              <button
                type="button"
                onClick={zoomIn}
                disabled={zoom >= 1.6}
                aria-label={t(lang, '확대', 'Zoom in')}
                title={t(lang, '확대', 'Zoom in')}
                className="rounded-md px-2 py-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMode('graph')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                mode === 'graph'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>{t(lang, '계보 그래프', 'Graph')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                mode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>{t(lang, '접근성 표', 'Table')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Lineage Hover Status Bar */}
      {mode === 'graph' && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {highlight
              ? t(
                  lang,
                  `계보 강조 중 · 상위 근거 ${highlight.upstreamCount}건 · 하위 파생 ${highlight.downstreamCount}건`,
                  `Highlighting lineage · ${highlight.upstreamCount} upstream · ${highlight.downstreamCount} downstream`,
                )
              : t(
                  lang,
                  '노드에 마우스를 올리거나 포커스하면 연결된 상위/하위 계보가 강조됩니다.',
                  'Hover or focus any node to highlight its connected upstream and downstream lineage.',
                )}
          </span>
        </div>
      )}

      {mode === 'graph' ? (
        <div className="graph-canvas overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
          <svg
            width={Math.round(layout.width * zoom)}
            height={Math.round(layout.height * zoom)}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block"
            role="img"
            aria-label={t(lang, '연구 근거 계보 그래프', 'Research provenance graph')}
          >
            <defs>
              {Object.entries(EDGE_COLORS).map(([rel, color]) => (
                <marker
                  key={rel}
                  id={`arrow-${rel}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={color} />
                </marker>
              ))}
            </defs>

            {/* Stage column headers */}
            {layout.activeCols.map((stage, idx) => (
              <text
                key={stage}
                x={layout.padX + idx * layout.colW + 4}
                y={24}
                className="fill-slate-400 text-[10px] font-semibold uppercase tracking-wider dark:fill-slate-500"
              >
                {stage === 'origin' ? t(lang, '시작점', 'ORIGIN') : stageName(stage, lang)}
              </text>
            ))}

            {/* Edges */}
            {edges.map((edge, idx) => {
              const a = layout.positions.get(edge.from)
              const b = layout.positions.get(edge.to)
              if (!a || !b) return null
              const x1 = a.x + layout.nodeW
              const y1 = a.y + layout.nodeH / 2
              const x2 = b.x
              const y2 = b.y + layout.nodeH / 2
              const dx = Math.max(36, Math.abs(x2 - x1) * 0.45)
              const d =
                x2 >= x1
                  ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
                  : `M ${a.x + layout.nodeW / 2} ${a.y + layout.nodeH} C ${a.x + layout.nodeW / 2} ${a.y + layout.nodeH + 28}, ${b.x + layout.nodeW / 2} ${b.y - 28}, ${b.x + layout.nodeW / 2} ${b.y}`
              const color = EDGE_COLORS[edge.relation] ?? '#94a3b8'
              const isHighlighted = !highlight || highlight.edges.has(idx)
              const baseWidth = edge.relation === 'supersedes' ? 1.3 : edge.relation === 'contradicts' ? 2 : 1.7
              return (
                <path
                  key={`${edge.from}-${edge.to}-${idx}`}
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={highlight && highlight.edges.has(idx) ? baseWidth + 1 : baseWidth}
                  strokeDasharray={
                    edge.relation === 'supersedes' || edge.relation === 'informs'
                      ? '4 3'
                      : edge.relation === 'contradicts'
                        ? '6 3'
                        : undefined
                  }
                  strokeOpacity={isHighlighted ? (highlight ? 0.98 : 0.74) : 0.14}
                  markerEnd={EDGE_COLORS[edge.relation] ? `url(#arrow-${edge.relation})` : undefined}
                  className="transition-opacity duration-150"
                >
                  <title>{EDGE_LABELS[edge.relation]?.[lang] ?? edge.relation}</title>
                </path>
              )
            })}

            {/* Nodes */}
            {nodes.map((node) => {
              const pos = layout.positions.get(node.id)
              if (!pos) return null
              const selected = selectedId === node.id
              const isDimmed = Boolean(highlight && !highlight.nodes.has(node.id))
              const isL3Repro = Boolean(l3QualifiedIds?.has(node.id))
              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => onSelect(node.id)}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                  onFocus={() => setHoveredId(node.id)}
                  onBlur={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                  className="cursor-pointer transition-opacity duration-150"
                  opacity={isDimmed ? 0.3 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label}, rev ${node.revision}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(node.id)
                    }
                  }}
                >
                  <rect
                    width={layout.nodeW}
                    height={layout.nodeH}
                    rx={10}
                    className={`${nodeColor(node)} transition`}
                    strokeWidth={selected || hoveredId === node.id ? 2.5 : 1.4}
                  />
                  <text
                    x={10}
                    y={22}
                    className="fill-slate-900 text-[11px] font-semibold dark:fill-slate-100"
                  >
                    {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                  </text>
                  <text
                    x={10}
                    y={40}
                    className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                  >
                    rev {node.revision} · {shortHash(node.sha256, 8)}
                  </text>
                  {isL3Repro && (
                    <g transform={`translate(${layout.nodeW - 32}, 6)`}>
                      <rect width={24} height={14} rx={4} className="fill-teal-600" />
                      <text x={12} y={10.5} textAnchor="middle" className="fill-white font-mono text-[8.5px] font-bold">
                        L3
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Rev</th>
                <th className="px-4 py-2.5">{t(lang, '기록', 'Record')}</th>
                <th className="px-4 py-2.5">{t(lang, '단계', 'Stage')}</th>
                <th className="px-4 py-2.5">{t(lang, '유효성', 'Standing')}</th>
                <th className="px-4 py-2.5">{t(lang, '참조 관계', 'Links')}</th>
                <th className="px-4 py-2.5">SHA-256</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {nodes.map((node) => {
                const incoming = edges.filter((e) => e.to === node.id)
                return (
                  <tr
                    key={node.id}
                    onClick={() => onSelect(node.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelect(node.id)
                      }
                    }}
                    tabIndex={0}
                    className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-2.5 font-mono text-slate-500">r{node.revision}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{node.label}</span>
                        {l3QualifiedIds?.has(node.id) && (
                          <Badge tone="verified">L3</Badge>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{stageName(node.stage, lang)}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={statusTone(node.standing)}>{node.standing}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {incoming.length === 0
                        ? '—'
                        : incoming.map((e) => EDGE_LABELS[e.relation]?.[lang] ?? e.relation).join(', ')}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">{shortHash(node.sha256, 10)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
