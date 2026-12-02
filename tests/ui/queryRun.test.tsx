// @vitest-environment jsdom
// Task 14: running a query (ribbon Run, View → Datasheet View, Ctrl+Enter, nav-pane double-click),
// the Enter Parameter Value box, the read-only results datasheet and the read-only SQL view.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp } from '../../src/app/store'
import type { GridColumn, QueryDef } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { registerView } from '../../src/ui/Shell'
import { updateRecord } from '../../src/workspace/records'
import { newWorkspace } from '../../src/workspace/workspace'

// A probe in the Relationships slot can change a record through the real workspace operation.
function Probe() {
  const { run } = useApp()
  return (
    <button type="button" onClick={() => void run((ws) => updateRecord(ws, 'tblBooks', 0, { Title: 'Renamed Harbour' }))}>
      Change book 1
    </button>
  )
}
let restore: (() => void)[] = []
beforeEach(() => {
  restore = [registerView('relationships', Probe)]
})
afterEach(() => restore.forEach((r) => r()))

type User = ReturnType<typeof userEvent.setup>

const col = (field: string, extra: Partial<GridColumn> = {}): GridColumn => ({ table: 'tblBooks', field, show: true, criteria: [], ...extra })
const saved = (name: string, columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name,
  sources: ['tblBooks'],
  joins: [],
  columns,
  totals: false,
  ...extra,
})

function setup(queries: QueryDef[] = []) {
  const user = userEvent.setup()
  const model = { ...starterLibrary.model, queries }
  render(<App initialWorkspace={newWorkspace(model, starterLibrary.data)} />)
  return user
}

async function newQuery(user: User) {
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Query Design' }))
  const dlg = await screen.findByRole('dialog', { name: 'Show Table' })
  await user.selectOptions(within(dlg).getByRole('listbox', { name: 'Tables' }), ['tblBooks'])
  await user.click(within(dlg).getByRole('button', { name: 'Add' }))
  await user.click(within(dlg).getByRole('button', { name: 'Close' }))
  await screen.findByRole('group', { name: 'tblBooks' })
}

const fieldItem = (field: string) =>
  within(screen.getByRole('list', { name: 'tblBooks fields' })).getByText(field).closest('li') as HTMLElement
const designGrid = () => screen.getByRole('grid', { name: 'Query design grid' })
const gridRow = (name: string) =>
  within(designGrid())
    .getAllByRole('row')
    .find((r) => within(r).queryByRole('rowheader')?.getAttribute('aria-label') === name) as HTMLElement
const criteriaBox = (col: number, row: 'Criteria' | 'or' = 'Criteria') => within(within(gridRow(row)).getAllByRole('gridcell')[col]).getByRole('textbox')
const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const ribbonButton = (name: string) => within(ribbonPanel()).getByRole('button', { name })

async function addFields(user: User, ...fields: string[]) {
  for (const f of fields) await user.dblClick(fieldItem(f))
}
async function typeCriteria(user: User, col: number, text: string, row: 'Criteria' | 'or' = 'Criteria') {
  await user.click(criteriaBox(col, row))
  await user.keyboard(text.replace(/[[{]/g, (c) => c + c))
}

const queryBody = () => screen.getAllByTestId('doc-body').find((b) => b.getAttribute('data-doc-kind') === 'query') as HTMLElement
const results = (name: string) => screen.findByRole('grid', { name })
const headers = (grid: HTMLElement) => within(grid).getAllByRole('columnheader').map((h) => h.textContent)
const dataRows = (grid: HTMLElement) => within(grid).getAllByRole('row').slice(1)
const rowTexts = (grid: HTMLElement) => dataRows(grid).map((r) => within(r).getAllByRole('gridcell').map((c) => c.textContent))
const paramDialog = () => screen.findByRole('dialog', { name: 'Enter Parameter Value' })

describe('running a query', () => {
  it('Run shows results with UK dates and £', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'BookID', 'Title', 'Price', 'Published')
    await typeCriteria(user, 0, '1')
    await user.click(ribbonButton('Run'))
    const grid = await results('Query1')
    expect(headers(grid)).toEqual(['BookID', 'Title', 'Price', 'Published'])
    expect(rowTexts(grid)).toEqual([['1', 'The Silent Harbour', '£7.99', '12/03/2015']])
    expect(queryBody()).toHaveAttribute('data-doc-view', 'datasheet')
    expect(screen.getByText('Record: 1 of 1')).toBeInTheDocument()
    // Read-only: no new-record row, no editor on double-click.
    await user.dblClick(within(dataRows(grid)[0]).getAllByRole('gridcell')[1])
    expect(within(grid).queryByRole('textbox')).toBeNull()
  })

  it('Ctrl+Enter in a criteria cell runs the query', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'BookID', 'Genre')
    await typeCriteria(user, 1, '"Mystery"')
    await user.keyboard('{Control>}{Enter}{/Control}')
    const grid = await results('Query1')
    expect(rowTexts(grid).map((r) => r[0])).toEqual(['1', '4', '10'])
  })

  it('cancel on parameter dialog does not run', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'Title', 'Genre')
    await typeCriteria(user, 1, '[Which genre?]')
    await user.click(ribbonButton('Run'))
    const dlg = await paramDialog()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enter Parameter Value' })).toBeNull())
    expect(queryBody()).toHaveAttribute('data-doc-view', 'design')
    expect(screen.queryByRole('grid', { name: 'Query1' })).toBeNull()
    expect(screen.getByRole('grid', { name: 'Query design grid' })).toBeInTheDocument()
  })

  it('Escape on the parameter dialog cancels too', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'Title', 'Genre')
    await typeCriteria(user, 1, '[Which genre?]')
    await user.click(ribbonButton('Run'))
    await paramDialog()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enter Parameter Value' })).toBeNull())
    expect(queryBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('parameter dialog lists each prompt once, in order', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'BookID', 'Genre', 'Price')
    await typeCriteria(user, 1, '[Genre?]')
    await typeCriteria(user, 2, '>[Min price]')
    await typeCriteria(user, 1, '[genre?]', 'or')
    await user.click(ribbonButton('Run'))
    const dlg = await paramDialog()
    const inputs = within(dlg).getAllByRole('textbox')
    expect(inputs.map((i) => i.getAttribute('aria-label'))).toEqual(['Genre?', 'Min price'])
    expect(inputs[0]).toHaveFocus()
    await user.keyboard('Mystery')
    await user.tab()
    await user.keyboard('7{Enter}')
    const grid = await results('Query1')
    // Row 1: Mystery and Price > 7 (1, 10); row 2: genre Mystery (1, 4, 10).
    expect(rowTexts(grid).map((r) => r[0]).sort()).toEqual(['1', '10', '4'])
  })

  it('error shows dialog and keeps design view', async () => {
    const user = setup()
    await newQuery(user)
    await user.click(ribbonButton('Run'))
    const dlg = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(dlg).toHaveTextContent('Query must have at least one destination field.')
    await user.click(within(dlg).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(queryBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('a type-mismatch answer shows the message and stays in design view', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'Title', 'Price')
    await typeCriteria(user, 1, '>[Min price]')
    await user.click(ribbonButton('Run'))
    const p = await paramDialog()
    await user.type(within(p).getByRole('textbox', { name: 'Min price' }), 'cheap')
    await user.click(within(p).getByRole('button', { name: 'OK' }))
    const dlg = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(dlg).toHaveTextContent('Data type mismatch in criteria expression.')
    await user.click(within(dlg).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(queryBody()).toHaveAttribute('data-doc-view', 'design')
  })

  it('zero rows still shows column headings', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'Title', 'Genre')
    await typeCriteria(user, 1, '"Poetry"')
    await user.click(ribbonButton('Run'))
    const grid = await results('Query1')
    expect(headers(grid)).toEqual(['Title', 'Genre'])
    expect(dataRows(grid)).toHaveLength(0)
    expect(screen.getByText('Record: 0 of 0')).toBeInTheDocument()
  })

  it('SQL view shows the Access SQL with US-order dates', async () => {
    const user = setup()
    await newQuery(user)
    await addFields(user, 'Title', 'Published')
    await typeCriteria(user, 1, '>01/02/2020')
    await user.click(ribbonButton('View'))
    await user.click(await screen.findByRole('menuitem', { name: 'SQL View' }))
    const sql = await screen.findByRole('textbox', { name: 'SQL' })
    expect(sql).toHaveAttribute('readonly')
    expect((sql as HTMLTextAreaElement).value).toBe(
      'SELECT tblBooks.Title, tblBooks.Published\nFROM tblBooks\nWHERE (((tblBooks.Published)>#2/1/2020#));',
    )
    expect(queryBody()).toHaveAttribute('data-doc-view', 'sql')
  })

  it('SQL view shows a compile error in place of the SQL', async () => {
    const user = setup()
    await newQuery(user)
    await user.click(ribbonButton('View'))
    await user.click(await screen.findByRole('menuitem', { name: 'SQL View' }))
    const sql = await screen.findByRole('textbox', { name: 'SQL' })
    expect((sql as HTMLTextAreaElement).value).toBe('Query must have at least one destination field.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('double-clicking a saved query in the nav pane opens its results', async () => {
    const user = setup([saved('qryMystery', [col('BookID', { sort: 'asc' }), col('Genre', { criteria: ['"Mystery"'] })])])
    await user.dblClick(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryMystery'))
    const grid = await results('qryMystery')
    expect(rowTexts(grid)).toEqual([
      ['1', 'Mystery'],
      ['4', 'Mystery'],
      ['10', 'Mystery'],
    ])
    expect(screen.getByRole('tab', { name: 'qryMystery' })).toHaveAttribute('aria-selected', 'true')
    expect(queryBody()).toHaveAttribute('data-doc-view', 'datasheet')
  })

  it('cancelling the prompts of a saved parameter query opens nothing', async () => {
    const user = setup([saved('qryAsk', [col('Title'), col('Genre', { criteria: ['[Which genre?]'] })])])
    await user.dblClick(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryAsk'))
    const dlg = await paramDialog()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Enter Parameter Value' })).toBeNull())
    expect(screen.queryByRole('tab', { name: 'qryAsk' })).toBeNull()
  })

  it('totals query shows SumOfPrice', async () => {
    const user = setup([
      saved('qryTotals', [col('Genre', { sort: 'asc' }), col('Price', { total: 'Sum' })], { totals: true }),
    ])
    await user.dblClick(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryTotals'))
    const grid = await results('qryTotals')
    expect(headers(grid)).toEqual(['Genre', 'SumOfPrice'])
    expect(rowTexts(grid)[0]).toEqual(['Children', '5.99'])
  })

  it('results re-run after the data changed', async () => {
    const user = setup([saved('qryTitles', [col('BookID', { sort: 'asc' }), col('Title')])])
    await user.dblClick(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryTitles'))
    let grid = await results('qryTitles')
    expect(rowTexts(grid)[0]).toEqual(['1', 'The Silent Harbour'])
    // Edit a record from another tab, then return to the query's datasheet.
    await user.click(screen.getByRole('tab', { name: 'Database Tools' }))
    await user.click(screen.getByRole('button', { name: 'Relationships' }))
    await user.click(await screen.findByRole('button', { name: 'Change book 1' }))
    await user.click(screen.getByRole('tab', { name: 'qryTitles' }))
    await waitFor(() => expect(rowTexts(screen.getByRole('grid', { name: 'qryTitles' }))[0]).toEqual(['1', 'Renamed Harbour']))
    grid = screen.getByRole('grid', { name: 'qryTitles' })
    expect(dataRows(grid)).toHaveLength(10)
  })

  it('switching back to Design and running again uses the edited draft', async () => {
    const user = setup([saved('qryTitles', [col('BookID', { sort: 'asc' }), col('Title')])])
    await user.pointer({ keys: '[MouseRight]', target: within(screen.getByRole('list', { name: 'Queries' })).getByText('qryTitles') })
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('grid', { name: 'Query design grid' })
    await typeCriteria(user, 0, '<3')
    await user.click(ribbonButton('Run'))
    const grid = await results('qryTitles')
    expect(rowTexts(grid).map((r) => r[0])).toEqual(['1', '2'])
  })

  it('the results grid is reachable and arrow-navigable', async () => {
    const user = setup([saved('qryTitles', [col('BookID', { sort: 'asc' }), col('Title')])])
    await user.dblClick(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryTitles'))
    const grid = await results('qryTitles')
    const first = within(dataRows(grid)[0]).getAllByRole('gridcell')[0]
    await waitFor(() => expect(first).toHaveAttribute('tabindex', '0'))
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    const below = within(dataRows(grid)[1]).getAllByRole('gridcell')[0]
    await waitFor(() => expect(below).toHaveFocus())
    fireEvent.keyDown(below, { key: 'ArrowRight' })
    await waitFor(() => expect(within(dataRows(grid)[1]).getAllByRole('gridcell')[1]).toHaveFocus())
    expect(screen.getByText('Record: 2 of 10')).toBeInTheDocument()
  })

  it('calculated columns format dates as dd/mm/yyyy and Yes/No', async () => {
    const user = setup([
      saved('qryLatest', [{ table: 'tblBooks', field: 'Published', total: 'Max', show: true, criteria: [] }], { totals: true }),
      saved('qryPricey', [col('BookID', { sort: 'asc', criteria: ['<=2'] }), { field: 'Pricey: [Price]>5', show: true, criteria: [] }]),
    ])
    const list = within(screen.getByRole('list', { name: 'Queries' }))
    await user.dblClick(list.getByText('qryLatest'))
    const latest = await results('qryLatest')
    const cells = rowTexts(latest)[0]
    expect(cells).toHaveLength(1)
    expect(cells[0]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/)
    await user.dblClick(list.getByText('qryPricey'))
    const pricey = await results('qryPricey')
    for (const r of rowTexts(pricey)) expect(['Yes', 'No']).toContain(r[1])
    expect(rowTexts(pricey).length).toBeGreaterThan(0)
  })
})
