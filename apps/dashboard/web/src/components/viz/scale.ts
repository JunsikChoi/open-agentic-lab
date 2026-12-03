// Overflow-safe linear scale for zero-anchored charts.
// All geometry is computed on values normalised by the largest finite magnitude, so a domain
// such as [-1e308, 1e308] never produces Infinity spans or NaN coordinates.

export interface ZeroAnchoredScale {
  /** Fraction from the top of the plot (0 = top, 1 = bottom) for a finite value. */
  frac: (v: number) => number
  /** Evenly spaced, always-finite tick values covering the finite data range (plus zero). */
  ticks: (count?: number) => number[]
}

export function zeroAnchoredScale(values: readonly number[], headroom = 1.15): ZeroAnchoredScale {
  const finite = values.filter((v) => Number.isFinite(v))
  const lo = Math.min(0, ...finite)
  const hi = Math.max(0, ...finite)
  const allZero = lo === 0 && hi === 0
  const s = allZero ? 1 : Math.max(Math.abs(lo), Math.abs(hi))
  // Normalised bounds lie in [-1, 1] (before headroom), so every span below is finite.
  const nLo0 = lo / s
  const nHi0 = allZero ? 1 : hi / s
  const nLo = nLo0 < 0 ? nLo0 * headroom : 0
  const nHi = nHi0 > 0 ? nHi0 * headroom : 0
  const span = Math.max(nHi - nLo, 1e-9)
  return {
    frac: (v: number) => (nHi - v / s) / span,
    ticks: (count = 5) =>
      Array.from({ length: count }, (_, i) => (nLo0 + ((nHi0 - nLo0) * i) / (count - 1)) * s),
  }
}

/** Compact numeric label that never prints NaN/Infinity and stays short for huge magnitudes. */
export function formatNumber(val: number, digits = 3): string {
  if (!Number.isFinite(val)) return '—'
  const abs = Math.abs(val)
  if (abs !== 0 && (abs >= 1e6 || abs < 1e-3)) return val.toExponential(2)
  if (abs >= 100) return val.toFixed(1)
  if (abs >= 1) return val.toFixed(Math.min(digits, 2))
  return val.toFixed(digits)
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}
