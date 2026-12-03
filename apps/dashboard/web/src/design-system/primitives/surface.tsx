import { Check, Copy } from 'lucide-react'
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
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={noPad ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'verified'
  | 'info'
  | 'attention'
  | 'danger'
  | 'agent'
  | 'demo'
  | 'holdout'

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

const STATUS_TONE_MAP: Readonly<Record<string, BadgeTone>> = {
  accepted: 'verified',
  approved: 'verified',
  succeeded: 'verified',
  prepared: 'verified',
  current_input: 'verified',
  current_decision: 'verified',
  current_export_approval: 'verified',
  current_lineage: 'verified',
  fresh: 'verified',
  reproduced: 'verified',
  supported: 'verified',
  independent_evaluation: 'verified',
  reproduction_report: 'verified',
  L3: 'verified',
  L3_reproduced: 'verified',
  review_pending: 'attention',
  changes_requested: 'attention',
  reserved: 'attention',
  awaiting_receipt: 'attention',
  deferred: 'attention',
  stale: 'attention',
  qualified: 'attention',
  partially_reproduced: 'attention',
  insufficient: 'attention',
  failed: 'danger',
  rejected: 'danger',
  declined: 'danger',
  invalid: 'danger',
  unavailable: 'danger',
  stale_discarded: 'danger',
  contradictory: 'danger',
  contradicted: 'danger',
  model_suggestion: 'agent',
  demo: 'demo',
  synthetic_demo: 'demo',
  holdout: 'holdout',
  locked: 'holdout',
  draft: 'info',
  development_estimate: 'info',
}

export function statusTone(status: string | null | undefined): BadgeTone {
  if (!status) return 'neutral'
  return STATUS_TONE_MAP[status] ?? 'neutral'
}

export type StatusDotTone =
  | 'neutral'
  | 'accent'
  | 'verified'
  | 'info'
  | 'attention'
  | 'danger'
  | 'agent'
  | 'demo'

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
    <span
      data-tone={tone}
      className={`inline-flex items-center gap-1.5 ${className}`}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${DOT_TONE_CLASSES[tone]}`}
      />
      <span className="ods-caption text-fg-secondary">{label}</span>
    </span>
  )
}

function useCopyFeedback(value: string) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const copy = async () => {
    if (!navigator.clipboard?.writeText) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        setCopied(false)
        timerRef.current = null
      }, 1500)
    } catch {
      // Clipboard writes may be rejected by browser permissions.
    }
  }

  return { copied, copy }
}

export interface HashChipProps {
  hash: string
  label?: string
  length?: number
  copyLabel?: string
  copiedLabel?: string
  className?: string
}

export function HashChip({
  hash,
  label,
  length = 12,
  copyLabel = 'Copy hash',
  copiedLabel = 'Copied',
  className = '',
}: HashChipProps) {
  const { copied, copy } = useCopyFeedback(hash)
  const short = shortHash(hash, length)
  const accessibleLabel = copied
    ? `${copiedLabel}${label ? `: ${label}` : ''}`
    : `${copyLabel}${label ? ` ${label}` : ''}: ${short}`

  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        onClick={() => {
          void copy()
        }}
        title={hash}
        aria-label={accessibleLabel}
        className={`inline-flex min-h-[var(--btn-height-md)] items-center gap-1.5 rounded-md border border-border-default bg-surface-2 px-2.5 py-1 text-fg-secondary transition hover:border-border-strong hover:bg-surface-subtle hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${className}`}
      >
        {label && (
          <span className="ods-caption uppercase tracking-wider text-fg-muted">{label}</span>
        )}
        <span className="ods-mono-data text-fg-primary">{short}</span>
        {copied ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-intent-verified-solid" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
        )}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? `${copiedLabel} ${short}` : ''}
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
  className?: string
}

export function CodeBlock({
  code,
  label,
  maxHeight,
  copyLabel = 'Copy',
  copiedLabel = 'Copied',
  className = '',
}: CodeBlockProps) {
  const { copied, copy } = useCopyFeedback(code)
  const preStyle: CSSProperties | undefined =
    maxHeight !== undefined
      ? { maxHeight: typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight }
      : undefined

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
          onClick={() => {
            void copy()
          }}
          aria-label={copied ? copiedLabel : copyLabel}
          className="inline-flex min-h-[var(--btn-height-sm)] shrink-0 items-center gap-1.5 rounded-md border border-border-default bg-surface-1 px-2.5 py-1 ods-caption text-fg-secondary transition hover:border-border-strong hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-intent-verified-solid" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          )}
          <span>{copied ? copiedLabel : copyLabel}</span>
        </button>
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
      <pre
        style={preStyle}
        className="ods-mono-data m-0 overflow-auto p-4 text-fg-primary whitespace-pre"
      >
        <code>{code}</code>
      </pre>
    </div>
  )
}
