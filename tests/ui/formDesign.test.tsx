// @vitest-environment jsdom
// Form Design view (Plan 4 Task 6): field list, toolbox in the ribbon, the canvas (select, move and
// resize by keyboard and pointer, delete, one-level undo), the property sheet (Record Source,
// Caption, Control Source…), saving (Save As, the close prompt, save before Form View, flushing a
// half-typed property) and the shell rules (a hidden design ignores keys).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import { INVALID_SYNTAX } from '../../src/exprs/evaluate'
import { generateForm } from '../../src/forms/generate'
import type { FormControl, FormDef, QueryDef } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { NO_RECORD_SOURCE, SAVE_FORM_FIRST, unknownFieldMessage } from '../../src/ui/forms/FormDesign'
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

function baseWs(): Workspace {
  const ws = newWorkspace(starterLibrary.model, starterLibrary.data)
  // Genre gets a lookup list, so a field list entry for it becomes a combo box
  const tables = ws.model.tables.map((t) =>
    t.name !== 'tblBooks' ? t : { ...t, fields: t.fields.map((f) => (f.name === 'Genre' ? { ...f, lookupValues: ['Crime', 'Fantasy'] } : f)) },
  )
  return { ...ws, model: { ...ws.model, tables, queries: [qryCheap] } }
}

/** frmBooks: a columnar wizard form on tblBooks (Auto_Header0; lblTitle/txtTitle, lblAuthor/txtAuthor, lblInStock/chkInStock). */
function wsWithForm(): Workspace {
  const ws = baseWs()
  const def = generateForm({ name: 'frmBooks', source: 'tblBooks', fields: ['Title', 'Author', 'InStock'], layout: 'columnar' }, ws)
  return { ...ws, model: { ...ws.model, forms: [def] } }
}

const savedForm = (name = 'frmBooks') => api!.getState().ws.model.forms?.find((f) => f.name === name)
const draftOf = (name = 'frmBooks'): FormDef | undefined => {
  const d = api!.getState().docs.find((x) => x.kind === 'form' && x.name === name)
  return d && d.kind === 'form' ? d.draft : undefined
}
const controlIn = (def: FormDef | undefined, name: string): FormControl | undefined =>
  def && [...def.header.controls, ...def.detail.controls, ...def.footer.controls].find((c) => c.name === name)

const ribbonPanel = () => screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
const ribbonButton = (name: string) => within(ribbonPanel()).getByRole('button', { name })
const design = (name = 'frmBooks') => screen.getByRole('region', { name: `${name}: Design View` })
const option = (name: string, form = 'frmBooks') => within(design(form)).getByRole('option', { name })
const queryOption = (name: string, form = 'frmBooks') => within(design(form)).queryByRole('option', { name })
const sheet = (form = 'frmBooks') => within(design(form)).getByRole('region', { name: 'Property Sheet' })
const prop = (label: string, form = 'frmBooks') => within(sheet(form)).getByLabelText(label)
const fieldList = (form = 'frmBooks') => within(design(form)).getByRole('region', { name: 'Field List' })
const dialog = () => screen.findByRole('dialog')
const answer = async (user: User, button: string) => user.click(within(await dialog()).getByRole('button', { name: button }))
const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

async function openDesign(ws: Workspace = wsWithForm(), name = 'frmBooks') {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  const item = within(screen.getByRole('list', { name: 'Forms' })).getByText(name).closest('li') as HTMLElement
  await user.pointer({ keys: '[MouseRight]', target: item })
  await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
  await screen.findByRole('region', { name: `${name}: Design View` })
  return user
}

async function newDesign(ws: Workspace = baseWs()) {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Form Design' }))
  await screen.findByRole('region', { name: 'Form1: Design View' })
  return user
}

const px = (el: HTMLElement, key: 'left' | 'top' | 'width' | 'height') => el.style[key]

describe('Form Design view', () => {
  it('a new form chooses a Record Source; the field list adds a bound text box with its label', async () => {
    const user = await newDesign()
    expect(within(fieldList('Form1')).getByText(/no Record Source/)).toBeInTheDocument()
    await user.selectOptions(prop('Record Source', 'Form1'), 'tblBooks')
    const fields = within(fieldList('Form1')).getByRole('listbox', { name: 'Fields' })
    expect(within(fields).getAllByRole('option').map((o) => o.textContent)).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    await user.dblClick(within(fields).getByRole('option', { name: 'Author' }))
    const detail = within(design('Form1')).getByRole('listbox', { name: 'Detail' })
    expect(within(detail).getByRole('option', { name: 'lblAuthor' })).toHaveTextContent('Author')
    const txt = within(detail).getByRole('option', { name: 'txtAuthor' })
    expect(txt).toHaveAttribute('aria-selected', 'true')
    expect(prop('Control Source', 'Form1')).toHaveValue('Author')
    expect(controlIn(draftOf('Form1'), 'txtAuthor')).toMatchObject({ kind: 'textbox', source: 'Author' })
    // Enter adds too; a Yes/No field becomes a check box, a lookup field a combo box
    within(fields).getByRole('option', { name: 'InStock' }).focus()
    await user.keyboard('{Enter}')
    within(fields).getByRole('option', { name: 'Genre' }).focus()
    await user.keyboard('{Enter}')
    expect(controlIn(draftOf('Form1'), 'chkInStock')?.kind).toBe('checkbox')
    expect(controlIn(draftOf('Form1'), 'cboGenre')).toMatchObject({ kind: 'combobox', source: 'Genre', rowSource: ['Crime', 'Fantasy'] })
    // Add Existing Fields hides and shows the field list
    await user.click(ribbonButton('Add Existing Fields'))
    expect(within(design('Form1')).queryByRole('region', { name: 'Field List' })).toBeNull()
    await user.click(ribbonButton('Add Existing Fields'))
    expect(fieldList('Form1')).toBeInTheDocument()
  })

  it('dragging a field onto the Detail section adds it where it is dropped', async () => {
    const user = await openDesign()
    void user
    const field = within(fieldList()).getByRole('option', { name: 'Price' })
    const detail = within(design()).getByRole('listbox', { name: 'Detail' })
    fireEvent.pointerDown(field, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(detail, { pointerId: 1, clientX: 30, clientY: 50 })
    fireEvent.pointerUp(detail, { pointerId: 1, clientX: 30, clientY: 50 })
    await waitFor(() => expect(option('txtPrice')).toBeInTheDocument())
    expect(controlIn(draftOf(), 'lblPrice')?.rect).toMatchObject({ x: 32, y: 52 })
  })

  it('the toolbox adds unbound controls to the selected section', async () => {
    const user = await openDesign()
    await user.click(ribbonButton('Text Box'))
    expect(option('Text0')).toHaveAttribute('aria-selected', 'true')
    expect(option('Text0')).toHaveTextContent('Unbound')
    await user.click(within(design()).getByRole('button', { name: 'Form Footer' }))
    await user.click(ribbonButton('Label'))
    const footer = within(design()).getByRole('listbox', { name: 'Form Footer' })
    expect(within(footer).getByRole('option', { name: 'Label0' })).toBeInTheDocument()
    expect(draftOf()!.footer.height).toBeGreaterThanOrEqual(24)
    await user.click(ribbonButton('Check Box'))
    await user.click(ribbonButton('Combo Box'))
    expect(controlIn(draftOf(), 'Check0')?.kind).toBe('checkbox')
    expect(controlIn(draftOf(), 'Combo0')?.kind).toBe('combobox')
  })

  it('moving by keyboard: arrows move 4px and Tab cycles controls', async () => {
    const user = await openDesign()
    await user.click(option('txtTitle'))
    const x = controlIn(savedForm(), 'txtTitle')!.rect.x
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}')
    expect(controlIn(draftOf(), 'txtTitle')!.rect).toMatchObject({ x: x + 8, y: 8 + 4 })
    expect(px(option('txtTitle'), 'left')).toBe(`${x + 8}px`)
    await user.keyboard('{ArrowLeft}{ArrowUp}')
    expect(controlIn(draftOf(), 'txtTitle')!.rect).toMatchObject({ x: x + 4, y: 8 })
    // Tab goes to the next control and selects it
    await user.tab()
    expect(option('lblAuthor')).toHaveFocus()
    expect(option('lblAuthor')).toHaveAttribute('aria-selected', 'true')
    expect(option('txtTitle')).toHaveAttribute('aria-selected', 'false')
  })

  it('resizing by keyboard: Shift+arrows change the size by 4px', async () => {
    const user = await openDesign()
    await user.click(option('txtAuthor'))
    const r = controlIn(savedForm(), 'txtAuthor')!.rect
    await user.keyboard('{Shift>}{ArrowLeft}{ArrowDown}{ArrowDown}{/Shift}')
    expect(controlIn(draftOf(), 'txtAuthor')!.rect).toEqual({ ...r, w: r.w - 4, h: r.h + 8 })
    expect(px(option('txtAuthor'), 'height')).toBe(`${r.h + 8}px`)
  })

  it('moving and resizing with the pointer, and Shift-click selects several', async () => {
    const user = await openDesign()
    const r1 = controlIn(savedForm(), 'txtTitle')!.rect
    const r2 = controlIn(savedForm(), 'txtAuthor')!.rect
    await user.click(option('txtTitle'))
    await user.click(option('txtAuthor'))
    await user.keyboard('{Shift>}')
    await user.click(option('txtTitle'))
    await user.keyboard('{/Shift}')
    expect(option('txtTitle')).toHaveAttribute('aria-selected', 'true')
    expect(option('txtAuthor')).toHaveAttribute('aria-selected', 'true')
    const el = option('txtAuthor')
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 88, clientY: 116 })
    fireEvent.pointerUp(el, { pointerId: 1, clientX: 88, clientY: 116 })
    await waitFor(() => expect(controlIn(draftOf(), 'txtAuthor')!.rect).toMatchObject({ x: r2.x - 12, y: r2.y + 16 }))
    expect(controlIn(draftOf(), 'txtTitle')!.rect).toMatchObject({ x: r1.x - 12, y: r1.y + 16 })
    await user.click(option('txtTitle'))
    const handle = within(option('txtTitle')).getByTestId('resize-handle')
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: -40, clientY: 4 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: -40, clientY: 4 })
    await waitFor(() => expect(controlIn(draftOf(), 'txtTitle')!.rect).toMatchObject({ w: r1.w - 40, h: r1.h + 4 }))
  })

  it('the property sheet edits a caption and the canvas updates', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    expect(within(sheet()).getByText(/Selection type: Label/)).toBeInTheDocument()
    const caption = prop('Caption')
    await user.clear(caption)
    await user.type(caption, 'Book title{Enter}')
    expect(option('lblTitle')).toHaveTextContent('Book title')
    expect(controlIn(draftOf(), 'lblTitle')?.caption).toBe('Book title')
    // Font size and Text Align
    await user.clear(prop('Font Size'))
    await user.type(prop('Font Size'), '14{Enter}')
    await user.selectOptions(prop('Text Align'), 'Right')
    expect(controlIn(draftOf(), 'lblTitle')?.style).toMatchObject({ fontSize: 14, align: 'right' })
    expect(option('lblTitle').style.fontSize).toBe('14px')
    // Name must be unique
    await user.clear(prop('Name'))
    await user.type(prop('Name'), 'TXTauthor{Enter}')
    expect(await dialog()).toHaveTextContent("There is already a control named 'TXTauthor' on this form.")
    await answer(user, 'OK')
    expect(controlIn(draftOf(), 'lblTitle')).toBeDefined()
  })

  it('Control Source refuses an unknown field and bad syntax, and takes a field or an expression', async () => {
    const user = await openDesign()
    await user.click(option('txtTitle'))
    const src = prop('Control Source')
    await user.clear(src)
    await user.type(src, 'Nope{Enter}')
    expect(await dialog()).toHaveTextContent(unknownFieldMessage('Nope', 'tblBooks'))
    await answer(user, 'OK')
    await noDialog()
    expect(controlIn(draftOf(), 'txtTitle')?.source ?? controlIn(savedForm(), 'txtTitle')?.source).toBe('Title')
    expect(prop('Control Source')).toHaveValue('Nope')
    await user.clear(prop('Control Source'))
    await user.type(prop('Control Source'), '=[[Price{Enter}')
    expect(await dialog()).toHaveTextContent(INVALID_SYNTAX)
    await answer(user, 'OK')
    await noDialog()
    await user.clear(prop('Control Source'))
    await user.type(prop('Control Source'), 'price{Enter}')
    expect(controlIn(draftOf(), 'txtTitle')?.source).toBe('Price') // the field's own name
    await user.clear(prop('Control Source'))
    await user.type(prop('Control Source'), '=[[Price]*2{Enter}')
    expect(controlIn(draftOf(), 'txtTitle')?.source).toBe('=[Price]*2')
    await user.selectOptions(prop('Format'), 'Currency')
    expect(controlIn(draftOf(), 'txtTitle')?.style?.format).toBe('Currency')
  })

  it('changing the Record Source keeps the controls and flags a field the new source lacks', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Form selector' }))
    expect(within(sheet()).getByText(/Selection type: Form/)).toBeInTheDocument()
    await user.selectOptions(prop('Record Source'), 'qryCheap')
    await user.selectOptions(prop('Default View'), 'Continuous Forms')
    expect(draftOf()).toMatchObject({ source: 'qryCheap', defaultView: 'continuous' })
    expect(within(fieldList()).getAllByRole('option').map((o) => o.textContent)).toEqual(['Title', 'Price'])
    await user.click(option('txtAuthor'))
    expect(within(sheet()).getByRole('alert')).toHaveTextContent("The field 'Author' used by the control 'txtAuthor' is not in 'qryCheap'.")
    expect(option('txtAuthor')).toHaveClass('fd-missing')
    await user.click(option('txtTitle'))
    expect(within(sheet()).queryByRole('alert')).toBeNull()
  })

  it('bold and align via the ribbon', async () => {
    const user = await openDesign()
    await user.click(option('txtTitle'))
    expect(ribbonButton('Bold')).toHaveAttribute('aria-pressed', 'false')
    await user.click(ribbonButton('Bold'))
    expect(ribbonButton('Bold')).toHaveAttribute('aria-pressed', 'true')
    await user.click(ribbonButton('Center'))
    expect(controlIn(draftOf(), 'txtTitle')?.style).toMatchObject({ bold: true, align: 'center' })
    expect(option('txtTitle').style.fontWeight).toBe('700')
    expect(ribbonButton('Center')).toHaveAttribute('aria-pressed', 'true')
    await user.click(ribbonButton('Bold'))
    expect(controlIn(draftOf(), 'txtTitle')?.style?.bold).toBeUndefined()
    await user.click(ribbonButton('Italic'))
    expect(controlIn(draftOf(), 'txtTitle')?.style?.italic).toBe(true)
  })

  it('the Delete key removes the selected controls and Ctrl+Z restores them', async () => {
    const user = await openDesign()
    const before = controlIn(savedForm(), 'txtAuthor')
    await user.click(option('txtAuthor'))
    await user.keyboard('{Shift>}')
    await user.click(option('lblAuthor'))
    await user.keyboard('{/Shift}{Delete}')
    expect(queryOption('txtAuthor')).toBeNull()
    expect(queryOption('lblAuthor')).toBeNull()
    expect(controlIn(draftOf(), 'txtAuthor')).toBeUndefined()
    await user.keyboard('{Control>}z{/Control}')
    expect(option('txtAuthor')).toHaveAttribute('aria-selected', 'true')
    expect(controlIn(draftOf(), 'txtAuthor')).toEqual(before)
    // one level only: a second Ctrl+Z changes nothing
    await user.keyboard('{Control>}z{/Control}')
    expect(option('txtAuthor')).toBeInTheDocument()
    // the ribbon's Delete works too
    await user.click(option('chkInStock'))
    await user.click(ribbonButton('Delete'))
    expect(queryOption('chkInStock')).toBeNull()
  })

  it('Save As asks a name for a new form and refuses a taken name; no Record Source is refused first', async () => {
    const user = await newDesign()
    await user.click(ribbonButton('Text Box'))
    await user.keyboard('{Control>}s{/Control}')
    expect(await dialog()).toHaveTextContent(NO_RECORD_SOURCE)
    await answer(user, 'OK')
    await noDialog()
    await user.click(within(design('Form1')).getByRole('button', { name: 'Form selector' }))
    await user.selectOptions(prop('Record Source', 'Form1'), 'tblBooks')
    await user.keyboard('{Control>}s{/Control}')
    const saveAs = await screen.findByRole('dialog', { name: 'Save As' })
    const nameBox = within(saveAs).getByRole('textbox', { name: 'Form Name' })
    expect(nameBox).toHaveValue('Form1')
    await user.clear(nameBox)
    await user.type(nameBox, 'TBLBOOKS{Enter}')
    const msgs = await screen.findAllByRole('dialog')
    expect(msgs.at(-1)).toHaveTextContent("The object 'TBLBOOKS' already exists. Use a different name.")
    await user.click(within(msgs.at(-1)!).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))
    await user.clear(nameBox)
    await user.type(nameBox, 'frmNew{Enter}')
    await noDialog()
    await waitFor(() => expect(savedForm('frmNew')).toMatchObject({ source: 'tblBooks' }))
    expect(controlIn(savedForm('frmNew'), 'Text0')).toBeDefined()
    expect(screen.getByRole('tab', { name: 'frmNew' })).toHaveAttribute('aria-selected', 'true')
    expect(design('frmNew')).toBeInTheDocument()
    expect(draftOf('frmNew')).toBeUndefined()
  })

  it('close prompt: the exact text; Cancel keeps the changes; No discards them', async () => {
    const user = await openDesign()
    await user.click(option('txtAuthor'))
    await user.keyboard('{Delete}')
    await user.click(screen.getByRole('button', { name: 'Close frmBooks' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of form 'frmBooks'?")
    await answer(user, 'Cancel')
    await noDialog()
    expect(queryOption('txtAuthor')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close frmBooks' }))
    await answer(user, 'No')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'frmBooks: Design View' })).toBeNull())
    expect(controlIn(savedForm(), 'txtAuthor')).toBeDefined()
    // an unchanged design closes without asking
    const item = within(screen.getByRole('list', { name: 'Forms' })).getByText('frmBooks').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: item })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('region', { name: 'frmBooks: Design View' })
    await user.click(screen.getByRole('button', { name: 'Close frmBooks' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'frmBooks: Design View' })).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('close prompt Yes saves the design, with a half-typed property', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Typed')
    await user.click(screen.getByRole('button', { name: 'Close frmBooks' }))
    expect(await dialog()).toHaveTextContent("Do you want to save changes to the design of form 'frmBooks'?")
    await answer(user, 'Yes')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'frmBooks: Design View' })).toBeNull())
    expect(controlIn(savedForm(), 'lblTitle')?.caption).toBe('Typed')
  })

  it('switching to Form View asks to save first: No stays, Yes saves and switches', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Book{Enter}')
    await user.click(ribbonButton('View'))
    expect(await dialog()).toHaveTextContent(SAVE_FORM_FIRST)
    expect(SAVE_FORM_FIRST).toBe('You must save the form first. Do you want to save it now?')
    await answer(user, 'No')
    await noDialog()
    expect(design()).toBeInTheDocument()
    expect(controlIn(savedForm(), 'lblTitle')?.caption).toBe('Title')
    // Home → View uses the same question
    await user.click(screen.getByRole('tab', { name: 'Home' }))
    await user.click(screen.getByRole('button', { name: 'View' }))
    await user.click(screen.getByRole('menuitem', { name: 'Form View' }))
    await answer(user, 'Yes')
    await screen.findByRole('region', { name: 'frmBooks: Form View' })
    expect(controlIn(savedForm(), 'lblTitle')?.caption).toBe('Book')
  })

  it('switching a new form to Form View: Yes asks its name, saves and switches', async () => {
    const user = await newDesign()
    await user.selectOptions(prop('Record Source', 'Form1'), 'tblBooks')
    await user.dblClick(within(fieldList('Form1')).getByRole('option', { name: 'Title' }))
    await user.click(ribbonButton('View'))
    await answer(user, 'Yes')
    const nameBox = within(await screen.findByRole('dialog', { name: 'Save As' })).getByRole('textbox', { name: 'Form Name' })
    await user.clear(nameBox)
    await user.type(nameBox, 'frmTitles{Enter}')
    await screen.findByRole('region', { name: 'frmTitles: Form View' })
    expect(savedForm('frmTitles')).toBeDefined()
  })

  it('Ctrl+S with a half-typed property saves the property', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    await user.clear(prop('Caption'))
    await user.type(prop('Caption'), 'Name of book')
    expect(prop('Caption')).toHaveFocus()
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(controlIn(savedForm(), 'lblTitle')?.caption).toBe('Name of book'))
    expect(draftOf()).toBeUndefined()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a hidden design tab ignores keys', async () => {
    const user = await openDesign()
    await user.click(option('txtTitle'))
    const el = option('txtTitle')
    const root = design()
    // open a table: the design is hidden but stays mounted
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await screen.findByRole('tab', { name: 'tblBooks' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    fireEvent.keyDown(el, { key: 'ArrowRight' })
    fireEvent.keyDown(el, { key: 'Delete' })
    fireEvent.keyDown(el, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(root, { key: 'z', ctrlKey: true })
    expect(draftOf()).toBeUndefined()
    expect(root.contains(document.activeElement)).toBe(false)
  })

  it('a form whose source was renamed still opens in design; a missing source shows a message', async () => {
    const r = renameTable(wsWithForm(), 'tblBooks', 'tblTitles')
    if (!r.ok) throw new Error(r.message)
    const user = await openDesign(r.value)
    expect(prop('Record Source')).toHaveValue('tblTitles')
    expect(within(fieldList()).getByRole('option', { name: 'Title' })).toBeInTheDocument()
    expect(option('txtTitle')).not.toHaveClass('fd-missing')
    void user
  })

  it('a form on a missing source opens in design with the message', async () => {
    const ws = wsWithForm()
    const forms = ws.model.forms!.map((f) => ({ ...f, source: 'qryGone' }))
    await openDesign({ ...ws, model: { ...ws.model, forms } })
    expect(within(fieldList()).getByRole('alert')).toHaveTextContent("Cannot find the input table or query 'qryGone'.")
    expect(prop('Record Source')).toHaveValue('qryGone')
    expect(option('txtTitle')).toBeInTheDocument()
  })
  it('keys typed in the property sheet never move or delete the control; Ctrl+Z there is the text box\'s own', async () => {
    const user = await openDesign()
    await user.click(option('lblTitle'))
    const before = controlIn(savedForm(), 'lblTitle')
    const caption = prop('Caption')
    await user.click(caption)
    await user.keyboard('{ArrowLeft}{ArrowRight}{Shift>}{ArrowLeft}{/Shift}{Delete}{Backspace}')
    expect(controlIn(draftOf() ?? savedForm(), 'lblTitle')?.rect).toEqual(before!.rect)
    expect(option('lblTitle')).toBeInTheDocument()
    // a change, then Ctrl+Z inside the box: the design's undo is not run
    await user.type(caption, 'X{Enter}')
    const after = controlIn(draftOf(), 'lblTitle')?.caption
    await user.click(prop('Caption'))
    await user.keyboard('{Control>}z{/Control}')
    expect(controlIn(draftOf(), 'lblTitle')?.caption).toBe(after)
  })

  it('unsaved changes follow a rename of the source table, and so does the undo step', async () => {
    const user = await openDesign()
    await user.click(within(design()).getByRole('button', { name: 'Form selector' }))
    await user.selectOptions(prop('Record Source'), 'qryCheap')
    // tblBooks is no longer used by the open design, so it can be renamed
    await act(async () => {
      await api!.run((ws) => renameTable(ws, 'tblBooks', 'tblTitles'))
    })
    // undo puts back the source from before the change: under its new name
    fireEvent.keyDown(design(), { key: 'z', ctrlKey: true })
    await waitFor(() => expect(draftOf()?.source).toBe('tblTitles'))
    expect(prop('Record Source')).toHaveValue('tblTitles')
    // a dirty draft on the renamed table follows it too, and saves
    await user.click(option('txtTitle'))
    await user.keyboard('{ArrowRight}')
    await act(async () => {
      await api!.run((ws) => renameTable(ws, 'tblTitles', 'tblNames'))
    })
    await waitFor(() => expect(draftOf()?.source).toBe('tblNames'))
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(savedForm()?.source).toBe('tblNames'))
    expect(draftOf()).toBeUndefined()
  })
})
