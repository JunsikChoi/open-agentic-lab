import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, RefreshCw, X } from 'lucide-react'
import { shortHash, t } from '../i18n'
import type { Lang } from '../types'

export type BadgeTone = 'neutral' | 'info' | 'verified' | 'attention' | 'danger' | 'agent' | 'demo'

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
  info: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70',
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  attention: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  danger: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
  agent: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/70',
  demo: 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/70',
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode
  tone?: BadgeTone
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium leading-5 whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

export function statusTone(status: string | null | undefined): BadgeTone {
  switch (status) {
    case 'accepted':
    case 'approved':
    case 'succeeded':
    case 'prepared':
    case 'current_input':
    case 'current_decision':
    case 'current_export_approval':
    case 'current_lineage':
    case 'fresh':
    case 'reproduced':
    case 'supported':
    case 'independent_evaluation':
    case 'reproduction_report':
    case 'L3':
    case 'L3_reproduced':
      return 'verified'
    case 'review_pending':
    case 'changes_requested':
    case 'reserved':
    case 'awaiting_receipt':
    case 'deferred':
    case 'stale':
    case 'qualified':
    case 'partially_reproduced':
    case 'insufficient':
      return 'attention'
    case 'failed':
    case 'rejected':
    case 'declined':
    case 'invalid':
    case 'unavailable':
    case 'stale_discarded':
    case 'contradictory':
    case 'contradicted':
      return 'danger'
    case 'model_suggestion':
      return 'agent'
    case 'demo':
    case 'synthetic_demo':
      return 'demo'
    case 'draft':
    case 'development_estimate':
      return 'info'
    default:
      return 'neutral'
  }
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
  noPad = false,
}: {
  title?: React.ReactNode
  subtitle?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
  noPad?: boolean
}) {
  return (
    <section
      className={`min-w-0 rounded-xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-[#111827] ${className}`}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800/80">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          {action && <div className="flex items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={noPad ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

export function HashChip({ hash, label }: { hash: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(hash)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      type="button"
      onClick={copy}
      title={hash}
      className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600 transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600"
    >
      {label && <span className="font-sans text-[10px] uppercase tracking-wider text-slate-400">{label}</span>}
      <span>{shortHash(hash, 12)}</span>
      {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3 opacity-60" />}
    </button>
  )
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  maxWidth?: string
}) {
  const prevFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      prevFocusRef.current = document.activeElement as HTMLElement | null
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onCloseRef.current()
      }
      window.addEventListener('keydown', onKey)
      const timer = window.setTimeout(() => {
        const firstField = bodyRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])',
        )
        if (firstField) {
          firstField.focus()
        } else {
          panelRef.current?.focus()
        }
      }, 10)
      return () => {
        window.clearTimeout(timer)
        window.removeEventListener('keydown', onKey)
      }
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false
      prevFocusRef.current?.focus?.()
      prevFocusRef.current = null
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false
        prevFocusRef.current?.focus?.()
        prevFocusRef.current = null
      }
    }
  }, [])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`w-full ${maxWidth} max-h-[88vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl focus:outline-none dark:border-slate-700/80 dark:bg-[#0f172a]`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur dark:border-slate-800 dark:bg-[#0f172a]/95">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div ref={bodyRef} className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function ConflictBanner({
  message,
  lang,
  reloading = false,
  onReload,
  onDismiss,
}: {
  message: string
  lang: Lang
  reloading?: boolean
  onReload: () => void
  onDismiss?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3.5 text-xs text-amber-950 shadow-xs dark:border-amber-700/80 dark:bg-amber-950/45 dark:text-amber-100"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">
          <div className="font-semibold">
            {t(lang, '리비전 충돌 감지 (409 Conflict · 이전 리비전)', 'Revision Conflict Detected (409 Conflict · Stale Revision)')}
          </div>
          <p className="mt-0.5 leading-5 text-amber-900/90 dark:text-amber-200/90">
            {t(
              lang,
              '다른 작업(또는 CLI 명령)으로 프로젝트가 더 최신 리비전으로 변경되어 요청이 안전하게 거절되었습니다. 최신 상태를 불러온 뒤 다시 확인하세요.',
              'This project moved to a newer revision in another session or CLI command, so the stale write was safely rejected. Reload the latest state before retrying.',
            )}
          </p>
          {message && (
            <p className="mt-1 font-mono text-[11px] text-amber-800/80 dark:text-amber-300/80">{message}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onReload}
          disabled={reloading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} />
          <span>{t(lang, '최신 상태 다시 불러오기', 'Reload Latest State')}</span>
        </button>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t(lang, '닫기', 'Dismiss')}
            className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/50"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-5 text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  )
}
