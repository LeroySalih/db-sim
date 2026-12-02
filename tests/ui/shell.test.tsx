// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { newWorkspace } from '../../src/workspace/workspace'

const noRelsWs = () => newWorkspace(starterLibraryNoRelationships.model, starterLibraryNoRelationships.data)

function setup(ws = newWorkspace(starterLibrary.model, starterLibrary.data)) {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<p>sidebar content</p>} />)
  return user
}

const tablesList = () => screen.getByRole('list', { name: 'Tables' })
const navItem = (name: string) => within(tablesList()).getByText(name).closest('li') as HTMLElement
// Inactive documents stay mounted but hidden; the visible document panel is the active one.
const activeDocPanel = () => {
  const panel = screen.getAllByRole('tabpanel').find((p) => p.id.startsWith('doc-panel-'))
  if (!panel) throw new Error('no visible document panel')
  return panel
}
const activeBody = () => within(activeDocPanel()).getByTestId('doc-body')

describe('shell', () => {
  it('navigation pane lists the three tables (sorted by name, as Access does)', () => {
    setup()
    expect(screen.getByText('All Objects')).toBeInTheDocument()
    const items = within(tablesList()).getAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual(['tblBooks', 'tblLoans', 'tblMembers'])
    expect(screen.getByRole('list', { name: 'Queries' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Task sidebar' })).toHaveTextContent('sidebar content')
  })

  it('groups collapse and expand', async () => {
    const user = setup()
    const header = screen.getByRole('button', { name: 'Tables' })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'Tables' })).toBeNull()
  })

  it('double-click opens a table in a tab (datasheet view)', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    const tab = screen.getByRole('tab', { name: 'tblBooks' })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'table')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'datasheet')
  })

  it('right-click shows Open, Design View, Rename, Delete', async () => {
    const user = setup()
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'Open',
      'Design View',
      'Rename',
      'Delete',
    ])
    await user.click(within(menu).getByRole('menuitem', { name: 'Design View' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('tab', { name: 'tblMembers' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('Create → Table Design opens a new Table1 in design view', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    expect(screen.getByRole('tab', { name: 'Table1' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'table')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    // the design view's contextual tab is now selected; a second new table is Table2
    expect(screen.getByRole('tab', { name: 'Table Design' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    expect(screen.getByRole('tab', { name: 'Table2' })).toBeInTheDocument()
  })

  it('Create → Query Design opens a new Query1 in design view', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Query Design' }))
    expect(screen.getByRole('tab', { name: 'Query1' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'query')
  })

  it('Database Tools → Relationships opens that tab', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
    await user.click(screen.getByRole('button', { name: 'Relationships' }))
    expect(screen.getByRole('tab', { name: 'Relationships' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'relationships')
  })

  it('Home → View switches the active document view', async () => {
    const user = setup()
    await user.dblClick(navItem('tblBooks'))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('closing a tab removes it and selects the neighbour', async () => {
    const user = setup()
    for (const t of ['tblBooks', 'tblMembers', 'tblLoans']) await user.dblClick(navItem(t))
    await user.click(screen.getByRole('tab', { name: 'tblMembers' }))
    await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
    expect(screen.queryByRole('tab', { name: 'tblMembers' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'tblLoans' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('tab', { name: /^tbl/ })).toHaveLength(2)
  })

  it('closing an untouched new table closes it without asking (M4)', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Query Design' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Show Table' })).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Close Query1' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Query1' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closing a changed new table asks the exact question; Cancel keeps it, No closes it', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.type(screen.getAllByRole('textbox', { name: 'Field Name' })[0], 'Title')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to save changes to the design of table 'Table1'?")
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel'])
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('tab', { name: 'Table1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull())
  })

  it('Ctrl+S does nothing while a menu is open (M3)', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.type(screen.getAllByRole('textbox', { name: 'Field Name' })[0], 'Title')
    await user.tab()
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblBooks') })
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.keyboard('{Control>}s{/Control}')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('rename to an existing name shows the duplicate message and keeps the old name', async () => {
    const user = setup()
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    expect(input).toHaveValue('tblMembers')
    await user.clear(input)
    await user.type(input, 'tblBooks{Enter}')
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent("The object 'tblBooks' already exists. Use a different name.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getAllByRole('listitem').map((i) => i.textContent)).toEqual([
      'tblBooks',
      'tblLoans',
      'tblMembers',
    ])
  })

  it('rename updates the navigation pane', async () => {
    const user = setup()
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'tblPeople{Enter}')
    expect(await within(tablesList()).findByText('tblPeople')).toBeInTheDocument()
  })

  it('rename and delete are refused while the table is open (I1)', async () => {
    const user = setup(noRelsWs())
    await user.dblClick(navItem('tblMembers'))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'tblPeople{Enter}')
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the table 'tblMembers' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()

    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the table 'tblMembers' while it is open. Close it, and then delete it.")
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['OK'])
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'tblMembers' })).toBeInTheDocument()
  })

  it('rename and delete are refused while an open query design uses the table (I1)', async () => {
    const user = setup(noRelsWs())
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Query Design' }))
    const showTable = await screen.findByRole('dialog', { name: 'Show Table' })
    await user.selectOptions(within(showTable).getByRole('listbox', { name: 'Tables' }), ['tblMembers'])
    await user.click(within(showTable).getByRole('button', { name: 'Add' }))
    await user.click(within(showTable).getByRole('button', { name: 'Close' }))
    await screen.findByRole('group', { name: 'tblMembers' })
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the table 'tblMembers' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'tblPeople{Enter}')
    expect(await screen.findByRole('dialog')).toHaveTextContent("You can't rename the table 'tblMembers' while it is open.")
  })

  it('a query cannot be renamed or deleted while it is open (I1)', async () => {
    const base = noRelsWs()
    const qry = { name: 'qryMembers', sources: ['tblMembers'], joins: [], columns: [], totals: false }
    const user = setup({ ...base, model: { ...base.model, queries: [qry] } })
    const queryItem = () => within(screen.getByRole('list', { name: 'Queries' })).getByText('qryMembers').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: queryItem() })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await user.pointer({ keys: '[MouseRight]', target: queryItem() })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the query 'qryMembers' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: queryItem() })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(screen.getByRole('list', { name: 'Queries' })).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'qryPeople{Enter}')
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the query 'qryMembers' while it is open.")
  })

  it('delete asks first and Cancel keeps the table', async () => {
    const user = setup(noRelsWs())
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to permanently delete the table 'tblMembers'?")
    await user.click(within(dialog).getByRole('button', { name: 'No' }))
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
  })

  it('delete with Yes removes the table', async () => {
    const user = setup(noRelsWs())
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(within(tablesList()).queryByText('tblMembers')).toBeNull())
  })

  it('deleting a table names the saved query that goes with it', async () => {
    const base = noRelsWs()
    const qry = { name: 'qryMembers', sources: ['tblMembers'], joins: [], columns: [], totals: false }
    const user = setup({ ...base, model: { ...base.model, queries: [qry] } })
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(
      "Do you want to permanently delete the table 'tblMembers'? The query 'qryMembers' uses this table and will also be deleted.",
    )
    await user.click(within(dialog).getByRole('button', { name: 'Yes' }))
    expect(await screen.findByRole('list', { name: 'Queries' })).toBeEmptyDOMElement()
  })

  it('delete in a relationship shows the Relationships-window message', async () => {
    const user = setup()
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblLoans') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(
      'To delete this table, you must first delete its relationships to other tables in the Relationships window.',
    )
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getByText('tblLoans')).toBeInTheDocument()
  })

  it('Escape closes a dialog; focus returns to the opener', async () => {
    const user = setup(noRelsWs())
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(navItem('tblMembers')).toHaveFocus()
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
  })

  it('the ribbon shows only supported commands', async () => {
    const user = setup()
    const tabs = within(screen.getByRole('tablist', { name: 'Ribbon' })).getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['File', 'Home', 'Create', 'Database Tools'])
    const commands: string[] = []
    for (const name of ['Home', 'Create', 'Database Tools']) {
      await user.click(screen.getByRole('tab', { name }))
      const panel = screen.getByRole('tabpanel', { name })
      commands.push(...within(panel).getAllByRole('button').map((b) => b.textContent ?? ''))
    }
    expect(commands).toEqual(['View', 'Table Design', 'Query Design', 'Relationships'])
    expect(screen.queryByText(/Form|Report/)).toBeNull()
  })

  it('keyboard: Enter opens a nav item and the context-menu key opens its menu', async () => {
    const user = setup()
    navItem('tblLoans').focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('tab', { name: 'tblLoans' })).toHaveAttribute('aria-selected', 'true')
    navItem('tblBooks').focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem')[0]).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(navItem('tblBooks')).toHaveFocus()
  })

  it('Ctrl+S saves the active document when focus is on the ribbon (found in the browser e2e run)', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Table Design' }))
    await user.click(screen.getAllByRole('textbox', { name: 'Field Name' })[0])
    await user.keyboard('Title{Enter}')
    // Focus on a ribbon button, outside the design view.
    const insert = screen.getByRole('button', { name: 'Insert Rows' })
    insert.focus()
    const notPrevented = insert.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
    expect(notPrevented).toBe(false) // the browser's own Save Page box must not open
    const box = await screen.findByRole('dialog', { name: 'Save As' })
    expect(within(box).getByRole('textbox', { name: 'Table Name' })).toHaveValue('Table1')
  })
})
