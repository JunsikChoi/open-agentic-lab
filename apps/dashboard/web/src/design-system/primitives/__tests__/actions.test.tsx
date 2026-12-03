import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Button, ButtonGroup, IconButton, LinkButton, buttonClassName } from '../actions'

// jsdom replaces the global URL, so resolve the path from the module file path instead.
const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'actions.tsx'), 'utf8')

describe('ODS rules in actions.tsx', () => {
  it('uses no raw palette classes, hex colours or sub-12px font sizes', () => {
    expect(source).not.toMatch(
      /\b(?:bg|text|border|ring|from|to|via|fill|stroke|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/,
    )
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(source).not.toMatch(/text-\[(?:[0-9]|1[01])px\]/)
    expect(source.split('\n').length).toBeLessThanOrEqual(400)
  })
})

describe('Button', () => {
  it('defaults to type="button", secondary variant and md size', () => {
    render(<Button>Save</Button>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button).toHaveAttribute('data-variant', 'secondary')
    expect(button.className).toContain('min-h-[var(--btn-height-md)]')
    expect(button.className).toContain('rounded-[var(--btn-radius)]')
    expect(button.className).toContain('[@media(pointer:coarse)]:min-h-[var(--touch-coarse-min)]')
  })

  it('maps every variant and size to semantic token classes', () => {
    expect(buttonClassName('primary', 'sm')).toContain('bg-accent')
    expect(buttonClassName('primary', 'sm')).toContain('hover:bg-accent-hover')
    expect(buttonClassName('primary', 'sm')).toContain('text-on-accent')
    expect(buttonClassName('primary', 'sm')).toContain('min-h-[var(--btn-height-sm)]')
    expect(buttonClassName('danger', 'lg')).toContain('bg-intent-danger-solid')
    expect(buttonClassName('danger', 'lg')).toContain('min-h-[var(--btn-height-lg)]')
    expect(buttonClassName('outline')).toContain('border-border-strong')
    expect(buttonClassName('ghost')).toContain('bg-transparent')
  })

  it('honours an explicit submit type and forwards native attributes', async () => {
    const onClick = vi.fn()
    render(
      <Button type="submit" variant="primary" onClick={onClick} title="Submit form">
        Go
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Go' })
    expect(button).toHaveAttribute('type', 'submit')
    expect(button).toHaveAttribute('title', 'Submit form')
    await userEvent.setup().click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('loading disables the button, sets aria-busy and keeps the accessible name', async () => {
    const onClick = vi.fn()
    render(
      <Button loading onClick={onClick}>
        Running
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Running' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('button-spinner')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('Running').className).toContain('opacity-0')
    await userEvent.setup().click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('loading always wins over explicit aria-busy and disabled props', () => {
    render(
      <>
        <Button loading aria-busy={false} disabled={false}>
          Busy
        </Button>
        <Button aria-busy>Idle</Button>
      </>,
    )
    const busy = screen.getByRole('button', { name: 'Busy' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(busy).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Idle' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Idle' })).toBeEnabled()
  })

  it('renders decorative left and right icons hidden from assistive tech', () => {
    render(
      <Button leftIcon={<svg data-testid="l" />} rightIcon={<svg data-testid="r" />}>
        Export
      </Button>,
    )
    expect(screen.getByTestId('l').parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('r').parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute('aria-busy')
  })
})

describe('IconButton', () => {
  it('requires an accessible name and uses square touch-safe dimensions', () => {
    render(<IconButton aria-label="Close panel" icon={<svg />} />)
    const button = screen.getByRole('button', { name: 'Close panel' })
    expect(button).toHaveAttribute('type', 'button')
    expect(button.className).toContain('min-w-[var(--touch-desktop-min)]')
    expect(button.className).toContain('min-h-[var(--touch-desktop-min)]')
    expect(button.className).toContain('[@media(pointer:coarse)]:min-w-[var(--touch-coarse-min)]')
  })

  it('supports danger variant and sizes', () => {
    render(<IconButton aria-label="Delete" icon={<svg />} variant="danger" size="lg" />)
    const button = screen.getByRole('button', { name: 'Delete' })
    expect(button).toHaveAttribute('data-variant', 'danger')
    expect(button.className).toContain('min-w-[var(--btn-height-lg)]')
  })
})

describe('ButtonGroup', () => {
  it('renders a labelled group, spaced by default', () => {
    render(
      <ButtonGroup aria-label="View mode">
        <Button>A</Button>
        <Button>B</Button>
      </ButtonGroup>,
    )
    const group = screen.getByRole('group', { name: 'View mode' })
    expect(group).toHaveAttribute('data-attached', 'false')
    expect(group.className).toContain('gap-2')
  })

  it('attached mode joins buttons edge to edge', () => {
    render(
      <ButtonGroup attached aria-label="Zoom">
        <Button>-</Button>
        <Button>+</Button>
      </ButtonGroup>,
    )
    const group = screen.getByRole('group', { name: 'Zoom' })
    expect(group).toHaveAttribute('data-attached', 'true')
    expect(group.className).toContain('[&>*]:rounded-none')
  })
})

describe('LinkButton', () => {
  it('renders an internal router link with button styling', () => {
    render(
      <MemoryRouter>
        <LinkButton to="/projects" variant="primary">
          Projects
        </LinkButton>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Projects' })
    expect(link).toHaveAttribute('href', '/projects')
    expect(link).not.toHaveAttribute('target')
    expect(link.className).toContain('bg-accent')
  })

  it('opens absolute external URLs in a new tab with a safe rel', () => {
    render(<LinkButton href="https://example.org/docs">Docs</LinkButton>)
    const link = screen.getByRole('link', { name: 'Docs' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('data-variant', 'secondary')
  })

  it('keeps relative hrefs in the same tab unless external is forced', () => {
    render(
      <>
        <LinkButton href="/api/export.json">Local</LinkButton>
        <LinkButton href="/files/x" external>
          Forced
        </LinkButton>
      </>,
    )
    expect(screen.getByRole('link', { name: 'Local' })).not.toHaveAttribute('target')
    expect(screen.getByRole('link', { name: 'Forced' })).toHaveAttribute('rel', 'noopener noreferrer')
  })
})
