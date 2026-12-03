import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Drawer, Modal, useFocusTrap } from '../overlay'
import type { ModalProps } from '../overlay'

afterEach(() => {
  document.body.style.overflow = ''
})

function ModalHarness(props: Partial<ModalProps> & { onClosed?: () => void }) {
  const { onClosed, ...rest } = props
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button">Behind</button>
      <Modal
        title="Edit record"
        subtitle="Draft only"
        footer={<button type="button">Save</button>}
        {...rest}
        open={open}
        onClose={() => {
          onClosed?.()
          setOpen(false)
        }}
      >
        <input aria-label="Name" />
        <button type="button" disabled>
          Disabled
        </button>
        <div hidden>
          <button type="button">Hidden</button>
        </div>
        <div style={{ display: 'none' }}>
          <button type="button">Not displayed</button>
        </div>
        <button type="button" tabIndex={-1}>
          Skipped
        </button>
      </Modal>
    </>
  )
}

const button = (name: string) => screen.getByRole('button', { name })
const backdropOf = (dialog: HTMLElement) => dialog.parentElement as HTMLElement

// The container stays mounted, so only the `active` flag drives the trap.
function ToggleHarness() {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  useFocusTrap(ref, active, () => setActive(false))
  return (
    <>
      <button type="button" onClick={() => setActive(true)}>
        Activate
      </button>
      <div ref={ref} tabIndex={-1}>
        <button type="button" data-autofocus>
          Primary
        </button>
        <button type="button">Secondary</button>
      </div>
    </>
  )
}

describe('useFocusTrap', () => {
  it('follows the active flag and starts from the initial target on every activation', async () => {
    document.body.style.overflow = 'clip'
    const user = userEvent.setup()
    render(<ToggleHarness />)
    expect(document.body.style.overflow).toBe('clip')
    for (let round = 0; round < 2; round += 1) {
      await user.click(button('Activate'))
      expect(button('Primary')).toHaveFocus()
      expect(document.body.style.overflow).toBe('hidden')
      await user.tab()
      expect(button('Secondary')).toHaveFocus()
      await user.tab()
      expect(button('Primary')).toHaveFocus()
      await user.tab({ shift: true })
      expect(button('Secondary')).toHaveFocus()
      await user.keyboard('{Escape}')
      expect(button('Activate')).toHaveFocus()
      expect(document.body.style.overflow).toBe('clip')
    }
  })
})

describe('Modal', () => {
  it('exposes a labelled, described modal dialog and focuses the first field', async () => {
    const user = userEvent.setup()
    render(<ModalHarness />)
    await user.click(button('Open'))
    const dialog = screen.getByRole('dialog', { name: 'Edit record' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Draft only')
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  })

  it('wraps Tab and Shift+Tab over visible, enabled elements only', async () => {
    const user = userEvent.setup()
    render(<ModalHarness />)
    await user.click(button('Open'))
    const input = screen.getByRole('textbox', { name: 'Name' })
    await user.tab()
    expect(button('Save')).toHaveFocus()
    await user.tab()
    expect(button('Close')).toHaveFocus()
    await user.tab()
    expect(input).toHaveFocus()
    await user.tab({ shift: true })
    expect(button('Close')).toHaveFocus()
    await user.tab({ shift: true })
    expect(button('Save')).toHaveFocus()
  })

  it('keeps focus inside when it sits on the dialog itself or is moved behind it', async () => {
    const user = userEvent.setup()
    render(<ModalHarness />)
    await user.click(button('Open'))
    screen.getByRole('dialog').focus()
    await user.tab({ shift: true })
    expect(button('Save')).toHaveFocus()
    button('Behind').focus()
    expect(button('Save')).toHaveFocus()
  })

  it('closes on Escape, restores focus and restores the previous body overflow', async () => {
    document.body.style.overflow = 'scroll'
    const user = userEvent.setup()
    render(<ModalHarness />)
    await user.click(button('Open'))
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button('Open')).toHaveFocus()
    expect(document.body.style.overflow).toBe('scroll')
  })

  it('restores focus and the scroll lock on unmount, also with autoFocus under StrictMode', () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const view = render(
      <StrictMode>
        <Modal open title="Auto" onClose={() => {}}>
          <input aria-label="First" />
          <input aria-label="Second" autoFocus />
        </Modal>
      </StrictMode>,
    )
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus()
    view.unmount()
    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
    opener.remove()
  })

  it('does not move focus when it re-renders with a new onClose', () => {
    const view = render(
      <Modal open title="Stable" onClose={() => {}}>
        <input aria-label="First" />
        <input aria-label="Second" />
      </Modal>,
    )
    screen.getByRole('textbox', { name: 'Second' }).focus()
    view.rerender(
      <Modal open title="Stable" onClose={() => {}}>
        <input aria-label="First" />
        <input aria-label="Second" />
      </Modal>,
    )
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus()
  })

  it('closes from the close button and the backdrop, but not from a drag that began inside', async () => {
    const user = userEvent.setup()
    const onClosed = vi.fn()
    render(<ModalHarness onClosed={onClosed} />)
    await user.click(button('Open'))
    const dialog = screen.getByRole('dialog')
    fireEvent.mouseDown(dialog)
    fireEvent.click(backdropOf(dialog))
    await user.click(dialog)
    expect(onClosed).not.toHaveBeenCalled()
    await user.click(backdropOf(dialog))
    expect(onClosed).toHaveBeenCalledTimes(1)
    await user.click(button('Open'))
    await user.click(button('Close'))
    expect(onClosed).toHaveBeenCalledTimes(2)
  })

  it('honours closeOnBackdrop={false} and closeOnEscape={false}', async () => {
    const user = userEvent.setup()
    const onClosed = vi.fn()
    render(<ModalHarness onClosed={onClosed} closeOnBackdrop={false} closeOnEscape={false} />)
    await user.click(button('Open'))
    await user.click(backdropOf(screen.getByRole('dialog')))
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(onClosed).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

function GateHarness({ onConfirm, loading = false }: { onConfirm: () => void; loading?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Evaluate
      </button>
      <ConfirmDialog
        open={open}
        tone="holdout"
        title="Run holdout"
        requireCheckLabel="I understand this runs once"
        confirmLabel="Run once"
        cancelLabel="Cancel"
        confirmLoading={loading}
        onConfirm={onConfirm}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

describe('ConfirmDialog', () => {
  it('keeps Confirm disabled until the checkbox is ticked and forgets the tick on reopen', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<GateHarness onConfirm={onConfirm} />)
    await user.click(button('Evaluate'))
    expect(button('Cancel')).toHaveFocus()
    expect(screen.getByText(/LOCKED HOLDOUT/)).toBeInTheDocument()
    expect(button('Run once')).toBeDisabled()
    await user.click(button('Run once'))
    expect(onConfirm).not.toHaveBeenCalled()
    const checkbox = screen.getByRole('checkbox', { name: 'I understand this runs once' })
    await user.click(checkbox)
    expect(checkbox).toHaveFocus()
    expect(button('Run once')).toBeEnabled()
    await user.click(checkbox)
    expect(button('Run once')).toBeDisabled()
    await user.click(checkbox)
    await user.dblClick(button('Run once'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await user.click(button('Cancel'))
    expect(button('Evaluate')).toHaveFocus()
    await user.click(button('Evaluate'))
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(button('Run once')).toBeDisabled()
  })

  it('blocks confirmation and every dismissal while loading', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<GateHarness onConfirm={onConfirm} loading />)
    await user.click(button('Evaluate'))
    expect(button('Run once')).toBeDisabled()
    expect(button('Run once')).toHaveAttribute('aria-busy', 'true')
    expect(button('Cancel')).toBeDisabled()
    expect(button('Close')).toBeDisabled()
    await user.keyboard('{Escape}')
    await user.click(backdropOf(screen.getByRole('dialog')))
    await user.tab()
    expect(screen.getByRole('dialog')).toHaveFocus()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('confirms without a checkbox when no gate label is given', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmDialog open title="Export" confirmLabel="Approve" cancelLabel="Cancel" onConfirm={onConfirm} onClose={() => {}} />)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(button('Approve'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})

function DrawerHarness() {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Inspect
      </button>
      <Drawer open={open} side="left" title="Inspector" onClose={() => setOpen(false)}>
        <button type="button" onClick={() => setConfirm(true)}>
          Discard
        </button>
        <ConfirmDialog
          open={confirm}
          tone="danger"
          title="Discard draft?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={() => {
            setConfirm(false)
            setOpen(false)
          }}
          onClose={() => setConfirm(false)}
        />
      </Drawer>
    </>
  )
}

describe('Drawer', () => {
  it('is a modal dialog with a focus trap that closes on Escape and backdrop', async () => {
    const user = userEvent.setup()
    render(<DrawerHarness />)
    await user.click(button('Inspect'))
    const dialog = screen.getByRole('dialog', { name: 'Inspector' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
    await user.tab()
    expect(button('Close')).toHaveFocus()
    await user.tab()
    expect(button('Discard')).toHaveFocus()
    await user.tab()
    expect(button('Close')).toHaveFocus()
    await user.tab({ shift: true })
    expect(button('Discard')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button('Inspect')).toHaveFocus()
    await user.click(button('Inspect'))
    await user.click(backdropOf(screen.getByRole('dialog')))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('handles a nested dialog: Escape closes only the top one and the lock persists', async () => {
    document.body.style.overflow = 'auto'
    const user = userEvent.setup()
    render(<DrawerHarness />)
    await user.click(button('Inspect'))
    await user.click(button('Discard'))
    expect(button('No')).toHaveFocus()
    await user.tab()
    await user.tab()
    await user.tab()
    expect(button('No')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Discard draft?' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Inspector' })).toBeInTheDocument()
    expect(button('Discard')).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(button('Inspect')).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('returns focus to the original opener when both layers close together', async () => {
    const user = userEvent.setup()
    render(<DrawerHarness />)
    await user.click(button('Inspect'))
    await user.click(button('Discard'))
    await user.click(button('Yes'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button('Inspect')).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })
})
