import { createContext, forwardRef, useContext, useEffect, useId, useRef, useState } from 'react'
import type { InputHTMLAttributes, KeyboardEvent, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

// ODS Form Controls: FormField, TextInput, TextArea, Select, Checkbox, Switch, SegmentedControl.
// Semantic tokens only (tokens.css); no raw palette classes or hex literals.

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'

const FIELD_BOX = 'w-full rounded-[var(--input-radius)] border bg-surface-1 text-fg-primary ods-body-md transition-colors duration-[var(--ods-duration-fast)] ease-[var(--ods-easing-standard)]'

const FIELD_STATE_OK = 'border-border-default hover:border-border-strong'
const FIELD_STATE_INVALID = '[border-color:var(--intent-danger-solid)]'
const FIELD_FOCUS_WITHIN = 'focus-within:outline-none focus-within:ring-2 focus-within:ring-border-focus focus-within:ring-offset-1 focus-within:ring-offset-canvas'
const FIELD_DISABLED = 'has-[:disabled]:bg-surface-subtle has-[:disabled]:text-fg-disabled has-[:disabled]:cursor-not-allowed'
const CONTROL_RESET = 'min-w-0 flex-1 bg-transparent text-inherit outline-none placeholder:text-fg-muted disabled:cursor-not-allowed'

function fieldBox(invalid: boolean, extra?: string): string {
  return cx(FIELD_BOX, invalid ? FIELD_STATE_INVALID : FIELD_STATE_OK, FIELD_FOCUS_WITHIN, FIELD_DISABLED, extra)
}

export interface FormFieldContextValue {
  controlId: string
  hintId?: string
  errorId?: string
  invalid: boolean
  required: boolean
  /** A child with an explicit `id` registers it so the label's htmlFor follows the real control. */
  registerControlId?: (id: string | undefined) => void
}

const FormFieldContext = createContext<FormFieldContextValue | null>(null)

export function useFormField(): FormFieldContextValue | null {
  return useContext(FormFieldContext)
}

interface FieldAriaInput {
  id?: string
  invalid?: boolean
  required?: boolean
  'aria-describedby'?: string
  'aria-invalid'?: InputHTMLAttributes<HTMLInputElement>['aria-invalid']
}

/** Merge FormField context with a control's own props. Explicit props win; describedby ids are merged. */
export function useFieldControlProps(props: FieldAriaInput) {
  const field = useFormField()
  const register = field?.registerControlId
  useEffect(() => {
    if (!register || props.id === undefined) return
    register(props.id)
    return () => register(undefined)
  }, [register, props.id])
  const invalid = props.invalid ?? field?.invalid ?? false
  const describedBy = [field?.hintId, field?.errorId, props['aria-describedby']].filter(Boolean).join(' ')
  const attrs = {
    id: props.id ?? field?.controlId,
    required: props.required ?? (field?.required || undefined),
    'aria-describedby': describedBy || undefined,
    'aria-invalid': props['aria-invalid'] ?? (invalid ? true : undefined),
  }
  return { attrs, invalid }
}

export interface FormFieldProps {
  label: ReactNode
  htmlFor?: string
  required?: boolean
  hint?: ReactNode
  error?: ReactNode
  className?: string
  children: ReactNode
}

export function FormField({ label, htmlFor, required = false, hint, error, className, children }: FormFieldProps) {
  const baseId = `field-${useId()}`
  const [childId, setChildId] = useState<string>()
  const controlId = htmlFor ?? childId ?? baseId
  const hintId = hint ? `${baseId}-hint` : undefined
  const errorId = error ? `${baseId}-error` : undefined
  const invalid = Boolean(error)
  const value: FormFieldContextValue = { controlId, hintId, errorId, invalid, required, registerControlId: setChildId }
  return (
    <FormFieldContext.Provider value={value}>
      <div className={cx('flex flex-col gap-1.5', className)}>
        <label htmlFor={controlId} className="ods-label-md text-fg-primary">
          {label}
          {required ? <span aria-hidden="true" className="ml-0.5 text-intent-danger-fg">*</span> : null}
        </label>
        {children}
        {hint ? <p id={hintId} className="ods-caption text-fg-muted">{hint}</p> : null}
        {error ? <p id={errorId} role="alert" className="ods-caption text-intent-danger-fg">{error}</p> : null}
      </div>
    </FormFieldContext.Provider>
  )
}

export type TextInputSize = 'md' | 'lg'

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: TextInputSize
  invalid?: boolean
  leftSlot?: ReactNode
  rightSlot?: ReactNode
  /** Applied to the visible field box (wrapper). */
  className?: string
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { size = 'md', invalid, leftSlot, rightSlot, className, id, required, type = 'text', ...rest },
  ref,
) {
  const aria = useFieldControlProps({ id, invalid, required, ...rest })
  return (
    <div
      data-invalid={aria.invalid ? 'true' : undefined}
      className={fieldBox(
        aria.invalid,
        cx('flex items-center gap-2 px-3', size === 'lg' ? 'min-h-[var(--input-height-lg)]' : 'min-h-[var(--input-height-md)]', className),
      )}
    >
      {leftSlot ? <span className="inline-flex shrink-0 text-fg-muted">{leftSlot}</span> : null}
      <input
        ref={ref}
        type={type}
        {...rest}
        {...aria.attrs}
        className={cx(CONTROL_RESET, 'self-stretch')}
      />
      {rightSlot ? <span className="inline-flex shrink-0 text-fg-muted">{rightSlot}</span> : null}
    </div>
  )
})

const TEXTAREA = 'block px-3 py-2 placeholder:text-fg-muted disabled:bg-surface-subtle disabled:text-fg-disabled disabled:cursor-not-allowed'

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
  mono?: boolean
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { invalid, mono = false, className, id, required, rows = 4, ...rest },
  ref,
) {
  const aria = useFieldControlProps({ id, invalid, required, ...rest })
  return (
    <textarea
      ref={ref}
      rows={rows}
      {...rest}
      {...aria.attrs}
      data-invalid={aria.invalid ? 'true' : undefined}
      className={cx(FIELD_BOX, aria.invalid ? FIELD_STATE_INVALID : FIELD_STATE_OK, FOCUS_RING, TEXTAREA, mono && 'ods-mono-data', className)}
    />
  )
})

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  invalid?: boolean
  size?: TextInputSize
  options?: SelectOption[]
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid, size = 'md', options, children, className, id, required, ...rest },
  ref,
) {
  const aria = useFieldControlProps({ id, invalid, required, ...rest })
  return (
    <div
      data-invalid={aria.invalid ? 'true' : undefined}
      className={fieldBox(
        aria.invalid,
        cx('relative flex items-center', size === 'lg' ? 'min-h-[var(--input-height-lg)]' : 'min-h-[var(--input-height-md)]', className),
      )}
    >
      <select
        ref={ref}
        {...rest}
        {...aria.attrs}
        className={cx(CONTROL_RESET, 'appearance-none self-stretch pl-3 pr-9')}
      >
        {options?.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
        )) ?? children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 h-4 w-4 text-fg-muted" />
    </div>
  )
})

const ROW_TARGET = 'min-h-[var(--touch-desktop-min)] [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label: ReactNode
  description?: ReactNode
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, className, id, disabled, ...rest },
  ref,
) {
  const autoId = `checkbox-${useId()}`
  const descId = description ? `${autoId}-desc` : undefined
  const labelId = `${autoId}-label`
  const ownDescribedBy = [descId, rest['aria-describedby']].filter(Boolean).join(' ') || undefined
  const { attrs } = useFieldControlProps({ ...rest, id, 'aria-describedby': ownDescribedBy })
  const inputId = attrs.id ?? autoId
  return (
    <label
      htmlFor={inputId}
      className={cx('flex items-start gap-2.5 py-2', ROW_TARGET, disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', className)}
    >
      <input
        ref={ref}
        type="checkbox"
        {...rest}
        {...attrs}
        id={inputId}
        disabled={disabled}
        aria-labelledby={rest['aria-labelledby'] ?? labelId}
        className={cx('mt-0.5 h-4 w-4 shrink-0 rounded-[var(--ods-radius-xs)] accent-[var(--intent-accent-solid)]', FOCUS_RING)}
      />
      <span className="flex flex-col gap-0.5">
        <span id={labelId} className="ods-label-md text-fg-primary">{label}</span>
        {description ? <span id={descId} className="ods-body-sm text-fg-muted">{description}</span> : null}
      </span>
    </label>
  )
})

const SWITCH_THUMB =
  'inline-block h-5 w-5 rounded-[var(--ods-radius-full)] bg-surface-1 shadow-[var(--shadow-card)] transition-transform duration-[var(--ods-duration-base)] ease-[var(--ods-easing-standard)]'

export interface SwitchProps {
  label: ReactNode
  description?: ReactNode
  checked?: boolean
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: boolean
  id?: string
  className?: string
}

export function Switch(props: SwitchProps) {
  const { label, description, checked, defaultChecked = false, onCheckedChange, disabled = false, id, className } = props
  const autoId = `switch-${useId()}`
  const descId = description ? `${autoId}-desc` : undefined
  const { attrs } = useFieldControlProps({ id, 'aria-describedby': descId })
  const switchId = attrs.id ?? autoId
  const [internal, setInternal] = useState(defaultChecked)
  const isOn = checked ?? internal

  // Native <button> already turns Space/Enter into a click, so click is the single toggle path.
  const toggle = () => {
    if (disabled) return
    const next = !isOn
    if (checked === undefined) setInternal(next)
    onCheckedChange?.(next)
  }

  return (
    <div className={cx('flex items-start justify-between gap-3 py-1', ROW_TARGET, disabled && 'opacity-60', className)}>
      <span className="flex flex-col gap-0.5">
        <label htmlFor={switchId} className={cx('ods-label-md text-fg-primary', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
          {label}
        </label>
        {description ? <span id={descId} className="ods-body-sm text-fg-muted">{description}</span> : null}
      </span>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-describedby={attrs['aria-describedby']}
        aria-invalid={attrs['aria-invalid']}
        disabled={disabled}
        onClick={toggle}
        className={cx(
          'relative mt-1 inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--ods-radius-full)] border border-transparent',
          'transition-colors duration-[var(--ods-duration-base)] ease-[var(--ods-easing-standard)] disabled:cursor-not-allowed',
          // 24px visual track; pseudo-element extends the hit target to 36px (44px on coarse pointers).
          'before:absolute before:inset-x-0 before:-inset-y-1.5 [@media(pointer:coarse)]:before:-inset-y-2.5',
          isOn ? 'bg-accent' : 'bg-border-strong',
          FOCUS_RING,
        )}
      >
        <span aria-hidden="true" className={cx(SWITCH_THUMB, isOn ? 'translate-x-5' : 'translate-x-0.5')} />
      </button>
    </div>
  )
}

const SEGMENT_TRACK =
  'inline-flex items-stretch gap-1 rounded-[var(--ods-radius-md)] bg-surface-subtle p-1 [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  disabled?: boolean
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  'aria-label'?: string
  'aria-labelledby'?: string
  size?: 'sm' | 'md'
  className?: string
}

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const { options, value, onChange, size = 'md', className, ...labelling } = props
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedIndex = options.findIndex((option) => option.value === value && !option.disabled)
  const tabStop = selectedIndex >= 0 ? selectedIndex : options.findIndex((option) => !option.disabled)

  const move = (from: number, step: 1 | -1) => {
    const count = options.length
    for (let offset = 1; offset <= count; offset += 1) {
      const index = (from + step * offset + count * count) % count
      if (!options[index].disabled) return index
    }
    return from
  }

  const select = (index: number) => {
    refs.current[index]?.focus()
    if (options[index].value !== value) onChange(options[index].value)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') target = move(index, 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') target = move(index, -1)
    else if (event.key === 'Home') target = move(-1, 1)
    else if (event.key === 'End') target = move(options.length, -1)
    if (target === null) return
    event.preventDefault()
    select(target)
  }

  return (
    <div
      role="radiogroup"
      {...labelling}
      className={cx(SEGMENT_TRACK, size === 'sm' ? 'min-h-[var(--btn-height-sm)]' : 'min-h-[var(--btn-height-md)]', className)}
    >
      {options.map((option, index) => {
        // A disabled option matching `value` still reports checked; it is only skipped by keyboard navigation.
        const active = option.value === value
        return (
          <button
            key={option.value}
            ref={(node) => { refs.current[index] = node }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={index === tabStop ? 0 : -1}
            disabled={option.disabled}
            onClick={() => select(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cx(
              'inline-flex items-center justify-center rounded-[var(--ods-radius-sm)] border ods-label-md whitespace-nowrap',
              'transition-colors duration-[var(--ods-duration-fast)] ease-[var(--ods-easing-standard)]',
              'disabled:cursor-not-allowed disabled:text-fg-disabled',
              'relative before:absolute before:inset-x-0 before:-inset-y-1',
              size === 'sm' ? 'px-2.5' : 'px-3',
              active
                ? 'border-border-default bg-surface-1 text-fg-primary shadow-[var(--shadow-card)]'
                : 'border-transparent text-fg-secondary enabled:hover:text-fg-primary',
              FOCUS_RING,
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
