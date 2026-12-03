import { AlertTriangle, Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { shortHash } from '../../i18n'

export type SurfaceLayer = 1 | 2 | 'subtle' | 'elevated'

export interface SurfaceProps extends HTMLAttributes<HTMLElement> {
  layer?: SurfaceLayer
  padded?: boolean
  as?: 'div' | 'section' | 'article'
  children: ReactNode
}

const SURFACE_LAYER_CLASSES: Record<SurfaceLayer, string> = {
  1: 'border border-border-default bg-surface-1 shadow-[var(--shadow-card)]',
  2: 'border border-border-subtle bg-surface-2',
  subtle: 'border border-border-subtle bg-surface-subtle',
  elevated: 'border border-border-default bg-elevated shadow-[var(--shadow-popover)]',
}

export function Surface({
  layer = 1,
  padded = false,
  as = 'div',
  className = '',
  children,
  ...rest
}: SurfaceProps) {
  const Tag = as
  return (
    <Tag
      className={`min-w-0 rounded-xl ${SURFACE_LAYER_CLASSES[layer]} ${padded ? 'p-4 sm:p-5' : ''} ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  )
}

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  layer?: 1 | 2
  noPad?: boolean
  children: ReactNode
}

const PANEL_LAYER_CLASSES: Record<1 | 2, string> = {
  1: 'border-border-default bg-surface-1',
  2: 'border-border-subtle bg-surface-2',
}

export function Panel({
  title,
  subtitle,
  action,
  layer = 1,
  noPad = false,
  children,
  className = '',
  ...rest
}: PanelProps) {
  const hasHeader = Boolean(title || subtitle || action)
  return (
    <section
      className={`min-w-0 rounded-xl border shadow-[var(--shadow-card)] ${PANEL_LAYER_CLASSES[layer]} ${className}`}
      {...rest}
    >
      {hasHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="ods-heading-sm text-fg-primary">{title}</h2>}
            {subtitle && <p className="mt-0.5 ods-caption text-fg-muted">{subtitle}</p>}
          </div>
          {action && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={noPad ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

export type BadgeTone =
  | 'neutral' | 'accent' | 'verified' | 'info' | 'attention'
  | 'danger' | 'agent' | 'demo' | 'holdout'

const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-subtle text-fg-secondary border-border-default',
  accent: 'bg-intent-accent-bg text-intent-accent-fg border-intent-accent-border',
  verified: 'bg-intent-verified-bg text-intent-verified-fg border-intent-verified-border',
  info: 'bg-intent-info-bg text-intent-info-fg border-intent-info-border',
  attention: 'bg-intent-attention-bg text-intent-attention-fg border-intent-attention-border',
  danger: 'bg-intent-danger-bg text-intent-danger-fg border-intent-danger-border',
  agent: 'bg-intent-agent-bg text-intent-agent-fg border-intent-agent-border',
  demo: 'ods-demo-hatch text-intent-demo-fg border-intent-demo-border',
  holdout: 'bg-intent-holdout-bg text-intent-holdout-fg border-intent-holdout-border',
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  icon?: ReactNode
  children: ReactNode
}

export function Badge({
  tone = 'neutral',
  icon,
  children,
  className = '',
  ...rest
}: BadgeProps) {
  return (
    <span
      data-tone={tone}
      className={`ods-caption inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 ${BADGE_TONE_CLASSES[tone]} ${className}`}
      {...rest}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </span>
  )
}

const STATUS_TONE_GROUPS: ReadonlyArray<readonly [BadgeTone, readonly string[]]> = [
  ['verified', ['accepted', 'approved', 'succeeded', 'prepared', 'current_input', 'current_decision', 'current_export_approval', 'current_lineage', 'fresh', 'reproduced', 'supported', 'independent_evaluation', 'reproduction_report', 'L3', 'L3_reproduced']],
  ['attention', ['review_pending', 'changes_requested', 'reserved', 'awaiting_receipt', 'deferred', 'stale', 'qualified', 'partially_reproduced', 'insufficient']],
  ['danger', ['failed', 'rejected', 'declined', 'invalid', 'unavailable', 'stale_discarded', 'contradictory', 'contradicted']],
  ['agent', ['model_suggestion']],
  ['demo', ['demo', 'synthetic_demo']],
  ['holdout', ['holdout', 'locked']],
  ['info', ['draft', 'development_estimate']],
]

const STATUS_TONE_MAP = new Map<string, BadgeTone>(
  STATUS_TONE_GROUPS.flatMap(([tone, statuses]) => statuses.map((s) => [s, tone] as const)),
)

export function statusTone(status: string | null | undefined): BadgeTone {
  if (!status) return 'neutral'
  return STATUS_TONE_MAP.get(status) ?? 'neutral'
}

export type StatusDotTone =
  | 'neutral' | 'accent' | 'verified' | 'info' | 'attention' | 'danger' | 'agent' | 'demo'

const DOT_TONE_CLASSES: Record<StatusDotTone, string> = {
  neutral: 'bg-fg-muted',
  accent: 'bg-accent',
  verified: 'bg-intent-verified-solid',
  info: 'bg-intent-info-solid',
  attention: 'bg-intent-attention-solid',
  danger: 'bg-intent-danger-solid',
  agent: 'bg-intent-agent-solid',
  demo: 'bg-intent-demo-solid',
}

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusDotTone
  label?: ReactNode
}

export function StatusDot({
  tone = 'neutral',
  label,
  className = '',
  'aria-label': ariaLabel,
  ...rest
}: StatusDotProps) {
  if (!label) {
    return (
      <span
        role={ariaLabel ? 'img' : undefined}
        aria-label={ariaLabel}
        aria-hidden={ariaLabel ? undefined : 'true'}
        data-tone={tone}
        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${DOT_TONE_CLASSES[tone]} ${className}`}
        {...rest}
      />
    )
  }

  return (
    <span data-tone={tone} className={`inline-flex items-center gap-1.5 ${className}`} {...rest}>
      <span
        aria-hidden="true"
        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${DOT_TONE_CLASSES[tone]}`}
      />
      <span className="ods-caption text-fg-secondary">{label}</span>
    </span>
  )
}

type CopyState = 'idle' | 'copied' | 'failed'

function useCopyFeedback(value: string) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const timerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  const setTransientState = (next: Exclude<CopyState, 'idle'>) => {
    if (!mountedRef.current) return
    setCopyState(next)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      if (!mountedRef.current) return
      setCopyState('idle')
      timerRef.current = null
    }, 1500)
  }

  const copy = async () => {
    const writeText = navigator.clipboard?.writeText
    if (typeof writeText !== 'function') {
      setTransientState('failed')
      return
    }
    try {
      await writeText.call(navigator.clipboard, value)
      setTransientState('copied')
    } catch {
      setTransientState('failed')
    }
  }

  return { copyState, copy }
}

function CopyStatusIcon({ state }: { state: CopyState }) {
  if (state === 'copied') {
    return <Check className="h-3.5 w-3.5 shrink-0 text-intent-verified-solid" aria-hidden="true" />
  }
  if (state === 'failed') {
    return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-intent-danger-solid" aria-hidden="true" />
  }
  return <Copy className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
}

export interface HashChipProps {
  hash: string
  label?: string
  length?: number
  copyLabel?: string
  copiedLabel?: string
  copyFailedLabel?: string
  className?: string
}

export function HashChip({
  hash,
  label,
  length = 12,
  copyLabel = 'Copy hash',
  copiedLabel = 'Copied',
  copyFailedLabel = 'Copy failed',
  className = '',
}: HashChipProps) {
  const { copyState, copy } = useCopyFeedback(hash)
  const short = shortHash(hash, length)
  const suffix = label ? `: ${label}` : ''
  const accessibleLabel =
    copyState === 'copied'
      ? `${copiedLabel}${suffix}`
      : copyState === 'failed'
        ? `${copyFailedLabel}${suffix}`
        : `${copyLabel}${label ? ` ${label}` : ''}: ${short}`
  const liveMessage =
    copyState === 'copied'
      ? `${copiedLabel} ${short}`
      : copyState === 'failed'
        ? `${copyFailedLabel}${suffix}`
        : ''
  const stateClasses =
    copyState === 'failed'
      ? 'border-intent-danger-border bg-intent-danger-bg text-intent-danger-fg'
      : 'border-border-default bg-surface-2 text-fg-secondary hover:border-border-strong hover:bg-surface-subtle hover:text-fg-primary'

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => void copy()}
        title={hash}
        aria-label={accessibleLabel}
        data-copy-state={copyState}
        className={`inline-flex min-h-[var(--touch-desktop-min)] [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)] items-center gap-1.5 rounded-md border px-2.5 py-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${stateClasses} ${className}`}
      >
        {label && <span className="ods-caption uppercase tracking-wider text-fg-muted">{label}</span>}
        <span className="ods-mono-data text-fg-primary">{short}</span>
        {copyState === 'failed' && <span className="ods-caption text-intent-danger-fg">{copyFailedLabel}</span>}
        <CopyStatusIcon state={copyState} />
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </span>
    </span>
  )
}

export interface CodeBlockProps {
  code: string
  label?: ReactNode
  maxHeight?: string | number
  copyLabel?: string
  copiedLabel?: string
  copyFailedLabel?: string
  className?: string
}

export function CodeBlock({
  code,
  label,
  maxHeight,
  copyLabel = 'Copy',
  copiedLabel = 'Copied',
  copyFailedLabel = 'Copy failed',
  className = '',
}: CodeBlockProps) {
  const { copyState, copy } = useCopyFeedback(code)
  const preStyle: CSSProperties | undefined =
    maxHeight !== undefined
      ? { maxHeight: typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight }
      : undefined
  const buttonText =
    copyState === 'copied' ? copiedLabel : copyState === 'failed' ? copyFailedLabel : copyLabel
  const liveMessage =
    copyState === 'copied' ? copiedLabel : copyState === 'failed' ? copyFailedLabel : ''
  const buttonStateClasses =
    copyState === 'failed'
      ? 'border-intent-danger-border bg-intent-danger-bg text-intent-danger-fg'
      : 'border-border-default bg-surface-1 text-fg-secondary hover:border-border-strong hover:text-fg-primary'

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-3.5 py-2">
        <div className="min-w-0 truncate ods-caption text-fg-secondary">
          {label ?? <span aria-hidden="true">&nbsp;</span>}
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={buttonText}
          data-copy-state={copyState}
          className={`inline-flex min-h-[var(--touch-desktop-min)] [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)] shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 ods-caption transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${buttonStateClasses}`}
        >
          <CopyStatusIcon state={copyState} />
          <span>{buttonText}</span>
        </button>
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </span>
      <pre style={preStyle} className="ods-mono-data m-0 overflow-auto p-4 text-fg-primary whitespace-pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}
