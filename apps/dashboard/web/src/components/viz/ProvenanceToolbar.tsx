import { GitBranch, Maximize2, RotateCcw, Table2, ZoomIn, ZoomOut } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Lang } from '../../types'
import { t } from '../../i18n'
import { LegendSwatch, TOUCH_TARGET } from './encoding'
import { FAMILY_GLYPH, FAMILY_LABEL, FILTER_GROUPS, FILTER_ORDER, edgeLabel, edgeStyle } from './provenanceModel'
import type { NodeFamily, RelationFilter } from './provenanceModel'
import { FOCUS } from './vizTable'

// Zoom never shrinks below 1.0: node cards stay >= 60px tall and SVG text >= 12px.
export const ZOOM_MIN = 1
export const ZOOM_MAX = 2

const CONTROL = `inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 ods-label-md transition-colors disabled:cursor-not-allowed disabled:opacity-50 min-w-[var(--touch-desktop-min)] pointer-coarse:min-w-[var(--touch-coarse-min)] ${TOUCH_TARGET} ${FOCUS}`
const IDLE = 'text-fg-secondary hover:bg-surface-subtle hover:text-fg-primary'
const ACTIVE = 'bg-surface-1 text-fg-primary shadow-[var(--shadow-card)] border border-border-default'
const TRACK = 'inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-border-default bg-surface-2 p-0.5'

function ToggleButton({
  pressed,
  onClick,
  children,
  icon,
}: {
  pressed: boolean
  onClick: () => void
  children: ReactNode
  icon?: ReactNode
}) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={`${CONTROL} ${pressed ? ACTIVE : `${IDLE} border border-transparent`}`}>
      {icon && <span aria-hidden="true" className="inline-flex shrink-0">{icon}</span>}
      <span>{children}</span>
    </button>
  )
}

export function ProvenanceLegend({ relations, families, lang }: { relations: string[]; families: NodeFamily[]; lang: Lang }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 ods-caption text-fg-secondary">
      {relations.map((rel) => {
        const style = edgeStyle(rel)
        return (
          <span key={rel} className="inline-flex items-center gap-1" data-legend-relation={rel}>
            <LegendSwatch color={style.color} shape={style.marker} dash={style.dash} line />
            <span>{edgeLabel(rel, lang)}</span>
          </span>
        )
      })}
      {families.map((fam) => (
        <span key={fam} className="inline-flex items-center gap-1" data-legend-family={fam}>
          <LegendSwatch color="var(--fg-secondary)" shape={FAMILY_GLYPH[fam]} />
          <span>{FAMILY_LABEL[fam][lang]}</span>
        </span>
      ))}
    </div>
  )
}

export function ProvenanceToolbar({
  lang,
  mode,
  onMode,
  filter,
  onFilter,
  zoom,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onFit,
}: {
  lang: Lang
  mode: 'graph' | 'table'
  onMode: (mode: 'graph' | 'table') => void
  filter: RelationFilter
  onFilter: (filter: RelationFilter) => void
  zoom: number
  onZoomOut: () => void
  onZoomReset: () => void
  onZoomIn: () => void
  onFit: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className={TRACK} role="group" aria-label={t(lang, '관계 필터', 'Relation filter')}>
        {FILTER_ORDER.map((key) => (
          <ToggleButton key={key} pressed={filter === key} onClick={() => onFilter(key)}>
            {key === 'all' ? t(lang, '전체', 'All') : FILTER_GROUPS[key][lang]}
          </ToggleButton>
        ))}
      </div>

      <div className="flex max-w-full flex-wrap items-center gap-2">
        {mode === 'graph' && (
          <div className={TRACK} role="group" aria-label={t(lang, '그래프 확대/축소', 'Graph zoom controls')}>
            <button
              type="button"
              onClick={onZoomOut}
              disabled={zoom <= ZOOM_MIN}
              aria-label={t(lang, '축소', 'Zoom out')}
              title={t(lang, '축소', 'Zoom out')}
              className={`${CONTROL} ${IDLE}`}
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              aria-label={t(lang, '확대율 초기화 (100%)', 'Reset zoom to 100%')}
              className={`${CONTROL} ${IDLE} ods-mono-data font-semibold`}
            >
              <span>{Math.round(zoom * 100)}%</span>
              {zoom !== 1 && <RotateCcw className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              disabled={zoom >= ZOOM_MAX}
              aria-label={t(lang, '확대', 'Zoom in')}
              title={t(lang, '확대', 'Zoom in')}
              className={`${CONTROL} ${IDLE}`}
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={onFit} className={`${CONTROL} ${IDLE}`}>
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
              <span>{t(lang, '화면 맞춤', 'Fit to view')}</span>
            </button>
          </div>
        )}

        <div className={TRACK} role="group" aria-label={t(lang, '보기 방식', 'View mode')}>
          <ToggleButton pressed={mode === 'graph'} onClick={() => onMode('graph')} icon={<GitBranch className="h-4 w-4" />}>
            {t(lang, '계보 그래프', 'Graph')}
          </ToggleButton>
          <ToggleButton pressed={mode === 'table'} onClick={() => onMode('table')} icon={<Table2 className="h-4 w-4" />}>
            {t(lang, '접근성 표', 'Table')}
          </ToggleButton>
        </div>
      </div>
    </div>
  )
}
