import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Accordion, Breadcrumb, Stepper, Tabs } from '../navigation'
import type { StepperStep, TabItem } from '../navigation'

function ControlledTabsHarness({
  items,
  initialValue,
  variant,
}: {
  items: readonly TabItem[]
  initialValue: string
  variant?: 'underline' | 'pill'
}) {
  const [value, setValue] = useState(initialValue)
  return (
    <Tabs
      items={items}
      value={value}
      onChange={setValue}
      variant={variant}
      ariaLabel="Workbench sections"
    />
  )
}

describe('Tabs', () => {
  const items: TabItem[] = [
    { id: 'overview', label: 'Overview', badge: 3 },
    { id: 'disabled-tab', label: 'Locked', disabled: true },
    { id: 'runs', label: 'Runs', badge: '12' },
    { id: 'audit', label: 'Audit' },
  ]

  it('implements roving tabIndex and ArrowLeft/ArrowRight/Home/End keyboard navigation skipping disabled tabs', async () => {
    const user = userEvent.setup()
    render(<ControlledTabsHarness items={items} initialValue="overview" />)

    const tablist = screen.getByRole('tablist', { name: 'Workbench sections' })
    expect(tablist).toHaveAttribute('aria-orientation', 'horizontal')

    const overview = screen.getByRole('tab', { name: /Overview/ })
    const locked = screen.getByRole('tab', { name: 'Locked' })
    const runs = screen.getByRole('tab', { name: /Runs/ })
    const audit = screen.getByRole('tab', { name: 'Audit' })

    expect(overview).toHaveAttribute('aria-selected', 'true')
    expect(overview).toHaveAttribute('tabindex', '0')
    expect(locked).toBeDisabled()
    expect(locked).toHaveAttribute('tabindex', '-1')
    expect(runs).toHaveAttribute('tabindex', '-1')
    expect(audit).toHaveAttribute('tabindex', '-1')

    overview.focus()
    expect(overview).toHaveFocus()

    // ArrowRight skips disabled tab -> Runs
    await user.keyboard('{ArrowRight}')
    expect(runs).toHaveFocus()
    expect(runs).toHaveAttribute('aria-selected', 'true')
    expect(runs).toHaveAttribute('tabindex', '0')
    expect(overview).toHaveAttribute('tabindex', '-1')

    // ArrowRight -> Audit
    await user.keyboard('{ArrowRight}')
    expect(audit).toHaveFocus()
    expect(audit).toHaveAttribute('aria-selected', 'true')

    // ArrowRight wraps around -> Overview
    await user.keyboard('{ArrowRight}')
    expect(overview).toHaveFocus()
    expect(overview).toHaveAttribute('aria-selected', 'true')

    // ArrowLeft wraps to last enabled -> Audit
    await user.keyboard('{ArrowLeft}')
    expect(audit).toHaveFocus()
    expect(audit).toHaveAttribute('aria-selected', 'true')

    // Home jumps to first enabled -> Overview
    await user.keyboard('{Home}')
    expect(overview).toHaveFocus()
    expect(overview).toHaveAttribute('aria-selected', 'true')

    // End jumps to last enabled -> Audit
    await user.keyboard('{End}')
    expect(audit).toHaveFocus()
    expect(audit).toHaveAttribute('aria-selected', 'true')
  })

  it('supports pill variant and click selection', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <Tabs
        items={items}
        value="overview"
        onChange={onChange}
        variant="pill"
        ariaLabel="Filter mode"
      />,
    )

    const tablist = screen.getByRole('tablist', { name: 'Filter mode' })
    expect(tablist.className).toContain('bg-surface-subtle')

    await user.click(screen.getByRole('tab', { name: /Runs/ }))
    expect(onChange).toHaveBeenCalledWith('runs')

    await user.click(screen.getByRole('tab', { name: 'Locked' }))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('never marks a disabled tab aria-selected="true" even when value matches or all tabs are disabled', () => {
    const { rerender } = render(
      <Tabs items={items} value="disabled-tab" onChange={vi.fn()} ariaLabel="Controlled disabled" />,
    )

    const locked = screen.getByRole('tab', { name: 'Locked' })
    const overview = screen.getByRole('tab', { name: /Overview/ })
    expect(locked).toBeDisabled()
    expect(locked).toHaveAttribute('aria-selected', 'false')
    expect(locked).toHaveAttribute('tabindex', '-1')
    expect(overview).toHaveAttribute('tabindex', '0')

    const allDisabled: TabItem[] = [
      { id: 'a', label: 'A', disabled: true },
      { id: 'b', label: 'B', disabled: true },
    ]
    rerender(<Tabs items={allDisabled} value="a" onChange={vi.fn()} ariaLabel="All disabled" />)

    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toBeDisabled()
      expect(tab).toHaveAttribute('aria-selected', 'false')
      expect(tab).toHaveAttribute('tabindex', '-1')
    }
  })
})

describe('Stepper', () => {
  it('renders G1-G7 pipeline steps with aria-current="step" and click handlers', async () => {
    const user = userEvent.setup()
    const onSelectG3 = vi.fn()

    const steps: StepperStep[] = [
      { id: 'g1', gate: 'G1', label: 'Literature', state: 'done' },
      { id: 'g2', gate: 'G2', label: 'Hypothesis', state: 'attention' },
      { id: 'g3', gate: 'G3', label: 'Data Provenance', state: 'current', onClick: onSelectG3 },
      { id: 'g4', gate: 'G4', label: 'Analysis', state: 'blocked' },
      { id: 'g5', gate: 'G5', label: 'Validation', state: 'upcoming' },
    ]

    render(<Stepper steps={steps} ariaLabel="Research gates" />)

    const nav = screen.getByRole('navigation', { name: 'Research gates' })
    expect(nav.querySelector('ol')?.className).toContain('flex-wrap')

    const currentBtn = screen.getByRole('button', { name: /G3\s*Data Provenance/ })
    expect(currentBtn).toHaveAttribute('aria-current', 'step')
    expect(nav.querySelectorAll('[aria-current="step"]')).toHaveLength(1)

    await user.click(currentBtn)
    expect(onSelectG3).toHaveBeenCalledTimes(1)
  })

  it('sets aria-current="step" on list item when current step is non-interactive', () => {
    const steps: StepperStep[] = [
      { id: 'g1', gate: 'G1', label: 'Literature', state: 'done' },
      { id: 'g2', gate: 'G2', label: 'Hypothesis', state: 'current' },
    ]

    const { container } = render(<Stepper steps={steps} />)
    const currentItems = container.querySelectorAll('[aria-current="step"]')
    expect(currentItems).toHaveLength(1)
    expect(currentItems[0].tagName).toBe('LI')
    expect(currentItems[0]).toHaveTextContent('G2Hypothesis')
  })
})

describe('Accordion', () => {
  it('toggles disclosure in uncontrolled mode with aria-expanded and aria-controls', async () => {
    const user = userEvent.setup()
    render(
      <Accordion
        title="Holdout Policy"
        subtitle="Single-use evaluation constraints"
        badge={<span>G5</span>}
      >
        <p>Reserved partition details</p>
      </Accordion>,
    )

    const trigger = screen.getByRole('button', { name: /Holdout Policy/ })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    const panelId = trigger.getAttribute('aria-controls')
    expect(panelId).toBeTruthy()
    const panel = document.getElementById(panelId ?? '')
    expect(panel).toBeInTheDocument()
    expect(panel).toHaveAttribute('hidden')
    expect(screen.getByText('Single-use evaluation constraints')).toBeInTheDocument()
    expect(screen.getByText('G5')).toBeInTheDocument()

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(panel).not.toHaveAttribute('hidden')
    expect(screen.getByText('Reserved partition details')).toBeVisible()
  })

  it('supports controlled open and onToggle props', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const { rerender } = render(
      <Accordion title="Provenance Notes" open={true} onToggle={onToggle}>
        <p>Lineage content</p>
      </Accordion>,
    )

    const trigger = screen.getByRole('button', { name: 'Provenance Notes' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Lineage content')).toBeVisible()

    await user.click(trigger)
    expect(onToggle).toHaveBeenCalledWith(false)
    // Still open because controlled prop did not change yet
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    rerender(
      <Accordion title="Provenance Notes" open={false} onToggle={onToggle}>
        <p>Lineage content</p>
      </Accordion>,
    )
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('Breadcrumb', () => {
  it('renders nav + ol with Links for ancestors and aria-current="page" for current item', () => {
    render(
      <MemoryRouter>
        <Breadcrumb
          ariaLabel="Page breadcrumb"
          items={[
            { label: 'Projects', to: '/projects' },
            { label: 'Hydrology' },
            { label: 'CAMELS-KR Pilot' },
          ]}
        />
      </MemoryRouter>,
    )

    const nav = screen.getByRole('navigation', { name: 'Page breadcrumb' })
    expect(nav.querySelector('ol')).toBeInTheDocument()

    const link = screen.getByRole('link', { name: 'Projects' })
    expect(link).toHaveAttribute('href', '/projects')

    const mid = screen.getByText('Hydrology')
    expect(mid.tagName).toBe('SPAN')
    expect(mid).not.toHaveAttribute('aria-current')

    const current = screen.getByText('CAMELS-KR Pilot')
    expect(current).toHaveAttribute('aria-current', 'page')
  })
})
