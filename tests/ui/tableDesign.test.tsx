// @vitest-environment jsdom
// Table Design view (Task 9): field list, data types, primary keys, insert/delete rows and the
// Access save prompts (Save As, no primary key, data-loss warnings, save before Datasheet view).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import type { DatabaseModel, Dataset, Field, Table } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { TableDesign } from '../../src/ui/design/TableDesign'
import { registerView, type ViewProps } from '../../src/ui/Shell'
import { DUPLICATE_KEY_MESSAGE } from '../../src/workspace/design'
import { newWorkspace } from '../../src/workspace/workspace'

// A probe in the Relationships slot shows the stored model and data, so tests can check what was saved.
// It also keeps the app API so a test can dispatch actions the UI no longer offers (e.g. a remount).
let appApi: AppApi
function Probe() {
  const api = useApp()
  appApi = api
  const { state } = api
  return <pre data-testid="probe">{JSON.stringify({ model: state.ws.model, data: state.ws.data })}</pre>
}
let restore: (() => void)[] = []
beforeEach(() => {
  restore = [registerView('relationships', Probe)]
})
afterEach(() => restore.forEach((r) => r()))

const NO_PK_QUESTION =
  "There is no primary key defined. Although a primary key isn't required, it's highly recommended that every table have one. Do you want to create a primary key now?"
const DELETE_FIELDS_QUESTION = 'Do you want to permanently delete the selected field(s) and all the data in the field(s)?'

type User = ReturnType<typeof userEvent.setup>

function setup(model: DatabaseModel = starterLibrary.model, data: Dataset = starterLibrary.data) {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(model, data)} />)
  return user
}

/** Opens the probe (it stays mounted in a hidden tab) and goes back to `tab`. */
async function withProbe(user: User) {
  await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
  await user.click(screen.getByRole('button', { name: 'Relationships' }))
}
const saved = (): { model: DatabaseModel; data: Dataset } => JSON.parse(screen.getByTestId('probe').textContent ?? '{}')
const savedTable = (name: string): Table | undefined => saved().model.tables.find((t) => t.name === name)

async function newTable(user: User) {
  await withProbe(user)
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Table Design' }))
}

async function openDesign(user: User, table: string) {
  await withProbe(user)
  const item = within(screen.getByRole('list', { name: 'Tables' })).getByText(table).closest('li') as HTMLElement
  await user.pointer({ keys: '[MouseRight]', target: item })
  await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
}

const grid = () => screen.getByRole('grid', { name: /Fields of/ })
const dataRows = () => within(grid()).getAllByRole('row').slice(1)
const nameInput = (r: number) => within(dataRows()[r]).getByRole('textbox', { name: 'Field Name' })
const typeSelect = (r: number) => within(dataRows()[r]).getByRole('combobox', { name: 'Data Type' })
const selector = (r: number) => within(dataRows()[r]).getByRole('rowheader')
const fieldNames = () =>
  dataRows()
    .map((_, i) => (nameInput(i) as HTMLInputElement).value)
    .filter((n) => n !== '')
const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const ribbonButton = (name: string) => within(ribbonPanel()).getByRole('button', { name })
const dialog = () => screen.findByRole('dialog')
const answer = async (user: User, button: string) => user.click(within(await dialog()).getByRole('button', { name: button }))

/** Types a field name into row `r` and commits it with Tab. */
async function typeName(user: User, r: number, name: string) {
  await user.clear(nameInput(r))
  if (name !== '') await user.type(nameInput(r), name)
  await user.tab()
}

const save = async (user: User) => {
  await user.click(nameInput(0))
  await user.keyboard('{Control>}s{/Control}')
}

describe('table design', () => {
  it('new table opens as Table1 with empty rows', async () => {
    const user = setup()
    await newTable(user)
    expect(screen.getByRole('tab', { name: 'Table1' })).toHaveAttribute('aria-selected', 'true')
    expect(grid()).toHaveAccessibleName('Fields of Table1')
    const headers = within(grid()).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Field Name', 'Data Type'])
    expect(dataRows().length).toBeGreaterThan(0)
    expect(fieldNames()).toEqual([])
    // the contextual tab is shown with the design commands
    expect(screen.getByRole('tab', { name: 'Table Design' })).toHaveAttribute('aria-selected', 'true')
    for (const c of ['View', 'Primary Key', 'Insert Rows', 'Delete Rows']) expect(ribbonButton(c)).toBeInTheDocument()
    // the property sheet slot is there for Task 10
    expect(document.querySelector('[data-slot="property-sheet"]')).not.toBeNull()
  })

  it('adding a field row and choosing a type updates the draft', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'StudentName')
    expect(typeSelect(0)).toHaveValue('ShortText')
    expect(Array.from(typeSelect(0).querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'Short Text', 'Long Text', 'Number', 'Currency', 'Date/Time', 'Yes/No', 'AutoNumber',
    ])
    await typeName(user, 1, 'Age')
    await user.selectOptions(typeSelect(1), 'Number')
    expect(typeSelect(1)).toHaveValue('Number')
    expect(fieldNames()).toEqual(['StudentName', 'Age'])
    // the draft makes the close prompt appear; Cancel keeps everything
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of table 'Table1'?")
    await answer(user, 'Cancel')
    expect(fieldNames()).toEqual(['StudentName', 'Age'])
    expect(typeSelect(1)).toHaveValue('Number')
  })

  it('Tab from a new Field Name goes to that row\'s Data Type (found in the browser e2e run)', async () => {
    const user = setup()
    await newTable(user)
    await user.click(nameInput(0))
    await user.keyboard('PupilID')
    await user.tab()
    await waitFor(() => expect(typeSelect(0)).toHaveFocus())
    expect(fieldNames()).toEqual(['PupilID'])
    // Tab from the Data Type goes on to the next row's Field Name.
    await user.tab()
    expect(nameInput(1)).toHaveFocus()
    // Tab from a blank Field Name goes on to the next row, as there is no Data Type box.
    await user.tab()
    expect(nameInput(2)).toHaveFocus()
  })

  it('duplicate field name is refused', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Name')
    await typeName(user, 1, ' name ')
    expect(await dialog()).toHaveTextContent('Field names must be unique.')
    await answer(user, 'OK')
    expect(fieldNames()).toEqual(['Name'])
    // forbidden characters are refused too
    await typeName(user, 1, 'a.b')
    expect(await dialog()).toHaveTextContent('A field name cannot contain')
    await answer(user, 'OK')
    expect(fieldNames()).toEqual(['Name'])
    // clearing an existing name is refused
    await typeName(user, 0, '')
    expect(await dialog()).toBeInTheDocument()
    await answer(user, 'OK')
    expect(fieldNames()).toEqual(['Name'])
    // a padded unique name is trimmed
    await typeName(user, 1, '  Age  ')
    expect(fieldNames()).toEqual(['Name', 'Age'])
  })

  it('primary key toggles on the selected row and shows the key icon', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Code')
    await typeName(user, 1, 'Title')
    await user.click(selector(0))
    await user.click(ribbonButton('Primary Key'))
    expect(selector(0)).toHaveTextContent('Primary key')
    expect(selector(1)).not.toHaveTextContent('Primary key')
    expect(ribbonButton('Primary Key')).toHaveAttribute('aria-pressed', 'true')
    await user.click(ribbonButton('Primary Key'))
    expect(selector(0)).not.toHaveTextContent('Primary key')
    // right-click on a row selector offers Primary Key too
    await user.pointer({ keys: '[MouseRight]', target: selector(1) })
    await user.click(screen.getByRole('menuitem', { name: 'Primary Key' }))
    expect(selector(1)).toHaveTextContent('Primary key')
    expect(selector(0)).not.toHaveTextContent('Primary key')
  })

  it('Ctrl+click selects two rows and Primary Key makes a composite key', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'A')
    await typeName(user, 1, 'B')
    await typeName(user, 2, 'C')
    await user.click(selector(0))
    await user.keyboard('{Control>}')
    await user.click(selector(2))
    await user.keyboard('{/Control}')
    expect(dataRows()[0]).toHaveAttribute('aria-selected', 'true')
    expect(dataRows()[2]).toHaveAttribute('aria-selected', 'true')
    await user.click(ribbonButton('Primary Key'))
    expect(selector(0)).toHaveTextContent('Primary key')
    expect(selector(1)).not.toHaveTextContent('Primary key')
    expect(selector(2)).toHaveTextContent('Primary key')
    // save: the composite key is stored in field order, no primary-key question
    await save(user)
    const box = within(await dialog())
    await user.clear(box.getByRole('textbox', { name: 'Table Name' }))
    await user.type(box.getByRole('textbox', { name: 'Table Name' }), 'tblABC')
    await user.click(box.getByRole('button', { name: 'OK' }))
    expect(await screen.findByRole('tab', { name: 'tblABC' })).toBeInTheDocument()
    expect(savedTable('tblABC')?.primaryKey).toEqual(['A', 'C'])
  })

  it('first save asks for a name and creates the table', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'StudentID')
    await user.selectOptions(typeSelect(0), 'AutoNumber')
    await user.click(selector(0))
    await user.click(ribbonButton('Primary Key'))
    await save(user)
    const box = within(await dialog())
    expect(box.getByText('Save As')).toBeInTheDocument()
    const input = box.getByRole('textbox', { name: 'Table Name' })
    expect(input).toHaveValue('Table1')
    // blank, space-padded and duplicate names are refused by checkObjectName
    for (const [name, message] of [
      ['   ', 'Enter a name for the object.'],
      [' tblStudents', 'A name cannot start or end with a space.'],
      ['TBLBOOKS', "The object 'TBLBOOKS' already exists. Use a different name."],
    ]) {
      await user.clear(input)
      await user.type(input, name)
      await user.click(box.getByRole('button', { name: 'OK' }))
      const err = screen.getAllByRole('dialog').at(-1)!
      expect(err).toHaveTextContent(message)
      await user.click(within(err).getByRole('button', { name: 'OK' }))
      expect(screen.getByRole('textbox', { name: 'Table Name' })).toBeInTheDocument()
    }
    expect(savedTable('Table1')).toBeUndefined()
    await user.clear(input)
    await user.type(input, 'tblStudents{Enter}')
    expect(await screen.findByRole('tab', { name: 'tblStudents' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      expect(savedTable('tblStudents')).toEqual({
        name: 'tblStudents',
        fields: [{ name: 'StudentID', type: 'AutoNumber' }],
        primaryKey: ['StudentID'],
      })
      expect(saved().data.tblStudents).toEqual([])
    })
    expect(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblStudents')).toBeInTheDocument()
    // saved: closing no longer asks
    await user.click(screen.getByRole('button', { name: 'Close tblStudents' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('tab', { name: 'tblStudents' })).toBeNull()
  })

  it('saving with no primary key asks the exact question; Yes adds an ID AutoNumber key', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Title')
    await save(user)
    await user.click(within(await dialog()).getByRole('button', { name: 'OK' })) // Save As: Table1
    const q = await dialog()
    expect(q).toHaveTextContent(NO_PK_QUESTION)
    expect(within(q).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel'])
    await answer(user, 'Yes')
    expect(await screen.findByDisplayValue('ID')).toBeInTheDocument()
    expect(savedTable('Table1')).toEqual({
      name: 'Table1',
      fields: [
        { name: 'ID', type: 'AutoNumber' },
        { name: 'Title', type: 'ShortText' },
      ],
      primaryKey: ['ID'],
    })
    expect(fieldNames()).toEqual(['ID', 'Title'])
    expect(selector(0)).toHaveTextContent('Primary key')
  })

  it('Yes to the primary-key question uses the selected rows when there are some', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Code')
    await typeName(user, 1, 'Title')
    await user.click(selector(1))
    await user.keyboard('{Control>}s{/Control}') // focus is in the selected row
    await answer(user, 'OK')
    expect(await dialog()).toHaveTextContent(NO_PK_QUESTION)
    await answer(user, 'Yes')
    await screen.findByRole('tab', { name: 'Table1' })
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(savedTable('Table1')?.primaryKey).toEqual(['Title'])
    expect(savedTable('Table1')?.fields.map((f) => f.name)).toEqual(['Code', 'Title'])
  })

  it('No saves without a key', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Title')
    await save(user)
    await answer(user, 'OK')
    expect(await dialog()).toHaveTextContent(NO_PK_QUESTION)
    await answer(user, 'No')
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(savedTable('Table1')).toEqual({ name: 'Table1', fields: [{ name: 'Title', type: 'ShortText' }], primaryKey: [] })
  })

  it('Cancel saves nothing', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Title')
    await save(user)
    await answer(user, 'OK')
    await answer(user, 'Cancel')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(savedTable('Table1')).toBeUndefined()
    // still a draft: closing asks, and No discards it
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of table 'Table1'?")
    await answer(user, 'No')
    expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull()
    expect(savedTable('Table1')).toBeUndefined()
  })

  it('Yes on the close prompt saves a new table through the same prompts', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Title')
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await answer(user, 'Yes')
    await answer(user, 'OK') // Save As
    await answer(user, 'Cancel') // primary key question: Cancel keeps the tab open
    expect(screen.getByRole('tab', { name: 'Table1' })).toBeInTheDocument()
    expect(savedTable('Table1')).toBeUndefined()
    await user.click(screen.getByRole('button', { name: 'Close Table1' }))
    await answer(user, 'Yes')
    await answer(user, 'OK')
    await answer(user, 'No')
    await screen.findByText(/"Table1"/)
    expect(screen.queryByRole('tab', { name: 'Table1' })).toBeNull()
    expect(savedTable('Table1')?.fields).toEqual([{ name: 'Title', type: 'ShortText' }])
  })

  it('renaming a field on an existing table keeps its data', async () => {
    const user = setup()
    const before = starterLibrary.data.tblMembers.map((r) => r.Email)
    await openDesign(user, 'tblMembers')
    expect(fieldNames()).toEqual(['MemberID', 'FirstName', 'Surname', 'Year', 'Email'])
    expect(selector(0)).toHaveTextContent('Primary key')
    await typeName(user, 4, 'EmailAddress')
    await save(user)
    await screen.findByText(/EmailAddress/)
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => {
      const t = savedTable('tblMembers')!
      expect(t.fields.map((f) => f.name)).toEqual(['MemberID', 'FirstName', 'Surname', 'Year', 'EmailAddress'])
      expect(t.fields[4].fieldSize).toBe(80)
      expect(saved().data.tblMembers.map((r) => r.EmailAddress)).toEqual(before)
      expect(saved().data.tblMembers[0]).not.toHaveProperty('Email')
    })
    // saved: the draft is gone, so closing does not ask
    await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('changing a type with unconvertible data shows the warning and No leaves data and design untouched', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await user.selectOptions(typeSelect(1), 'Number') // Title → Number
    await save(user)
    const w = await dialog()
    expect(w).toHaveTextContent(/^.*Some data may be lost\./)
    expect(w).toHaveTextContent("can't be converted to Number")
    expect(within(w).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No'])
    await answer(user, 'No')
    expect(savedTable('tblBooks')).toEqual(starterLibrary.model.tables.find((t) => t.name === 'tblBooks'))
    expect(saved().data.tblBooks).toEqual(starterLibrary.data.tblBooks)
    // the draft is kept
    expect(typeSelect(1)).toHaveValue('Number')
    await user.click(screen.getByRole('button', { name: 'Close tblBooks' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of table 'tblBooks'?")
    await answer(user, 'Cancel')
    // Yes applies it: the titles become empty
    await save(user)
    await answer(user, 'Yes')
    await screen.findByText(/"Title","type":"Number"/)
    await waitFor(() => expect(saved().data.tblBooks.every((r) => r.Title === null)).toBe(true))
  })

  it('shrinking a size warns', async () => {
    // Field size is edited in the property sheet (Task 10); a stub sheet uses the onChange path.
    function Sheet({ field, onChange }: { field: Field | null; onChange: (f: Field) => void }) {
      if (!field) return null
      return (
        <button type="button" onClick={() => onChange({ ...field, fieldSize: 5 })}>
          Shrink {field.name}
        </button>
      )
    }
    const WithSheet = (p: ViewProps) => <TableDesign {...p} renderPropertySheet={(props) => <Sheet {...props} />} />
    restore.push(registerView('table:design', WithSheet))
    const user = setup()
    await openDesign(user, 'tblBooks')
    await user.click(nameInput(1))
    await user.click(screen.getByRole('button', { name: 'Shrink Title' }))
    await save(user)
    const w = await dialog()
    expect(w).toHaveTextContent('Some data may be lost.')
    expect(w).toHaveTextContent("The size of the field 'Title' is smaller than before")
    await answer(user, 'Yes')
    await screen.findByText(/"fieldSize":5/)
    await waitFor(() => expect(saved().data.tblBooks[0].Title).toBe('The S'))
  })

  it('deleting a field with data asks the exact confirmation', async () => {
    const user = setup()
    await openDesign(user, 'tblBooks')
    await user.click(selector(3)) // Genre
    await user.click(ribbonButton('Delete Rows'))
    const q = await dialog()
    expect(q).toHaveTextContent(DELETE_FIELDS_QUESTION)
    expect(within(q).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No'])
    await answer(user, 'No')
    expect(fieldNames()).toContain('Genre')
    await user.click(selector(3))
    await user.click(ribbonButton('Delete Rows'))
    await answer(user, 'Yes')
    expect(fieldNames()).not.toContain('Genre')
    // saving does not ask again about the deleted data
    await save(user)
    await screen.findByText(/"InStock"/)
    await screen.findByText((_, el) => el?.getAttribute('data-testid') === 'probe' && !el.textContent!.includes('Genre'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(saved().data.tblBooks[0]).not.toHaveProperty('Genre'))
  })

  it('insert rows adds a blank row above the current one; deleting a new field does not ask', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'B')
    await user.click(nameInput(0))
    await user.click(ribbonButton('Insert Rows'))
    expect((nameInput(0) as HTMLInputElement).value).toBe('')
    expect((nameInput(1) as HTMLInputElement).value).toBe('B')
    await typeName(user, 0, 'A')
    expect(fieldNames()).toEqual(['A', 'B'])
    await user.click(selector(0))
    await user.click(ribbonButton('Delete Rows'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fieldNames()).toEqual(['B'])
  })

  it('a primary key that duplicates is refused with the exact message', async () => {
    const user = setup()
    await openDesign(user, 'tblLoans')
    await user.click(selector(1)) // BookID has repeated values
    await user.click(ribbonButton('Primary Key'))
    await save(user)
    const e = await dialog()
    expect(e).toHaveTextContent(DUPLICATE_KEY_MESSAGE)
    await answer(user, 'OK')
    expect(savedTable('tblLoans')?.primaryKey).toEqual(['LoanID'])
    expect(selector(1)).toHaveTextContent('Primary key')
  })

  it('closing with changes asks the exact save question; No discards', async () => {
    const user = setup()
    await openDesign(user, 'tblMembers')
    // no changes: closes without asking
    await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await openDesign(user, 'tblMembers')
    await typeName(user, 1, 'GivenName')
    await user.click(screen.getByRole('button', { name: 'Close tblMembers' }))
    const q = await dialog()
    expect(q).toHaveTextContent("Do you want to save changes to the design of table 'tblMembers'?")
    expect(within(q).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel'])
    await answer(user, 'No')
    expect(screen.queryByRole('tab', { name: 'tblMembers' })).toBeNull()
    expect(savedTable('tblMembers')?.fields[1].name).toBe('FirstName')
    // reopening shows the saved design
    await openDesign(user, 'tblMembers')
    expect(fieldNames()[1]).toBe('FirstName')
  })

  it('zero fields cannot be saved', async () => {
    const user = setup()
    await newTable(user)
    await save(user)
    expect(await dialog()).toHaveTextContent('You must add at least one field.')
    await answer(user, 'OK')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('tab', { name: 'Table1' })).toBeInTheDocument()
    expect(savedTable('Table1')).toBeUndefined()
  })

  it('switching to Datasheet with unsaved changes asks to save first', async () => {
    const user = setup()
    await openDesign(user, 'tblMembers')
    await typeName(user, 1, 'GivenName')
    await user.click(ribbonButton('View'))
    const q = await dialog()
    expect(q).toHaveTextContent('You must save the table first. Do you want to save it now?')
    expect(within(q).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No'])
    await answer(user, 'No')
    expect(screen.getByRole('grid', { name: 'Fields of tblMembers' })).toBeInTheDocument()
    // Home → View asks too; Yes saves and switches
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(ribbonButton('View'))
    await user.click(screen.getByRole('menuitem', { name: 'Datasheet View' }))
    await answer(user, 'Yes')
    expect(await screen.findByRole('grid', { name: 'tblMembers' })).toBeInTheDocument()
    await waitFor(() => expect(savedTable('tblMembers')?.fields[1].name).toBe('GivenName'))
  })

  it('keyboard: arrows move between rows, Shift+Space selects a row', async () => {
    const user = setup()
    await openDesign(user, 'tblMembers')
    await user.click(nameInput(0))
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(nameInput(2)).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(nameInput(1)).toHaveFocus()
    await user.keyboard('{Shift>} {/Shift}')
    expect(dataRows()[1]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Shift>}{ArrowDown}{/Shift}')
    expect(dataRows()[2]).toHaveAttribute('aria-selected', 'true')
    expect(dataRows()[1]).toHaveAttribute('aria-selected', 'true')
  })

  it('a hidden design tab ignores Ctrl+S', async () => {
    const user = setup()
    await newTable(user)
    await typeName(user, 0, 'Title')
    // make the design tab hidden by switching to the probe tab
    await user.click(screen.getByRole('tab', { name: 'Relationships' }))
    const root = document.querySelector('[data-doc-view="design"]') as HTMLElement
    expect(root.closest('[role="tabpanel"]')).toHaveAttribute('hidden')
    const before = screen.getByTestId('probe').textContent
    // Ctrl+S reaching the hidden design view's root must be ignored: no Save As, no save
    fireEvent.keyDown(root, { key: 's', ctrlKey: true })
    await new Promise((r) => setTimeout(r, 50))
    // the Save As dialog would render inside the hidden panel, so look for it with hidden: true
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
    expect(screen.getByTestId('probe').textContent).toBe(before)
  })

  describe('C1: a design is never lost through the navigation pane or a remount', () => {
    it('nav Open on a dirty design asks the save-first question, and No stays in Design view', async () => {
      const user = setup()
      await openDesign(user, 'tblBooks')
      await typeName(user, 1, 'BookTitle')
      const item = within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement
      await user.dblClick(item)
      const q = await dialog()
      expect(q).toHaveTextContent('You must save the table first. Do you want to save it now?')
      await answer(user, 'No')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true')
      expect(document.querySelector('[data-doc-view="design"]')).not.toBeNull()
      expect(nameInput(1)).toHaveValue('BookTitle')
      expect(savedTable('tblBooks')?.fields[1].name).toBe('Title')
    })

    it('a rename survives a remount of the view, and saving keeps the data', async () => {
      const user = setup()
      await openDesign(user, 'tblBooks')
      await typeName(user, 1, 'BookTitle')
      const titles = saved().data.tblBooks.map((r) => r.Title)
      const docId = appApi.state.docs.find((d) => d.kind === 'table' && d.name === 'tblBooks')!.id
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'datasheet' }))
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'design' }))
      expect(nameInput(1)).toHaveValue('BookTitle')
      await save(user)
      await waitFor(() => expect(savedTable('tblBooks')?.fields[1].name).toBe('BookTitle'))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(saved().data.tblBooks.map((r) => r.BookTitle)).toEqual(titles)
    })

    it('a field deleted in an earlier Design session still warns before its data goes', async () => {
      const user = setup()
      await openDesign(user, 'tblBooks')
      await user.click(selector(3)) // Genre
      await user.click(ribbonButton('Delete Rows'))
      await answer(user, 'Yes')
      await waitFor(() => expect(fieldNames()).not.toContain('Genre'))
      const docId = appApi.state.docs.find((d) => d.kind === 'table' && d.name === 'tblBooks')!.id
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'datasheet' }))
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'design' }))
      await save(user)
      const warning = await dialog()
      expect(warning).toHaveTextContent("You are about to permanently delete the field 'Genre'")
      await answer(user, 'No')
      expect(savedTable('tblBooks')?.fields.map((f) => f.name)).toContain('Genre')
    })

    it('a saved field named like a built-in object key (constructor) keeps its data across a remount', async () => {
      const model: DatabaseModel = {
        tables: [{ name: 'tblX', fields: [{ name: 'ID', type: 'Number' }, { name: 'constructor', type: 'ShortText' }], primaryKey: ['ID'] }],
        relationships: [],
        queries: [],
      }
      const user = setup(model, { tblX: [{ ID: 1, constructor: 'a' }, { ID: 2, constructor: 'b' }] })
      await openDesign(user, 'tblX')
      await typeName(user, 0, 'Key')
      const docId = appApi.state.docs.find((d) => d.kind === 'table' && d.name === 'tblX')!.id
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'datasheet' }))
      act(() => appApi.dispatch({ type: 'setView', id: docId, view: 'design' }))
      await save(user)
      await waitFor(() => expect(savedTable('tblX')?.fields[0].name).toBe('Key'))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(saved().data.tblX.map((r) => r.constructor)).toEqual(['a', 'b'])
    })

    it('closing a design whose typed name is refused keeps the tab, without the close-anyway question', async () => {
      const user = setup()
      await newTable(user)
      await typeName(user, 0, 'Title')
      await user.type(nameInput(1), 'Title') // a duplicate, still being typed
      fireEvent.click(screen.getByRole('button', { name: 'Close Table1' })) // no blur: the close commits it
      const err = await dialog()
      expect(err).toHaveTextContent('Field names must be unique.')
      await answer(user, 'OK')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await new Promise((r) => setTimeout(r, 30))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByRole('tab', { name: 'Table1' })).toBeInTheDocument()
    })
  })
})
