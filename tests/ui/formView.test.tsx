// @vitest-environment jsdom
// Form View (Plan 4 Task 5): record navigation, data entry through the same record operations as
// the datasheet, calculated controls, continuous forms, read-only query forms and the shell rules.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import type { DatabaseModel, Dataset, FormControl, FormDef, QueryDef } from '../../src/model/types'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { DELETE_RECORDS_MESSAGE } from '../../src/ui/datasheet/Datasheet'
import { READ_ONLY_QUERY_FORM } from '../../src/ui/forms/FormView'
import { RI_CHILDREN, deleteRecord, validateField } from '../../src/workspace/records'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
}
const stored = (table: string) => api!.getState().ws.data[table]

const rect = (y: number, x = 120, w = 200) => ({ x, y, w, h: 24 })
const label = (id: string, caption: string, y: number): FormControl => ({ id, kind: 'label', name: `${caption}_Label`, caption, rect: rect(y, 8, 100) })
const text = (id: string, name: string, source: string, y: number, extra: Partial<FormControl> = {}): FormControl => ({
  id,
  kind: 'textbox',
  name,
  source,
  rect: rect(y),
  ...extra,
})

/** A columnar form on tblBooks with a combo box, a check box, a calculated box and header/footer totals. */
function booksForm(over: Partial<FormDef> = {}): FormDef {
  return {
    name: 'frmBooks',
    source: 'tblBooks',
    defaultView: 'single',
    width: 480,
    header: {
      height: 40,
      controls: [label('h1', 'Books', 8), text('h2', 'txtCount', '=Count(*)', 8, { rect: rect(8, 300, 60) })],
    },
    detail: {
      height: 230,
      controls: [
        label('l1', 'Title', 8),
        text('c1', 'Title', 'Title', 8),
        text('c2', 'Author', 'Author', 36),
        { id: 'c3', kind: 'combobox', name: 'Genre', source: 'Genre', rect: rect(64) },
        text('c4', 'Price', 'Price', 92),
        text('c5', 'Published', 'Published', 120),
        { id: 'c6', kind: 'checkbox', name: 'InStock', source: 'InStock', rect: rect(148, 120, 20) },
        text('c7', 'txtDouble', '=[Price]*2', 176, { style: { format: 'Currency' } }),
      ],
    },
    footer: { height: 30, controls: [text('f1', 'txtTotal', '=Sum([Price])', 4, { style: { format: 'Currency' } })] },
    ...over,
  }
}

const qryCheap: QueryDef = {
  name: 'qryCheap',
  sources: ['tblBooks'],
  joins: [],
  columns: [
    { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Price', table: 'tblBooks', show: true, criteria: ['<8'] },
  ],
  totals: false,
}

function wsWith(forms: FormDef[], base: { model: DatabaseModel; data: Dataset } = starterLibrary, queries: QueryDef[] = []): Workspace {
  const ws = newWorkspace(base.model, base.data)
  return { ...ws, model: { ...ws.model, forms, queries } }
}

async function openForm(ws: Workspace, name = 'frmBooks') {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  const item = within(screen.getByRole('list', { name: 'Forms' })).getByText(name).closest('li') as HTMLElement
  await user.dblClick(item)
  await screen.findByRole('region', { name: `${name}: Form View` })
  return user
}

const form = (name = 'frmBooks') => screen.getByRole('region', { name: `${name}: Form View` })
const box = (name: string) => within(form()).getByRole('textbox', { name })
const nav = () => within(form()).getByRole('toolbar', { name: 'Record navigation' })
const navButton = (name: string) => within(nav()).getByRole('button', { name })
const current = () => within(nav()).getByRole('textbox', { name: 'Current Record' })
const dialog = () => screen.findByRole('dialog')
const answer = async (user: ReturnType<typeof userEvent.setup>, button: string) =>
  user.click(within(await dialog()).getByRole('button', { name: button }))

async function at(title: string, position: number, of: number) {
  await waitFor(() => expect(box('Title')).toHaveValue(title))
  expect(current()).toHaveValue(String(position))
  expect(nav()).toHaveTextContent(`of ${of}`)
}

describe('Form View', () => {
  it('a columnar form shows the first record and Record: 1 of 10', async () => {
    await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    expect(nav()).toHaveTextContent('Record:')
    expect(box('Author')).toHaveValue('Ellis Grant')
    expect(box('Price')).toHaveValue('£7.99')
    expect(box('Published')).toHaveValue('12/03/2015')
    expect(within(form()).getByRole('checkbox', { name: 'InStock' })).toBeChecked()
    expect(within(form()).getByText('Books')).toBeInTheDocument()
    expect(within(form()).getByText('Title')).toBeInTheDocument()
    // header/footer totals over the whole source
    await waitFor(() => expect(box('txtCount')).toHaveValue('10'))
    await waitFor(() => expect(box('txtTotal')).toHaveValue('£98.46'))
  })

  it('Next/Previous/First/Last and typing a record number', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(navButton('Next record'))
    await at('Stars Over Leeds', 2, 10)
    await user.click(navButton('Last record'))
    await at('The Quiet Detective', 10, 10)
    await user.click(navButton('Previous record'))
    await at('Fossils and Bones', 9, 10)
    await user.click(navButton('First record'))
    await at('The Silent Harbour', 1, 10)
    expect(navButton('Previous record')).toBeDisabled()
    await user.clear(current())
    await user.type(current(), '5{Enter}')
    await at('Coding for Beginners', 5, 10)
  })

  it('editing a text box saves on leaving the record and the datasheet shows it', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Title'))
    await user.clear(box('Title'))
    await user.type(box('Title'), 'Harbour Lights')
    await user.keyboard('{Tab}')
    await waitFor(() => expect(box('Author')).toHaveFocus())
    // not saved yet: the record is saved when it is left
    expect(stored('tblBooks')[0].Title).toBe('The Silent Harbour')
    await user.click(navButton('Next record'))
    await at('Stars Over Leeds', 2, 10)
    await waitFor(() => expect(stored('tblBooks')[0].Title).toBe('Harbour Lights'))
    // the datasheet shows the saved value
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    expect(await within(screen.getByRole('grid')).findByText('Harbour Lights')).toBeInTheDocument()
  })

  it('invalid value keeps the control in edit with the message', async () => {
    const ws = wsWith([booksForm()])
    const expected = await validateField(ws, 'tblBooks', 'Price', 'abc')
    if (expected.ok) throw new Error('abc should be invalid')
    const user = await openForm(ws)
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Price'))
    await user.clear(box('Price'))
    await user.type(box('Price'), 'abc')
    await user.keyboard('{Tab}')
    expect(await within(await dialog()).findByText(expected.message)).toBeInTheDocument()
    await answer(user, 'OK')
    await waitFor(() => expect(box('Price')).toHaveFocus())
    expect(box('Price')).toHaveValue('abc')
    // navigating away is refused too, and nothing is saved
    await user.click(navButton('Next record'))
    expect(await within(await dialog()).findByText(expected.message)).toBeInTheDocument()
    await answer(user, 'OK')
    expect(current()).toHaveValue('1')
    expect(stored('tblBooks')[0].Price).toBe(7.99)
  })

  it('Esc restores the control, then the record', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Title'))
    await user.type(box('Title'), ' X')
    expect(box('Title')).toHaveValue('The Silent Harbour X')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(box('Title')).toHaveValue('The Silent Harbour'))
    // a change already made to the record is undone by Esc in an unchanged control
    await user.type(box('Title'), ' Y')
    await user.keyboard('{Tab}')
    await waitFor(() => expect(box('Author')).toHaveFocus())
    expect(box('Title')).toHaveValue('The Silent Harbour Y')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(box('Title')).toHaveValue('The Silent Harbour'))
    await user.click(navButton('Next record'))
    await at('Stars Over Leeds', 2, 10)
    expect(stored('tblBooks')[0].Title).toBe('The Silent Harbour')
  })

  it('New opens a blank record and saves on navigating away', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(navButton('New (blank) record'))
    await at('', 11, 10)
    expect(box('Price')).toHaveValue('')
    await user.click(box('Title'))
    await user.type(box('Title'), 'Brand New')
    await user.click(box('Price'))
    await user.type(box('Price'), '3')
    await user.keyboard('{Tab}')
    await waitFor(() => expect(nav()).toHaveTextContent('of 11'))
    expect(stored('tblBooks')).toHaveLength(10)
    await user.click(navButton('Previous record'))
    await at('The Quiet Detective', 10, 11)
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(11))
    expect(stored('tblBooks')[10]).toMatchObject({ BookID: 11, Title: 'Brand New', Price: 3 })
    await user.click(navButton('Last record'))
    await at('Brand New', 11, 11)
  })

  it('New on a new record that has been typed in saves it and opens another blank record', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(navButton('New (blank) record'))
    await at('', 11, 10)
    await user.click(box('Title'))
    await user.type(box('Title'), 'First New')
    expect(navButton('New (blank) record')).toBeEnabled()
    await user.click(navButton('New (blank) record'))
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(11))
    expect(stored('tblBooks')[10]).toMatchObject({ BookID: 11, Title: 'First New' })
    await at('', 12, 11)
    await user.click(box('Title'))
    await user.type(box('Title'), 'Second New')
    await user.click(navButton('First record'))
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(12))
    expect(stored('tblBooks')[11]).toMatchObject({ BookID: 12, Title: 'Second New' })
  })

  it('Tab or Enter past the last control of a new record saves it and opens another blank record', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await user.click(navButton('New (blank) record'))
    await at('', 11, 10)
    await user.click(box('Title'))
    await user.type(box('Title'), 'Tabbed Book')
    await user.click(box('txtDouble')) // the last control
    await user.keyboard('{Tab}')
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(11))
    expect(stored('tblBooks')[10]).toMatchObject({ Title: 'Tabbed Book' })
    await at('', 12, 11)
    await waitFor(() => expect(box('Title')).toHaveFocus())
    await user.type(box('Title'), 'Entered Book')
    await user.click(box('txtDouble'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(12))
    expect(stored('tblBooks')[11]).toMatchObject({ Title: 'Entered Book' })
    await at('', 13, 12)
  })

  it('Tab past the last control goes to the FIRST control of the next record (found in a real browser)', async () => {
    const f = booksForm({ detail: { height: 100, controls: [text('c1', 'Title', 'Title', 8), text('c2', 'Author', 'Author', 36), text('c4', 'Price', 'Price', 64)] } })
    const user = await openForm(wsWith([f]))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Price'))
    await user.keyboard('{Tab}')
    await at('Stars Over Leeds', 2, 10)
    await waitFor(() => expect(box('Title')).toHaveFocus())
    expect(box('Price')).toHaveValue('£8.50') // not opened for editing
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    await at('The Silent Harbour', 1, 10)
    await waitFor(() => expect(box('Price')).toHaveFocus())
  })

  it('a form opened in Form View takes the focus (its first control)', async () => {
    await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await waitFor(() => expect(box('Title')).toHaveFocus())
  })

  it('Ctrl+S saves the record being typed', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Author'))
    await user.clear(box('Author'))
    await user.type(box('Author'), 'E. Grant')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(stored('tblBooks')[0].Author).toBe('E. Grant'))
    expect(current()).toHaveValue('1')
  })

  it('Delete asks the exact confirmation; a book with loans shows the related-records message', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(navButton('Delete record'))
    expect(await within(await dialog()).findByText(DELETE_RECORDS_MESSAGE)).toBeInTheDocument()
    await answer(user, 'Yes')
    expect(await within(await dialog()).findByText(RI_CHILDREN('tblLoans'))).toBeInTheDocument()
    await answer(user, 'OK')
    await at('The Silent Harbour', 1, 10)
    expect(stored('tblBooks')).toHaveLength(10)
    // No keeps the record
    await user.click(navButton('Delete record'))
    await answer(user, 'No')
    expect(stored('tblBooks')).toHaveLength(10)
  })

  it('record numbers survive a delete', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.clear(current())
    await user.type(current(), '3{Enter}')
    await at('A Year of Baking', 3, 10) // book 3 has no loans
    await user.click(navButton('Delete record'))
    await answer(user, 'Yes')
    await at('River of Glass', 3, 9)
    expect(stored('tblBooks').map((r) => r.BookID)).not.toContain(3)
    // deleting the last record shows the new last one
    await user.click(navButton('Last record'))
    await at('The Quiet Detective', 9, 9)
    await user.click(navButton('Delete record'))
    await answer(user, 'Yes')
    await at('Fossils and Bones', 8, 8)
  })

  it('check box toggles and saves', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    const check = within(form()).getByRole('checkbox', { name: 'InStock' })
    await user.click(check)
    await waitFor(() => expect(within(form()).getByRole('checkbox', { name: 'InStock' })).not.toBeChecked())
    await waitFor(() => expect(stored('tblBooks')[0].InStock).toBe(false))
    // Space toggles it back
    await user.keyboard(' ')
    await waitFor(() => expect(stored('tblBooks')[0].InStock).toBe(true))
  })

  it('combo box offers the lookup list and saves the choice', async () => {
    const model: DatabaseModel = structuredClone(starterLibrary.model)
    model.tables[0].fields.find((f) => f.name === 'Genre')!.lookupValues = ['Mystery', 'Sci-Fi', 'Cookery']
    const user = await openForm(wsWith([booksForm()], { model, data: starterLibrary.data }))
    await at('The Silent Harbour', 1, 10)
    const combo = within(form()).getByRole('combobox', { name: 'Genre' })
    expect(combo).toHaveValue('Mystery')
    expect(within(combo).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'Mystery', 'Sci-Fi', 'Cookery'])
    await user.selectOptions(combo, 'Sci-Fi')
    await waitFor(() => expect(within(form()).getByRole('combobox', { name: 'Genre' })).toHaveValue('Sci-Fi'))
    await user.click(navButton('Next record'))
    await at('Stars Over Leeds', 2, 10)
    await waitFor(() => expect(stored('tblBooks')[0].Genre).toBe('Sci-Fi'))
  })

  it("a combo box's own row source is used when it has one", async () => {
    const def = booksForm()
    def.detail.controls = def.detail.controls.map((c) => (c.kind === 'combobox' ? { ...c, rowSource: ['Travel', 'Science'] } : c))
    await openForm(wsWith([def]))
    await at('The Silent Harbour', 1, 10)
    const combo = within(form()).getByRole('combobox', { name: 'Genre' })
    // the stored value is shown even though it is not in the list
    expect(within(combo).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'Travel', 'Science', 'Mystery'])
  })

  it('a calculated text box shows the value and is read-only', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await waitFor(() => expect(box('txtDouble')).toHaveValue('£15.98'))
    expect(box('txtDouble')).toHaveAttribute('readonly')
    await user.type(box('txtDouble'), '9')
    expect(box('txtDouble')).toHaveValue('£15.98')
    // it follows the record's values as they change
    await user.click(box('Price'))
    await user.clear(box('Price'))
    await user.type(box('Price'), '10')
    await user.keyboard('{Tab}')
    await waitFor(() => expect(box('txtDouble')).toHaveValue('£20.00'))
    await user.click(navButton('Next record'))
    await waitFor(() => expect(box('txtDouble')).toHaveValue('£17.00'))
    await waitFor(() => expect(box('txtTotal')).toHaveValue('£100.47'))
  })

  it('continuous form shows all records and edits the right one', async () => {
    const def = booksForm({
      defaultView: 'continuous',
      header: { height: 30, controls: [label('h1', 'Title', 4)] },
      detail: { height: 30, controls: [text('c1', 'Title', 'Title', 2)] },
      footer: { height: 0, controls: [] },
    })
    const user = await openForm(wsWith([def], starterLibraryNoRelationships))
    const records = () => within(form()).getAllByRole('group')
    await waitFor(() => expect(records()).toHaveLength(11)) // 10 records and the new record
    const titleIn = (i: number) => within(records()[i]).getByRole('textbox', { name: 'Title' })
    expect(titleIn(2)).toHaveValue('A Year of Baking')
    await user.click(titleIn(2))
    await waitFor(() => expect(current()).toHaveValue('3'))
    await user.clear(titleIn(2))
    await user.type(titleIn(2), 'Bread and Cakes')
    // the first record is deleted elsewhere while record 3 is being typed
    const r = await api!.run((ws) => deleteRecord(ws, 'tblBooks', 0))
    expect(r.ok).toBe(true)
    await waitFor(() => expect(records()).toHaveLength(10))
    // leaving the record saves it into the same record (found by reference), not the one now at index 2
    await user.click(within(records()[3]).getByRole('textbox', { name: 'Title' }))
    await waitFor(() => expect(stored('tblBooks').find((b) => b.BookID === 3)?.Title).toBe('Bread and Cakes'))
    expect(stored('tblBooks').find((b) => b.BookID === 4)?.Title).toBe('River of Glass')
    expect(stored('tblBooks')).toHaveLength(9)
  })

  it('form on a query is read-only', async () => {
    const def = booksForm({
      source: 'qryCheap',
      header: { height: 0, controls: [] },
      detail: { height: 60, controls: [text('c1', 'Title', 'Title', 4), text('c2', 'Price', 'Price', 32)] },
      footer: { height: 0, controls: [] },
    })
    const user = await openForm(wsWith([def], starterLibrary, [qryCheap]))
    await at('The Silent Harbour', 1, 4)
    expect(within(form()).getByText(READ_ONLY_QUERY_FORM)).toBeInTheDocument()
    expect(box('Title')).toHaveAttribute('readonly')
    expect(navButton('New (blank) record')).toBeDisabled()
    expect(navButton('Delete record')).toBeDisabled()
    await user.type(box('Title'), 'zzz')
    expect(box('Title')).toHaveValue('The Silent Harbour')
    await user.click(navButton('Next record'))
    await at('River of Glass', 2, 4)
    expect(box('Price')).toHaveValue('£6.99')
  })

  it('a combo box on a form based on a query is read-only but still reached and left with Tab (no keyboard trap)', async () => {
    const qryGenres: QueryDef = {
      name: 'qryGenres',
      sources: ['tblBooks'],
      joins: [],
      columns: [
        { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
        { field: 'Genre', table: 'tblBooks', show: true, criteria: [] },
      ],
      totals: false,
    }
    const f = booksForm({
      source: 'qryGenres',
      header: { height: 0, controls: [] },
      footer: { height: 0, controls: [] },
      detail: { height: 100, controls: [text('c1', 'Title', 'Title', 8), { id: 'c3', kind: 'combobox', name: 'Genre', source: 'Genre', rect: rect(36), rowSource: ['Mystery', 'Sci-Fi'] }] },
    })
    const user = await openForm(wsWith([f], starterLibrary, [qryGenres]))
    await at('The Silent Harbour', 1, 10)
    const genre = () => within(form()).getByRole('combobox', { name: 'Genre' })
    expect(genre()).not.toBeDisabled()
    expect(genre()).toHaveAttribute('aria-readonly', 'true')
    const before = (genre() as HTMLSelectElement).value
    await waitFor(() => expect(box('Title')).toHaveFocus())
    await user.keyboard('{Tab}')
    await waitFor(() => expect(genre()).toHaveFocus())
    // keys that would open or change the list are swallowed
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', ' ', 'Enter', 'm']) {
      expect(fireEvent.keyDown(genre(), { key })).toBe(false)
    }
    expect(fireEvent.keyDown(genre(), { key: 'ArrowDown', altKey: true })).toBe(false)
    await user.keyboard('{ArrowDown}m')
    expect(genre()).toHaveValue(before)
    expect(genre()).toHaveFocus()
    // a further Tab leaves it: Genre is the last control, so the first control of the next record
    await user.keyboard('{Tab}')
    await at('Stars Over Leeds', 2, 10)
    await waitFor(() => expect(box('Title')).toHaveFocus())
    // Shift+Tab comes back to it on the record before
    await user.keyboard('{Shift>}{Tab}{/Shift}')
    await at('The Silent Harbour', 1, 10)
    await waitFor(() => expect(genre()).toHaveFocus())
    // a click focuses it but changes nothing
    await user.click(box('Title'))
    await user.click(genre())
    await waitFor(() => expect(genre()).toHaveFocus())
    expect(genre()).toHaveValue(before)
  })

  it('a bound combo box in the Form Header is read-only but focusable, and Tab leaves it', async () => {
    const f = booksForm({
      header: { height: 40, controls: [{ id: 'h3', kind: 'combobox', name: 'HeaderGenre', source: 'Genre', rect: rect(8), rowSource: ['Mystery', 'Sci-Fi'] }] },
      footer: { height: 0, controls: [] },
      detail: { height: 100, controls: [text('c1', 'Title', 'Title', 8), text('c2', 'Author', 'Author', 36)] },
    })
    const user = await openForm(wsWith([f]))
    await at('The Silent Harbour', 1, 10)
    const hg = () => within(form()).getByRole('combobox', { name: 'HeaderGenre' })
    expect(hg()).not.toBeDisabled()
    expect(hg()).toHaveAttribute('aria-readonly', 'true')
    const before = (hg() as HTMLSelectElement).value
    await user.click(hg())
    await waitFor(() => expect(hg()).toHaveFocus())
    expect(fireEvent.keyDown(hg(), { key: 'ArrowDown' })).toBe(false)
    await user.keyboard('{ArrowDown}s')
    expect(hg()).toHaveValue(before)
    await user.keyboard('{Tab}')
    await waitFor(() => expect(hg()).not.toHaveFocus())
    await waitFor(() => expect(box('Title')).toHaveFocus())
  })

  it('missing source shows the message', async () => {
    await openForm(wsWith([booksForm({ source: 'tblGone' })]))
    expect(within(form()).getByText("Cannot find the input table or query 'tblGone'.")).toBeInTheDocument()
    expect(within(form()).queryByRole('toolbar')).toBeNull()
  })

  it('tab switch commits a pending record', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Title'))
    await user.clear(box('Title'))
    await user.type(box('Title'), 'Saved On Leaving')
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblMembers').closest('li') as HTMLElement)
    await waitFor(() => expect(stored('tblBooks')[0].Title).toBe('Saved On Leaving'))
    expect(screen.getByRole('tab', { name: 'tblMembers' })).toHaveAttribute('aria-selected', 'true')
  })

  it('a pending record that cannot be saved keeps the pupil on the form', async () => {
    const user = await openForm(wsWith([booksForm()]))
    await at('The Silent Harbour', 1, 10)
    await user.click(navButton('New (blank) record'))
    await at('', 11, 10)
    await user.click(box('Price'))
    await user.type(box('Price'), '4')
    // a new record with a Price only is fine; make it fail with a bad date typed in
    await user.click(box('Published'))
    await user.type(box('Published'), '99/99/2020')
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblMembers').closest('li') as HTMLElement)
    await answer(user, 'OK')
    expect(screen.getByRole('tab', { name: 'frmBooks' })).toHaveAttribute('aria-selected', 'true')
    expect(stored('tblBooks')).toHaveLength(10)
  })

  it('a hidden form takes no focus', async () => {
    const user = await openForm(wsWith([booksForm()], starterLibraryNoRelationships))
    await at('The Silent Harbour', 1, 10)
    await user.click(box('Author'))
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblMembers').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblMembers' })).toHaveAttribute('aria-selected', 'true'))
    const hidden = document.querySelector('[data-doc-kind="form"]') as HTMLElement
    // data changes behind the hidden form re-render it; it must not pull focus back
    await api!.run((ws) => deleteRecord(ws, 'tblBooks', 0))
    await waitFor(() => expect(stored('tblBooks')).toHaveLength(9))
    await new Promise((r) => setTimeout(r, 50))
    expect(hidden.contains(document.activeElement)).toBe(false)
    // Ctrl+S on the datasheet is not taken by the hidden form
    await user.keyboard('{Control>}s{/Control}')
    expect(hidden.contains(document.activeElement)).toBe(false)
  })
})
