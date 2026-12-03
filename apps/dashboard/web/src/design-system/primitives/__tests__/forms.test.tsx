import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Checkbox, FormField, SegmentedControl, Select, Switch, TextArea, TextInput } from '../forms'

// jsdom replaces the global URL, so resolve the path from the module file path instead.
const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'forms.tsx'), 'utf8')

describe('ODS rules in forms.tsx', () => {
  it('uses no raw palette classes, hex colours or sub-12px font sizes', () => {
    expect(source).not.toMatch(
      /\b(?:bg|text|border|ring|from|to|via|fill|stroke|outline|accent)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/,
    )
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(source).not.toMatch(/text-\[(?:[0-9]|1[01])px\]/)
    expect(source.split('\n').length).toBeLessThanOrEqual(400)
  })
})

describe('FormField', () => {
  it('auto-wires label, hint, error, aria-describedby, aria-invalid and required', () => {
    render(
      <FormField label="Title" hint="Short and specific" error="Title is required" required>
        <TextInput aria-describedby="external-note" />
      </FormField>,
    )
    const input = screen.getByRole('textbox', { name: /Title/ })
    const hint = screen.getByText('Short and specific')
    const error = screen.getByRole('alert')
    expect(error).toHaveTextContent('Title is required')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toBeRequired()
    expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual([hint.id, error.id, 'external-note'])
  })

  it('omits describedby and aria-invalid when there is no hint or error', () => {
    render(
      <FormField label="Notes" htmlFor="notes">
        <TextArea />
      </FormField>,
    )
    const textarea = screen.getByRole('textbox', { name: 'Notes' })
    expect(textarea).toHaveAttribute('id', 'notes')
    expect(textarea).not.toHaveAttribute('aria-describedby')
    expect(textarea).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('wires a Select child by label', () => {
    render(
      <FormField label="Domain" hint="Reviewed domains only">
        <Select options={[{ value: 'hydro', label: 'Hydrology' }]} />
      </FormField>,
    )
    const select = screen.getByRole('combobox', { name: 'Domain' })
    expect(select).toHaveAccessibleDescription('Reviewed domains only')
  })
})

describe('TextInput / TextArea / Select', () => {
  it('TextInput forwards attributes, sizes and slots, and shows invalid with a danger token', async () => {
    const onChange = vi.fn()
    render(
      <TextInput
        aria-label="Search"
        size="lg"
        invalid
        placeholder="Find"
        onChange={onChange}
        leftSlot={<span data-testid="left" />}
        rightSlot={<span data-testid="right" />}
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Search' })
    expect(input).toHaveAttribute('placeholder', 'Find')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    const box = input.parentElement as HTMLElement
    expect(box.className).toContain('min-h-[var(--input-height-lg)]')
    expect(box.className).toContain('[border-color:var(--intent-danger-solid)]')
    expect(screen.getByTestId('left')).toBeInTheDocument()
    expect(screen.getByTestId('right')).toBeInTheDocument()
    await userEvent.setup().type(input, 'ab')
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('TextArea supports mono and invalid', () => {
    render(<TextArea aria-label="Query" mono invalid />)
    const textarea = screen.getByRole('textbox', { name: 'Query' })
    expect(textarea.className).toContain('ods-mono-data')
    expect(textarea).toHaveAttribute('aria-invalid', 'true')
  })

  it('Select renders options or children and reports changes', async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <Select
        aria-label="Split"
        onChange={onChange}
        options={[
          { value: 'dev', label: 'Development' },
          { value: 'holdout', label: 'Holdout', disabled: true },
          { value: 'test', label: 'Test' },
        ]}
      />,
    )
    const select = screen.getByRole('combobox', { name: 'Split' })
    expect(screen.getByRole('option', { name: 'Holdout' })).toBeDisabled()
    await userEvent.setup().selectOptions(select, 'test')
    expect(onChange).toHaveBeenCalledTimes(1)
    rerender(
      <Select aria-label="Split">
        <option value="a">Alpha</option>
      </Select>,
    )
    expect(screen.getByRole('option', { name: 'Alpha' })).toBeInTheDocument()
  })
})

describe('Checkbox', () => {
  it('is a labelled native checkbox with a described row target', async () => {
    const onChange = vi.fn()
    render(<Checkbox label="Include failed runs" description="Failed runs stay visible" onChange={onChange} />)
    const box = screen.getByRole('checkbox', { name: 'Include failed runs' })
    expect(box).toHaveAccessibleDescription('Failed runs stay visible')
    expect(box.closest('label')?.className).toContain('min-h-[var(--touch-desktop-min)]')
    await userEvent.setup().click(screen.getByText('Include failed runs'))
    expect(box).toBeChecked()
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})

describe('Switch', () => {
  it('toggles once per click, Space and Enter', async () => {
    const user = userEvent.setup()
    const onCheckedChange = vi.fn()
    render(<Switch label="Dark mode" description="Follows tokens" onCheckedChange={onCheckedChange} />)
    const toggle = screen.getByRole('switch', { name: 'Dark mode' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveAccessibleDescription('Follows tokens')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    toggle.focus()
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(onCheckedChange.mock.calls).toEqual([[true], [false], [true]])
  })

  it('respects controlled value and disabled state', async () => {
    const user = userEvent.setup()
    const onCheckedChange = vi.fn()
    const { rerender } = render(<Switch label="Sync" checked onCheckedChange={onCheckedChange} />)
    const toggle = screen.getByRole('switch', { name: 'Sync' })
    await user.click(toggle)
    expect(onCheckedChange).toHaveBeenCalledWith(false)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    rerender(<Switch label="Sync" checked={false} disabled onCheckedChange={onCheckedChange} />)
    expect(toggle).toBeDisabled()
    await user.click(toggle)
    expect(onCheckedChange).toHaveBeenCalledTimes(1)
  })
})

describe('SegmentedControl', () => {
  type View = 'list' | 'grid' | 'graph' | 'table'
  function Harness({ initial = 'list' as View }) {
    const [value, setValue] = useState<View>(initial)
    return (
      <SegmentedControl<View>
        aria-label="View"
        value={value}
        onChange={setValue}
        options={[
          { value: 'list', label: 'List' },
          { value: 'grid', label: 'Grid' },
          { value: 'graph', label: 'Graph', disabled: true },
          { value: 'table', label: 'Table' },
        ]}
      />
    )
  }

  it('is a radiogroup with one checked radio and a roving tab stop', () => {
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'View' }).className).toContain('bg-surface-subtle')
    const list = screen.getByRole('radio', { name: 'List' })
    expect(list).toHaveAttribute('aria-checked', 'true')
    expect(list).toHaveAttribute('tabindex', '0')
    expect(list.className).toContain('bg-surface-1')
    expect(screen.getByRole('radio', { name: 'Grid' })).toHaveAttribute('tabindex', '-1')
  })

  it('moves with arrows, skips disabled options, wraps, and supports Home/End', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('radio', { name: 'List' }))
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Grid' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Grid' })).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Table' })).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('radio', { name: 'Table' })).toHaveFocus()
    await user.keyboard('{Home}')
    expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{End}')
    expect(screen.getByRole('radio', { name: 'Table' })).toHaveAttribute('aria-checked', 'true')
  })

  it('keeps the group reachable when value matches no enabled option', () => {
    render(<Harness initial={'graph' as View} />)
    expect(screen.getByRole('radio', { name: 'List' })).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(0)
  })
})
