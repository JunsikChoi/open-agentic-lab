import { useEffect, useMemo, useRef, useState } from 'react'
import type { GraphEdge, GraphNode, Lang } from '../types'
import { t } from '../i18n'
import { ProvenanceCanvas } from './viz/ProvenanceCanvas'
import { ProvenanceTable } from './viz/ProvenanceTable'
import { ProvenanceLegend, ProvenanceToolbar, ZOOM_MAX, ZOOM_MIN } from './viz/ProvenanceToolbar'
import { EDGE_STYLES, NODE_H, NODE_W, applyFilter, computeLayout, lineage, nodeFamily } from './viz/provenanceModel'
import type { NodeFamily, RelationFilter } from './viz/provenanceModel'

const BASE_RELATIONS = ['derived_from', 'reviewed_by', 'supports', 'reproduces', 'evaluated_by', 'contradicts', 'supersedes', 'informs']
const FAMILY_ORDER: NodeFamily[] = ['evidence', 'run', 'agent', 'decision', 'reproduction']

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 10) / 10))

export function ProvenanceGraph({
  nodes,
  edges,
  lang,
  selectedId,
  l3QualifiedIds,
  isSynthetic = false,
  onSelect,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  lang: Lang
  selectedId: string | null
  l3QualifiedIds?: Set<string>
  isSynthetic?: boolean
  onSelect: (id: string) => void
}) {
  const [mode, setMode] = useState<'graph' | 'table'>('graph')
  const [zoom, setZoom] = useState<number>(1)
  const [filter, setFilter] = useState<RelationFilter>('all')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const canvasRef = useRef<HTMLDivElement>(null)

  const layout = useMemo(() => computeLayout(nodes), [nodes])
  const visible = useMemo(() => applyFilter(nodes, edges, filter), [nodes, edges, filter])
  const highlight = useMemo(() => (hoveredId ? lineage(edges, hoveredId) : null), [hoveredId, edges])

  const presentRelations = useMemo(() => {
    const used = new Set(edges.map((e) => e.relation))
    return Array.from(new Set([...BASE_RELATIONS, ...used])).filter((r) => EDGE_STYLES[r])
  }, [edges])
  const presentFamilies = useMemo(() => {
    const fams = new Set(nodes.map(nodeFamily))
    return FAMILY_ORDER.filter((f) => fams.has(f))
  }, [nodes])

  // Roving tab stop: keep it on a visible node (first in layout order when unset or filtered out).
  useEffect(() => {
    if (activeId && visible.nodeIds.has(activeId) && layout.positions.has(activeId)) return
    const first = layout.columns.flat().find((id) => visible.nodeIds.has(id)) ?? null
    setActiveId(first)
  }, [activeId, visible, layout])

  const onActiveChange = (id: string, focus: boolean) => {
    setActiveId(id)
    if (focus) setFocusRequest((n) => n + 1)
  }

  // Fit to view: largest zoom in [100%, 200%] that fits the canvas width (never below 100%,
  // so node targets and text keep ODS minimums), then centre the active node in the scroller.
  const fitToView = () => {
    const el = canvasRef.current
    const available = (el?.clientWidth ?? 0) - 16
    const next =
      available > 0 && layout.width > 0
        ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.floor((available / layout.width) * 10) / 10))
        : ZOOM_MIN
    setZoom(next)
    const pos = activeId ? layout.positions.get(activeId) : undefined
    if (!el) return
    // After the zoomed canvas has rendered, so the scroll extent already matches `next`.
    requestAnimationFrame(() => {
      el.scrollLeft = pos ? Math.max(0, (pos.x + NODE_W / 2) * next - el.clientWidth / 2) : 0
      el.scrollTop = pos ? Math.max(0, (pos.y + NODE_H / 2) * next - el.clientHeight / 2) : 0
    })
  }

  return (
    <div className="min-w-0 space-y-3">
      <ProvenanceToolbar
        lang={lang}
        mode={mode}
        onMode={setMode}
        filter={filter}
        onFilter={setFilter}
        zoom={zoom}
        onZoomOut={() => setZoom((z) => clampZoom(z - 0.2))}
        onZoomReset={() => setZoom(1)}
        onZoomIn={() => setZoom((z) => clampZoom(z + 0.2))}
        onFit={fitToView}
      />
      <ProvenanceLegend relations={presentRelations} families={presentFamilies} lang={lang} />

      {mode === 'graph' ? (
        <>
          <p className="ods-caption text-fg-muted">
            {highlight
              ? t(
                  lang,
                  `계보 강조 중 · 상위 근거 ${highlight.upstreamCount}건 · 하위 파생 ${highlight.downstreamCount}건`,
                  `Highlighting lineage · ${highlight.upstreamCount} upstream · ${highlight.downstreamCount} downstream`,
                )
              : t(
                  lang,
                  '노드에 마우스를 올리거나 포커스하면 연결된 계보가 강조됩니다. 화살표 키로 노드를 이동하고 Enter로 기록을 엽니다.',
                  'Hover or focus a node to highlight its lineage. Arrow keys move between nodes; Enter opens the record.',
                )}
          </p>
          <div
            ref={canvasRef}
            className="graph-canvas relative max-w-full overflow-auto rounded-xl border border-border-default bg-surface-2"
          >
            <ProvenanceCanvas
              nodes={nodes}
              edges={edges}
              layout={layout}
              zoom={zoom}
              lang={lang}
              selectedId={selectedId}
              activeId={activeId}
              focusRequest={focusRequest}
              visibleNodes={visible.nodeIds}
              visibleEdges={visible.edgeIdx}
              highlight={highlight}
              l3QualifiedIds={l3QualifiedIds}
              isSynthetic={isSynthetic}
              onActiveChange={onActiveChange}
              onHover={setHoveredId}
              onHoverEnd={(id) => setHoveredId((prev) => (prev === id ? null : prev))}
              onSelect={onSelect}
            />
          </div>
        </>
      ) : (
        <ProvenanceTable
          nodes={nodes.filter((n) => visible.nodeIds.has(n.id))}
          edges={edges}
          lang={lang}
          selectedId={selectedId}
          l3QualifiedIds={l3QualifiedIds}
          isSynthetic={isSynthetic}
          onSelect={onSelect}
        />
      )}
    </div>
  )
}
