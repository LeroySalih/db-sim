// @vitest-environment jsdom
// Query Design view (Task 13): Show Table, source boxes and joins, the design grid (Field, Table,
// Total, Sort, Show, Criteria, or), the Query Design ribbon, and saving / closing a query.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp } from '../../src/app/store'
import type { DatabaseModel, GridColumn, QueryDef } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { registerView } from '../../src/ui/Shell'
import { addSource, emptyQuery, setColumnField } from '../../src/workspace/queryEdit'
import { newWorkspace } from '../../src/workspace/workspace'

// A probe in the Relationships slot shows the stored queries and every open document's draft.
function Probe() {
  const { state } = useApp()
  const drafts = Object.fromEntries(state.docs.flatMap((d) => (d.kind === 'query' ? [[d.name, d.draft ?? null]] : [])))
  return <pre data-testid="probe">{JSON.stringify({ queries: state.ws.model.queries, drafts })}</pre>
}
let restore: (() => void)[] = []
beforeEach(() => {
  restore = [registerView('relationships', Probe)]
})
afterEach(() => restore.forEach((r) => r()))

type User = ReturnType<typeof userEvent.setup>

const MISMATCH = "You can't join fields of different data types."
const DELETE_JOIN = 'Are you sure you want to delete the join?'

function setup(model: DatabaseModel = starterLibrary.model) {
  const user = userEvent.setup()
  render(<App initialWorkspace={newWorkspace(model, starterLibrary.data)} />)
  return user
}

const probe = (): { queries: QueryDef[]; drafts: Record<string, QueryDef | null> } =>
  JSON.parse(screen.getByTestId('probe').textContent ?? '{}')
const draft = (name = 'Query1'): QueryDef => {
  const d = probe().drafts[name]
  if (!d) throw new Error(`no draft for ${name}`)
  return d
}
const columns = (name = 'Query1'): GridColumn[] => draft(name).columns

async function newQuery(user: User) {
  // Open the probe first; it stays mounted in a hidden tab.
  await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
  await user.click(screen.getByRole('button', { name: 'Relationships' }))
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Query Design' }))
}

const showTable = () => screen.findByRole('dialog', { name: 'Show Table' })

async function addSources(user: User, tab: 'Tables' | 'Queries' | 'Both', ...names: string[]) {
  const dlg = await showTable()
  await user.click(within(dlg).getByRole('tab', { name: tab }))
  await user.selectOptions(within(dlg).getByRole('listbox', { name: tab }), names)
  await user.click(within(dlg).getByRole('button', { name: 'Add' }))
  await user.click(within(dlg).getByRole('button', { name: 'Close' }))
  for (const n of names) await screen.findByRole('group', { name: n })
}

const box = (name: string) => screen.getByRole('group', { name })
const boxNames = () => screen.queryAllByRole('group').filter((g) => g.classList.contains('qd-box')).map((g) => g.getAttribute('aria-label'))
const fieldItem = (table: string, field: string) =>
  within(screen.getByRole('list', { name: `${table} fields` })).getByText(field).closest('li') as HTMLElement
const joinLines = () => screen.queryAllByRole('button', { name: /^Join between / }).map((b) => b.getAttribute('aria-label'))
const grid = () => screen.getByRole('grid', { name: 'Query design grid' })
const rowNames = () => within(grid()).getAllByRole('rowheader').map((h) => h.getAttribute('aria-label'))
const gridRow = (name: string) => within(grid()).getAllByRole('row').find((r) => within(r).queryByRole('rowheader')?.getAttribute('aria-label') === name) as HTMLElement
const cell = (row: string, col: number) => within(gridRow(row)).getAllByRole('gridcell')[col]
const fieldBox = (col: number) => within(cell('Field', col)).getByRole('combobox', { name: 'Field' })
const criteriaBox = (row: 'Criteria' | 'or', col: number) => within(cell(row, col)).getByRole('textbox')
const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const ribbonButton = (name: string) => within(ribbonPanel()).getByRole('button', { name })
const answer = async (user: User, button: string) =>
  user.click(within(await screen.findByRole('dialog', { name: 'Database Practice' })).getByRole('button', { name: button }))

/** Drags `from` (a field item) and releases over `to`. */
function drag(from: HTMLElement, to: HTMLElement) {
  fireEvent.pointerDown(from, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(from, { pointerId: 1, clientX: 60, clientY: 60 })
  fireEvent.pointerUp(to, { pointerId: 1, clientX: 60, clientY: 60 })
}

async function typeField(user: User, col: number, text: string) {
  await user.click(fieldBox(col))
  await user.keyboard(text.replace(/[[{]/g, (c) => c + c))
  await user.tab()
}

describe('query design', () => {
  it('a new query opens Show Table; adding two tables shows two boxes and the relationship join', async () => {
    const user = setup()
    await newQuery(user)
    const dlg = await showTable()
    expect(within(dlg).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Tables', 'Queries', 'Both'])
    expect(within(dlg).getAllByRole('option').map((o) => o.textContent)).toEqual(['tblBooks', 'tblLoans', 'tblMembers'])
    await addSources(user, 'Tables', 'tblBooks', 'tblLoans')
    expect(boxNames()).toEqual(['tblBooks', 'tblLoans'])
    // `*` comes first in each field list; the key field has the key icon.
    const items = within(screen.getByRole('list', { name: 'tblBooks fields' })).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('*')
    expect(within(items[1]).getByRole('img', { name: 'Primary key' })).toBeInTheDocument()
    expect(joinLines()).toEqual(['Join between tblBooks.BookID and tblLoans.BookID'])
    await waitFor(() => expect(draft().sources).toEqual(['tblBooks', 'tblLoans']))
    expect(draft().joins).toHaveLength(1)
    expect(screen.getByRole('tab', { name: 'Query Design' })).toHaveAttribute('aria-selected', 'true')
    for (const name of ['Run', 'View', 'Show Table', 'Totals']) expect(ribbonButton(name)).toBeInTheDocument()
  })

  it('the grid has the Access row names in order (Field, Table, Sort, Show, Criteria, or)', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    expect(rowNames().slice(0, 6)).toEqual(['Field', 'Table', 'Sort', 'Show', 'Criteria', 'or'])
    expect(within(grid()).getAllByRole('columnheader').length).toBeGreaterThanOrEqual(5)
  })

  it('Totals adds the Total row and groups columns', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Genre'))
    await user.dblClick(fieldItem('tblBooks', 'Price'))
    expect(rowNames()).not.toContain('Total')
    await user.click(ribbonButton('Totals'))
    expect(ribbonButton('Totals')).toHaveAttribute('aria-pressed', 'true')
    expect(rowNames().slice(0, 4)).toEqual(['Field', 'Table', 'Total', 'Sort'])
    const total0 = within(cell('Total', 0)).getByRole('combobox', { name: 'Total' })
    expect(total0).toHaveValue('GroupBy')
    expect(within(total0).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Group By', 'Sum', 'Avg', 'Min', 'Max', 'Count', 'Where',
    ])
    await user.selectOptions(within(cell('Total', 1)).getByRole('combobox', { name: 'Total' }), 'Sum')
    await waitFor(() => expect(columns().map((c) => c.total)).toEqual(['GroupBy', 'Sum']))
    expect(draft().totals).toBe(true)
    // Where unticks Show and disables it.
    await user.selectOptions(within(cell('Total', 1)).getByRole('combobox', { name: 'Total' }), 'Where')
    const show1 = within(cell('Show', 1)).getByRole('checkbox', { name: 'Show' })
    await waitFor(() => expect(show1).not.toBeChecked())
    expect(show1).toBeDisabled()
    await waitFor(() => expect(columns()[1]).toMatchObject({ total: 'Where', show: false }))
    await user.click(ribbonButton('Totals'))
    expect(rowNames()).not.toContain('Total')
    await waitFor(() => expect(draft().totals).toBe(false))
  })

  it('double-clicking a field adds it to the next empty column with Show ticked', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    await user.dblClick(fieldItem('tblBooks', '*'))
    expect(fieldBox(0)).toHaveValue('Title')
    expect(fieldBox(1)).toHaveValue('tblBooks.*')
    expect(cell('Table', 0)).toHaveTextContent('tblBooks')
    expect(within(cell('Show', 0)).getByRole('checkbox', { name: 'Show' })).toBeChecked()
    await waitFor(() =>
      expect(columns()).toEqual([
        { field: 'Title', table: 'tblBooks', show: true, criteria: [''] },
        { field: 'tblBooks.*', table: 'tblBooks', show: true, criteria: [''] },
      ]),
    )
    // Enter on a focused field does the same (keyboard route).
    fieldItem('tblBooks', 'Author').focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['Title', 'tblBooks.*', 'Author']))
    // Dragging a field onto a grid column puts it there.
    drag(fieldItem('tblBooks', 'Genre'), cell('Field', 0))
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['Genre', 'Title', 'tblBooks.*', 'Author']))
  })

  it('the Field cell lists fieldChoices and accepts a choice from the list', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.click(fieldBox(0))
    await user.keyboard('{ArrowDown}')
    const list = screen.getByRole('listbox', { name: 'Field list' })
    const opts = within(list).getAllByRole('option').map((o) => o.textContent)
    expect(opts.slice(0, 3)).toEqual(['tblBooks.*', 'BookID', 'Title'])
    await user.click(within(list).getByRole('option', { name: 'Author' }))
    expect(fieldBox(0)).toHaveValue('Author')
    await waitFor(() => expect(columns()[0]).toMatchObject({ field: 'Author', table: 'tblBooks' }))
  })

  it('typing a calculated field "Total: [Price]*2" stores it with no table', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await typeField(user, 0, 'Total: [Price]*2')
    await waitFor(() => expect(columns()[0]).toEqual({ field: 'Total: [Price]*2', show: true, criteria: [''] }))
    expect(within(cell('Table', 0)).queryByRole('combobox')).toBeNull()
    expect(cell('Table', 0)).toHaveTextContent('')
    // An unknown name is kept as typed (a parameter prompt in Access), with no error.
    await typeField(user, 1, 'Nonsense')
    await waitFor(() => expect(columns()[1]).toEqual({ field: 'Nonsense', show: true, criteria: [''] }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('an ambiguous field asks for its table', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks', 'tblLoans')
    await typeField(user, 0, 'BookID')
    const table = within(cell('Table', 0)).getByRole('combobox', { name: 'Table' })
    expect(within(table).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'tblBooks', 'tblLoans'])
    expect(table).toHaveValue('')
    await waitFor(() => expect(columns()[0]).toEqual({ field: 'BookID', show: true, criteria: [''] }))
    await user.selectOptions(table, 'tblLoans')
    await waitFor(() => expect(columns()[0]).toMatchObject({ field: 'BookID', table: 'tblLoans' }))
  })

  it('criteria and or rows are stored in the draft QueryDef', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Genre'))
    await user.click(criteriaBox('Criteria', 0))
    await user.keyboard('"Mystery"')
    await user.tab()
    await user.click(criteriaBox('or', 0))
    await user.keyboard('"Sci-Fi"{Enter}')
    await waitFor(() => expect(columns()[0].criteria).toEqual(['"Mystery"', '"Sci-Fi"']))
    // A further blank or row is offered below the last one used.
    expect(rowNames().filter((n) => n === 'or').length).toBeGreaterThanOrEqual(2)
    // Escape abandons a half-typed criterion.
    await user.click(criteriaBox('Criteria', 0))
    await user.keyboard('xyz{Escape}')
    expect(criteriaBox('Criteria', 0)).toHaveValue('"Mystery"')
  })

  it('Sort dropdown values', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    const sort = within(cell('Sort', 0)).getByRole('combobox', { name: 'Sort' })
    expect(within(sort).getAllByRole('option').map((o) => o.textContent)).toEqual(['(not sorted)', 'Ascending', 'Descending'])
    await user.selectOptions(sort, 'Descending')
    await waitFor(() => expect(columns()[0].sort).toBe('desc'))
    await user.selectOptions(sort, '(not sorted)')
    await waitFor(() => expect(columns()[0].sort).toBeUndefined())
  })

  it('Show can be unticked', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    await user.click(within(cell('Show', 0)).getByRole('checkbox', { name: 'Show' }))
    await waitFor(() => expect(columns()[0].show).toBe(false))
  })

  it('dragging a field onto another table\'s field adds a join (mismatched types refused)', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks', 'tblMembers')
    expect(joinLines()).toEqual([])
    drag(fieldItem('tblBooks', 'Title'), fieldItem('tblMembers', 'MemberID'))
    const dlg = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(dlg).toHaveTextContent(MISMATCH)
    await answer(user, 'OK')
    expect(joinLines()).toEqual([])
    drag(fieldItem('tblBooks', 'Author'), fieldItem('tblMembers', 'Surname'))
    await waitFor(() => expect(joinLines()).toEqual(['Join between tblBooks.Author and tblMembers.Surname']))
    await waitFor(() =>
      expect(draft().joins).toEqual([{ leftTable: 'tblBooks', leftField: 'Author', rightTable: 'tblMembers', rightField: 'Surname' }]),
    )
    // Double-click the line: asks, No keeps it, Yes removes it.
    const line = () => screen.getByRole('button', { name: 'Join between tblBooks.Author and tblMembers.Surname' })
    await user.dblClick(line())
    expect(await screen.findByRole('dialog', { name: 'Database Practice' })).toHaveTextContent(DELETE_JOIN)
    await answer(user, 'No')
    expect(joinLines()).toHaveLength(1)
    // Keyboard: Delete on the focused line asks the same question.
    line().focus()
    await user.keyboard('{Delete}')
    expect(await screen.findByRole('dialog', { name: 'Database Practice' })).toHaveTextContent(DELETE_JOIN)
    await answer(user, 'Yes')
    await waitFor(() => expect(joinLines()).toEqual([]))
    await waitFor(() => expect(draft().joins).toEqual([]))
  })

  it('a join can be made from the keyboard through the field menu', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks', 'tblMembers')
    fieldItem('tblBooks', 'Author').focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    await user.click(screen.getByRole('menuitem', { name: 'Join to Field…' }))
    const dlg = await screen.findByRole('dialog', { name: 'Join to Field' })
    await user.selectOptions(within(dlg).getByRole('combobox', { name: 'Join tblBooks.Author to' }), 'tblMembers.Surname')
    await user.click(within(dlg).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(joinLines()).toEqual(['Join between tblBooks.Author and tblMembers.Surname']))
  })

  it('deleting a source removes its columns', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks', 'tblLoans')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    await user.dblClick(fieldItem('tblLoans', 'LoanDate'))
    await waitFor(() => expect(columns()).toHaveLength(2))
    box('tblLoans').focus()
    await user.keyboard('{Delete}')
    await waitFor(() => expect(boxNames()).toEqual(['tblBooks']))
    expect(joinLines()).toEqual([])
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['Title']))
    expect(draft().sources).toEqual(['tblBooks'])
  })

  it('column selectors: select, Delete column, Insert column, drag to reorder', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    for (const f of ['Title', 'Author', 'Genre']) await user.dblClick(fieldItem('tblBooks', f))
    const header = (i: number) => within(grid()).getAllByRole('columnheader')[i]
    await user.click(header(1))
    expect(header(1)).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Delete}')
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['Title', 'Genre']))
    await user.click(header(0))
    await user.keyboard('{Insert}')
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['', 'Title', 'Genre']))
    fireEvent.pointerDown(header(2), { button: 0, pointerId: 1, clientX: 10, clientY: 5 })
    fireEvent.pointerMove(header(2), { pointerId: 1, clientX: 40, clientY: 5 })
    fireEvent.pointerUp(header(0), { pointerId: 1, clientX: 40, clientY: 5 })
    await waitFor(() => expect(columns().map((c) => c.field)).toEqual(['Genre', '', 'Title']))
  })

  it('a query cannot use itself or a query depending on it as a source', async () => {
    const qA = setColumnField(addSource(emptyQuery('qA'), starterLibrary.model, 'tblBooks'), starterLibrary.model, 0, 'Title')
    const qB: QueryDef = { ...emptyQuery('qB'), sources: ['qA'], columns: [{ field: 'Title', table: 'qA', show: true, criteria: [''] }] }
    const qC = { ...qA, name: 'qC' }
    const user = setup({ ...starterLibrary.model, queries: [qA, qB, qC] })
    const item = within(screen.getByRole('list', { name: 'Queries' })).getByText('qA').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: item })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('group', { name: 'tblBooks' })
    expect(screen.queryByRole('dialog', { name: 'Show Table' })).toBeNull()
    expect(fieldBox(0)).toHaveValue('Title')
    await user.click(ribbonButton('Show Table'))
    const dlg = await showTable()
    await user.click(within(dlg).getByRole('tab', { name: 'Queries' }))
    expect(within(dlg).getAllByRole('option').map((o) => o.textContent)).toEqual(['qC'])
    await user.click(within(dlg).getByRole('tab', { name: 'Both' }))
    expect(within(dlg).getAllByRole('option').map((o) => o.textContent)).toEqual(['tblBooks', 'tblLoans', 'tblMembers', 'qC'])
  })

  it('saving a new query asks for a name and adds it to the navigation pane', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    // A half-typed criterion is committed before the save.
    await user.click(criteriaBox('Criteria', 0))
    await user.keyboard('Like "S*"')
    await user.keyboard('{Control>}s{/Control}')
    const saveAs = await screen.findByRole('dialog', { name: 'Save As' })
    const input = within(saveAs).getByRole('textbox', { name: 'Query Name' })
    expect(input).toHaveValue('Query1')
    await user.clear(input)
    await user.type(input, 'tblBooks')
    await user.click(within(saveAs).getByRole('button', { name: 'OK' }))
    expect(await screen.findByRole('dialog', { name: 'Database Practice' })).toHaveTextContent(
      "The object 'tblBooks' already exists. Use a different name.",
    )
    await answer(user, 'OK')
    await user.clear(input)
    await user.type(input, 'qTitles')
    await user.click(within(saveAs).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Queries' })).getByText('qTitles')).toBeInTheDocument())
    expect(screen.getByRole('tab', { name: 'qTitles' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() =>
      expect(probe().queries).toEqual([
        {
          name: 'qTitles',
          sources: ['tblBooks'],
          joins: [],
          columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: ['Like "S*"'] }],
          totals: false,
        },
      ]),
    )
    expect(probe().drafts.qTitles).toBeNull()
    // Editing the saved query marks it changed again; closing asks, and Yes saves without a name box.
    await user.click(within(cell('Sort', 0)).getByRole('combobox', { name: 'Sort' }))
    await user.selectOptions(within(cell('Sort', 0)).getByRole('combobox', { name: 'Sort' }), 'Ascending')
    await waitFor(() => expect(probe().drafts.qTitles).not.toBeNull())
    await user.click(screen.getByRole('button', { name: 'Close qTitles' }))
    expect(await screen.findByRole('dialog', { name: 'Database Practice' })).toHaveTextContent(
      "Do you want to save changes to the design of query 'qTitles'?",
    )
    await answer(user, 'Yes')
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'qTitles' })).toBeNull())
    await waitFor(() => expect(probe().queries[0].columns[0].sort).toBe('asc'))
  })

  it('Ctrl+S in a criteria cell of a saved query commits the typed text before saving', async () => {
    const qA = setColumnField(addSource(emptyQuery('qA'), starterLibrary.model, 'tblBooks'), starterLibrary.model, 0, 'Title')
    const user = setup({ ...starterLibrary.model, queries: [qA] })
    await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
    await user.click(screen.getByRole('button', { name: 'Relationships' }))
    const item = within(screen.getByRole('list', { name: 'Queries' })).getByText('qA').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: item })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('group', { name: 'tblBooks' })
    await user.click(criteriaBox('Criteria', 0))
    await user.keyboard('Like "T*"')
    expect(criteriaBox('Criteria', 0)).toHaveFocus()
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(probe().queries[0].columns[0].criteria).toEqual(['Like "T*"']))
    await waitFor(() => expect(probe().drafts.qA).toBeNull())
    expect(screen.queryByRole('dialog', { name: 'Save As' })).toBeNull()
  })

  it('closing with changes asks the exact question', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.click(screen.getByRole('button', { name: 'Close Query1' }))
    const dlg = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(dlg).toHaveTextContent("Do you want to save changes to the design of query 'Query1'?")
    expect(within(dlg).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel'])
    await answer(user, 'Cancel')
    expect(screen.getByRole('tab', { name: 'Query1' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close Query1' }))
    await answer(user, 'No')
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Query1' })).toBeNull())
    expect(probe().queries).toEqual([])
  })

  it('Run and View switch the view after committing the cell being typed', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Price'))
    await user.click(criteriaBox('Criteria', 0))
    await user.keyboard('>10')
    await user.click(ribbonButton('Run'))
    await waitFor(() => expect(columns()[0].criteria).toEqual(['>10']))
    // Look the body up each time: switching view mounts a new one (a stale element never changes).
    const body = () => screen.getAllByTestId('doc-body').find((b) => b.getAttribute('data-doc-kind') === 'query')
    await waitFor(() => expect(body()?.getAttribute('data-doc-view')).toBe('datasheet'))
  })

  it('a hidden query tab ignores Ctrl+S', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.dblClick(fieldItem('tblBooks', 'Title'))
    const input = criteriaBox('Criteria', 0)
    await user.click(screen.getByRole('tab', { name: 'Relationships' }))
    fireEvent.keyDown(input, { key: 's', ctrlKey: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('dialog', { name: 'Save As', hidden: true })).toBeNull()
  })

  it('Ctrl+S inside Show Table does not start a save (M3)', async () => {
    const user = setup()
    await newQuery(user)
    await addSources(user, 'Tables', 'tblBooks')
    await user.click(ribbonButton('Show Table'))
    const dlg = await showTable()
    await user.click(within(dlg).getByRole('tab', { name: 'Tables' }))
    await user.keyboard('{Control>}s{/Control}')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('dialog', { name: 'Save As' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Show Table' })).toBeInTheDocument()
  })
})

