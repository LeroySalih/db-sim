// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { newWorkspace } from '../../src/workspace/workspace'
import { useApp } from '../../src/app/store'
import { initialState, newTableDoc, reducer, tableDoc } from '../../src/app/state'
import { registerView, type ViewProps } from '../../src/ui/Shell'
import { registerCreateHandler, selectedSource } from '../../src/ui/commands'
import { useDocHandlers } from '../../src/ui/viewHost'
import { formDef, reportDef } from '../fixtures/formsReports'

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
    expect(commands).toEqual([
      'View',
      'Table Design',
      'Query Design',
      'Form',
      'Form Design',
      'Form Wizard',
      'Report',
      'Report Design',
      'Report Wizard',
      'Relationships',
    ])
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

// ---- forms and reports (Plan 4 Task 3) ---------------------------------------------------------

describe('forms and reports in the shell', () => {
  const restore: (() => void)[] = []
  afterEach(() => {
    while (restore.length) restore.pop()!()
  })

  const membersForm = formDef({ name: 'frmMembers', source: 'tblMembers', header: { height: 0, controls: [] }, detail: { height: 24, controls: [] } })
  const wsWithForms = () => {
    const base = noRelsWs()
    return {
      ...base,
      model: {
        ...base.model,
        forms: [formDef(), membersForm],
        reports: [reportDef({ name: 'rptZebra' }), reportDef()],
      },
    }
  }
  const formsList = () => screen.getByRole('list', { name: 'Forms' })
  const reportsList = () => screen.getByRole('list', { name: 'Reports' })
  const formItem = (name: string) => within(formsList()).getByText(name).closest('li') as HTMLElement
  const reportItem = (name: string) => within(reportsList()).getByText(name).closest('li') as HTMLElement
  const createTab = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('tab', { name: 'Create' }))

  /** A stub design view: a button changes the draft (a control, or a record source), and Save is refused. */
  function stubDesign(kind: 'form' | 'report', opts: { allowSwitch?: boolean; allowCommit?: boolean; source?: string } = {}) {
    const useSource = opts.source ?? 'tblMembers'
    function Stub({ doc }: ViewProps) {
      const { dispatch } = useApp()
      useDocHandlers(doc.id, {
        onSave: () => false,
        canSwitchView: () => opts.allowSwitch ?? true,
        commit: () => opts.allowCommit ?? true,
      })
      const draft = doc.kind === 'form' || doc.kind === 'report' ? doc.draft : undefined
      return (
        <div data-testid="doc-body" data-doc-kind={doc.kind} data-doc-view="design">
          <button
            type="button"
            onClick={() => {
              if (doc.kind === 'form' && doc.draft) {
                const label = { id: 'l1', kind: 'label' as const, name: 'lblHi', caption: 'Hi', rect: { x: 0, y: 0, w: 50, h: 20 } }
                dispatch({ type: 'setDraft', id: doc.id, draft: { ...doc.draft, detail: { ...doc.draft.detail, controls: [label] } } })
              } else if (doc.kind === 'report' && doc.draft) {
                dispatch({ type: 'setDraft', id: doc.id, draft: { ...doc.draft, sort: [{ field: 'Title', dir: 'asc' }] } })
              }
            }}
          >
            Change {kind}
          </button>
          <button
            type="button"
            onClick={() => {
              if ((doc.kind === 'form' || doc.kind === 'report') && doc.draft) {
                dispatch({ type: 'setDraft', id: doc.id, draft: { ...doc.draft, source: useSource } as never })
              }
            }}
          >
            Use {useSource}
          </button>
          <span>{draft ? `source:${draft.source}` : 'no draft'}</span>
        </div>
      )
    }
    restore.push(registerView(`${kind}:design`, Stub))
  }

  it('the navigation pane lists Forms and Reports groups, sorted by name', () => {
    setup(wsWithForms())
    const groups = screen.getAllByRole('list').map((l) => l.getAttribute('aria-label'))
    expect(groups).toEqual(['Tables', 'Queries', 'Forms', 'Reports'])
    expect(within(formsList()).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['frmBooks', 'frmMembers'])
    expect(within(reportsList()).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['rptBooks', 'rptZebra'])
    expect(screen.getByRole('button', { name: 'Forms' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('double-click opens a form in Form View and a report in Print Preview', async () => {
    const user = setup(wsWithForms())
    await user.dblClick(formItem('frmBooks'))
    expect(screen.getByRole('tab', { name: 'frmBooks' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'form')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'form')
    expect(within(activeDocPanel()).getByRole('region', { name: 'frmBooks: Form View' })).toBeInTheDocument()
    await user.dblClick(reportItem('rptBooks'))
    expect(screen.getByRole('tab', { name: 'rptBooks' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'report')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'preview')
    expect(within(activeDocPanel()).getByRole('region', { name: 'rptBooks: Print Preview' })).toBeInTheDocument()
    // opening again brings the same tab to the front
    await user.dblClick(formItem('frmBooks'))
    expect(screen.getAllByRole('tab', { name: 'frmBooks' })).toHaveLength(1)
    expect(screen.getByRole('tab', { name: 'frmBooks' })).toHaveAttribute('aria-selected', 'true')
  })

  it('the context menu of a form or report has Open, Design View, Rename, Delete; Design View opens design view', async () => {
    const user = setup(wsWithForms())
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmBooks') })
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Open', 'Design View', 'Rename', 'Delete'])
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    expect(within(activeDocPanel()).getByRole('region', { name: 'frmBooks: Design View' })).toBeInTheDocument()
    await user.pointer({ keys: '[MouseRight]', target: reportItem('rptBooks') })
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Open', 'Design View', 'Rename', 'Delete'])
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'report')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    // Open on the open report switches it back to Print Preview in the same tab
    await user.pointer({ keys: '[MouseRight]', target: reportItem('rptBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Open' }))
    await waitFor(() => expect(activeBody()).toHaveAttribute('data-doc-view', 'preview'))
    expect(screen.getAllByRole('tab', { name: 'rptBooks' })).toHaveLength(1)
  })

  it('Home → View offers Form View / Design View for a form and Print Preview / Design View for a report', async () => {
    const user = setup(wsWithForms())
    await user.dblClick(formItem('frmBooks'))
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Form View', 'Design View'])
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await waitFor(() => expect(activeBody()).toHaveAttribute('data-doc-view', 'design'))
    await user.dblClick(reportItem('rptBooks'))
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Print Preview', 'Design View'])
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await waitFor(() => expect(activeBody()).toHaveAttribute('data-doc-view', 'design'))
  })

  it('a view switch from the navigation pane asks the open design view first (canSwitchView)', async () => {
    stubDesign('form', { allowSwitch: false })
    const user = setup(wsWithForms())
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    await user.dblClick(formItem('frmBooks'))
    await new Promise((r) => setTimeout(r, 20))
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('Create has the six form and report commands; Form Design and Report Design open new unsaved drafts', async () => {
    const user = setup(wsWithForms())
    await createTab(user)
    const forms = screen.getByRole('group', { name: 'Forms' })
    const reports = screen.getByRole('group', { name: 'Reports' })
    expect(within(forms).getAllByRole('button').map((b) => b.textContent)).toEqual(['Form', 'Form Design', 'Form Wizard'])
    expect(within(reports).getAllByRole('button').map((b) => b.textContent)).toEqual(['Report', 'Report Design', 'Report Wizard'])
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    expect(screen.getByRole('tab', { name: 'Form1' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'form')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    expect(screen.getByRole('tab', { name: 'Report1' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-kind', 'report')
    // the unsaved drafts are not in the navigation pane
    expect(within(formsList()).queryByText('Form1')).toBeNull()
    expect(within(reportsList()).queryByText('Report1')).toBeNull()
    // Form and Form Wizard have their own handlers (tests/ui/formWizard.test.tsx); until Task 8
    // overrides them, Report / Report Wizard open blank drafts
    for (const [name, tab] of [['Report', 'Report2'], ['Report Wizard', 'Report3']]) {
      await createTab(user)
      await user.click(screen.getByRole('button', { name }))
      expect(await screen.findByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
    }
  })

  it('create handlers can be overridden and get the object selected in the navigation pane', async () => {
    const calls: string[] = []
    restore.push(registerCreateHandler('form:quick', (ctx) => void calls.push(`form:quick ${ctx.selected?.kind}:${ctx.selected?.name}`)))
    restore.push(registerCreateHandler('report:wizard', (ctx) => void calls.push(`report:wizard ${ctx.selected?.kind ?? 'none'}`)))
    const user = setup(wsWithForms())
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Wizard' }))
    await user.click(navItem('tblMembers'))
    await user.click(screen.getByRole('button', { name: 'Form' }))
    await waitFor(() => expect(calls).toEqual(['report:wizard none', 'form:quick table:tblMembers']))
    expect(screen.queryByRole('tab', { name: /Form1|Report1/ })).toBeNull()
  })

  it('creating a form waits for the active document to commit, and stays when it refuses', async () => {
    stubDesign('report', { allowCommit: false })
    const user = setup(wsWithForms())
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('tab', { name: 'Form1' })).toBeNull()
    expect(screen.getByRole('tab', { name: 'Report1' })).toHaveAttribute('aria-selected', 'true')
  })

  it('closing an unchanged new form or report closes silently; a changed one asks the exact question', async () => {
    stubDesign('form')
    stubDesign('report')
    const user = setup(wsWithForms())
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await user.click(screen.getByRole('button', { name: 'Close Form1' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Form1' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()

    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await user.click(within(activeDocPanel()).getByRole('button', { name: 'Change form' }))
    await user.click(screen.getByRole('button', { name: 'Close Form1' }))
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to save changes to the design of form 'Form1'?")
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel'])
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('tab', { name: 'Form1' })).toBeInTheDocument()
    // Yes with a save that fails keeps the tab
    await user.click(screen.getByRole('button', { name: 'Close Form1' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes' }))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole('tab', { name: 'Form1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close Form1' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Form1' })).toBeNull())

    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    await user.click(screen.getByRole('button', { name: 'Close Report1' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Report1' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    await user.click(within(activeDocPanel()).getByRole('button', { name: 'Change report' }))
    await user.click(screen.getByRole('button', { name: 'Close Report1' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to save changes to the design of report 'Report1'?")
    await user.click(within(dialog).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Report1' })).toBeNull())
  })

  it('rename and delete are refused while a form or report is open', async () => {
    const user = setup(wsWithForms())
    await user.dblClick(formItem('frmBooks'))
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(formsList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'frmStock{Enter}')
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the form 'frmBooks' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the form 'frmBooks' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))

    await user.dblClick(reportItem('rptBooks'))
    await user.pointer({ keys: '[MouseRight]', target: reportItem('rptBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the report 'rptBooks' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: reportItem('rptBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const rinput = within(reportsList()).getByRole('textbox')
    await user.clear(rinput)
    await user.type(rinput, 'rptStock{Enter}')
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the report 'rptBooks' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(formsList()).getByText('frmBooks')).toBeInTheDocument()
    expect(within(reportsList()).getByText('rptBooks')).toBeInTheDocument()
  })

  it('a table cannot be renamed or deleted while an open form uses it, or an open new form or report draft uses it', async () => {
    stubDesign('form')
    stubDesign('report')
    const user = setup(wsWithForms())
    await user.dblClick(formItem('frmMembers'))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'tblPeople{Enter}')
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the table 'tblMembers' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.click(screen.getByRole('button', { name: 'Close frmMembers' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'frmMembers' })).toBeNull())

    // an unsaved new form whose record source is tblMembers
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await user.click(within(activeDocPanel()).getByRole('button', { name: 'Use tblMembers' }))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input2 = within(tablesList()).getByRole('textbox')
    await user.clear(input2)
    await user.type(input2, 'tblPeople{Enter}')
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the table 'tblMembers' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the table 'tblMembers' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.click(screen.getByRole('button', { name: 'Close Form1' }))
    dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'No' }))
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Form1' })).toBeNull())

    // an unsaved new report whose record source is tblMembers
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    await user.click(within(activeDocPanel()).getByRole('button', { name: 'Use tblMembers' }))
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the table 'tblMembers' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
  })

  const qryMembers = {
    name: 'qryMembers',
    sources: ['tblMembers'],
    joins: [],
    columns: [{ field: 'FirstName', table: 'tblMembers', show: true, criteria: [] }],
    totals: false,
  }
  const wsWithQuery = () => {
    const base = wsWithForms()
    return { ...base, model: { ...base.model, forms: [formDef()], queries: [qryMembers] } }
  }
  const queriesList = () => screen.getByRole('list', { name: 'Queries' })
  const queryItem = (name: string) => within(queriesList()).getByText(name).closest('li') as HTMLElement

  for (const kind of ['form', 'report'] as const) {
    const Kind = kind === 'form' ? 'Form' : 'Report'
    it(`an open new ${kind} draft on a query that would go with a table blocks deleting the table`, async () => {
      stubDesign(kind, { source: 'qryMembers' })
      const user = setup(wsWithQuery())
      await createTab(user)
      await user.click(screen.getByRole('button', { name: `${Kind} Design` }))
      await user.click(within(activeDocPanel()).getByRole('button', { name: 'Use qryMembers' }))
      await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
      await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent("You can't delete the table 'tblMembers' while it is open. Close it, and then delete it.")
      await user.click(within(dialog).getByRole('button', { name: 'OK' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
      expect(within(queriesList()).getByText('qryMembers')).toBeInTheDocument()
    })
  }

  it('an open new form draft on a query blocks renaming and deleting the query', async () => {
    stubDesign('form', { source: 'qryMembers' })
    const user = setup(wsWithQuery())
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await user.click(within(activeDocPanel()).getByRole('button', { name: 'Use qryMembers' }))
    await user.pointer({ keys: '[MouseRight]', target: queryItem('qryMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(queriesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'qryPeople{Enter}')
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't rename the query 'qryMembers' while it is open.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await user.pointer({ keys: '[MouseRight]', target: queryItem('qryMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("You can't delete the query 'qryMembers' while it is open. Close it, and then delete it.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(queriesList()).getByText('qryMembers')).toBeInTheDocument()
  })

  it('a new unsaved form or report cannot be switched to Form View / Print Preview: save it first', async () => {
    const user = setup(wsWithForms())
    // Form Design (Plan 4 Task 6) asks its own save-first question first; No keeps Design view.
    for (const [cmd, view, message, button] of [
      ['Form Design', 'Form View', 'You must save the form first. Do you want to save it now?', 'No'],
      ['Report Design', 'Print Preview', 'Save the report first.', 'OK'],
    ] as const) {
      await createTab(user)
      await user.click(screen.getByRole('button', { name: cmd }))
      await user.click(screen.getByRole('tab', { name: 'Home' }))
      await user.click(screen.getByRole('button', { name: 'View' }))
      await user.click(screen.getByRole('menuitem', { name: view }))
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent(message)
      await user.click(within(dialog).getByRole('button', { name: button }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(activeBody()).toHaveAttribute('data-doc-view', 'design')
    }
  })

  it('a view’s canSwitchView runs before the save-first guard (it may save the draft first)', async () => {
    function SavingStub({ doc }: ViewProps) {
      const { dispatch } = useApp()
      useDocHandlers(doc.id, {
        canSwitchView: () => {
          dispatch({ type: 'setDraft', id: doc.id, draft: undefined, name: 'frmBooks' })
          return true
        },
      })
      return <div data-testid="doc-body" data-doc-kind={doc.kind} data-doc-view={doc.kind === 'relationships' ? '' : doc.view} />
    }
    restore.push(registerView('form:design', SavingStub))
    const user = setup(wsWithForms())
    await createTab(user)
    await user.click(screen.getByRole('button', { name: 'Form Design' }))
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Form View' }))
    await waitFor(() => expect(activeBody()).toHaveAttribute('data-doc-view', 'form'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('deleting a table used by a saved form is refused with the form’s name', async () => {
    const user = setup(wsWithForms())
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("The table 'tblMembers' is used by the form 'frmMembers'. Delete the form first.")
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['OK'])
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    expect(within(tablesList()).getByText('tblMembers')).toBeInTheDocument()
  })

  it('renaming a table updates the record source of a form built on it', async () => {
    const user = setup(wsWithForms())
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblMembers') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(tablesList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'tblPeople{Enter}')
    expect(await within(tablesList()).findByText('tblPeople')).toBeInTheDocument()
    // the saved form follows: it now keeps tblPeople from being deleted
    await user.pointer({ keys: '[MouseRight]', target: navItem('tblPeople') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("The table 'tblPeople' is used by the form 'frmMembers'. Delete the form first.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
  })

  it('rename and delete of a closed form and report work, with the delete question', async () => {
    const user = setup(wsWithForms())
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmBooks') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = within(formsList()).getByRole('textbox')
    await user.clear(input)
    await user.type(input, 'frmStock{Enter}')
    expect(await within(formsList()).findByText('frmStock')).toBeInTheDocument()
    // a name taken by an object of another kind is refused
    await user.pointer({ keys: '[MouseRight]', target: formItem('frmStock') })
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const again = within(formsList()).getByRole('textbox')
    await user.clear(again)
    await user.type(again, 'rptBooks{Enter}')
    let dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("The object 'rptBooks' already exists. Use a different name.")
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))

    await user.pointer({ keys: '[MouseRight]', target: reportItem('rptZebra') })
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to permanently delete the report 'rptZebra'?")
    await user.click(within(dialog).getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(within(reportsList()).queryByText('rptZebra')).toBeNull())
    expect(within(reportsList()).getByText('rptBooks')).toBeInTheDocument()
  })

  it('keyboard: arrows move across all four groups; Enter opens; F2 renames; Delete asks to delete', async () => {
    const user = setup(wsWithForms())
    navItem('tblMembers').focus()
    await user.keyboard('{ArrowDown}')
    expect(formItem('frmBooks')).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(reportItem('rptBooks')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(formItem('frmMembers')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('tab', { name: 'frmMembers' })).toHaveAttribute('aria-selected', 'true')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'form')
    reportItem('rptBooks').focus()
    await user.keyboard('{Enter}')
    expect(activeBody()).toHaveAttribute('data-doc-view', 'preview')
    reportItem('rptZebra').focus()
    await user.keyboard('{F2}')
    expect(within(reportsList()).getByRole('textbox')).toHaveValue('rptZebra')
    await user.keyboard('{Escape}')
    reportItem('rptZebra').focus()
    await user.keyboard('{Delete}')
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Do you want to permanently delete the report 'rptZebra'?")
    await user.click(within(dialog).getByRole('button', { name: 'No' }))
    formItem('frmBooks').focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Open', 'Design View', 'Rename', 'Delete'])
    await user.keyboard('{Escape}')
  })
})

describe('create handler context', () => {
  it('selectedSource: the navigation pane selection if it is a table or query that exists, else the active saved table or query', () => {
    let s = initialState(noRelsWs())
    expect(selectedSource(s)).toBeNull()
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblBooks', 'datasheet') })
    expect(selectedSource(s)).toEqual({ kind: 'table', name: 'tblBooks' })
    s = reducer(s, { type: 'selectObject', object: { kind: 'table', name: 'tblMembers' } })
    expect(selectedSource(s)).toEqual({ kind: 'table', name: 'tblMembers' })
    s = reducer(s, { type: 'selectObject', object: { kind: 'table', name: 'tblGone' } })
    expect(selectedSource(s)).toEqual({ kind: 'table', name: 'tblBooks' })
    s = reducer(s, { type: 'selectObject', object: { kind: 'form', name: 'frmBooks' } })
    expect(selectedSource(s)).toEqual({ kind: 'table', name: 'tblBooks' })
    s = reducer(s, { type: 'openDoc', doc: newTableDoc(s) })
    expect(selectedSource(s)).toBeNull()
  })

  it('while a modal shows, the rest of the window is inert and Ctrl+S does nothing; Escape closes it and focus goes back', async () => {
    let saves = 0
    function SaveCounter({ doc }: ViewProps) {
      useDocHandlers(doc.id, { onSave: () => (saves++, true) })
      return <div data-testid="doc-body" data-doc-kind={doc.kind} data-doc-view="design" />
    }
    const restoreView = registerView('form:design', SaveCounter)
    const restoreHandler = registerCreateHandler('form:wizard', (ctx) =>
      ctx.showModal(() => (
        <div role="dialog" aria-label="Stub Wizard">
          <button type="button">One</button>
          <button type="button">Two</button>
        </div>
      )),
    )
    try {
      const user = setup()
      await user.click(screen.getByRole('tab', { name: 'Create' }))
      await user.click(screen.getByRole('button', { name: 'Form Design' }))
      fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })
      await waitFor(() => expect(saves).toBe(1))
      const shellMain = document.querySelector('.shell-main') as HTMLElement
      const ribbon = screen.getByRole('region', { name: 'Ribbon' })
      expect(shellMain).not.toHaveAttribute('inert')

      const opener = screen.getByRole('button', { name: 'Form Wizard' })
      await user.click(opener)
      const wizard = await screen.findByRole('dialog', { name: 'Stub Wizard' })
      expect(shellMain).toHaveAttribute('inert')
      expect(ribbon).toHaveAttribute('inert')
      // focus moves into the modal and Tab stays inside it
      await waitFor(() => expect(wizard).toContainElement(document.activeElement as HTMLElement))
      await user.tab()
      await user.tab()
      await user.tab()
      expect(wizard).toContainElement(document.activeElement as HTMLElement)
      fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })
      fireEvent.keyDown(within(wizard).getByRole('button', { name: 'One' }), { key: 's', ctrlKey: true })
      expect(saves).toBe(1)

      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stub Wizard' })).toBeNull())
      expect(shellMain).not.toHaveAttribute('inert')
      expect(ribbon).not.toHaveAttribute('inert')
      await waitFor(() => expect(document.activeElement).toBe(opener))
      fireEvent.keyDown(document.body, { key: 's', ctrlKey: true })
      await waitFor(() => expect(saves).toBe(2))
    } finally {
      restoreHandler()
      restoreView()
    }
  })

  it('a create handler can show a modal that closes itself, and open what it made through the shell', async () => {
    const restoreHandler = registerCreateHandler('form:wizard', (ctx) =>
      ctx.showModal((close) => (
        <div role="dialog" aria-label="Stub Wizard">
          <button
            type="button"
            onClick={() => {
              close()
              void ctx.openObject('table', 'tblLoans', 'design')
            }}
          >
            Finish
          </button>
        </div>
      )),
    )
    try {
      const user = setup()
      await user.click(screen.getByRole('tab', { name: 'Create' }))
      await user.click(screen.getByRole('button', { name: 'Form Wizard' }))
      const wizard = await screen.findByRole('dialog', { name: 'Stub Wizard' })
      await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Stub Wizard' })).toBeNull())
      expect(await screen.findByRole('tab', { name: 'tblLoans' })).toHaveAttribute('aria-selected', 'true')
    } finally {
      restoreHandler()
    }
  })
})
