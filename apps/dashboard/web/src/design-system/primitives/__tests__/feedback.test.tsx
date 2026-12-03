import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DesignSystemShowcasePage } from '../../../pages/DesignSystemShowcasePage'
import { AlertBanner, ConflictBanner, EmptyState, Skeleton, ToastStack } from '../feedback'
import type { AlertTone } from '../feedback'

const button = (name: string) => screen.getByRole('button', { name })

describe('AlertBanner', () => {
  const roles: [AlertTone, 'alert' | 'status'][] = [
    ['info', 'status'],
    ['verified', 'status'],
    ['attention', 'alert'],
    ['danger', 'alert'],
    ['agent', 'status'],
    ['demo', 'status'],
    ['holdout', 'status'],
  ]

  it.each(roles)('uses the right live role for %s', (tone, role) => {
    render(<AlertBanner tone={tone}>Body</AlertBanner>)
    expect(screen.getByRole(role)).toHaveTextContent('Body')
  })

  it('hatches and labels synthetic demos, and labels model proposals', () => {
    render(
      <>
        <AlertBanner tone="demo">Fixture</AlertBanner>
        <AlertBanner tone="agent">Suggestion</AlertBanner>
      </>,
    )
    const [demo, agent] = screen.getAllByRole('status')
    expect(demo).toHaveClass('ods-demo-hatch')
    expect(demo).toHaveTextContent('SYNTHETIC DEMO')
    expect(agent).toHaveTextContent('UNVERIFIED LLM PROPOSAL')
    expect(agent).not.toHaveClass('ods-demo-hatch')
  })

  it('renders title and action, and dismisses only when a handler is given', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    const view = render(
      <AlertBanner tone="info" title="Heads up" action={<button type="button">Act</button>} onDismiss={onDismiss}>
        Body
      </AlertBanner>,
    )
    expect(screen.getByText('Heads up')).toBeInTheDocument()
    expect(button('Act')).toBeInTheDocument()
    await user.click(button('Dismiss'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    view.rerender(<AlertBanner tone="info">Body</AlertBanner>)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('ConflictBanner', () => {
  it('announces a 409 conflict and reloads or dismisses on request', async () => {
    const user = userEvent.setup()
    const onReload = vi.fn()
    const onDismiss = vi.fn()
    render(<ConflictBanner lang="en" message="revision 3 != 4" onReload={onReload} onDismiss={onDismiss} />)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('409 Conflict')
    expect(alert).toHaveTextContent('revision 3 != 4')
    await user.click(button('Reload Latest State'))
    expect(onReload).toHaveBeenCalledTimes(1)
    await user.click(button('Dismiss'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('localises to Korean and disables reload while reloading', () => {
    render(<ConflictBanner lang="ko" message="" reloading onReload={() => {}} />)
    expect(screen.getByRole('alert')).toHaveTextContent('리비전 충돌 감지')
    expect(button('최신 상태 다시 불러오기')).toBeDisabled()
    expect(screen.queryByRole('button', { name: '닫기' })).not.toBeInTheDocument()
  })
})

describe('ToastStack', () => {
  it('keeps a polite live region mounted while empty', () => {
    render(<ToastStack toasts={[]} onDismiss={() => {}} />)
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('styles each kind semantically and dismisses by id', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(
      <ToastStack
        onDismiss={onDismiss}
        toasts={[
          { id: 1, kind: 'success', message: 'Saved' },
          { id: 2, kind: 'error', message: 'Failed' },
          { id: 3, kind: 'info', message: 'Note' },
        ]}
      />,
    )
    expect(screen.getByText('Saved').parentElement).toHaveClass('bg-intent-verified-bg')
    expect(screen.getByText('Failed').parentElement).toHaveClass('bg-intent-danger-bg')
    expect(screen.getByText('Note').parentElement).toHaveClass('bg-intent-info-bg')
    await user.click(screen.getAllByRole('button', { name: 'Dismiss' })[1])
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith(2)
  })
})

describe('Skeleton', () => {
  it('is hidden from assistive tech and animates only when motion is allowed', () => {
    const { container } = render(<Skeleton lines={4} />)
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    const bars = container.querySelectorAll('[data-skeleton="text"]')
    expect(bars).toHaveLength(4)
    expect(bars[0]).toHaveClass('motion-safe:animate-pulse')
    expect(bars[0]).not.toHaveClass('animate-pulse')
  })

  it('renders one block by default for card and bar', () => {
    const { container } = render(
      <>
        <Skeleton variant="card" />
        <Skeleton variant="bar" />
      </>,
    )
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(2)
  })
})

describe('EmptyState', () => {
  it('shows icon, title, description and action on a dashed inset surface', () => {
    const { container } = render(
      <EmptyState icon={<svg data-testid="icon" />} title="Nothing" description="Add one" action={<button type="button">Add</button>} />,
    )
    expect(screen.getByTestId('icon')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Nothing' })).toBeInTheDocument()
    expect(screen.getByText('Add one')).toBeInTheDocument()
    expect(button('Add')).toBeInTheDocument()
    expect(container.firstElementChild).toHaveClass('bg-surface-2', 'border-dashed', 'border-border-strong')
  })
})

describe('DesignSystemShowcasePage', () => {
  it('renders without app context and drives the gated holdout and toast demos', async () => {
    const user = userEvent.setup()
    render(<DesignSystemShowcasePage initialLang="en" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ODS v1.0')
    await user.click(button('ConfirmDialog · holdout'))
    expect(button('Confirm (example)')).toBeDisabled()
    await user.click(screen.getByRole('checkbox'))
    await user.click(button('Confirm (example)'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Example toast #1 (info)')).toBeInTheDocument()
    await user.click(button('Drawer · right'))
    expect(screen.getByRole('dialog', { name: 'Drawer' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(button('Drawer · right')).toHaveFocus()
  })
})
