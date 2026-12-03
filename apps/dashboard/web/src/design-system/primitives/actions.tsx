import { forwardRef } from 'react'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { LinkProps } from 'react-router-dom'
import { Loader2 } from 'lucide-react'

// ODS Core Actions: Button, IconButton, ButtonGroup, LinkButton.
// Semantic tokens only (tokens.css); no raw palette classes or hex literals.

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'
export type IconButtonVariant = Exclude<ButtonVariant, 'primary'>

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'

const BASE =
  'relative inline-flex items-center justify-center gap-2 whitespace-nowrap select-none ' +
  'rounded-[var(--btn-radius)] border ods-label-md ' +
  'transition-colors duration-[var(--ods-duration-fast)] ease-[var(--ods-easing-standard)] ' +
  'disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ' +
  FOCUS_RING

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border-transparent hover:bg-accent-hover enabled:active:bg-accent-hover',
  secondary: 'bg-surface-1 text-fg-primary border-border-default hover:bg-surface-subtle hover:border-border-strong',
  outline: 'bg-transparent text-fg-primary border-border-strong hover:bg-surface-subtle',
  ghost: 'bg-transparent text-fg-secondary border-transparent hover:bg-surface-subtle hover:text-fg-primary',
  danger: 'bg-intent-danger-solid text-on-accent border-transparent hover:brightness-95 active:brightness-90',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[var(--btn-height-sm)] px-3',
  md: 'min-h-[var(--btn-height-md)] px-4',
  lg: 'min-h-[var(--btn-height-lg)] px-5',
}

const COARSE_SAFE = '[@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-w-[var(--btn-height-sm)] min-h-[var(--btn-height-sm)]',
  md: 'min-w-[var(--touch-desktop-min)] min-h-[var(--touch-desktop-min)]',
  lg: 'min-w-[var(--btn-height-lg)] min-h-[var(--btn-height-lg)]',
}

const ICON_COARSE_SAFE =
  '[@media(pointer:coarse)]:min-w-[var(--touch-coarse-min)] [@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

/** Class string shared by Button and LinkButton so both look identical. */
export function buttonClassName(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string): string {
  return cx(BASE, VARIANT_CLASSES[variant], SIZE_CLASSES[size], COARSE_SAFE, extra)
}

function ButtonContent({
  loading,
  leftIcon,
  rightIcon,
  children,
}: {
  loading: boolean
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  children?: ReactNode
}) {
  return (
    <>
      {/* Label stays in the layout (opacity only) so width and accessible name are stable while loading. */}
      <span className={cx('inline-flex items-center gap-2', loading && 'opacity-0')}>
        {leftIcon ? (
          <span aria-hidden="true" className="inline-flex shrink-0">
            {leftIcon}
          </span>
        ) : null}
        {children}
        {rightIcon ? (
          <span aria-hidden="true" className="inline-flex shrink-0">
            {rightIcon}
          </span>
        ) : null}
      </span>
      {loading ? (
        <span aria-hidden="true" data-testid="button-spinner" className="absolute inset-0 inline-flex items-center justify-center">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
        </span>
      ) : null}
    </>
  )
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  leftIcon?: ReactNode
  rightIcon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    type = 'button',
    disabled,
    className,
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading ? true : rest['aria-busy']}
      data-variant={variant}
      data-size={size}
      className={buttonClassName(variant, size, className)}
    >
      <ButtonContent loading={loading} leftIcon={leftIcon} rightIcon={rightIcon}>
        {children}
      </ButtonContent>
    </button>
  )
})

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** Required: icon-only controls must carry an accessible name. */
  'aria-label': string
  icon: ReactNode
  variant?: IconButtonVariant
  size?: ButtonSize
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, variant = 'ghost', size = 'md', type = 'button', className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-variant={variant}
      data-size={size}
      className={cx(BASE, VARIANT_CLASSES[variant], ICON_SIZE_CLASSES[size], ICON_COARSE_SAFE, 'p-0', className)}
      {...rest}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
    </button>
  )
})

export interface ButtonGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** `attached` joins buttons edge-to-edge; `spaced` separates them with a gap. */
  attached?: boolean
  orientation?: 'horizontal' | 'vertical'
}

const ATTACHED_HORIZONTAL =
  '[&>*]:rounded-none [&>*:first-child]:rounded-l-[var(--btn-radius)] [&>*:last-child]:rounded-r-[var(--btn-radius)] [&>*:not(:first-child)]:-ml-px'
const ATTACHED_VERTICAL =
  '[&>*]:rounded-none [&>*:first-child]:rounded-t-[var(--btn-radius)] [&>*:last-child]:rounded-b-[var(--btn-radius)] [&>*:not(:first-child)]:-mt-px'

export function ButtonGroup({
  attached = false,
  orientation = 'horizontal',
  className,
  children,
  ...rest
}: ButtonGroupProps) {
  const vertical = orientation === 'vertical'
  return (
    <div
      role="group"
      data-attached={attached ? 'true' : 'false'}
      className={cx(
        'inline-flex',
        vertical ? 'flex-col' : 'flex-row flex-wrap',
        attached ? (vertical ? ATTACHED_VERTICAL : ATTACHED_HORIZONTAL) : 'gap-2',
        '[&>*:focus-visible]:z-10',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

interface LinkButtonOwnProps {
  variant?: ButtonVariant
  size?: ButtonSize
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  className?: string
  children?: ReactNode
}

export type InternalLinkButtonProps = LinkButtonOwnProps & Omit<LinkProps, 'className' | 'children'> & { href?: never }

export type ExternalLinkButtonProps = LinkButtonOwnProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className' | 'children' | 'href'> & {
    href: string
    to?: never
    /** Defaults to true for absolute http(s) URLs; opens in a new tab with a safe rel. */
    external?: boolean
  }

export type LinkButtonProps = InternalLinkButtonProps | ExternalLinkButtonProps

const ABSOLUTE_URL = /^https?:\/\//i

export function LinkButton(props: LinkButtonProps) {
  if (props.href !== undefined) {
    const { variant = 'secondary', size = 'md', leftIcon, rightIcon, className, children, href, external, target, rel, ...rest } =
      props
    const isExternal = external ?? ABSOLUTE_URL.test(href)
    return (
      <a
        href={href}
        target={isExternal ? '_blank' : target}
        rel={isExternal ? 'noopener noreferrer' : rel}
        data-variant={variant}
        className={buttonClassName(variant, size, cx('no-underline', className))}
        {...rest}
      >
        <ButtonContent loading={false} leftIcon={leftIcon} rightIcon={rightIcon}>
          {children}
        </ButtonContent>
      </a>
    )
  }
  const { variant = 'secondary', size = 'md', leftIcon, rightIcon, className, children, ...rest } = props
  return (
    <Link data-variant={variant} className={buttonClassName(variant, size, cx('no-underline', className))} {...rest}>
      <ButtonContent loading={false} leftIcon={leftIcon} rightIcon={rightIcon}>
        {children}
      </ButtonContent>
    </Link>
  )
}
