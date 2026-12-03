import { useId } from 'react'
import type { CSSProperties } from 'react'

// ODS v1.0 data-viz encoding: every series colour comes from --viz-series-* tokens and is
// paired with a second, colour-independent channel (marker shape and/or dash pattern).
// Diagonal hatch is reserved exclusively for SYNTHETIC DEMO data.

export const VIZ_SERIES = [
  'var(--viz-series-1)',
  'var(--viz-series-2)',
  'var(--viz-series-3)',
  'var(--viz-series-4)',
  'var(--viz-series-5)',
  'var(--viz-series-6)',
  'var(--viz-series-7)',
  'var(--viz-series-8)',
] as const

export const VIZ_GRID = 'var(--viz-grid)'
export const VIZ_AXIS = 'var(--viz-axis)'
export const VIZ_BASELINE = 'var(--viz-baseline)'

export type MarkerShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'bar' | 'cross'

/** Marker shape per series index; cycles independently of colour so pairs stay distinct. */
export const SERIES_MARKERS: readonly MarkerShape[] = ['circle', 'square', 'triangle', 'diamond', 'cross', 'bar']

/** Stroke dash per series index (undefined = solid). */
export const SERIES_DASHES: readonly (string | undefined)[] = [undefined, '6 3', '2 3', '8 3 2 3', '4 2', '1 3']

export function seriesColor(index: number): string {
  return VIZ_SERIES[((index % VIZ_SERIES.length) + VIZ_SERIES.length) % VIZ_SERIES.length]
}

export function seriesMarker(index: number): MarkerShape {
  return SERIES_MARKERS[index % SERIES_MARKERS.length]
}

export function seriesDash(index: number): string | undefined {
  return SERIES_DASHES[index % SERIES_DASHES.length]
}

/** Stable, url()-safe id for SVG defs; always prefixed so it can never read as a hex literal. */
export function useVizId(prefix: string): string {
  const raw = useId()
  return `viz-${prefix}-${raw.replace(/[^a-zA-Z0-9]/g, '')}`
}

/** Draws a marker shape centred on (cx, cy) inside an existing <svg>. */
export function MarkerGlyph({
  shape,
  cx,
  cy,
  size = 8,
  color,
  filled = true,
}: {
  shape: MarkerShape
  cx: number
  cy: number
  size?: number
  color: string
  filled?: boolean
}) {
  const r = size / 2
  const style: CSSProperties = filled
    ? { fill: color, stroke: 'var(--bg-surface-1)', strokeWidth: 1 }
    : { fill: 'none', stroke: color, strokeWidth: 1.5 }
  const common = { 'data-marker': shape, style }
  switch (shape) {
    case 'circle':
      return <circle cx={cx} cy={cy} r={r} {...common} />
    case 'square':
      return <rect x={cx - r} y={cy - r} width={size} height={size} {...common} />
    case 'triangle':
      return <path d={`M ${cx} ${cy - r} L ${cx + r} ${cy + r} L ${cx - r} ${cy + r} Z`} {...common} />
    case 'diamond':
      return <path d={`M ${cx} ${cy - r} L ${cx + r} ${cy} L ${cx} ${cy + r} L ${cx - r} ${cy} Z`} {...common} />
    case 'bar':
      return <rect x={cx - r} y={cy - r / 3} width={size} height={(size * 2) / 3} {...common} />
    case 'cross':
      return (
        <path
          d={`M ${cx - r} ${cy - r} L ${cx + r} ${cy + r} M ${cx + r} ${cy - r} L ${cx - r} ${cy + r}`}
          data-marker={shape}
          style={{ fill: 'none', stroke: color, strokeWidth: 2 }}
        />
      )
  }
}

/** Inline legend swatch: a tiny SVG pairing colour + marker shape (+ optional dash line). */
export function LegendSwatch({
  color,
  shape,
  dash,
  line = false,
}: {
  color: string
  shape: MarkerShape
  dash?: string
  line?: boolean
}) {
  return (
    <svg width={line ? 28 : 12} height={12} viewBox={`0 0 ${line ? 28 : 12} 12`} aria-hidden="true" className="shrink-0">
      {line && <line x1={1} x2={27} y1={6} y2={6} style={{ stroke: color, strokeWidth: 2 }} strokeDasharray={dash} />}
      <MarkerGlyph shape={shape} cx={line ? 14 : 6} cy={6} size={8} color={color} />
    </svg>
  )
}

/** SVG <pattern> hatch for synthetic data. Render inside <defs>. */
export function DemoHatchPattern({ id }: { id: string }) {
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width={8} height={8} patternTransform="rotate(45)">
      <rect width={8} height={8} style={{ fill: 'var(--intent-demo-bg)' }} />
      <line x1={0} y1={0} x2={0} y2={8} style={{ stroke: 'var(--intent-demo-border)', strokeWidth: 3 }} />
    </pattern>
  )
}

/** Thin hatch strip used on top of any chart that renders synthetic/illustrative data. */
export function DemoStrip({ label = 'SYNTHETIC DEMO' }: { label?: string }) {
  return (
    <div
      data-demo-strip="true"
      className="ods-demo-hatch flex min-h-6 items-center rounded-md border border-intent-demo-border px-2"
    >
      <span className="ods-caption font-bold tracking-wide text-intent-demo-fg">{label}</span>
    </div>
  )
}

export const TOUCH_TARGET =
  'min-h-[var(--touch-desktop-min)] pointer-coarse:min-h-[var(--touch-coarse-min)]'
