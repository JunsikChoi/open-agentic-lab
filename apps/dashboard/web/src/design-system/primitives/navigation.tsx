import { AlertTriangle, Check, ChevronDown, ChevronRight, XCircle } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export interface TabItem {
  id: string
  label: ReactNode
  badge?: number | string
  disabled?: boolean
}

export interface TabsProps {
  items: readonly TabItem[]
  value: string
  onChange: (id: string) => void
  variant?: 'underline' | 'pill'
  ariaLabel?: string
  className?: string
}

export function Tabs({
  items,
  value,
  onChange,
  variant = 'underline',
  ariaLabel,
  className = '',
}: TabsProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const enabledIndices = items.reduce<number[]>((acc, item, index) => {
    if (!item.disabled) acc.push(index)
    return acc
  }, [])

  const selectedIndex = items.findIndex((item) => item.id === value && !item.disabled)
  const focusableIndex = selectedIndex >= 0 ? selectedIndex : (enabledIndices[0] ?? -1)

  const activateAt = (targetIndex: number) => {
    const target = items[targetIndex]
    if (!target || target.disabled) return
    tabRefs.current[targetIndex]?.focus()
    onChange(target.id)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (enabledIndices.length === 0) return
    const pos = enabledIndices.indexOf(currentIndex)
    if (pos < 0) return

    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') {
      nextIndex = enabledIndices[(pos + 1) % enabledIndices.length]
    } else if (event.key === 'ArrowLeft') {
      nextIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length]
    } else if (event.key === 'Home') {
      nextIndex = enabledIndices[0]
    } else if (event.key === 'End') {
      nextIndex = enabledIndices[enabledIndices.length - 1]
    }

    if (nextIndex !== null) {
      event.preventDefault()
      activateAt(nextIndex)
    }
  }

  const listClasses =
    variant === 'pill'
      ? 'inline-flex min-w-0 flex-wrap items-center gap-1 rounded-xl border border-border-default bg-surface-subtle p-1'
      : 'flex min-w-0 items-center gap-1 overflow-x-auto border-b border-border-default'

  return (
    <div
      role="tablist"
      aria-orientation="horizontal"
      aria-label={ariaLabel}
      className={`${listClasses} ${className}`}
    >
      {items.map((item, index) => {
        const isSelected = !item.disabled && item.id === value
        const isFocusable = index === focusableIndex

        const stateClasses = item.disabled
          ? 'cursor-not-allowed text-fg-disabled opacity-60'
          : variant === 'pill'
            ? isSelected
              ? 'rounded-lg bg-surface-1 text-fg-primary font-semibold shadow-[var(--shadow-card)]'
              : 'rounded-lg text-fg-secondary hover:bg-surface-2 hover:text-fg-primary'
            : isSelected
              ? 'border-b-2 border-accent text-accent font-semibold'
              : 'border-b-2 border-transparent text-fg-secondary hover:border-border-strong hover:text-fg-primary'

        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el
            }}
            type="button"
            role="tab"
            aria-selected={isSelected}
            disabled={item.disabled}
            tabIndex={isFocusable ? 0 : -1}
            onClick={() => {
              if (!item.disabled) onChange(item.id)
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`ods-label-md inline-flex min-h-[var(--btn-height-md)] [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)] shrink-0 items-center gap-2 whitespace-nowrap px-3.5 py-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${stateClasses}`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`ods-mono-data rounded-full px-1.5 py-0.5 ${
                  isSelected && !item.disabled
                    ? 'bg-intent-accent-bg text-intent-accent-fg'
                    : 'bg-surface-subtle text-fg-secondary'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export type StepperState = 'done' | 'current' | 'upcoming' | 'attention' | 'blocked'

export interface StepperStep {
  id: string
  gate?: string
  label: string
  state: StepperState
  onClick?: () => void
}

export interface StepperProps {
  steps: readonly StepperStep[]
  ariaLabel?: string
  className?: string
}

const STEPPER_STATE_CLASSES: Record<StepperState, string> = {
  done: 'border-intent-verified-border bg-intent-verified-bg text-intent-verified-fg',
  current: 'border-accent bg-intent-accent-bg text-intent-accent-fg font-semibold',
  upcoming: 'border-border-default bg-surface-2 text-fg-muted',
  attention: 'border-intent-attention-border bg-intent-attention-bg text-intent-attention-fg',
  blocked: 'border-intent-danger-border bg-intent-danger-bg text-intent-danger-fg',
}

function StepStateIcon({ state }: { state: StepperState }) {
  switch (state) {
    case 'done':
      return <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    case 'current':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden="true" />
    case 'attention':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    case 'blocked':
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    case 'upcoming':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-fg-disabled" aria-hidden="true" />
  }
}

export function Stepper({
  steps,
  ariaLabel = 'Pipeline steps',
  className = '',
}: StepperProps) {
  return (
    <nav aria-label={ariaLabel} className={`min-w-0 ${className}`}>
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
        {steps.map((step, index) => {
          const isCurrent = step.state === 'current'
          const content = (
            <>
              <StepStateIcon state={step.state} />
              {step.gate && <span className="ods-mono-data">{step.gate}</span>}
              <span className="ods-caption">{step.label}</span>
            </>
          )

          return (
            <li
              key={step.id}
              aria-current={!step.onClick && isCurrent ? 'step' : undefined}
              className="flex items-center gap-2"
            >
              {step.onClick ? (
                <button
                  type="button"
                  onClick={step.onClick}
                  aria-current={isCurrent ? 'step' : undefined}
                  data-state={step.state}
                  className={`inline-flex min-h-[var(--btn-height-md)] items-center gap-1.5 rounded-lg border px-3 py-1.5 transition hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${STEPPER_STATE_CLASSES[step.state]}`}
                >
                  {content}
                </button>
              ) : (
                <span
                  data-state={step.state}
                  className={`inline-flex min-h-[var(--btn-height-md)] items-center gap-1.5 rounded-lg border px-3 py-1.5 ${STEPPER_STATE_CLASSES[step.state]}`}
                >
                  {content}
                </span>
              )}
              {index < steps.length - 1 && (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export interface AccordionProps {
  title: ReactNode
  subtitle?: ReactNode
  badge?: ReactNode
  defaultOpen?: boolean
  open?: boolean
  onToggle?: (open: boolean) => void
  children: ReactNode
  className?: string
}

export function Accordion({
  title,
  subtitle,
  badge,
  defaultOpen = false,
  open,
  onToggle,
  children,
  className = '',
}: AccordionProps) {
  const isControlled = open !== undefined
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const isOpen = isControlled ? open : internalOpen

  const reactId = useId()
  const triggerId = `ods-accordion-trigger-${reactId}`
  const panelId = `ods-accordion-panel-${reactId}`

  const handleToggle = () => {
    const nextOpen = !isOpen
    if (!isControlled) setInternalOpen(nextOpen)
    onToggle?.(nextOpen)
  }

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface-1 ${className}`}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={handleToggle}
        className="flex min-h-[var(--btn-height-lg)] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-focus"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ods-heading-sm text-fg-primary">{title}</span>
            {badge && <span className="shrink-0">{badge}</span>}
          </div>
          {subtitle && <p className="mt-0.5 ods-caption text-fg-muted">{subtitle}</p>}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-fg-muted transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        hidden={!isOpen}
        className="border-t border-border-subtle px-4 py-4"
      >
        {children}
      </div>
    </div>
  )
}

export interface BreadcrumbItem {
  label: ReactNode
  to?: string
}

export interface BreadcrumbProps {
  items: readonly BreadcrumbItem[]
  ariaLabel?: string
  className?: string
}

export function Breadcrumb({
  items,
  ariaLabel = 'Breadcrumb',
  className = '',
}: BreadcrumbProps) {
  return (
    <nav aria-label={ariaLabel} className={`min-w-0 ${className}`}>
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 ods-caption text-fg-muted">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1
          return (
            <li key={index} className="inline-flex items-center gap-1">
              {index > 0 && (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              )}
              {isCurrent ? (
                <span
                  aria-current="page"
                  className="inline-flex min-h-[var(--btn-height-sm)] items-center px-1.5 font-semibold text-fg-primary"
                >
                  {item.label}
                </span>
              ) : item.to ? (
                <Link
                  to={item.to}
                  className="inline-flex min-h-[var(--touch-desktop-min)] items-center rounded-md px-1.5 text-fg-secondary pointer-coarse:min-h-[var(--touch-coarse-min)] transition hover:bg-surface-subtle hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                >
                  {item.label}
                </Link>
              ) : (
                <span className="inline-flex min-h-[var(--btn-height-sm)] items-center px-1.5 text-fg-secondary">
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
