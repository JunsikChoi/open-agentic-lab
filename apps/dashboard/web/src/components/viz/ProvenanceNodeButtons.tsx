import { useEffect, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import type { GraphEdge, GraphNode, Lang } from '../../types'
import { t } from '../../i18n'
import { FAMILY_LABEL, NODE_H, NODE_W, edgeLabel, isDemoNode, nextNodeId, nodeFamily, showsL3 } from './provenanceModel'
import type { GraphLayout, NavKey } from './provenanceModel'
import { FOCUS } from './vizTable'

// Interactive layer of the provenance DAG. It is a sibling of the role="img" SVG (never inside
// it), so every node is a real <button> in the accessibility tree. Buttons sit exactly over the
// drawn node cards; zoom never goes below 1.0, so each target stays >= NODE_H (60px) tall.

const NAV_KEYS = new Set<string>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'])

export function nodeAriaLabel(node: GraphNode, edges: GraphEdge[], lang: Lang, l3: boolean): string {
  const fam = FAMILY_LABEL[nodeFamily(node)][lang]
  const incoming = edges.filter((e) => e.to === node.id).map((e) => edgeLabel(e.relation, lang))
  const outgoing = edges.filter((e) => e.from === node.id).map((e) => edgeLabel(e.relation, lang))
  const parts = [
    `${fam}: ${node.label}`,
    `rev ${node.revision}`,
    `${t(lang, '상태', 'status')} ${node.status ?? '—'}`,
    `${t(lang, '유효성', 'standing')} ${node.standing}`,
    `${t(lang, '들어오는 관계', 'incoming')} ${incoming.length}${incoming.length ? ` (${incoming.join(', ')})` : ''}`,
    `${t(lang, '나가는 관계', 'outgoing')} ${outgoing.length}${outgoing.length ? ` (${outgoing.join(', ')})` : ''}`,
  ]
  if (isDemoNode(node)) parts.push('SYNTHETIC DEMO')
  if (l3) parts.push(t(lang, 'L3 독립 재현', 'L3 independent reproduction'))
  return parts.join(' · ')
}

export function ProvenanceNodeButtons({
  nodes,
  edges,
  layout,
  zoom,
  lang,
  selectedId,
  activeId,
  focusRequest,
  visibleNodes,
  l3QualifiedIds,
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
  l3QualifiedIds?: Set<string>
  onActiveChange: (id: string, focus: boolean) => void
  onHover: (id: string) => void
  onHoverEnd: (id: string) => void
  onSelect: (id: string) => void
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>())

  // Move DOM focus only when the keyboard asked for it (focusRequest changed), never on mount,
  // filter changes or other activeId updates.
  const handledFocusRequest = useRef(focusRequest)
  useEffect(() => {
    if (focusRequest === handledFocusRequest.current) return
    handledFocusRequest.current = focusRequest
    if (activeId) refs.current.get(activeId)?.focus()
  }, [focusRequest, activeId])

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(id)
      return
    }
    if (!NAV_KEYS.has(event.key)) return
    event.preventDefault()
    onActiveChange(nextNodeId(layout, visibleNodes, id, event.key as NavKey), true)
  }

  return (
    <div className="absolute inset-0" role="group" aria-label={t(lang, '계보 그래프 노드', 'Provenance graph nodes')}>
      {nodes.map((node) => {
        const pos = layout.positions.get(node.id)
        if (!pos) return null
        const shown = visibleNodes.has(node.id)
        const isActive = activeId === node.id
        return (
          <button
            key={node.id}
            type="button"
            ref={(el) => {
              if (el) refs.current.set(node.id, el)
              else refs.current.delete(node.id)
            }}
            data-node-id={node.id}
            data-demo={isDemoNode(node) ? 'true' : undefined}
            tabIndex={shown && isActive ? 0 : -1}
            aria-label={nodeAriaLabel(node, edges, lang, showsL3(node, l3QualifiedIds))}
            aria-pressed={selectedId === node.id}
            onClick={() => {
              onActiveChange(node.id, false)
              onSelect(node.id)
            }}
            onMouseEnter={() => onHover(node.id)}
            onMouseLeave={() => onHoverEnd(node.id)}
            onFocus={() => {
              onHover(node.id)
              if (!isActive) onActiveChange(node.id, false)
            }}
            onBlur={() => onHoverEnd(node.id)}
            onKeyDown={(e) => onKey(e, node.id)}
            className={`absolute cursor-pointer rounded-[10px] border-0 bg-transparent p-0 min-h-[var(--touch-desktop-min)] pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS}`}
            style={{ left: pos.x * zoom, top: pos.y * zoom, width: NODE_W * zoom, height: NODE_H * zoom }}
          />
        )
      })}
    </div>
  )
}
