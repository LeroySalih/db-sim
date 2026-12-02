// @vitest-environment jsdom
// Report Design view (Plan 4 Task 10): bands with Access's section names, the field list (a bound
// text box with its label in the Page Header), keyboard move/resize/delete and one-level undo, the
// property sheet (Record Source, Control Source checks, keys typed there stay there), orientation
// and the wide-report warning, the section context menu, saving (Save As, the exact close prompt,
// flushing a half-typed property, save before Print Preview) and the shell rules (a hidden design
// ignores keys; unsaved changes follow a rename of their source).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import { INVALID_SYNTAX, UNKNOWN_FIELD } from '../../src/exprs/evaluate'
import { reportsOf, type QueryDef, type ReportControl, type ReportDef } from '../../src/model/types'
import { allControls, PAGE_ONLY } from '../../src/reports/edit'
import { generateReport } from '../../src/reports/generate'
import { WIDER_THAN_PAGE } from '../../src/reports/paginate'
import { starterLibrary } from '../../src/starter/library'
import { NO_RECORD_SOURCE, SAVE_REPORT_FIRST } from '../../src/ui/reports/ReportDesign'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace, renameTable } from '../../src/workspace/workspace'

type User = ReturnType<typeof userEvent.setup>

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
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
const qryByGenre: QueryDef = {
  name: 'qryByGenre',
  sources: ['tblBooks'],
  joins: [],
  columns: [
    { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Genre', table: 'tblBooks', show: true, criteria: ['[Which genre?]'] },
  ],
  totals: false,
}
const qryBroken: QueryDef = { name: 'qryBroken', sources: ['tblGone'], joins: [], columns: [{ field: 'X', table: 'tblGone', show: true, criteria: [] }], totals: false }

function baseWs(): Workspace {
  const ws = newWorkspace(starterLibrary.model, starterLibrary.data)
  return { ...ws, model: { ...ws.model, queries: [qryCheap, qryByGenre, qryBroken] } }
}

/** rptBooks: Stepped, grouped on Genre with Sum of Price (group and report footers). */
function booksReport(ws: Workspace = baseWs()): ReportDef {
  return generateReport(
    {
      name: 'rptBooks',
      source: 'tblBooks',
      fields: ['Genre', 'Title', 'Author', 'Price'],
      groups: ['Genre'],
      sort: [],
      summaries: [{ field: 'Price', kinds: ['Sum'] }],
      layout: 'stepped',
      orientation: 'portrait',
    },
    ws,
  )
}
function wsWith(reports: ReportDef[]): Workspace {
  const ws = baseWs()
  return { ...ws, model: { ...ws.model, reports } }
}
const wsWithReport = () => wsWith([booksReport()])

const savedReport = (name = 'rptBooks') => reportsOf(api!.getState().ws.model).find((r) => r.name === name)
const draftOf = (name = 'rptBooks'): ReportDef | undefined => {
  const d = api!.getState().docs.find((x) => x.kind === 'report' && x.name === name)
  return d && d.kind === 'report' ? d.draft : undefined
}
const controlIn = (def: ReportDef | undefined, name: string): ReportControl | undefined =>
  def && allControls(def).find(({ control }) => control.name === name)?.control

const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const ribbonButton = (name: string) => within(ribbonPanel()).getByRole('button', { name })
const design = (name = 'rptBooks') => screen.getByRole('region', { name: `${name}: Design View` })
const bands = (name = 'rptBooks') => Array.from(design(name).querySelectorAll<HTMLElement>('[data-fd-section]'))
const band = (label: string, name = 'rptBooks') => within(design(name)).getByRole('listbox', { name: label })
const option = (ctl: string, name = 'rptBooks') => within(design(name)).getByRole('option', { name: ctl })
const queryOption = (ctl: string, name = 'rptBooks') => within(design(name)).queryByRole('option', { name: ctl })
const sheet = (name = 'rptBooks') => within(design(name)).getByRole('region', { name: 'Property Sheet' })
const prop = (label: string, name = 'rptBooks') => within(sheet(name)).getByLabelText(label)
const fieldList = (name = 'rptBooks') => within(design(name)).getByRole('region', { name: 'Field List' })
const dialog = () => screen.findByRole('dialog')
const answer = async (user: User, button: string) => user.click(within(await dialog()).getByRole('button', { name: button }))
const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

async function openDesign(ws: Workspace = wsWithReport(), name = 'rptBooks') {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  const item = within(screen.getByRole('list', { name: 'Reports' })).getByText(name).closest('li') as HTMLElement
  await user.pointer({ keys: '[MouseRight]', target: item })
  await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
  await screen.findByRole('region', { name: `${name}: Design View` })
  return user
}

async function newDesign(ws: Workspace = baseWs()) {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Report Design' }))
  await screen.findByRole('region', { name: 'Report1: Design View' })
  return user
}

describe('Report Design view', () => {
  it("bands appear with Access's section names, in order", async () => {
    await openDesign()
    expect(bands().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Report Header',
      'Page Header',
      'Group Header (Genre)',
      'Detail',
      'Group Footer (Genre)',
      'Page Footer',
      'Report Footer',
    ])
    expect(within(band('Detail')).getByRole('option', { name: 'txtTitle' })).toHaveTextContent('Title')
    expect(within(band('Page Header')).getByRole('option', { name: 'lblTitle' })).toHaveTextContent('Title')
    expect(within(band('Group Footer (Genre)')).getByRole('option', { name: 'txtGroup1SumPrice' })).toHaveTextContent('=Sum([Price])')
  })

  it('a blank report picks a Record Source; the field list adds a bound text box in Detail with its label in the Page Header', async () => {
    const user = await newDesign()
    expect(bands('Report1').map((b) => b.getAttribute('aria-label'))).toEqual(['Page Header', 'Detail', 'Page Footer'])
    expect(within(fieldList('Report1')).getByText(/no Record Source/)).toBeInTheDocument()
    await user.selectOptions(prop('Record Source', 'Report1'), 'tblBooks')
    const fields = within(fieldList('Report1')).getByRole('listbox', { name: 'Fields' })
    expect(within(fields).getAllByRole('option').map((o) => o.textContent)).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    await user.dblClick(within(fields).getByRole('option', { name: 'Author' }))
    const txt = within(band('Detail', 'Report1')).getByRole('option', { name: 'txtAuthor' })
    expect(txt).toHaveAttribute('aria-selected', 'true')
    expect(txt).toHaveTextContent('Author')
    expect(within(band('Page Header', 'Report1')).getByRole('option', { name: 'lblAuthor' })).toHaveTextContent('Author')
    expect(prop('Control Source', 'Report1')).toHaveValue('Author')
    expect(controlIn(draftOf('Report1'), 'txtAuthor')).toMatchObject({ kind: 'textbox', source: 'Author' })
    // Enter adds the next one to the right
    within(fields).getByRole('option', { name: 'Price' }).focus()
    await user.keyboard('{Enter}')
    const a = controlIn(draftOf('Report1'), 'txtAuthor')!.rect
    expect(controlIn(draftOf('Report1'), 'txtPrice')!.rect.x).toBeGreaterThanOrEqual(a.x + a.w)
    // Add Existing Fields hides and shows the field list
    await user.click(ribbonButton('Add Existing Fields'))
    expect(within(design('Report1')).queryByRole('region', { name: 'Field List' })).toBeNull()
    await user.click(ribbonButton('Add Existing Fields'))
    expect(fieldList('Report1')).toBeInTheDocument()
  })

  it('dragging a field onto a Group Header adds it there with its label beside it', async () => {
    await openDesign()
    const field = within(fieldList()).getByRole('option', { name: 'Price' })
    const header = band('Group Header (Genre)')
    fireEvent.pointerDown(field, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(header, { pointerId: 1, clientX: 200, clientY: 4 })
    fireEvent.pointerUp(header, { pointerId: 1, clientX: 200, clientY: 4 })
    await waitFor(() => expect(within(band('Group Header (Genre)')).getByRole('option', { name: 'txtPrice1' })).toBeInTheDocument())
    const label = draftOf()!.groupHeaders[0]!.controls.find((c) => c.kind === 'label' && c.caption === 'Price')
    expect(label?.rect).toMatchObject({ x: 200, y: 4 })
  })

  it('the toolbox adds a label, a text box and a line to the selected band', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Report Footer' }))
    await user.click(ribbonButton('Label'))
    expect(within(band('Report Footer')).getByRole('option', { name: 'Label0' })).toHaveAttribute('aria-selected', 'true')
    await user.click(ribbonButton('Text Box'))
    expect(within(band('Report Footer')).getByRole('option', { name: 'Text0' })).toHaveTextContent('Unbound')
    await user.click(ribbonButton('Line'))
    expect(controlIn(draftOf(), 'Line0')?.kind).toBe('line')
  })

  it('keyboard: arrows move, Shift+arrows resize, Delete deletes, Ctrl+Z undoes one step', async () => {
    const user = await openDesign()
    const r = controlIn(savedReport(), 'txtAuthor')!.rect
    await user.click(option('txtAuthor'))
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(controlIn(draftOf(), 'txtAuthor')!.rect).toMatchObject({ x: r.x + 8, y: r.y })
    await user.keyboard('{Shift>}{ArrowLeft}{/Shift}')
    expect(controlIn(draftOf(), 'txtAuthor')!.rect).toMatchObject({ w: r.w - 4 })
    const before = controlIn(draftOf(), 'txtAuthor')
    await user.keyboard('{Delete}')
    expect(queryOption('txtAuthor')).toBeNull()
    expect(controlIn(draftOf(), 'txtAuthor')).toBeUndefined()
    await user.keyboard('{Control>}z{/Control}')
    expect(option('txtAuthor')).toHaveAttribute('aria-selected', 'true')
    expect(controlIn(draftOf(), 'txtAuthor')).toEqual(before)
    await user.keyboard('{Control>}z{/Control}') // one level only
    expect(controlIn(draftOf(), 'txtAuthor')).toEqual(before)
    // the ribbon's Delete works too
    await user.click(option('txtPrice'))
    await user.click(ribbonButton('Delete'))
    expect(queryOption('txtPrice')).toBeNull()
  })

  it('keys typed in the property sheet never move or delete the control; Ctrl+Z there is not the design undo', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    const before = controlIn(savedReport(), 'lblTitle')!
    await user.click(prop('Caption'))
    await user.keyboard('{ArrowLeft}{ArrowRight}{Shift>}{ArrowLeft}{ArrowDown}{/Shift}{Delete}{Backspace}')
    expect((controlIn(draftOf(), 'lblTitle') ?? controlIn(savedReport(), 'lblTitle'))!.rect).toEqual(before.rect)
    expect(option('lblTitle')).toBeInTheDocument()
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Book{Enter}')
    expect(controlIn(draftOf(), 'lblTitle')?.caption).toBe('Book')
    await user.click(prop('Caption'))
    await user.keyboard('{Control>}z{/Control}')
    expect(controlIn(draftOf(), 'lblTitle')?.caption).toBe('Book')
  })

  it('typing =Sum([Price]) in a group footer text box is accepted; =Sum([Nope]) is refused', async () => {
    const user = await openDesign()
    await user.click(option('txtGroup1SumPrice'))
    const src = () => prop('Control Source')
    await user.clear(src())
    await user.type(src(), '=Sum([[Nope]){Enter}')
    expect(await dialog()).toHaveTextContent(UNKNOWN_FIELD('Nope'))
    await answer(user, 'OK')
    await noDialog()
    expect(controlIn(draftOf() ?? savedReport(), 'txtGroup1SumPrice')?.source).toBe('=Sum([Price])')
    expect(src()).toHaveValue('=Sum([Nope])')
    await user.clear(src())
    await user.type(src(), '=Avg([[Price]){Enter}')
    expect(controlIn(draftOf(), 'txtGroup1SumPrice')?.source).toBe('=Avg([Price])')
    await user.clear(src())
    await user.type(src(), '=Sum([[Price]){Enter}')
    expect(controlIn(draftOf(), 'txtGroup1SumPrice')?.source).toBe('=Sum([Price])')
    // bad syntax; [Page] outside the Page Header/Footer
    await user.clear(src())
    await user.type(src(), '=([[Price]{Enter}')
    expect(await dialog()).toHaveTextContent(INVALID_SYNTAX)
    await answer(user, 'OK')
    await noDialog()
    await user.click(option('txtTitle'))
    await user.clear(prop('Control Source'))
    await user.type(prop('Control Source'), '=[[Page]{Enter}')
    expect(await dialog()).toHaveTextContent(PAGE_ONLY)
    await answer(user, 'OK')
    await noDialog()
    // a field in any case is stored with its own name; Format
    await user.clear(prop('Control Source'))
    await user.type(prop('Control Source'), 'author{Enter}')
    expect(controlIn(draftOf(), 'txtTitle')?.source).toBe('Author')
    await user.selectOptions(prop('Format'), 'Currency')
    expect(controlIn(draftOf(), 'txtTitle')?.style?.format).toBe('Currency')
  })

  it('section height, bold and align from the ribbon', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Detail' }))
    expect(within(sheet()).getByText(/Selection type: Section/)).toBeInTheDocument()
    await user.clear(prop('Height'))
    await user.type(prop('Height'), '41{Enter}')
    expect(draftOf()!.detail.height).toBe(40)
    await user.click(option('txtTitle'))
    await user.click(ribbonButton('Bold'))
    await user.click(ribbonButton('Center'))
    expect(controlIn(draftOf(), 'txtTitle')?.style).toMatchObject({ bold: true, align: 'center' })
    expect(ribbonButton('Bold')).toHaveAttribute('aria-pressed', 'true')
  })

  it('orientation change via Page Setup; a control past the page edge shows the wide-report warning', async () => {
    const def = booksReport()
    const wide = { ...def, detail: { ...def.detail, controls: [...def.detail.controls, { id: 'ctl99', kind: 'textbox' as const, name: 'txtWide', source: 'Title', rect: { x: 600, y: 0, w: 200, h: 20 } }] } }
    const user = await openDesign(wsWith([wide]))
    expect(within(design()).getByRole('status')).toHaveTextContent(WIDER_THAN_PAGE)
    await user.click(screen.getByRole('tab', { name: 'Page Setup' }))
    expect(ribbonButton('Portrait')).toHaveAttribute('aria-pressed', 'true')
    await user.click(ribbonButton('Landscape'))
    expect(draftOf()?.page.orientation).toBe('landscape')
    expect(ribbonButton('Landscape')).toHaveAttribute('aria-pressed', 'true')
    expect(within(design()).queryByRole('status')).toBeNull()
    await user.click(ribbonButton('Portrait'))
    expect(within(design()).getByRole('status')).toHaveTextContent(WIDER_THAN_PAGE)
  })

  it('the section context menu shows and hides the Report and Page Header/Footer (confirming when they hold controls)', async () => {
    const user = await openDesign()
    fireEvent.contextMenu(within(design()).getByRole('button', { name: 'Page Header' }), { clientX: 50, clientY: 50 })
    await user.click(await screen.findByRole('menuitem', { name: 'Hide Page Header/Footer' }))
    expect(await dialog()).toHaveTextContent('The Page Header and Footer sections and the controls in them will be deleted.')
    await answer(user, 'Cancel')
    await noDialog()
    expect(band('Page Header')).toBeInTheDocument()
    fireEvent.contextMenu(band('Detail'), { clientX: 50, clientY: 50 })
    await user.click(await screen.findByRole('menuitem', { name: 'Hide Page Header/Footer' }))
    await answer(user, 'OK')
    await waitFor(() => expect(within(design()).queryByRole('listbox', { name: 'Page Header' })).toBeNull())
    expect(within(design()).queryByRole('listbox', { name: 'Page Footer' })).toBeNull()
    expect(controlIn(draftOf(), 'txtPage')).toBeUndefined()
    fireEvent.contextMenu(band('Detail'), { clientX: 50, clientY: 50 })
    await user.click(await screen.findByRole('menuitem', { name: 'Show Page Header/Footer' }))
    expect(band('Page Header')).toBeInTheDocument()
    expect(band('Page Footer')).toBeInTheDocument()
  })

  it('a blank report: Save is refused without a Record Source; Save As asks "Report Name" and refuses a taken name', async () => {
    const user = await newDesign()
    await user.click(ribbonButton('Label'))
    await user.keyboard('{Control>}s{/Control}')
    expect(await dialog()).toHaveTextContent(NO_RECORD_SOURCE)
    expect(NO_RECORD_SOURCE).toBe('Choose a Record Source first.')
    await answer(user, 'OK')
    await noDialog()
    await user.click(within(design('Report1')).getByRole('button', { name: 'Report selector' }))
    await user.selectOptions(prop('Record Source', 'Report1'), 'tblBooks')
    await user.keyboard('{Control>}s{/Control}')
    const saveAs = await screen.findByRole('dialog', { name: 'Save As' })
    const nameBox = within(saveAs).getByRole('textbox', { name: 'Report Name' })
    expect(nameBox).toHaveValue('Report1')
    await user.clear(nameBox)
    await user.type(nameBox, 'TBLBOOKS{Enter}')
    const msgs = await screen.findAllByRole('dialog')
    expect(msgs.at(-1)).toHaveTextContent("The object 'TBLBOOKS' already exists. Use a different name.")
    await user.click(within(msgs.at(-1)!).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    await user.clear(nameBox)
    await user.type(nameBox, 'rptNew{Enter}')
    await noDialog()
    await waitFor(() => expect(savedReport('rptNew')).toMatchObject({ source: 'tblBooks' }))
    expect(controlIn(savedReport('rptNew'), 'Label0')).toBeDefined()
    expect(design('rptNew')).toBeInTheDocument()
    expect(draftOf('rptNew')).toBeUndefined()
  })

  it("close prompt: the exact text for an edited saved report; Cancel keeps the changes; No discards them; an unchanged design closes silently", async () => {
    const user = await openDesign()
    await user.click(option('txtAuthor'))
    await user.keyboard('{Delete}')
    await user.click(screen.getByRole('button', { name: 'Close rptBooks' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of report 'rptBooks'?")
    await answer(user, 'Cancel')
    await noDialog()
    expect(queryOption('txtAuthor')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close rptBooks' }))
    await answer(user, 'No')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'rptBooks: Design View' })).toBeNull())
    expect(controlIn(savedReport(), 'txtAuthor')).toBeDefined()
    const item = within(screen.getByRole('list', { name: 'Reports' })).getByText('rptBooks').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: item })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('region', { name: 'rptBooks: Design View' })
    await user.click(screen.getByRole('button', { name: 'Close rptBooks' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'rptBooks: Design View' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a new report: the close prompt names Report1', async () => {
    const user = await newDesign()
    await user.click(ribbonButton('Label'))
    await user.click(screen.getByRole('button', { name: 'Close Report1' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of report 'Report1'?")
    await answer(user, 'No')
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Report1' })).toBeNull())
  })

  it('Ctrl+S, and the close prompt Yes, save a half-typed property', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Name of book')
    expect(prop('Caption')).toHaveFocus()
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(controlIn(savedReport(), 'lblTitle')?.caption).toBe('Name of book'))
    expect(draftOf()).toBeUndefined()
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Typed')
    await user.click(screen.getByRole('button', { name: 'Close rptBooks' }))
    await answer(user, 'Yes')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'rptBooks: Design View' })).toBeNull())
    expect(controlIn(savedReport(), 'lblTitle')?.caption).toBe('Typed')
  })

  it('switching to Print Preview asks to save first: No stays, Yes saves and switches', async () => {
    const user = await openDesign()
    await user.click(option('txtAuthor'))
    await user.keyboard('{ArrowRight}')
    await user.click(ribbonButton('View'))
    expect(await dialog()).toHaveTextContent(SAVE_REPORT_FIRST)
    expect(SAVE_REPORT_FIRST).toBe('You must save the report first. Do you want to save it now?')
    await answer(user, 'No')
    await noDialog()
    expect(design()).toBeInTheDocument()
    expect(controlIn(savedReport(), 'txtAuthor')?.rect).toEqual(booksReport().detail.controls.find((c) => c.name === 'txtAuthor')!.rect)
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Print Preview' }))
    await answer(user, 'Yes')
    await screen.findByRole('region', { name: 'rptBooks: Print Preview' })
    expect(controlIn(savedReport(), 'txtAuthor')?.rect.x).toBe(booksReport().detail.controls.find((c) => c.name === 'txtAuthor')!.rect.x + 4)
  })

  it('a new report going to Print Preview: Yes asks its name, saves and switches', async () => {
    const user = await newDesign()
    await user.selectOptions(prop('Record Source', 'Report1'), 'tblBooks')
    await user.dblClick(within(fieldList('Report1')).getByRole('option', { name: 'Title' }))
    await user.click(ribbonButton('View'))
    expect(await dialog()).toHaveTextContent(SAVE_REPORT_FIRST)
    await answer(user, 'Yes')
    const nameBox = within(await screen.findByRole('dialog', { name: 'Save As' })).getByRole('textbox', { name: 'Report Name' })
    await user.clear(nameBox)
    await user.type(nameBox, 'rptTitles{Enter}')
    await screen.findByRole('region', { name: 'rptTitles: Print Preview' })
    expect(savedReport('rptTitles')).toBeDefined()
  })

  it('a generated report saved without changes is unchanged, and goes to Print Preview without asking', async () => {
    const user = await openDesign()
    const before = JSON.stringify(savedReport())
    await user.click(option('txtTitle'))
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(JSON.stringify(savedReport())).toBe(before))
    expect(draftOf()).toBeUndefined()
    await user.click(ribbonButton('View'))
    await screen.findByRole('region', { name: 'rptBooks: Print Preview' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a hidden design tab ignores keys', async () => {
    const user = await openDesign()
    await user.click(option('txtTitle'))
    const el = option('txtTitle')
    const root = design()
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    fireEvent.keyDown(el, { key: 'ArrowRight' })
    fireEvent.keyDown(el, { key: 'Delete' })
    fireEvent.keyDown(el, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    fireEvent.keyDown(root, { key: 's', ctrlKey: true })
    expect(draftOf()).toBeUndefined()
    expect(root.contains(document.activeElement)).toBe(false)
  })

  it('the field list of a parameter query lists its columns; a source that cannot be worked out shows why', async () => {
    const user = await newDesign()
    await user.selectOptions(prop('Record Source', 'Report1'), 'qryByGenre')
    const fields = within(fieldList('Report1')).getByRole('listbox', { name: 'Fields' })
    expect(within(fields).getAllByRole('option').map((o) => o.textContent)).toEqual(['Title', 'Genre'])
    // an expression may use the query's prompt
    await user.dblClick(within(fields).getByRole('option', { name: 'Title' }))
    await user.clear(prop('Control Source', 'Report1'))
    await user.type(prop('Control Source', 'Report1'), '=[[Which genre?]{Enter}')
    expect(controlIn(draftOf('Report1'), 'txtTitle')?.source).toBe('=[Which genre?]')
    await user.click(within(design('Report1')).getByRole('button', { name: 'Report selector' }))
    await user.selectOptions(prop('Record Source', 'Report1'), 'qryBroken')
    expect(within(fieldList('Report1')).getByRole('alert').textContent).not.toBe('')
    expect(within(fieldList('Report1')).queryByRole('listbox', { name: 'Fields' })).toBeNull()
  })

  it('changing the Record Source flags a bound control whose field is missing', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Report selector' }))
    await user.selectOptions(prop('Record Source'), 'qryCheap')
    expect(draftOf()?.source).toBe('qryCheap')
    expect(option('txtAuthor')).toHaveClass('fd-missing')
    await user.click(option('txtAuthor'))
    expect(within(sheet()).getByRole('alert')).toHaveTextContent("The field 'Author' used by the control 'txtAuthor' is not in 'qryCheap'.")
    expect(option('txtTitle')).not.toHaveClass('fd-missing')
  })

  it('unsaved changes follow a rename of the source table, and so does the undo step', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Report selector' }))
    await user.selectOptions(prop('Record Source'), 'qryCheap')
    await act(async () => {
      await api!.run((ws) => renameTable(ws, 'tblBooks', 'tblTitles'))
    })
    fireEvent.keyDown(design(), { key: 'z', ctrlKey: true })
    await waitFor(() => expect(draftOf()?.source).toBe('tblTitles'))
    expect(prop('Record Source')).toHaveValue('tblTitles')
    await user.click(option('txtTitle'))
    await user.keyboard('{ArrowRight}')
    await act(async () => {
      await api!.run((ws) => renameTable(ws, 'tblTitles', 'tblNames'))
    })
    await waitFor(() => expect(draftOf()?.source).toBe('tblNames'))
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(savedReport()?.source).toBe('tblNames'))
    expect(draftOf()).toBeUndefined()
  })
})
