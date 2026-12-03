import type { ReactNode } from 'react'
import { domainName } from '../../i18n'
import type { DomainRegistry, Lang } from '../../types'

const PILL_BASE =
  'inline-flex max-w-full min-h-[var(--touch-desktop-min)] items-center whitespace-normal break-words rounded-lg border px-3 py-1.5 text-left ods-label-md ' +
  'transition-colors duration-[var(--ods-duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ' +
  '[@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]'

const PILL_ACTIVE = 'border-transparent bg-accent text-on-accent'
const PILL_IDLE = 'border-border-subtle bg-surface-subtle text-fg-secondary hover:border-border-strong hover:text-fg-primary'

/** A toggle pill (role="button" + aria-pressed). The accessible name is exactly the label. */
export function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`${PILL_BASE} ${active ? PILL_ACTIVE : PILL_IDLE}`}>
      {children}
    </button>
  )
}

export function DomainPills({
  domains,
  value,
  onSelect,
  lang,
  registry,
  ariaLabel,
  leading,
}: {
  domains: readonly string[]
  value: string
  onSelect: (domainId: string) => void
  lang: Lang
  registry?: DomainRegistry | null
  ariaLabel: string
  /** Optional extra pill rendered before the domains (e.g. "All Domains"). */
  leading?: ReactNode
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex min-w-0 flex-wrap gap-1.5">
      {leading}
      {domains.map((d) => (
        <Pill key={d} active={value === d} onClick={() => onSelect(d)}>
          {domainName(d, lang, registry)}
        </Pill>
      ))}
    </div>
  )
}

export const FALLBACK_DOMAINS = [
  'hydrology',
  'observational_astronomy',
  'climate_science',
  'environmental_monitoring',
  'energy_data',
] as readonly string[]
