// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Tour } from '../../src/tour'
import type { TourStep } from '../../src/tour/types'

const GRACE = 30

function Harness({ steps, onClose = () => {}, children }: { steps: TourStep[]; onClose?: (r: string) => void; children?: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <button>Opener</button>
      {children}
      {open && (
        <Tour
          steps={steps}
          grace={GRACE}
          onClose={(r) => {
            onClose(r)
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}

const card = () => screen.getByRole('region', { name: 'Walkthrough' })
const stepText = () => card().textContent ?? ''
const click = (name: string): TourStep => ({ id: name, target: { role: 'button', name }, text: `Click ${name}` })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Tour: the card', () => {
  it('names the step, announces politely and takes focus; focus goes back to the opener when it closes', async () => {
    const user = userEvent.setup()
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<Harness steps={[click('Alpha'), click('Beta')]}><button>Alpha</button></Harness>)
    expect(stepText()).toContain('Step 1 of 2')
    expect(card()).toHaveFocus()
    expect(card().querySelector('[aria-live="polite"]')).toHaveTextContent('Click Alpha')
    await user.keyboard('{Tab}')
    expect(card()).not.toHaveFocus() // Tab is never trapped or swallowed
    unmount()
    expect(opener).toHaveFocus()
    opener.remove()
  })

  it('does not take the keyboard: Tab is not prevented and the layer ignores the mouse', () => {
    render(<Harness steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    const tab = fireEvent.keyDown(card(), { key: 'Tab' })
    expect(tab).toBe(true)
    expect(document.querySelector('.tour-layer')).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows the text to type and **bold** words', () => {
    render(
      <Harness steps={[{ id: 's', target: { role: 'textbox', name: 'Name' }, text: 'Type **tblX**', typed: 'tblX' }]}>
        <input aria-label="Name" />
      </Harness>,
    )
    expect(card().querySelector('strong')).toHaveTextContent('tblX')
    expect(card().querySelector('kbd')).toHaveTextContent('tblX')
  })
})

describe('Tour: advancing', () => {
  it('moves on when the pupil clicks the target, and not for a click elsewhere', async () => {
    const user = userEvent.setup()
    render(<Harness steps={[click('Alpha'), click('Beta')]}><button>Alpha</button><button>Beta</button><button>Other</button></Harness>)
    await user.click(screen.getByRole('button', { name: 'Other' }))
    expect(stepText()).toContain('Step 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Alpha' }))
    await waitFor(() => expect(stepText()).toContain('Step 2 of 2'))
    // The click went through to the app as normal.
  })

  it('does not stop the click reaching the app', async () => {
    const user = userEvent.setup()
    const seen = vi.fn()
    render(<Harness steps={[click('Alpha')]}><button onClick={seen}>Alpha</button></Harness>)
    await user.click(screen.getByRole('button', { name: 'Alpha' }))
    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('right-click and double-click steps wait for that kind of click', async () => {
    const user = userEvent.setup()
    render(
      <Harness
        steps={[
          { id: 'r', target: { role: 'button', name: 'Alpha' }, text: 'Right-click', advance: { on: 'rightClick' } },
          { id: 'd', target: { role: 'button', name: 'Beta' }, text: 'Double-click', advance: { on: 'doubleClick' } },
          click('Gamma'),
        ]}
      >
        <button>Alpha</button>
        <button>Beta</button>
        <button>Gamma</button>
      </Harness>,
    )
    await user.click(screen.getByRole('button', { name: 'Alpha' }))
    expect(stepText()).toContain('Step 1 of 3')
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Alpha' }))
    await waitFor(() => expect(stepText()).toContain('Step 2 of 3'))
    await user.click(screen.getByRole('button', { name: 'Beta' }))
    expect(stepText()).toContain('Step 2 of 3')
    await user.dblClick(screen.getByRole('button', { name: 'Beta' }))
    await waitFor(() => expect(stepText()).toContain('Step 3 of 3'))
  })

  it('an input step moves on when the box holds the typed text (any case)', async () => {
    const user = userEvent.setup()
    render(
      <Harness steps={[{ id: 'i', target: { role: 'textbox', name: 'Name' }, text: 'Type', advance: { on: 'input', equals: 'tblAuthors' } }, click('Alpha')]}>
        <input aria-label="Name" />
        <button>Alpha</button>
      </Harness>,
    )
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'tblAuth')
    expect(stepText()).toContain('Step 1 of 2')
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'ORS')
    await waitFor(() => expect(stepText()).toContain('Step 2 of 2'))
  })

  it('a "when" step moves on as soon as the screen shows it', async () => {
    function Dialogless() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && <div role="dialog" aria-label="Show Table" />}
        </>
      )
    }
    const user = userEvent.setup()
    render(
      <Harness
        steps={[
          { id: 'w', target: { role: 'button', name: 'Open' }, text: 'Open it', advance: { on: 'when', condition: { target: { role: 'dialog', name: 'Show Table' }, is: 'visible' } } },
          { id: 'n', text: 'Done here', advance: { on: 'next' } },
        ]}
      >
        <Dialogless />
      </Harness>,
    )
    expect(stepText()).toContain('Step 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(stepText()).toContain('Step 2 of 2'))
  })

  it('skips a step that is already done (skipIf) but not when going Back to it', async () => {
    const user = userEvent.setup()
    const create = { role: 'tab', name: 'Create' }
    render(
      <Harness steps={[click('Alpha'), { id: 'tab', target: create, text: 'Click Create', skipIf: { target: create, is: 'selected' } }, click('Beta')]}>
        <button>Alpha</button>
        <div role="tab" aria-selected="true">Create</div>
        <button>Beta</button>
      </Harness>,
    )
    await user.click(screen.getByRole('button', { name: 'Alpha' }))
    await waitFor(() => expect(stepText()).toContain('Step 3 of 3'))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(stepText()).toContain('Step 2 of 3'))
    await new Promise((r) => setTimeout(r, 80))
    expect(stepText()).toContain('Step 2 of 3') // not skipped again
  })

  it('Back to a step that is already true does not bounce forward again', async () => {
    const user = userEvent.setup()
    render(
      <Harness
        steps={[
          { id: 'i', target: { role: 'textbox', name: 'Name' }, text: 'Type', advance: { on: 'input', equals: 'x' } },
          { id: 'n', text: 'Note', advance: { on: 'next' } },
        ]}
      >
        <input aria-label="Name" defaultValue="x" />
      </Harness>,
    )
    await waitFor(() => expect(stepText()).toContain('Step 2 of 2')) // already typed: moves straight on
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await new Promise((r) => setTimeout(r, 80))
    expect(stepText()).toContain('Step 1 of 2')
    await user.clear(screen.getByRole('textbox', { name: 'Name' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'x')
    await waitFor(() => expect(stepText()).toContain('Step 2 of 2'))
  })
})

describe('Tour: buttons, finishing and Esc', () => {
  it('Next / Skip step and Back always work; the last step ends in a finished card', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<Harness onClose={onClose} steps={[click('Nothing here'), { id: 'n', text: 'A note', advance: { on: 'next' } }]} />)
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Skip step' }))
    expect(stepText()).toContain('Step 2 of 2')
    expect(screen.queryByRole('button', { name: 'Skip step' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(stepText()).toContain('Step 1 of 2')
    await user.click(screen.getByRole('button', { name: 'Skip step' }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(stepText()).toContain('That is the walkthrough')
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledWith('finished')
  })

  it('the Close button and Esc close it; Esc used by something else in the app does not', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<Harness onClose={onClose} steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    const handled = (e: KeyboardEvent) => e.preventDefault()
    document.addEventListener('keydown', handled)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Alpha' }), { key: 'Escape' })
    document.removeEventListener('keydown', handled)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Alpha' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledWith('closed')
    expect(screen.queryByRole('region', { name: 'Walkthrough' })).toBeNull()

    onClose.mockClear()
    render(<Harness onClose={onClose} steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    await user.click(screen.getByRole('button', { name: 'Close walkthrough' }))
    expect(onClose).toHaveBeenCalledWith('closed')
  })
})

describe('Tour: the ring and a missing target', () => {
  const rectOf = (top: number, left: number, width: number, height: number) =>
    ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

  it('puts the ring round the target (a little bigger) and follows it when it moves', async () => {
    render(<Harness steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    const alpha = screen.getByRole('button', { name: 'Alpha' })
    const spy = vi.spyOn(alpha, 'getBoundingClientRect').mockReturnValue(rectOf(100, 200, 80, 30))
    await waitFor(() => expect(screen.getByTestId('tour-ring')).toHaveStyle({ top: '96px', left: '196px', width: '88px', height: '38px' }))
    spy.mockReturnValue(rectOf(300, 400, 80, 30)) // a ribbon tab change, a resize, a scroll…
    await waitFor(() => expect(screen.getByTestId('tour-ring')).toHaveStyle({ top: '296px', left: '396px' }))
    expect(screen.getByTestId('tour-hole')).toBeInTheDocument()
  })

  it('says so when the target is not on screen, shows no ring, and carries on when it appears', async () => {
    function Late() {
      const [on, setOn] = useState(false)
      return (
        <>
          <button onClick={() => setOn(true)}>Reveal</button>
          {on && <button>Alpha</button>}
        </>
      )
    }
    const user = userEvent.setup()
    render(<Harness steps={[{ ...click('Alpha'), missing: 'Press Reveal first.' }]}><Late /></Harness>)
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'missing'))
    expect(stepText()).toContain('Press Reveal first.')
    expect(screen.queryByTestId('tour-ring')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Reveal' }))
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'ready'))
    expect(stepText()).not.toContain('Press Reveal first.')
    expect(screen.getByTestId('tour-ring')).toBeInTheDocument()
  })

  it('uses a general message when the step has none, and the buttons still work', async () => {
    const user = userEvent.setup()
    render(<Harness steps={[click('Nowhere'), { id: 'n', text: 'Next one', advance: { on: 'next' } }]} />)
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'missing'))
    expect(stepText()).toContain('not on the screen')
    await user.click(screen.getByRole('button', { name: 'Skip step' }))
    expect(stepText()).toContain('Step 2 of 2')
  })

  it('ignores a target in a hidden document tab', async () => {
    render(
      <Harness steps={[click('Save')]}>
        <div role="tabpanel" hidden>
          <button>Save</button>
        </div>
      </Harness>,
    )
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'missing'))
  })

  it('a note step with no target shows no ring', async () => {
    render(<Harness steps={[{ id: 'n', text: 'Just a note', advance: { on: 'next' } }]} />)
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'ready'))
    expect(screen.queryByTestId('tour-ring')).toBeNull()
  })
})

describe('Tour: reduced motion', () => {
  const mockMotion = (reduce: boolean) => {
    const listeners: (() => void)[] = []
    const mql = { matches: reduce, addEventListener: (_: string, f: () => void) => listeners.push(f), removeEventListener: () => {} }
    vi.stubGlobal('matchMedia', () => mql)
    return { change: (v: boolean) => { mql.matches = v; listeners.forEach((f) => f()) } }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('animates only when the pupil has not asked for less motion', () => {
    mockMotion(false)
    const { unmount } = render(<Harness steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    expect(document.querySelector('.tour-layer')).toHaveClass('tour-animate')
    unmount()
    mockMotion(true)
    render(<Harness steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    expect(document.querySelector('.tour-layer')).not.toHaveClass('tour-animate')
    expect(document.querySelector('.tour-layer')).toHaveAttribute('data-reduced-motion', 'true')
  })

  it('follows a change of the setting while open', () => {
    const m = mockMotion(false)
    render(<Harness steps={[click('Alpha')]}><button>Alpha</button></Harness>)
    expect(document.querySelector('.tour-layer')).toHaveClass('tour-animate')
    act(() => m.change(true))
    expect(document.querySelector('.tour-layer')).not.toHaveClass('tour-animate')
  })
})
