import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useRef, useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Drawer, Modal, useFocusTrap, type ConfirmDialogProps, type ModalProps } from '../overlay'

afterEach(() => void (document.body.style.overflow = ''))

const button = (name: string) => screen.getByRole('button', { name })
const backdropOf = (dialog: HTMLElement) => dialog.parentElement as HTMLElement

function setup(ui: ReactElement) {
  const user = userEvent.setup()
  render(ui)
  return user
}

async function tabThrough(user: ReturnType<typeof userEvent.setup>, names: string[], shift = false) {
  for (const name of names) {
    await user.tab({ shift })
    expect(button(name)).toHaveFocus()
  }
}

function ModalHarness({ onClosed, ...rest }: Partial<ModalProps> & { onClosed?: () => void }) {
  const [open, setOpen] = useState(false)
  const close = () => (onClosed?.(), setOpen(false))
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <button>Behind</button>
      <Modal title="Edit record" subtitle="Draft only" footer={<button>Save</button>} {...rest} open={open} onClose={close}>
        <input aria-label="Name" />
        <button disabled>Disabled</button>
        <div hidden><button>Hidden</button></div>
        <div style={{ display: 'none' }}><button>Not displayed</button></div>
        <button tabIndex={-1}>Skipped</button>
      </Modal>
    </>
  )
}

async function openModal(props: Parameters<typeof ModalHarness>[0] = {}) {
  const user = setup(<ModalHarness {...props} />)
  await user.click(button('Open'))
  return user
}

function ToggleHarness() { // stays mounted: only the `active` flag drives the trap
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  useFocusTrap(ref, active, () => setActive(false))
  return (
    <>
      <button onClick={() => setActive(true)}>Activate</button>
      <div ref={ref} tabIndex={-1}>
        <button data-autofocus>Primary</button>
        <button>Secondary</button>
      </div>
    </>
  )
}

describe('useFocusTrap', () => {
  it('follows the active flag and starts from the initial target on every activation', async () => {
    document.body.style.overflow = 'clip'
    const user = setup(<ToggleHarness />)
    expect(document.body.style.overflow).toBe('clip')
    for (let round = 0; round < 2; round += 1) {
      await user.click(button('Activate'))
      expect(button('Primary')).toHaveFocus()
      expect(document.body.style.overflow).toBe('hidden')
      await tabThrough(user, ['Secondary', 'Primary'])
      await tabThrough(user, ['Secondary'], true)
      await user.keyboard('{Escape}')
      expect(button('Activate')).toHaveFocus()
      expect(document.body.style.overflow).toBe('clip')
    }
  })
})

describe('Modal', () => {
  it('is a labelled modal that traps focus over usable elements and restores everything on Escape', async () => {
    document.body.style.overflow = 'scroll'
    const user = await openModal()
    const dialog = screen.getByRole('dialog', { name: 'Edit record' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Draft only')
    const input = screen.getByRole('textbox', { name: 'Name' })
    expect(input).toHaveFocus()
    await tabThrough(user, ['Save', 'Close'])
    await user.tab()
    expect(input).toHaveFocus()
    await tabThrough(user, ['Close', 'Save'], true)
    dialog.focus()
    await tabThrough(user, ['Save'], true)
    button('Behind').focus()
    expect(button('Save')).toHaveFocus()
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
        <Modal open title="Auto" onClose={() => {}}><input aria-label="First" /><input aria-label="Second" autoFocus /></Modal>
      </StrictMode>,
    )
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus()
    view.unmount()
    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
    opener.remove()
  })

  it('does not move focus when it re-renders with a new onClose', () => {
    const modal = () => <Modal open title="Stable" onClose={() => {}}><input aria-label="First" /><input aria-label="Second" /></Modal>
    const view = render(modal())
    screen.getByRole('textbox', { name: 'Second' }).focus()
    view.rerender(modal())
    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus()
  })

  it('closes from the close button and the backdrop, but not from a drag that began inside', async () => {
    const onClosed = vi.fn()
    const user = await openModal({ onClosed })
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
    const onClosed = vi.fn()
    const user = await openModal({ onClosed, closeOnBackdrop: false, closeOnEscape: false })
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
      <button onClick={() => setOpen(true)}>Evaluate</button>
      <ConfirmDialog open={open} tone="holdout" title="Run holdout" requireCheckLabel="I understand this runs once"
        confirmLabel="Run once" cancelLabel="Cancel" confirmLoading={loading} onConfirm={onConfirm} onClose={() => setOpen(false)} />
    </>
  )
}

function deferred() {
  let resolve = () => {}
  return { promise: new Promise<void>((done) => (resolve = done)), resolve: () => resolve() }
}

function approval(onConfirm: ConfirmDialogProps['onConfirm'], extra: Partial<ConfirmDialogProps> = {}) {
  return <ConfirmDialog open title="Export" confirmLabel="Approve" cancelLabel="Cancel" onClose={() => {}} {...extra} onConfirm={onConfirm} />
}

const approve = () => act(async () => void fireEvent.click(button('Approve'))) // `detail` 0: not a double click

describe('ConfirmDialog', () => {
  it('keeps Confirm disabled until the checkbox is ticked and forgets the tick on reopen', async () => {
    const onConfirm = vi.fn()
    const user = setup(<GateHarness onConfirm={onConfirm} />)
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
    const onConfirm = vi.fn()
    const user = setup(<GateHarness onConfirm={onConfirm} loading />)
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

  it('runs an async onConfirm once until it settles, even without confirmLoading', async () => {
    const run = deferred()
    const onConfirm = vi.fn(() => run.promise)
    const user = setup(approval(onConfirm))
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    button('Approve').focus()
    await user.keyboard('{Enter}{Enter}')
    await approve()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await act(async () => run.resolve())
    await approve()
    expect(onConfirm).toHaveBeenCalledTimes(2)
  })

  it('contains rejections and sync throws, reports them and allows a retry', async () => {
    const failure = new Error('write refused')
    const fail = () => { throw failure }
    const onConfirm = vi.fn().mockRejectedValueOnce(failure).mockImplementationOnce(fail).mockRejectedValue(failure)
    const onError = vi.fn()
    const view = render(approval(onConfirm, { onError }))
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await approve()
      expect(onConfirm).toHaveBeenCalledTimes(attempt)
      expect(onError).toHaveBeenNthCalledWith(attempt, failure)
    }
    // Neither a missing nor a throwing onError may leak: Vitest fails the run on unhandled rejections.
    for (const handler of [undefined, fail]) {
      view.rerender(approval(onConfirm, { onError: handler }))
      await approve()
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(onConfirm).toHaveBeenCalledTimes(5)
  })

  it('keeps the single-flight guard active across close and reopen until the in-flight run settles', async () => {
    const first = deferred()
    const second = deferred()
    const onConfirm = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = render(approval(onConfirm))
    await approve()
    view.rerender(approval(onConfirm, { open: false }))
    view.rerender(approval(onConfirm))
    await approve()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await act(async () => first.resolve())
    await approve()
    expect(onConfirm).toHaveBeenCalledTimes(2)
    await act(async () => second.resolve())
  })
})

function DrawerHarness() {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const discard = () => (setConfirm(false), setOpen(false))
  return (
    <>
      <button onClick={() => setOpen(true)}>Inspect</button>
      <Drawer open={open} side="left" title="Inspector" onClose={() => setOpen(false)}>
        <button onClick={() => setConfirm(true)}>Discard</button>
        <ConfirmDialog open={confirm} tone="danger" title="Discard draft?" confirmLabel="Yes" cancelLabel="No"
          onConfirm={discard} onClose={() => setConfirm(false)} />
      </Drawer>
    </>
  )
}

async function openDrawer(nested = false) {
  const user = setup(<DrawerHarness />)
  await user.click(button('Inspect'))
  if (nested) await user.click(button('Discard'))
  return user
}

describe('Drawer', () => {
  it('is a modal dialog with a focus trap that closes on Escape and backdrop', async () => {
    const user = await openDrawer()
    const dialog = screen.getByRole('dialog', { name: 'Inspector' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
    await tabThrough(user, ['Close', 'Discard', 'Close'])
    await tabThrough(user, ['Discard'], true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button('Inspect')).toHaveFocus()
    await user.click(button('Inspect'))
    await user.click(backdropOf(screen.getByRole('dialog')))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('handles a nested dialog: Escape closes only the top one and the lock persists', async () => {
    document.body.style.overflow = 'auto'
    const user = await openDrawer(true)
    expect(button('No')).toHaveFocus()
    await tabThrough(user, ['Yes'])
    await user.tab() // the confirm's close button, whose name the drawer's shares
    await tabThrough(user, ['No'])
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
    await (await openDrawer(true)).click(button('Yes'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button('Inspect')).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })
})

const spoilers: [string, (element: HTMLElement) => void][] = [
  ['disabled', (element) => element.setAttribute('disabled', '')],
  ['hidden', (element) => element.setAttribute('hidden', '')],
  ['inert', (element) => element.setAttribute('inert', '')],
  ['not displayed', (element) => (element.style.display = 'none')],
]

function renderOverBackground(closeDisabled = false) {
  render(<><button>Behind</button><Modal open title="Recover" closeDisabled={closeDisabled} onClose={() => {}}><button>Save</button></Modal></>)
  screen.getByText('Save').focus()
  return screen.getByText('Save')
}

describe('focus order and recovery', () => {
  it('walks positive tabindex ascending (ties in DOM order), then the rest, in both directions', async () => {
    const user = setup(
      <>
        <button>Behind</button>
        <Modal open title="Order" onClose={() => {}}>
          <button>Plain</button><button tabIndex={2}>Two</button><button tabIndex={1}>One A</button>
          <button tabIndex={0}>Zero</button><button tabIndex={1}>One B</button>
          <span tabIndex={-1}>Note</span><button>Tail</button>
        </Modal>
      </>,
    )
    const order = ['One A', 'One B', 'Two', 'Close', 'Plain', 'Zero', 'Tail']
    await tabThrough(user, [...order, order[0]])
    await tabThrough(user, [...order].reverse(), true)
    screen.getByText('Note').focus()
    await tabThrough(user, ['Tail'])
  })

  it.each(spoilers)('never recovers stray focus onto a control that became %s', (_, spoil) => {
    spoil(renderOverBackground())
    screen.getByText('Behind').focus()
    expect(button('Close')).toHaveFocus()
  })

  it('falls back to the dialog itself when nothing inside can take focus', () => {
    renderOverBackground(true).setAttribute('disabled', '')
    screen.getByText('Behind').focus()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })
  it.each(spoilers)('returns focus into the parent dialog when the opener became %s', async (_, spoil) => {
    const user = await openDrawer(true)
    spoil(screen.getByText('Discard'))
    await user.keyboard('{Escape}')
    expect(button('Close')).toHaveFocus()
  })

  it('falls back to a visible #main-content or plain <main> when top-level opener is hidden, skipping inert traps', () => {
    const hiddenMain = Object.assign(document.body.appendChild(document.createElement('main')), { hidden: true })
    const plainMain = document.body.appendChild(document.createElement('main'))
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const view = render(<Modal open title="Gone" onClose={() => {}}><button>Inner</button></Modal>)
    screen.getByRole('dialog').setAttribute('inert', '')
    opener.focus()
    expect(button('Inner')).not.toHaveFocus()
    opener.setAttribute('hidden', '')
    view.unmount()
    expect(opener).not.toHaveFocus()
    expect(plainMain).toHaveFocus()
    hiddenMain.remove(); plainMain.remove(); opener.remove()
  })
})
