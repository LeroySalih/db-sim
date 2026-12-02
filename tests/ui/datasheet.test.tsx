// @vitest-environment jsdom
// Datasheet view (Task 8): display, Access-style cell editing, validation, record save, sort, delete.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import type { DatabaseModel, Dataset, Field } from '../../src/model/types'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { registerView } from '../../src/ui/Shell'
import { DUPLICATE_KEY_MESSAGE } from '../../src/workspace/design'
import { deleteRecord } from '../../src/workspace/records'
import type { OpResult } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

// A probe in the Relationships slot shows the stored data, so tests can check what was saved.
// It also keeps the app API so a test can change the workspace behind the datasheet's back.
let appApi: AppApi
function Probe() {
  const api = useApp()
  appApi = api
  const { state } = api
  return <pre data-testid="probe">{JSON.stringify(state.ws.data)}</pre>
}
let restore: () => void = () => {}
beforeEach(() => {
  restore = registerView('relationships', Probe)
})
afterEach(() => restore())

const stored = (table: string): Record<string, unknown>[] => JSON.parse(screen.getByTestId('probe').textContent ?? '{}')[table]

/** A copy of the starter model with one field changed. */
function withField(table: string, field: string, change: Partial<Field>): DatabaseModel {
  const m: DatabaseModel = structuredClone(starterLibrary.model)
  const f = m.tables.find((t) => t.name === table)!.fields.find((x) => x.name === field)!
  Object.assign(f, change)
  return m
}

async function open(table: string, model: DatabaseModel = starterLibrary.model, data: Dataset = starterLibrary.data) {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(model, data)} />)
  await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
  await user.click(screen.getByRole('button', { name: 'Relationships' }))
  const item = within(screen.getByRole('list', { name: 'Tables' })).getByText(table).closest('li') as HTMLElement
  await user.dblClick(item)
  return user
}

const grid = () => screen.getByRole('grid')
const rows = () => within(grid()).getAllByRole('row')
const dataRows = () => rows().slice(1)
const headers = () => within(grid()).getAllByRole('columnheader')
const colIndex = (field: string) => {
  const i = headers().findIndex((h) => h.getAttribute('data-field') === field)
  if (i < 0) throw new Error(`no column ${field}`)
  return i
}
/** The gridcell for `field` in data row `r` (0-based, the new-record row is last). */
const cell = (r: number, field: string) => within(dataRows()[r]).getAllByRole('gridcell')[colIndex(field)]
const selector = (r: number) => within(dataRows()[r]).getByRole('rowheader')
const dialog = () => screen.findByRole('dialog')
const ok = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(await dialog()).getByRole('button', { name: 'OK' }))

describe('datasheet', () => {
  it('shows a header per field and a row per record plus the new-record row', async () => {
    await open('tblBooks')
    expect(headers().map((h) => h.getAttribute('data-field'))).toEqual([
      'BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock',
    ])
    expect(dataRows()).toHaveLength(11)
    expect(selector(10)).toHaveTextContent('*')
    expect(cell(10, 'BookID')).toHaveTextContent('(AutoNumber)')
    expect(cell(0, 'Title')).toHaveTextContent('The Silent Harbour')
    expect(screen.getByText('Record: 1 of 10')).toBeInTheDocument()
  })

  it('a column is never narrower than its heading and sort button (found in the browser e2e run)', async () => {
    await open('tblLoans')
    const widths = Array.from(grid().querySelectorAll('col')).map((c) => parseFloat((c as HTMLElement).style.width))
    // Yes/No columns are 70 wide, but "Returned" and its sort button need more.
    const returned = widths[1 + colIndex('Returned')]
    expect(returned).toBeGreaterThanOrEqual(Math.ceil('Returned'.length * 7.5) + 12 + 18)
    expect(widths[1 + colIndex('LoanID')]).toBe(100) // a heading that fits keeps the type's width
  })

  it('dates show dd/mm/yyyy and currency shows £', async () => {
    await open('tblBooks')
    expect(cell(0, 'Published')).toHaveTextContent('12/03/2015')
    expect(cell(0, 'Price')).toHaveTextContent('£7.99')
  })

  it('yes/no shows a checkbox and Space toggles it', async () => {
    const user = await open('tblBooks')
    const box = within(cell(0, 'InStock')).getByRole('checkbox')
    expect(box).toHaveAttribute('aria-checked', 'true')
    await user.click(cell(0, 'Price'))
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(cell(0, 'InStock')).toHaveFocus()
    await user.keyboard(' ')
    expect(await within(cell(0, 'InStock')).findByRole('checkbox', { checked: false })).toBeInTheDocument()
    await waitFor(() => expect(stored('tblBooks')[0].InStock).toBe(false))
  })

  it('editing a number saves on Tab', async () => {
    const user = await open('tblMembers')
    await user.click(cell(0, 'Year'))
    await user.keyboard('9')
    expect(within(cell(0, 'Year')).getByRole('textbox')).toHaveValue('9')
    await user.keyboard('{Tab}')
    expect(await within(cell(0, 'Email')).findByText('ava.jones@school.example')).toBeInTheDocument()
    expect(cell(0, 'Year')).toHaveTextContent('9')
    // leaving the record (Tab out of its last field) saves it
    await user.keyboard('{Tab}')
    await screen.findByText('Record: 2 of 10')
    await waitFor(() => expect(stored('tblMembers')[0].Year).toBe(9))
  })

  it('invalid value keeps the cell in edit mode', async () => {
    const user = await open('tblMembers')
    await user.click(cell(0, 'Year'))
    await user.keyboard('abc{Tab}')
    expect(await dialog()).toHaveTextContent("The value you entered isn't valid for this field.")
    await ok(user)
    const input = within(cell(0, 'Year')).getByRole('textbox')
    expect(input).toHaveValue('abc')
    expect(input).toHaveFocus()
    expect(stored('tblMembers')[0].Year).toBe(7)
    // clicking away is refused the same way
    await user.click(cell(1, 'Surname'))
    expect(await dialog()).toHaveTextContent("The value you entered isn't valid for this field.")
    await ok(user)
    expect(within(cell(0, 'Year')).getByRole('textbox')).toHaveValue('abc')
    // Esc gives up the edit
    await user.keyboard('{Escape}')
    expect(within(cell(0, 'Year')).queryByRole('textbox')).toBeNull()
    expect(cell(0, 'Year')).toHaveTextContent('7')
  })

  it('Esc restores the previous value', async () => {
    const user = await open('tblMembers')
    await user.click(cell(0, 'Surname'))
    await user.keyboard('Zed')
    expect(within(cell(0, 'Surname')).getByRole('textbox')).toHaveValue('Zed')
    await user.keyboard('{Escape}')
    expect(within(cell(0, 'Surname')).queryByRole('textbox')).toBeNull()
    expect(cell(0, 'Surname')).toHaveTextContent('Jones')
    // F2 edits the current value
    await user.keyboard('{F2}')
    expect(within(cell(0, 'Surname')).getByRole('textbox')).toHaveValue('Jones')
  })

  it('validation text is shown when the rule fails', async () => {
    const model = withField('tblMembers', 'Year', { validationRule: 'Between 7 And 13', validationText: 'Year must be from 7 to 13.' })
    const user = await open('tblMembers', model)
    await user.click(cell(0, 'Year'))
    await user.keyboard('20{Tab}')
    expect(await dialog()).toHaveTextContent('Year must be from 7 to 13.')
    await ok(user)
    expect(within(cell(0, 'Year')).getByRole('textbox')).toHaveValue('20')
  })

  it('required field blank on record save shows the Required message', async () => {
    const model = withField('tblMembers', 'Surname', { required: true })
    const user = await open('tblMembers', model)
    await user.click(cell(10, 'FirstName'))
    await user.keyboard('Zoe{ArrowUp}')
    expect(await dialog()).toHaveTextContent("You must enter a value in the 'Surname' field.")
    await ok(user)
    expect(stored('tblMembers')).toHaveLength(10)
    // the record is still being edited, below it a fresh new-record row
    expect(cell(10, 'FirstName')).toHaveTextContent('Zoe')
    expect(selector(11)).toHaveTextContent('*')
    expect(cell(10, 'Surname')).toHaveFocus()
  })

  it('new record with a duplicate primary key shows the duplicate message', async () => {
    const model: DatabaseModel = {
      ...starterLibrary.model,
      tables: [
        ...starterLibrary.model.tables,
        { name: 'tblCodes', fields: [{ name: 'Code', type: 'ShortText', fieldSize: 5 }, { name: 'Label', type: 'ShortText' }], primaryKey: ['Code'] },
      ],
    }
    const data = { ...starterLibrary.data, tblCodes: [{ Code: 'A', Label: 'Alpha' }] }
    const user = await open('tblCodes', model, data)
    await user.click(cell(1, 'Code'))
    await user.keyboard('a{Tab}Again{ArrowUp}')
    expect(await dialog()).toHaveTextContent(DUPLICATE_KEY_MESSAGE)
    await ok(user)
    expect(stored('tblCodes')).toHaveLength(1)
    expect(cell(1, 'Label')).toHaveTextContent('Again')
  })

  it('typing in the new-record row adds a record and a fresh new-record row', async () => {
    const user = await open('tblMembers')
    await user.click(cell(10, 'FirstName'))
    await user.keyboard('Zoe')
    expect(selector(11)).toHaveTextContent('*') // a fresh new-record row appears at once
    await user.keyboard('{Tab}Adams{Tab}{Tab}{Tab}') // FirstName, Surname, Year, Email, then the next record
    expect(await screen.findByText('Record: 12 of 11')).toBeInTheDocument()
    await waitFor(() => {
      expect(stored('tblMembers')).toHaveLength(11)
      expect(stored('tblMembers')[10]).toMatchObject({ MemberID: 11, FirstName: 'Zoe', Surname: 'Adams', Year: null })
    })
    expect(dataRows()).toHaveLength(12)
    expect(cell(10, 'MemberID')).toHaveTextContent('11')
    expect(selector(11)).toHaveTextContent('*')
  })

  it('AutoNumber is assigned and not editable', async () => {
    const user = await open('tblMembers')
    await user.click(cell(10, 'Surname'))
    await user.keyboard('New{ArrowUp}')
    expect(await within(cell(10, 'MemberID')).findByText('11')).toBeInTheDocument()
    await user.click(cell(10, 'MemberID'))
    await user.keyboard('5')
    expect(within(cell(10, 'MemberID')).queryByRole('textbox')).toBeNull()
    await user.keyboard('{F2}')
    expect(within(cell(10, 'MemberID')).queryByRole('textbox')).toBeNull()
    expect(cell(10, 'MemberID')).toHaveTextContent('11')
  })

  it('Sort Z to A reorders the view but not the stored data', async () => {
    const user = await open('tblMembers')
    await user.click(screen.getByRole('button', { name: 'Sort options for Surname' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sort Z to A' }))
    expect(cell(0, 'Surname')).toHaveTextContent('Wilson')
    expect(cell(9, 'Surname')).toHaveTextContent('Brown')
    const header = headers()[colIndex('Surname')]
    expect(header).toHaveTextContent('▼')
    expect(header).toHaveAttribute('aria-sort', 'descending')
    expect(stored('tblMembers')[0].Surname).toBe('Jones')
    await user.click(screen.getByRole('button', { name: 'Sort options for Surname' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sort A to Z' }))
    expect(cell(0, 'Surname')).toHaveTextContent('Brown')
    expect(headers()[colIndex('Surname')]).toHaveTextContent('▲')
  })

  it('delete asks for confirmation and Cancel keeps the record', async () => {
    const user = await open('tblMembers')
    await user.click(selector(7)) // Grace Evans, no loans
    expect(dataRows()[7]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Delete}')
    expect(await dialog()).toHaveTextContent(
      "You are about to delete 1 record(s). If you click Yes, you won't be able to undo this Delete operation. Are you sure you want to delete these records?",
    )
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'No' }))
    expect(stored('tblMembers')).toHaveLength(10)
    expect(cell(7, 'FirstName')).toHaveTextContent('Grace')
    // and Yes deletes it (from the context menu this time)
    await user.pointer({ keys: '[MouseRight]', target: selector(7) })
    await user.click(screen.getByRole('menuitem', { name: 'Delete Record' }))
    await user.click(within(await dialog()).getByRole('button', { name: 'Yes' }))
    await screen.findByText('Record: 8 of 9')
    await waitFor(() => expect(stored('tblMembers').map((m) => m.FirstName)).not.toContain('Grace'))
    expect(dataRows()).toHaveLength(10)
  })

  it('delete a book with loans shows the related-records message', async () => {
    const user = await open('tblBooks')
    await user.click(selector(0))
    await user.keyboard('{Delete}')
    await user.click(within(await dialog()).getByRole('button', { name: 'Yes' }))
    expect(await dialog()).toHaveTextContent("You cannot delete or change the record because table 'tblLoans' includes related records.")
    await ok(user)
    expect(stored('tblBooks')).toHaveLength(10)
    expect(cell(0, 'Title')).toHaveTextContent('The Silent Harbour')
  })

  it('empty table shows only the new-record row', async () => {
    await open('tblLoans', starterLibrary.model, { ...starterLibrary.data, tblLoans: [] })
    expect(dataRows()).toHaveLength(1)
    expect(selector(0)).toHaveTextContent('*')
    expect(cell(0, 'LoanID')).toHaveTextContent('(AutoNumber)')
  })

  it('value-list field shows a select with the list', async () => {
    const model = withField('tblBooks', 'Genre', { lookupValues: ['Mystery', 'Sci-Fi', 'Travel'] })
    const user = await open('tblBooks', model)
    await user.click(cell(0, 'Genre'))
    await user.keyboard('{F2}')
    const select = within(cell(0, 'Genre')).getByRole('combobox')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'Mystery', 'Sci-Fi', 'Travel'])
    expect(select).toHaveValue('Mystery')
    await user.selectOptions(select, 'Travel')
    await user.keyboard('{Tab}')
    expect(await within(cell(0, 'Genre')).findByText('Travel')).toBeInTheDocument()
  })

  it('Shift+Space selects the record, then Delete asks for confirmation (keyboard only)', async () => {
    const user = await open('tblMembers')
    await user.click(cell(0, 'FirstName'))
    await user.keyboard('{ArrowDown>7/}')
    expect(cell(7, 'FirstName')).toHaveFocus()
    await user.keyboard('{Shift>}[Space]{/Shift}')
    expect(dataRows()[7]).toHaveAttribute('aria-selected', 'true')
    expect(selector(7)).toHaveFocus()
    await user.keyboard('{Delete}')
    expect(await dialog()).toHaveTextContent(
      "You are about to delete 1 record(s). If you click Yes, you won't be able to undo this Delete operation. Are you sure you want to delete these records?",
    )
    await user.keyboard('{Escape}') // No
    expect(stored('tblMembers')).toHaveLength(10)
    // the record menu key opens Delete Record
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByRole('menuitem', { name: 'Delete Record' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.click(within(await dialog()).getByRole('button', { name: 'Yes' }))
    await screen.findByText('Record: 8 of 9')
    await waitFor(() => expect(stored('tblMembers').map((m) => m.FirstName)).not.toContain('Grace'))
  })

  it('Alt+Down opens the sort menu and Sort Z to A works from the keyboard', async () => {
    const user = await open('tblMembers')
    await user.click(cell(0, 'Surname'))
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
    const menu = screen.getByRole('menu', { name: 'Sort Surname' })
    expect(within(menu).getByRole('menuitem', { name: 'Sort A to Z' })).toHaveFocus()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(cell(0, 'Surname')).toHaveTextContent('Wilson')
    // focus is back on the active cell (Jones, now further down)
    expect(cell(7, 'Surname')).toHaveTextContent('Jones')
    expect(cell(7, 'Surname')).toHaveFocus()
    // Escape closes the menu without sorting and gives focus back too
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(cell(7, 'Surname')).toHaveFocus()
    expect(cell(0, 'Surname')).toHaveTextContent('Wilson')
  })

  it('edit and delete while sorted act on the right stored record', async () => {
    const user = await open('tblMembers')
    await user.click(screen.getByRole('button', { name: 'Sort options for FirstName' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sort Z to A' }))
    // Priya (stored index 3) is shown first
    expect(cell(0, 'FirstName')).toHaveTextContent('Priya')
    await user.click(cell(0, 'Year'))
    await user.keyboard('12{ArrowDown}')
    await screen.findByText('Record: 2 of 10')
    await waitFor(() => {
      expect(stored('tblMembers')[3]).toMatchObject({ FirstName: 'Priya', Year: 12 })
      expect(stored('tblMembers')[0]).toMatchObject({ FirstName: 'Ava', Year: 7 })
    })
    // Grace (stored index 7) is fourth in this order
    expect(cell(3, 'FirstName')).toHaveTextContent('Grace')
    await user.click(selector(3))
    await user.keyboard('{Delete}')
    await user.click(within(await dialog()).getByRole('button', { name: 'Yes' }))
    await screen.findByText('Record: 4 of 9')
    await waitFor(() =>
      expect(stored('tblMembers').map((m) => m.FirstName)).toEqual(['Ava', 'Ben', 'Chloe', 'Priya', 'Dan', 'Ella', 'Finn', 'Harry', 'Isla']),
    )
    expect(cell(3, 'FirstName')).toHaveTextContent('Finn')
  })

  it('a pending new record is saved when the tab is closed', async () => {
    const user = await open('tblMembers')
    await user.click(cell(10, 'FirstName'))
    await user.keyboard('Zoe{Tab}')
    await within(cell(10, 'FirstName')).findByText('Zoe')
    await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
    await screen.findByText(/"FirstName":"Zoe"/)
    await waitFor(() => expect(stored('tblMembers')).toHaveLength(11))
  })

  describe('C2: a record being typed is saved when the pupil leaves the datasheet', () => {
    const REQUIRED = "You must enter a value in the 'Surname' field."
    const CLOSE_ANYWAY = "This record can't be saved. Close anyway and lose your changes?"
    const tab = (name: string) => screen.getByRole('tab', { name })

    it('switching tab saves the record being typed', async () => {
      const user = await open('tblMembers')
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe')
      await user.click(tab('Relationships'))
      await waitFor(() => expect(stored('tblMembers')).toHaveLength(11))
      expect(stored('tblMembers')[10]).toMatchObject({ FirstName: 'Zoe' })
      expect(tab('Relationships')).toHaveAttribute('aria-selected', 'true')
    })

    it('a query opened from the navigation pane sees the record being typed', async () => {
      const qry = {
        name: 'qryMembers',
        sources: ['tblMembers'],
        joins: [],
        columns: [{ field: 'tblMembers.*', table: 'tblMembers', show: true, criteria: [''] }],
        totals: false,
      }
      const user = await open('tblMembers', { ...starterLibrary.model, queries: [qry] })
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe')
      const item = within(screen.getByRole('list', { name: 'Queries' })).getByText('qryMembers').closest('li') as HTMLElement
      await user.dblClick(item)
      const results = await screen.findByRole('grid', { name: 'qryMembers' })
      expect(await within(results).findByText('Zoe')).toBeInTheDocument()
    })

    it('a record that breaks a rule blocks the tab switch', async () => {
      const user = await open('tblMembers', withField('tblMembers', 'Surname', { required: true }))
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe')
      await user.click(tab('Relationships'))
      expect(await dialog()).toHaveTextContent(REQUIRED)
      await ok(user)
      expect(tab('tblMembers')).toHaveAttribute('aria-selected', 'true')
      expect(stored('tblMembers')).toHaveLength(10)
      expect(cell(10, 'FirstName')).toHaveTextContent('Zoe')
    })

    it('Ctrl+S saves the record being typed', async () => {
      const user = await open('tblMembers')
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe{Control>}s{/Control}')
      await waitFor(() => expect(stored('tblMembers')).toHaveLength(11))
      expect(stored('tblMembers')[10]).toMatchObject({ FirstName: 'Zoe' })
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('closing with a record that breaks a rule asks; No keeps the tab, Yes closes and drops it', async () => {
      const user = await open('tblMembers', withField('tblMembers', 'Surname', { required: true }))
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe')
      await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
      expect(await dialog()).toHaveTextContent(REQUIRED)
      await ok(user)
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(CLOSE_ANYWAY))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'No' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(tab('tblMembers')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
      expect(await dialog()).toHaveTextContent(REQUIRED)
      await ok(user)
      await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(CLOSE_ANYWAY))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
      await waitFor(() => expect(screen.queryByRole('tab', { name: 'tblMembers' })).toBeNull())
      await new Promise((r) => setTimeout(r, 50))
      expect(screen.queryByRole('dialog')).toBeNull() // no message after the tab has gone
      expect(stored('tblMembers')).toHaveLength(10)
    })

    it('when records go elsewhere (e.g. a cascade delete) the edit lands on its own record', async () => {
      const { model, data } = starterLibraryNoRelationships
      const user = await open('tblMembers', model, data)
      await user.click(cell(2, 'Surname'))
      await user.keyboard('Newname{Tab}')
      await within(cell(2, 'Surname')).findByText('Newname')
      await act(async () => {
        await appApi.run((ws) => deleteRecord(ws, 'tblMembers', 0) as Promise<OpResult>)
      })
      await waitFor(() => expect(stored('tblMembers')).toHaveLength(9))
      await user.keyboard('{ArrowDown}')
      await waitFor(() => expect(stored('tblMembers').find((m) => m.MemberID === 3)).toMatchObject({ Surname: 'Newname' }))
      expect(stored('tblMembers').filter((m) => m.Surname === 'Newname')).toHaveLength(1)
    })

    it('when the record itself has gone, the edit is refused and lands nowhere', async () => {
      const { model, data } = starterLibraryNoRelationships
      const user = await open('tblMembers', model, data)
      const before = stored('tblMembers')
      await user.click(cell(2, 'Surname'))
      await user.keyboard('Newname{Tab}')
      await within(cell(2, 'Surname')).findByText('Newname')
      await act(async () => {
        await appApi.run((ws) => deleteRecord(ws, 'tblMembers', 2) as Promise<OpResult>)
      })
      await waitFor(() => expect(stored('tblMembers')).toHaveLength(9))
      await user.keyboard('{ArrowDown}')
      expect(await dialog()).toHaveTextContent('The record was changed or deleted after you started editing it.')
      await ok(user)
      expect(stored('tblMembers')).toEqual(before.filter((_, i) => i !== 2))
    })

    /** Probe, a new Table1 with a field (unsaved), then tblMembers with 'Zoe' typed but not saved. */
    async function pendingWithDirtyTable1(model: DatabaseModel) {
      const user = userEvent.setup()
      render(<App initialWorkspace={newWorkspace(model, starterLibrary.data)} />)
      await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
      await user.click(screen.getByRole('button', { name: 'Relationships' }))
      await user.click(screen.getByRole('tab', { name: 'Create' }))
      await user.click(screen.getByRole('button', { name: 'Table Design' }))
      await user.type(screen.getAllByRole('textbox', { name: 'Field Name' })[0], 'Code')
      await user.tab()
      const item = within(screen.getByRole('list', { name: 'Tables' })).getByText('tblMembers').closest('li') as HTMLElement
      await user.dblClick(item)
      await user.click(cell(10, 'FirstName'))
      await user.keyboard('Zoe')
      return user
    }
    const qryMembers = {
      name: 'qryMembers',
      sources: ['tblMembers'],
      joins: [],
      columns: [{ field: 'tblMembers.*', table: 'tblMembers', show: true, criteria: [''] }],
      totals: false,
    }

    it('closing another dirty tab commits the datasheet first; Cancel there still leaves the record saved', async () => {
      const user = await pendingWithDirtyTable1({ ...starterLibrary.model, queries: [qryMembers] })
      await user.click(screen.getByRole('button', { name: 'Close Table1' }))
      const q = await dialog()
      expect(q).toHaveTextContent("Do you want to save changes to the design of table 'Table1'?")
      await user.click(within(q).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(stored('tblMembers')).toHaveLength(11))
      const item = within(screen.getByRole('list', { name: 'Queries' })).getByText('qryMembers').closest('li') as HTMLElement
      await user.dblClick(item)
      const results = await screen.findByRole('grid', { name: 'qryMembers' })
      expect(await within(results).findByText('Zoe')).toBeInTheDocument()
    })

    it('closing another tab is blocked when the datasheet record can’t be saved', async () => {
      const m = withField('tblMembers', 'Surname', { required: true })
      const user = await pendingWithDirtyTable1(m)
      await user.click(screen.getByRole('button', { name: 'Close Table1' }))
      expect(await dialog()).toHaveTextContent(REQUIRED)
      await ok(user)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(tab('tblMembers')).toHaveAttribute('aria-selected', 'true')
      expect(tab('Table1')).toBeInTheDocument()
      expect(stored('tblMembers')).toHaveLength(10)
    })
  })
})
