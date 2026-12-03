import type { ReactNode } from 'react'
import { AlertTriangle, Bot, CheckCircle2, FlaskConical, Info, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { t } from '../../i18n'
import type { Lang } from '../../types'
import { FOCUS_RING } from './overlay'

const DISMISS_BUTTON = `inline-flex min-h-[var(--touch-desktop-min)] min-w-[var(--touch-desktop-min)] shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-surface-1 pointer-coarse:min-h-[var(--touch-coarse-min)] pointer-coarse:min-w-[var(--touch-coarse-min)] ${FOCUS_RING}`

/* ------------------------------------------------------------------ AlertBanner */

export type AlertTone = 'info' | 'verified' | 'attention' | 'danger' | 'agent' | 'demo' | 'holdout'

interface ToneStyle {
  icon: LucideIcon
  className: string
  /** Fixed honesty label that callers cannot remove. */
  marker?: string
}

const ALERT_TONES: Record<AlertTone, ToneStyle> = {
  info: { icon: Info, className: 'border-intent-info-border bg-intent-info-bg text-intent-info-fg' },
  verified: {
    icon: CheckCircle2,
    className: 'border-intent-verified-border bg-intent-verified-bg text-intent-verified-fg',
  },
  attention: {
    icon: AlertTriangle,
    className: 'border-intent-attention-border bg-intent-attention-bg text-intent-attention-fg',
  },
  danger: { icon: ShieldAlert, className: 'border-intent-danger-border bg-intent-danger-bg text-intent-danger-fg' },
  agent: {
    icon: Bot,
    className: 'border-dashed border-intent-agent-border bg-intent-agent-bg text-intent-agent-fg',
    marker: 'UNVERIFIED LLM PROPOSAL',
  },
  demo: {
    icon: FlaskConical,
    className: 'ods-demo-hatch border-intent-demo-border text-intent-demo-fg',
    marker: 'SYNTHETIC DEMO',
  },
  holdout: { icon: Lock, className: 'border-intent-holdout-border bg-intent-holdout-bg text-intent-holdout-fg' },
}

export interface AlertBannerProps {
  tone: AlertTone
  title?: ReactNode
  children: ReactNode
  action?: ReactNode
  onDismiss?: () => void
  dismissLabel?: string
  className?: string
}

export function AlertBanner({
  tone,
  title,
  children,
  action,
  onDismiss,
  dismissLabel = 'Dismiss',
  className = '',
}: AlertBannerProps) {
  const { icon: Icon, className: toneClass, marker } = ALERT_TONES[tone]
  return (
    <div
      role={tone === 'danger' || tone === 'attention' ? 'alert' : 'status'}
      data-tone={tone}
      className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 ${toneClass} ${className}`}
    >
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
        <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 break-words">
          {marker && <div className="ods-caption font-bold">{marker}</div>}
          {title && <div className="ods-heading-sm">{title}</div>}
          <div className="ods-body-sm">{children}</div>
        </div>
      </div>
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {onDismiss && (
            <button type="button" onClick={onDismiss} aria-label={dismissLabel} className={DISMISS_BUTTON}>
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ ConflictBanner */

export interface ConflictBannerProps {
  message: string
  lang: Lang
  reloading?: boolean
  onReload: () => void
  onDismiss?: () => void
}

export function ConflictBanner({ message, lang, reloading = false, onReload, onDismiss }: ConflictBannerProps) {
  return (
    <AlertBanner
      tone="attention"
      title={t(lang, '리비전 충돌 감지 (409 Conflict · 이전 리비전)', 'Revision Conflict Detected (409 Conflict · Stale Revision)')}
      onDismiss={onDismiss}
      dismissLabel={t(lang, '닫기', 'Dismiss')}
      action={
        <button
          type="button"
          onClick={onReload}
          disabled={reloading}
          aria-busy={reloading}
          className={`inline-flex min-h-[var(--touch-desktop-min)] cursor-pointer items-center gap-2 rounded-lg bg-intent-attention-solid px-3 ods-label-md text-on-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`}
        >
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${reloading ? 'motion-safe:animate-spin' : ''}`} />
          <span>{t(lang, '최신 상태 다시 불러오기', 'Reload Latest State')}</span>
        </button>
      }
    >
      <p>
        {t(
          lang,
          '다른 작업(또는 CLI 명령)으로 프로젝트가 더 최신 리비전으로 변경되어 요청이 안전하게 거절되었습니다. 최신 상태를 불러온 뒤 다시 확인하세요.',
          'This project moved to a newer revision in another session or CLI command, so the stale write was safely rejected. Reload the latest state before retrying.',
        )}
      </p>
      {message && <p className="mt-1 break-all ods-mono-data">{message}</p>}
    </AlertBanner>
  )
}

/* ------------------------------------------------------------------ ToastStack */

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

const TOAST_KINDS: Record<ToastKind, ToneStyle> = {
  success: ALERT_TONES.verified,
  error: ALERT_TONES.danger,
  info: ALERT_TONES.info,
}

export interface ToastStackProps {
  toasts: ToastItem[]
  onDismiss: (id: number) => void
  dismissLabel?: string
}

export function ToastStack({ toasts, onDismiss, dismissLabel = 'Dismiss' }: ToastStackProps) {
  // The live region stays mounted while empty so that the first toast is announced.
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const { icon: Icon, className } = TOAST_KINDS[toast.kind]
        return (
          <div
            key={toast.id}
            data-kind={toast.kind}
            className={`pointer-events-auto flex items-center gap-3 rounded-xl border py-2 pr-2 pl-4 shadow-[var(--shadow-popover)] ${className}`}
          >
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words ods-body-sm">{toast.message}</span>
            <button type="button" onClick={() => onDismiss(toast.id)} aria-label={dismissLabel} className={DISMISS_BUTTON}>
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

/* ------------------------------------------------------------------ Skeleton */

export type SkeletonVariant = 'text' | 'card' | 'bar'

const SKELETON_SHAPE: Record<SkeletonVariant, string> = {
  text: 'h-3 rounded',
  card: 'h-24 rounded-xl border border-border-default',
  bar: 'h-8 rounded-lg',
}

export interface SkeletonProps {
  variant?: SkeletonVariant
  lines?: number
  className?: string
}

export function Skeleton({ variant = 'text', lines, className = '' }: SkeletonProps) {
  const count = Math.max(1, lines ?? (variant === 'text' ? 3 : 1))
  return (
    <div aria-hidden="true" className={`flex w-full flex-col gap-2 ${className}`}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          data-skeleton={variant}
          className={`bg-surface-subtle motion-safe:animate-pulse ${SKELETON_SHAPE[variant]} ${
            variant === 'text' && count > 1 && index === count - 1 ? 'w-2/3' : 'w-full'
          }`}
        />
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ EmptyState */

export interface EmptyStateProps {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-surface-2 px-6 py-10 text-center">
      <div
        aria-hidden="true"
        className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-border-default bg-surface-1 text-fg-secondary"
      >
        {icon}
      </div>
      <h3 className="ods-heading-sm text-fg-primary">{title}</h3>
      <p className="mt-1 max-w-md ods-body-sm text-fg-secondary">{description}</p>
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  )
}
