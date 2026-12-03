import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

function Toggle() {
  const [on, setOn] = useState(false)
  return (
    <button type="button" aria-pressed={on} onClick={() => setOn((value) => !value)}>
      {on ? 'On' : 'Off'}
    </button>
  )
}

describe('Testing Library + jsdom setup', () => {
  it('renders React, dispatches user events and provides jest-dom matchers', async () => {
    const user = userEvent.setup()
    render(<Toggle />)
    const button = screen.getByRole('button', { name: 'Off' })
    expect(button).toBeInTheDocument()
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await user.click(button)
    expect(screen.getByRole('button', { name: 'On' })).toHaveAttribute('aria-pressed', 'true')
  })
})
