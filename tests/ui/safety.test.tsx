// @vitest-environment jsdom
// I2 / I3: an error in a view never blanks the whole app, and leaving the page with unsaved work warns.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { AppErrorBoundary } from '../../src/ui/ErrorBoundary'
import { starterLibrary } from '../../src/starter/library'
import { registerView } from '../../src/ui/Shell'
import { newWorkspace } from '../../src/workspace/workspace'

function Broken(): never {
  throw new Error('boom')
}

const setup = () => {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(starterLibrary.model, starterLibrary.data)} />)
  return user
}
const navItem = (name: string) => within(screen.getByRole('list', { name: 'Tables' })).getByText(name).closest('li') as HTMLElement

let restore: () => void = () => {}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  restore()
  restore = () => {}
  vi.restoreAllMocks()
})

describe('error boundaries (I2)', () => {
  it('a view that throws shows a message in its tab and leaves the shell working', async () => {
    restore = registerView('table:datasheet', Broken)
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    expect(await screen.findByText('Something went wrong showing this document. Close it, and then open it again.')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Tables' })).toBeInTheDocument()
    // another document still opens, and the broken tab can be closed
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    expect(await screen.findByRole('grid', { name: 'Fields of tblMembers' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close tblBooks' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'tblBooks' })).toBeNull())
  })

  it('the top-level boundary shows a message instead of a blank page', () => {
    render(
      <AppErrorBoundary>
        <Broken />
      </AppErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Reload the page to start again.')
  })
})

describe('leaving the page (I3)', () => {
  const leave = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('warns only while there is unsaved work', async () => {
    const user = setup()
    expect(leave()).toBe(false)
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    const name = within(screen.getByRole('grid', { name: /Fields of/ })).getAllByRole('textbox', { name: 'Field Name' })[0]
    await user.type(name, 'Title')
    await user.tab()
    await waitFor(() => expect(leave()).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(leave()).toBe(false))
  })

  it('warns once the workspace has changed', async () => {
    const user = setup()
    await user.dblClick(navItem('tblMembers'))
    const grid = screen.getByRole('grid', { name: 'tblMembers' })
    const rows = within(grid).getAllByRole('row')
    await user.click(within(rows[rows.length - 1]).getAllByRole('gridcell')[1])
    await user.keyboard('Zoe{ArrowUp}')
    await waitFor(() => expect(leave()).toBe(true))
  })
})
