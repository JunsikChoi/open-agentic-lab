import type { GraphEdge, GraphNode, Lang } from '../../types'
import { shortHash, stageName, t } from '../../i18n'
import { Badge, statusTone } from '../../design-system'
import { MarkerGlyph } from './encoding'
import { FAMILY_GLYPH, FAMILY_LABEL, edgeLabel, isDemoNode, nodeFamily, showsL3 } from './provenanceModel'
import { FOCUS, TABLE, TBODY, TD, TH, THEAD, TR, TableScroll } from './vizTable'

export function ProvenanceTable({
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
  return (
    <div className="rounded-xl border border-border-default bg-surface-1">
      <TableScroll>
        <table className={TABLE}>
          <thead className={THEAD}>
            <tr>
              <th className={TH}>Rev</th>
              <th className={TH}>{t(lang, '기록', 'Record')}</th>
              <th className={TH}>{t(lang, '단계', 'Stage')}</th>
              <th className={TH}>{t(lang, '유효성', 'Standing')}</th>
              <th className={TH}>{t(lang, '참조 관계', 'Links')}</th>
              <th className={TH}>SHA-256</th>
            </tr>
          </thead>
          <tbody className={TBODY}>
            {nodes.map((node) => {
              const incoming = edges.filter((e) => e.to === node.id)
              const family = nodeFamily(node)
              const demo = isDemoNode(node, isSynthetic)
              const rawStandingTone = statusTone(node.standing)
              const standingTone =
                demo && (rawStandingTone === 'verified' || node.standing === 'expired_export_approval')
                  ? 'demo'
                  : rawStandingTone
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
                  aria-selected={selectedId === node.id}
                  className={`${TR} cursor-pointer ${FOCUS} ${selectedId === node.id ? 'bg-intent-accent-bg' : ''}`}
                >
                  <td className={`${TD} ods-mono-data text-fg-muted`}>r{node.revision}</td>
                  <td className={`${TD} font-medium text-fg-primary`}>
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
                        <MarkerGlyph shape={FAMILY_GLYPH[family]} cx={6} cy={6} size={9} color="var(--fg-secondary)" />
                      </svg>
                      <span className="sr-only">{FAMILY_LABEL[family][lang]}: </span>
                      <span>{node.label}</span>
                      {demo && <Badge tone="demo">SYNTHETIC DEMO</Badge>}
                      {showsL3(node, l3QualifiedIds, isSynthetic) && <Badge tone="verified">L3</Badge>}
                    </span>
                  </td>
                  <td className={`${TD} text-fg-secondary`}>{stageName(node.stage, lang)}</td>
                  <td className={TD}>
                    <Badge tone={standingTone}>{node.standing}</Badge>
                  </td>
                  <td className={`${TD} text-fg-muted`}>
                    {incoming.length === 0 ? '—' : incoming.map((e) => edgeLabel(e.relation, lang)).join(', ')}
                  </td>
                  <td className={`${TD} ods-mono-data text-fg-muted`}>{shortHash(node.sha256, 10)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
    </div>
  )
}
