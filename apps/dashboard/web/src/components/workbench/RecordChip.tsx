import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { FOCUS_RING } from '../../design-system'

export type ChipTone = 'support' | 'counter'

const TONE: Record<ChipTone, string> = {
  support: 'border-intent-verified-border bg-intent-verified-bg text-intent-verified-fg',
  counter: 'border-intent-danger-border bg-intent-danger-bg text-intent-danger-fg',
}

const TARGET = 'min-h-[var(--touch-desktop-min)] pointer-coarse:min-h-[var(--touch-coarse-min)]'

/** Clickable record reference that opens the immutable record inspector. */
export function RecordChip({ tone, icon, label, onClick }: { tone: ChipTone; icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 ods-mono-data transition hover:brightness-95 ${TARGET} ${TONE[tone]} ${FOCUS_RING}`}
    >
      <span aria-hidden="true" className="inline-flex shrink-0">{icon}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </button>
  )
}

/** Linked reference inside the claim editor, with an explicit remove control. */
export function RemovableChip({ tone, label, removeLabel, onRemove }: { tone: ChipTone; label: string; removeLabel: string; onRemove: () => void }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-md border pl-2 ods-mono-data ${TONE[tone]}`}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className={`inline-flex min-w-[var(--touch-desktop-min)] items-center justify-center rounded-md pointer-coarse:min-w-[var(--touch-coarse-min)] ${TARGET} ${FOCUS_RING}`}
      >
        <X aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </span>
  )
}
