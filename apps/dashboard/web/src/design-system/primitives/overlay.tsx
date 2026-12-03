import { useEffect, useId, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Lock, X } from 'lucide-react'

const FOCUSABLE =
  'a[href], area[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]'

interface TrapEntry {
  container: HTMLElement
  restoreTo: HTMLElement | null
}

// Open traps in activation order; only the last one handles Tab, Escape and stray focus.
const trapStack: TrapEntry[] = []
let scrollLocks = 0
let overflowBeforeLock = ''

function lockScroll() {
  if (scrollLocks === 0) {
    overflowBeforeLock = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  scrollLocks += 1
}

function unlockScroll() {
  scrollLocks -= 1
  if (scrollLocks === 0) document.body.style.overflow = overflowBeforeLock
}

// Attribute and computed-style checks only, so the result does not depend on layout.
function isHidden(element: HTMLElement, root: HTMLElement): boolean {
  if (getComputedStyle(element).visibility === 'hidden') return true
  for (let node: HTMLElement | null = element; node && node !== root; node = node.parentElement) {
    if (node.hidden || node.hasAttribute('inert') || node.getAttribute('aria-hidden') === 'true') return true
    if (getComputedStyle(node).display === 'none') return true
    const parent = node.parentElement
    if (parent instanceof HTMLDetailsElement && !parent.open && node.tagName !== 'SUMMARY') return true
  }
  return false
}

function tabbableElements(root: HTMLElement, backwards = false): HTMLElement[] {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.matches(':disabled, input[type="hidden"], [tabindex^="-"]') && !isHidden(el, root),
  )
  // A named radio group is a single tab stop.
  return candidates.filter((el) => {
    if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
    const group = candidates.filter(
      (other): other is HTMLInputElement =>
        other instanceof HTMLInputElement && other.type === 'radio' && other.name === el.name && other.form === el.form,
    )
    return el === (group.find((radio) => radio.checked) ?? group[backwards ? group.length - 1 : 0])
  })
}

function wrapTab(event: KeyboardEvent, container: HTMLElement) {
  const backwards = event.shiftKey
  const list = tabbableElements(container, backwards)
  const first = list[0] ?? container
  const last = list[list.length - 1] ?? container
  const current = document.activeElement
  const index = list.findIndex((el) => el === current)
  let target: HTMLElement | undefined
  if (index === -1) {
    // Focus is on the container, an untabbable child, or outside: pick the neighbour in DOM order.
    const inside = current !== null && current !== container && container.contains(current)
    const relation = backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING
    const ordered = backwards ? [...list].reverse() : list
    const neighbour = inside ? ordered.find((el) => current.compareDocumentPosition(el) & relation) : undefined
    target = neighbour ?? (backwards ? last : first)
  } else if (backwards && index === 0) {
    target = last
  } else if (!backwards && index === list.length - 1) {
    target = first
  }
  if (target) {
    event.preventDefault()
    target.focus()
  }
}

/**
 * Accessible overlay behaviour: cyclic Tab / Shift+Tab inside the container, Escape,
 * reference-counted body scroll lock and focus restoration. Pass `undefined` as
 * `onEscape` to keep the overlay open on Escape (the key is still not passed below it).
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape: (() => void) | undefined,
) {
  const escapeRef = useRef(onEscape)
  escapeRef.current = onEscape

  // Read the opener during render: React applies a child's `autoFocus` before effects run.
  const armedRef = useRef(false)
  const openerRef = useRef<HTMLElement | null>(null)
  const resumeRef = useRef<HTMLElement | null>(null)
  if (active && !armedRef.current) {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    resumeRef.current = null
  }
  armedRef.current = active

  useEffect(() => {
    const container = containerRef.current
    if (!active || !container) return
    const entry: TrapEntry = { container, restoreTo: openerRef.current }
    trapStack.push(entry)
    lockScroll()
    const isTop = () => trapStack[trapStack.length - 1] === entry
    let lastFocused: HTMLElement | null = null

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented || event.isComposing) return
      if (event.key === 'Tab') {
        wrapTab(event, container)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        escapeRef.current?.()
      }
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!isTop() || !(target instanceof HTMLElement)) return
      if (container.contains(target)) {
        lastFocused = target
        return
      }
      const back = lastFocused?.isConnected ? lastFocused : (tabbableElements(container)[0] ?? container)
      back.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocusIn)

    if (container.contains(document.activeElement)) {
      lastFocused = document.activeElement as HTMLElement
    } else {
      const list = tabbableElements(container)
      const resume = resumeRef.current && container.contains(resumeRef.current) ? resumeRef.current : undefined
      const preferred = list.find((el) => el.matches('[data-autofocus]'))
      const field = list.find((el) => el.matches('input, textarea, select'))
      ;(resume ?? preferred ?? field ?? container).focus()
    }

    return () => {
      // Lets a replayed effect (StrictMode) return to the same child instead of the first field.
      resumeRef.current = lastFocused
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocusIn)
      const index = trapStack.indexOf(entry)
      const wasTop = index === trapStack.length - 1
      trapStack.splice(index, 1)
      unlockScroll()
      if (!wasTop) {
        // Overlays above that were opened from inside this one inherit its opener.
        for (const above of trapStack.slice(index)) {
          if (above.restoreTo && container.contains(above.restoreTo)) above.restoreTo = entry.restoreTo
        }
        return
      }
      if (entry.restoreTo?.isConnected) entry.restoreTo.focus()
      else trapStack[trapStack.length - 1]?.container.focus()
    }
  }, [active, containerRef])
}

export const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus'

const BUTTON_BASE = `inline-flex min-h-[var(--touch-desktop-min)] items-center justify-center gap-2 rounded-lg border px-4 ods-label-md cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`

interface OverlayProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children?: ReactNode
  footer?: ReactNode
  closeOnBackdrop?: boolean
  closeOnEscape?: boolean
  /** Blocks every dismissal path, e.g. while a confirmed action is in flight. */
  closeDisabled?: boolean
  closeLabel?: string
}

type ShellProps = Omit<OverlayProps, 'open'> & { backdropClassName: string; panelClassName: string }

function OverlayShell(props: ShellProps) {
  const { onClose, title, subtitle, children, footer, closeLabel = 'Close' } = props
  const { closeOnBackdrop = true, closeOnEscape = true, closeDisabled = false } = props
  const panelRef = useRef<HTMLDivElement>(null)
  const pressedBackdrop = useRef(false)
  const titleId = useId()
  const subtitleId = useId()
  useFocusTrap(panelRef, true, closeOnEscape && !closeDisabled ? onClose : undefined)

  const onMouseDown = (event: ReactMouseEvent) => {
    pressedBackdrop.current = event.target === event.currentTarget
    if (pressedBackdrop.current) event.preventDefault()
  }
  // A drag that starts inside the panel and ends on the backdrop must not close it.
  const onClick = (event: ReactMouseEvent) => {
    const onBackdrop = pressedBackdrop.current && event.target === event.currentTarget
    pressedBackdrop.current = false
    if (onBackdrop && closeOnBackdrop && !closeDisabled) onClose()
  }

  return createPortal(
    <div className={`fixed inset-0 z-50 flex bg-scrim ${props.backdropClassName}`} onMouseDown={onMouseDown} onClick={onClick}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={`flex w-full flex-col overflow-hidden border-border-default bg-elevated text-fg-primary shadow-[var(--shadow-modal)] focus:outline-none ${props.panelClassName}`}
      >
        <header className="sticky top-0 flex shrink-0 items-start justify-between gap-3 border-b border-border-default bg-elevated px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="ods-title-md break-words">
              {title}
            </h2>
            {subtitle && (
              <p id={subtitleId} className="mt-1 ods-body-sm text-fg-secondary">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={closeLabel}
            className={`inline-flex min-h-[var(--touch-desktop-min)] min-w-[var(--touch-desktop-min)] shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-muted hover:bg-surface-subtle hover:text-fg-primary disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-[var(--touch-coarse-min)] pointer-coarse:min-w-[var(--touch-coarse-min)] ${FOCUS_RING}`}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 ods-body-md">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border-default bg-surface-2 px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl'

const MODAL_SIZE: Record<ModalSize, string> = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }

export interface ModalProps extends OverlayProps {
  size?: ModalSize
}

export function Modal({ open, size = 'md', ...props }: ModalProps) {
  if (!open) return null
  return (
    <OverlayShell
      {...props}
      backdropClassName="items-center justify-center p-4"
      panelClassName={`max-h-[88dvh] rounded-xl border ${MODAL_SIZE[size]}`}
    />
  )
}

export type ConfirmTone = 'accent' | 'attention' | 'danger' | 'holdout'

const CONFIRM_TONE: Record<ConfirmTone, string> = {
  accent: 'border-accent bg-accent text-on-accent hover:bg-accent-hover',
  attention: 'border-intent-attention-solid bg-intent-attention-solid text-on-accent',
  danger: 'border-intent-danger-solid bg-intent-danger-solid text-on-accent',
  holdout: 'border-intent-holdout-fg bg-intent-holdout-fg text-intent-holdout-bg',
}

type SharedConfirmProps = Pick<OverlayProps, 'open' | 'onClose' | 'title' | 'subtitle' | 'children' | 'closeLabel'>

export interface ConfirmDialogProps extends SharedConfirmProps {
  tone?: ConfirmTone
  confirmLabel: string
  cancelLabel: string
  /** When set, Confirm stays disabled until this checkbox is explicitly ticked. */
  requireCheckLabel?: string
  confirmLoading?: boolean
  onConfirm: () => void
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const { open, title, subtitle, children, closeLabel, onConfirm, onClose } = props
  const { tone = 'accent', confirmLabel, cancelLabel, requireCheckLabel, confirmLoading = false } = props
  // The acknowledgement is bound to this action and this opening; it never carries over.
  const gateKey = `${title}\n${requireCheckLabel ?? ''}`
  const [acknowledged, setAcknowledged] = useState<string | null>(null)
  if (acknowledged !== null && (!open || acknowledged !== gateKey)) setAcknowledged(null)
  const checked = acknowledged === gateKey
  const canConfirm = !confirmLoading && (!requireCheckLabel || checked)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      closeLabel={closeLabel}
      closeDisabled={confirmLoading}
      footer={
        <>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            disabled={confirmLoading}
            className={`${BUTTON_BASE} border-border-strong bg-surface-1 text-fg-primary hover:bg-surface-subtle`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            // `detail > 1` drops the second click of a double click on single-use actions.
            onClick={(event) => {
              if (canConfirm && event.detail <= 1) onConfirm()
            }}
            disabled={!canConfirm}
            aria-busy={confirmLoading}
            className={`${BUTTON_BASE} ${CONFIRM_TONE[tone]}`}
          >
            {confirmLoading && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}
            {!confirmLoading && tone === 'holdout' && <Lock aria-hidden="true" className="h-4 w-4" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      {tone === 'holdout' && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-intent-holdout-border bg-intent-holdout-bg px-3 py-2 ods-caption text-intent-holdout-fg">
          <Lock aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>LOCKED HOLDOUT · SINGLE USE</span>
        </div>
      )}
      {children}
      {requireCheckLabel && (
        <label className="mt-4 flex min-h-[var(--touch-coarse-min)] cursor-pointer items-start gap-3 rounded-lg border border-border-strong bg-surface-2 p-3">
          <input
            type="checkbox"
            checked={checked}
            disabled={confirmLoading}
            onChange={(event) => setAcknowledged(event.target.checked ? gateKey : null)}
            className={`mt-0.5 h-4 w-4 shrink-0 accent-accent ${FOCUS_RING}`}
          />
          <span className="ods-body-sm">{requireCheckLabel}</span>
        </label>
      )}
    </Modal>
  )
}

export type DrawerSide = 'left' | 'right'
export type DrawerWidth = 'sm' | 'md' | 'lg'

const DRAWER_BACKDROP: Record<DrawerSide, string> = { left: 'justify-start', right: 'justify-end' }
const DRAWER_EDGE: Record<DrawerSide, string> = { left: 'border-r', right: 'border-l' }

const DRAWER_WIDTH: Record<DrawerWidth, string> = { sm: 'max-w-xs', md: 'max-w-md', lg: 'max-w-2xl' }

export interface DrawerProps extends OverlayProps {
  side?: DrawerSide
  width?: DrawerWidth
}

export function Drawer({ open, side = 'right', width = 'md', ...props }: DrawerProps) {
  if (!open) return null
  return (
    <OverlayShell
      {...props}
      backdropClassName={DRAWER_BACKDROP[side]}
      panelClassName={`h-full ${DRAWER_EDGE[side]} ${DRAWER_WIDTH[width]}`}
    />
  )
}
