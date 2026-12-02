// @vitest-environment jsdom
// The extension points later views plug into: the view registry, contextual ribbon groups,
// doc handlers (save on close, check before switching view), op-queue errors, and that every
// open document's view stays mounted.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp } from '../../src/app/store'
import { starterLibrary } from '../../src/starter/library'
import { registerView, type ViewProps } from '../../src/ui/Shell'
import { useDocHandlers, useRibbonGroups } from '../../src/ui/viewHost'
import { createTable, newWorkspace } from '../../src/workspace/workspace'

let clicks: string[] = []
let saves: string[] = []
let switches: string[] = []
let saveOk = true
let allowSwitch = true
let commits: string[] = []
let allowCommit = true

function StubView({ doc }: ViewProps) {
  const { run, dispatch } = useApp()
  const [text, setText] = useState('')
  const name = doc.kind === 'relationships' ? 'Relationships' : doc.name
  useRibbonGroups(doc.id, [
    {
      id: 'stub',
      label: 'Stub Tools',
      tab: 'Stub Design',
      commands: [{ id: 'go', label: `Stub ${name}`, onClick: () => clicks.push(`${name}:${text}`) }],
    },
  ])
  useDocHandlers(doc.id, {
    onSave: () => {
      saves.push(name)
      return saveOk
    },
    canSwitchView: (v) => {
      switches.push(v)
      return allowSwitch
    },
    commit: async () => {
      commits.push(name)
      return allowCommit
    },
  })
  return (
    <div>
      <input
        aria-label={`Stub input ${name}`}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          // A new table's draft really changes, so closing it asks (an untouched one closes silently).
          if (doc.kind === 'table' && doc.draft) {
            const draft = { ...doc.draft, fields: [{ name: e.target.value, type: 'ShortText' as const }] }
            dispatch({ type: 'setDraft', id: doc.id, draft })
          }
        }}
      />
      <button type="button" onClick={() => void run(() => ({ ok: false, message: 'Stub failure.' }))}>
        Fail
      </button>
      <button
        type="button"
        onClick={() => void run((ws) => createTable(ws, { name: 'tblStub', fields: [], primaryKey: [] }))}
      >
        Succeed
      </button>
    </div>
  )
}

/** A different component for design view, so switching view remounts it. */
function StubDesignView(props: ViewProps) {
  return <StubView {...props} />
}

let restore: (() => void)[] = []
beforeEach(() => {
  clicks = []
  saves = []
  switches = []
  saveOk = true
  allowSwitch = true
  commits = []
  allowCommit = true
  restore = [registerView('table:datasheet', StubView), registerView('table:design', StubDesignView)]
})
afterEach(() => restore.forEach((r) => r()))

function setup() {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(starterLibrary.model, starterLibrary.data)} />)
  return user
}
const navItem = (name: string) =>
  within(screen.getByRole('list', { name: 'Tables' })).getByText(name).closest('li') as HTMLElement
const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement

describe('view registry and hooks', () => {
  it('a registered view is used, and its contextual tab appears and is selected', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    expect(screen.getByRole('textbox', { name: 'Stub input tblBooks' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Stub Design' })).toHaveAttribute('aria-selected', 'true')
    expect(within(ribbonPanel()).getByRole('group', { name: 'Stub Tools' })).toBeInTheDocument()
    expect(within(ribbonPanel()).getByRole('button', { name: 'Stub tblBooks' })).toBeInTheDocument()
  })

  it('a contextual command runs the latest closure the view published', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.type(screen.getByRole('textbox', { name: 'Stub input tblBooks' }), 'abc')
    await user.click(within(ribbonPanel()).getByRole('button', { name: 'Stub tblBooks' }))
    expect(clicks).toEqual(['tblBooks:abc'])
  })

  it('only the active document’s contextual group is shown', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.dblClick(navItem('tblMembers'))
    expect(within(ribbonPanel()).getByRole('button', { name: 'Stub tblMembers' })).toBeInTheDocument()
    expect(within(ribbonPanel()).queryByRole('button', { name: 'Stub tblBooks' })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'tblBooks' }))
    await user.click(screen.getByRole('tab', { name: 'Stub Design' }))
    expect(within(ribbonPanel()).getByRole('button', { name: 'Stub tblBooks' })).toBeInTheDocument()
    expect(within(ribbonPanel()).queryByRole('button', { name: 'Stub tblMembers' })).toBeNull()
    // and the contextual tab goes when the active document has no groups
    await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
    await user.click(screen.getByRole('button', { name: 'Relationships' }))
    expect(screen.queryByRole('tab', { name: 'Stub Design' })).toBeNull()
  })

  it('switching tabs and back keeps a view’s local state', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.type(screen.getByRole('textbox', { name: 'Stub input tblBooks' }), 'half typed')
    await user.dblClick(navItem('tblMembers'))
    expect(screen.queryByRole('textbox', { name: 'Stub input tblBooks' })).toBeNull() // hidden
    expect(screen.getByRole('textbox', { name: 'Stub input tblMembers' })).toBeVisible()
    await user.click(screen.getByRole('tab', { name: 'tblBooks' }))
    expect(screen.getByRole('textbox', { name: 'Stub input tblBooks' })).toHaveValue('half typed')
  })

  it('Yes on the close prompt calls onSave and closes the tab', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.type(screen.getByRole('textbox', { name: 'Stub input Table1' }), 'A')
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
    await waitFor(() => {
      expect(saves).toEqual(['Table1'])
      expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull()
    })
  })

  it('onSave returning false keeps the tab', async () => {
    saveOk = false
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.type(screen.getByRole('textbox', { name: 'Stub input Table1' }), 'A')
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(saves).toEqual(['Table1']))
    expect(screen.getByRole('tab', { name: 'Table1' })).toBeInTheDocument()
  })

  it('closing an inactive draft tab uses that document’s onSave', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.type(screen.getByRole('textbox', { name: 'Stub input Table1' }), 'A')
    await user.dblClick(navItem('tblBooks'))
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    expect(screen.getByRole('tab', { name: 'Table1' })).toHaveAttribute('aria-selected', 'true')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
    await waitFor(() => {
      expect(saves).toEqual(['Table1'])
      expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull()
    })
  })

  it('Home → View asks canSwitchView first and stays when it says no', async () => {
    allowSwitch = false
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await waitFor(() => expect(switches).toEqual(['design']))
    expect(screen.getByRole('textbox', { name: 'Stub input tblBooks' })).toHaveValue('')
    allowSwitch = true
    await user.type(screen.getByRole('textbox', { name: 'Stub input tblBooks' }), 'x')
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await waitFor(() => expect(switches).toEqual(['design', 'design']))
    // the design view is a different component, so it starts empty
    expect(await screen.findByRole('textbox', { name: 'Stub input tblBooks' })).toHaveValue('')
  })

  it('a failing operation shows its error and a later operation still runs', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.click(screen.getByRole('button', { name: 'Fail' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Stub failure.')
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Succeed' }))
    expect(await within(screen.getByRole('list', { name: 'Tables' })).findByText('tblStub')).toBeInTheDocument()
  })

  it('every change of active document first awaits the active document’s commit', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.dblClick(navItem('tblMembers')) // leaves tblBooks
    expect(commits).toEqual(['tblBooks'])
    await user.click(screen.getByRole('tab', { name: 'tblBooks' })) // leaves tblMembers
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' })) // leaves tblBooks
    expect(commits).toEqual(['tblBooks', 'tblMembers', 'tblBooks'])
  })

  it('a commit that fails keeps the pupil on the document', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.dblClick(navItem('tblMembers'))
    allowCommit = false
    await user.click(screen.getByRole('tab', { name: 'tblBooks' }))
    expect(screen.getByRole('tab', { name: 'tblMembers' })).toHaveAttribute('aria-selected', 'true')
    await user.dblClick(navItem('tblLoans'))
    expect(screen.queryByRole('tab', { name: 'tblLoans' })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull()
    allowCommit = true
    await user.click(screen.getByRole('tab', { name: 'tblBooks' }))
    expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true')
  })
})
