import type { GraphEdge, GraphNode, Lang } from '../../types'
import { shortHash, stageName, t } from '../../i18n'
import { DemoHatchPattern, MarkerGlyph, useVizId } from './encoding'
import {
  EDGE_STYLES,
  FAMILY_GLYPH,
  NODE_H,
  NODE_W,
  PAD_X,
  COL_W,
  edgeLabel,
  edgeStyle,
  isDemoNode,
  nodeFamily,
  nodeTone,
  showsL3,
} from './provenanceModel'
import type { GraphLayout } from './provenanceModel'
import { ProvenanceNodeButtons } from './ProvenanceNodeButtons'

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * Provenance DAG = non-interactive role="img" SVG (edges, cards, labels) + a sibling overlay of
 * real <button>s (ProvenanceNodeButtons). Nothing interactive lives inside role="img".
 */
export function ProvenanceCanvas({
  nodes,
  edges,
  layout,
  zoom,
  lang,
  selectedId,
  activeId,
  focusRequest,
  visibleNodes,
  visibleEdges,
  highlight,
  l3QualifiedIds,
  isSynthetic = false,
  onActiveChange,
  onHover,
  onHoverEnd,
  onSelect,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  layout: GraphLayout
  zoom: number
  lang: Lang
  selectedId: string | null
  activeId: string | null
  focusRequest: number
  visibleNodes: Set<string>
  visibleEdges: Set<number>
  highlight: { nodes: Set<string>; edges: Set<number> } | null
  l3QualifiedIds?: Set<string>
  isSynthetic?: boolean
  onActiveChange: (id: string, focus: boolean) => void
  onHover: (id: string) => void
  onHoverEnd: (id: string) => void
  onSelect: (id: string) => void
}) {
  const uid = useVizId('prov')
  const hatchId = `${uid}-hatch`
  const width = Math.round(layout.width * zoom)
  const height = Math.round(layout.height * zoom)
  return (
    <div className="relative" style={{ width, height }}>
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="block"
      role="img"
      aria-label={t(lang, '연구 근거 계보 그래프', 'Research provenance graph')}
    >
      <defs>
        <DemoHatchPattern id={hatchId} />
        {Object.entries(EDGE_STYLES).map(([rel, style]) => (
          <marker
            key={rel}
            id={`${uid}-arrow-${rel}`}
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="9"
            markerHeight="9"
            orient="auto-start-reverse"
          >
            {style.marker === 'triangle' ? (
              <path d="M 1 2 L 11 6 L 1 10 z" data-marker="arrow" style={{ fill: style.color }} />
            ) : (
              <MarkerGlyph shape={style.marker} cx={6} cy={6} size={8} color={style.color} />
            )}
          </marker>
        ))}
      </defs>

      {layout.activeCols.map((stage, idx) => (
        <text
          key={stage}
          x={PAD_X + idx * COL_W + 4}
          y={26}
          className="ods-caption fill-fg-muted font-semibold uppercase tracking-wider"
        >
          {stage === 'origin' ? t(lang, '시작점', 'ORIGIN') : stageName(stage, lang)}
        </text>
      ))}

      {edges.map((edge, idx) => {
        const a = layout.positions.get(edge.from)
        const b = layout.positions.get(edge.to)
        if (!a || !b) return null
        const x1 = a.x + NODE_W
        const y1 = a.y + NODE_H / 2
        const x2 = b.x
        const y2 = b.y + NODE_H / 2
        const dx = Math.max(36, Math.abs(x2 - x1) * 0.45)
        const d =
          x2 >= x1
            ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
            : `M ${a.x + NODE_W / 2} ${a.y + NODE_H} C ${a.x + NODE_W / 2} ${a.y + NODE_H + 28}, ${b.x + NODE_W / 2} ${b.y - 28}, ${b.x + NODE_W / 2} ${b.y}`
        const style = edgeStyle(edge.relation)
        const known = Boolean(EDGE_STYLES[edge.relation])
        const lit = highlight ? highlight.edges.has(idx) : true
        const shown = visibleEdges.has(idx)
        const baseWidth = edge.relation === 'contradicts' ? 2 : 1.7
        return (
          <path
            key={`${edge.from}-${edge.to}-${idx}`}
            d={d}
            fill="none"
            data-relation={edge.relation}
            style={{ stroke: style.color, strokeOpacity: !shown ? 0.08 : lit ? (highlight ? 0.98 : 0.78) : 0.14 }}
            strokeWidth={highlight && lit ? baseWidth + 1 : baseWidth}
            strokeDasharray={style.dash}
            markerEnd={known && shown ? `url(#${uid}-arrow-${edge.relation})` : undefined}
            className="transition-opacity duration-150"
          >
            <title>{edgeLabel(edge.relation, lang)}</title>
          </path>
        )
      })}

      {nodes.map((node) => {
        const pos = layout.positions.get(node.id)
        if (!pos) return null
        const shown = visibleNodes.has(node.id)
        const dimmed = !shown || Boolean(highlight && !highlight.nodes.has(node.id))
        const selected = selectedId === node.id
        const l3 = showsL3(node, l3QualifiedIds, isSynthetic)
        const demo = isDemoNode(node, isSynthetic)
        const tone = nodeTone(node, isSynthetic)
        const family = nodeFamily(node)
        const isActive = activeId === node.id
        return (
          <g
            key={node.id}
            data-node-shape={node.id}
            data-node-family={family}
            data-demo={demo ? 'true' : undefined}
            data-active={isActive ? 'true' : undefined}
            transform={`translate(${pos.x}, ${pos.y})`}
            className="pointer-events-none transition-opacity duration-150"
            opacity={dimmed ? (shown ? 0.3 : 0.15) : tone.muted ? 0.75 : 1}
          >
            <rect
              width={NODE_W}
              height={NODE_H}
              rx={10}
              style={{ fill: tone.fill, stroke: selected ? 'var(--border-focus)' : tone.stroke }}
              strokeWidth={selected ? 2.8 : 1.5}
              strokeDasharray={tone.dash}
            />
            {tone.hatch && (
              <rect width={NODE_W} height={NODE_H} rx={10} style={{ fill: `url(#${hatchId})`, opacity: 0.45 }} />
            )}
            <MarkerGlyph shape={FAMILY_GLYPH[family]} cx={16} cy={20} size={10} color={tone.stroke} />
            <text x={28} y={24} className="ods-caption fill-fg-primary font-semibold">
              {truncate(node.label, l3 ? 18 : 22)}
            </text>
            <text x={12} y={45} className="ods-mono-data fill-fg-muted">
              {demo ? `DEMO · r${node.revision}` : `rev ${node.revision} · ${shortHash(node.sha256, 8)}`}
            </text>
            {l3 && (
              <g transform={`translate(${NODE_W - 38}, 8)`} data-l3-badge="true">
                <rect width={30} height={18} rx={4} style={{ fill: 'var(--intent-verified-solid)' }} />
                <text x={15} y={13} textAnchor="middle" className="ods-caption fill-on-accent font-bold">
                  L3
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
    <ProvenanceNodeButtons
      nodes={nodes}
      edges={edges}
      layout={layout}
      zoom={zoom}
      lang={lang}
      selectedId={selectedId}
      activeId={activeId}
      focusRequest={focusRequest}
      visibleNodes={visibleNodes}
      l3QualifiedIds={l3QualifiedIds}
      onActiveChange={onActiveChange}
      onHover={onHover}
      onHoverEnd={onHoverEnd}
      onSelect={onSelect}
    />
    </div>
  )
}
