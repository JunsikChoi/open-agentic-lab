import { CheckSquare, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import { TOUCH_TARGET } from './encoding'

// Shared ODS table + selectable-card styling for the viz comparison panels.

export const TABLE = 'w-full min-w-max border-collapse text-left ods-body-sm'
export const THEAD = 'bg-surface-subtle ods-caption uppercase tracking-wider text-fg-muted'
export const TH = 'px-4 py-2.5 font-semibold'
export const TBODY = 'divide-y divide-border-subtle'
export const TR = 'transition-colors hover:bg-surface-2'
export const TD = 'px-4 py-3 align-top'

export const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'

export const LINK_BUTTON = `inline-flex items-center gap-1 rounded-md px-1.5 ods-label-md font-semibold text-intent-accent-fg underline-offset-2 hover:underline ${TOUCH_TARGET} ${FOCUS}`

/** Horizontally scrollable table wrapper; keeps the page itself free of overflow at 360px. */
export function TableScroll({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="relative max-w-full overflow-x-auto" role={label ? 'region' : undefined} aria-label={label} tabIndex={label ? 0 : undefined}>
      {children}
    </div>
  )
}

/** Toggleable selection card used by both run selectors (aria-pressed, icon + border dual encoding). */
export function SelectCard({
  checked,
  onToggle,
  children,
}: {
  checked: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className={`flex min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${TOUCH_TARGET} ${FOCUS} ${
        checked
          ? 'border-intent-accent-border bg-intent-accent-bg ring-1 ring-border-focus'
          : 'border-border-subtle bg-surface-2 hover:border-border-strong'
      }`}
    >
      {checked ? (
        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-intent-accent-fg" aria-hidden="true" />
      ) : (
        <Square className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </button>
  )
}
