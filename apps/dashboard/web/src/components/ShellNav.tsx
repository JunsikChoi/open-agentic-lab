import { NavLink } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  Compass,
  Cpu,
  Database,
  FolderKanban,
  LayoutDashboard,
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { t } from '../i18n'
import type { Lang, WorkspaceSnapshot } from '../types'
import type { BreadcrumbItem } from '../design-system'
import { Badge, FOCUS_RING } from '../design-system'

export interface ShellNavItem {
  to: string
  end: boolean
  icon: LucideIcon
  label: string
  badge?: number
}

export function shellNavItems(lang: Lang, pendingReviews: number): ShellNavItem[] {
  return [
    { to: '/', end: true, icon: LayoutDashboard, label: t(lang, '작업공간', 'Workspace') },
    { to: '/discover', end: false, icon: Compass, label: t(lang, '후보 탐색', 'Discovery') },
    { to: '/projects', end: false, icon: FolderKanban, label: t(lang, '연구 프로젝트', 'Projects') },
    { to: '/reviews', end: false, icon: ShieldCheck, label: t(lang, '승인 대기열', 'Reviews'), badge: pendingReviews },
    { to: '/inputs', end: false, icon: Database, label: t(lang, '관측 · 입력 자료', 'Inputs & Data') },
    { to: '/runs', end: false, icon: Cpu, label: t(lang, '실행 · 에이전트', 'Runs & Agents') },
    { to: '/activity', end: false, icon: Activity, label: t(lang, '감사 로그', 'Audit Log') },
    { to: '/settings', end: false, icon: Settings, label: t(lang, '연구소 설정', 'Settings') },
  ]
}

/** Decodes a URL segment, falling back to the raw text for malformed escapes such as `%ZZ`. */
export function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Breadcrumb trail for the current route; project detail pages resolve their title from the workspace snapshot. */
export function shellBreadcrumb(
  pathname: string,
  lang: Lang,
  projects: WorkspaceSnapshot['projects'] | undefined,
): BreadcrumbItem[] {
  const home = { label: t(lang, '작업공간', 'Workspace'), to: '/' }
  if (pathname === '/' || pathname === '') return [{ label: home.label }]
  const segments = pathname.split('/').filter(Boolean)
  const [first, second] = segments
  if (first === 'projects' && second) {
    const id = safeDecodeSegment(second)
    const title = projects?.find((p) => p.id === id)?.title ?? id
    // Long titles truncate so the trail stays on one line inside the fixed-height header.
    const label = (
      <span title={title} className="block max-w-[12rem] truncate md:max-w-[18rem] xl:max-w-[28rem]">
        {title}
      </span>
    )
    return [home, { label: t(lang, '연구 프로젝트', 'Projects'), to: '/projects' }, { label }]
  }
  const nav = shellNavItems(lang, 0).find((item) => item.to === `/${first}`)
  if (nav) return [home, { label: nav.label }]
  if (first === 'design-system') return [home, { label: 'Design System' }]
  return [home]
}

const NAV_LINK_BASE = `group relative flex min-h-[var(--touch-desktop-min)] items-center gap-2.5 rounded-lg ods-label-md transition pointer-coarse:min-h-[var(--touch-coarse-min)] ${FOCUS_RING}`

export function ShellNavList({
  items,
  lang,
  collapsed = false,
  onNavigate,
}: {
  items: ShellNavItem[]
  lang: Lang
  collapsed?: boolean
  onNavigate?: () => void
}) {
  return (
    <nav className="flex flex-col gap-1 px-3 py-3" aria-label={t(lang, '연구소 메뉴', 'Lab navigation')}>
      {items.map((item) => {
        const Icon = item.icon
        const pending = item.badge !== undefined && item.badge > 0
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `${NAV_LINK_BASE} ${collapsed ? 'justify-center px-0' : 'justify-between px-3'} ${
                isActive
                  ? 'bg-intent-accent-bg text-intent-accent-fg'
                  : 'text-fg-secondary hover:bg-surface-subtle hover:text-fg-primary'
              }`
            }
          >
            <span className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className={collapsed ? 'sr-only' : 'truncate'}>{item.label}</span>
            </span>
            {pending &&
              (collapsed ? (
                <span className="absolute top-1.5 right-2.5 h-2 w-2 rounded-full bg-intent-attention-solid">
                  <span className="sr-only">{item.badge}</span>
                </span>
              ) : (
                <Badge tone="attention" className="font-mono tabular-nums">
                  {item.badge}
                </Badge>
              ))}
          </NavLink>
        )
      })}
    </nav>
  )
}
