// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import { formsOf, type FormDef, type QueryDef } from '../../src/model/types'
import { starterLibraryNoRelationships } from '../../src/starter/library'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'
import { formDef } from '../fixtures/formsReports'

const qryMembers: QueryDef = {
  name: 'qryMembers',
  sources: ['tblMembers'],
  joins: [],
  columns: [
    { field: 'FirstName', table: 'tblMembers', show: true, criteria: [] },
    { field: 'Surname', table: 'tblMembers', show: true, criteria: [] },
  ],
  totals: false,
}

function baseWs(): Workspace {
  const ws = newWorkspace(starterLibraryNoRelationships.model, starterLibraryNoRelationships.data)
  return { ...ws, model: { ...ws.model, forms: [formDef()], queries: [qryMembers] } }
}

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
}
const savedForm = (name: string): FormDef | undefined => formsOf(api!.getState().ws.model).find((f) => f.name === name)

function setup(ws = baseWs()) {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  return user
}

const formsList = () => screen.getByRole('list', { name: 'Forms' })
const tablesList = () => screen.getByRole('list', { name: 'Tables' })
const activeDocPanel = () => {
  const panel = screen.getAllByRole('tabpanel').find((p) => p.id.startsWith('doc-panel-'))
  if (!panel) throw new Error('no visible document panel')
  return panel
}

async function openWizard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Form Wizard' }))
  return screen.findByRole('dialog', { name: 'Form Wizard' })
}

const optionTexts = (list: HTMLElement) => within(list).queryAllByRole('option').map((o) => o.textContent)

describe('Form Wizard', () => {
  it('opens with the first table selected and its fields available', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const source = within(wizard).getByRole('combobox', { name: 'Tables/Queries' })
    expect(source).toHaveDisplayValue('Table: tblBooks')
    expect(within(source).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Table: tblBooks',
      'Table: tblLoans',
      'Table: tblMembers',
      'Query: qryMembers',
    ])
    expect(source).toHaveFocus()
    const available = within(wizard).getByRole('listbox', { name: 'Available Fields' })
    expect(optionTexts(available)).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    expect(optionTexts(within(wizard).getByRole('listbox', { name: 'Selected Fields' }))).toEqual([])
    expect(within(wizard).getByRole('radio', { name: 'Columnar' })).toBeChecked()
    expect(within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })).toHaveValue('tblBooks')
    // the rest of the window can't be used while it shows
    expect(document.querySelector('.shell-main')).toHaveAttribute('inert')
  })

  it('starts on the table or query selected in the navigation pane; changing the source starts the field lists again', async () => {
    const user = setup()
    await user.click(within(screen.getByRole('list', { name: 'Queries' })).getByText('qryMembers'))
    const wizard = await openWizard(user)
    const source = within(wizard).getByRole('combobox', { name: 'Tables/Queries' })
    expect(source).toHaveDisplayValue('Query: qryMembers')
    const available = within(wizard).getByRole('listbox', { name: 'Available Fields' })
    expect(optionTexts(available)).toEqual(['FirstName', 'Surname'])
    await user.click(within(wizard).getByRole('button', { name: 'Add all fields' }))
    await user.selectOptions(source, 'Table: tblLoans')
    expect(optionTexts(available)).toEqual(['LoanID', 'BookID', 'MemberID', 'LoanDate', 'DueDate', 'Returned'])
    expect(optionTexts(within(wizard).getByRole('listbox', { name: 'Selected Fields' }))).toEqual([])
    expect(within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })).toHaveValue('tblLoans')
  })

  it('adding and removing fields by buttons, double-click and keyboard', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const available = within(wizard).getByRole('listbox', { name: 'Available Fields' })
    const selected = within(wizard).getByRole('listbox', { name: 'Selected Fields' })
    const add = within(wizard).getByRole('button', { name: 'Add field' })
    const remove = within(wizard).getByRole('button', { name: 'Remove field' })
    expect(add).toHaveTextContent('>')
    expect(within(wizard).getByRole('button', { name: 'Add all fields' })).toHaveTextContent('>>')
    expect(remove).toHaveTextContent('<')
    expect(within(wizard).getByRole('button', { name: 'Remove all fields' })).toHaveTextContent('<<')
    expect(remove).toBeDisabled()

    // buttons: the current option moves across
    await user.click(within(available).getByRole('option', { name: 'Title' }))
    expect(within(available).getByRole('option', { name: 'Title' })).toHaveAttribute('aria-selected', 'true')
    await user.click(add)
    expect(optionTexts(selected)).toEqual(['Title'])
    expect(optionTexts(available)).toEqual(['BookID', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    // double-click
    await user.dblClick(within(available).getByRole('option', { name: 'Price' }))
    expect(optionTexts(selected)).toEqual(['Title', 'Price'])
    await user.dblClick(within(selected).getByRole('option', { name: 'Title' }))
    expect(optionTexts(selected)).toEqual(['Price'])
    // removed fields go back in the source's order
    expect(optionTexts(available)).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Published', 'InStock'])

    // keyboard: arrows move the current option, Enter adds, Delete removes
    available.focus()
    await user.keyboard('{Home}{ArrowDown}{ArrowDown}{Enter}')
    expect(optionTexts(selected)).toEqual(['Price', 'Author'])
    await user.keyboard('{Enter}')
    expect(optionTexts(selected)).toEqual(['Price', 'Author', 'Genre'])
    expect(screen.queryByRole('tab', { name: /Form/ })).toBeNull() // Enter did not finish the wizard
    selected.focus()
    await user.keyboard('{Home}{Delete}')
    expect(optionTexts(selected)).toEqual(['Author', 'Genre'])

    await user.click(within(wizard).getByRole('button', { name: 'Add all fields' }))
    expect(optionTexts(available)).toEqual([])
    expect(optionTexts(selected)).toEqual(['Author', 'Genre', 'BookID', 'Title', 'Price', 'Published', 'InStock'])
    expect(add).toBeDisabled()
    await user.click(within(wizard).getByRole('button', { name: 'Remove all fields' }))
    expect(optionTexts(selected)).toEqual([])
    expect(optionTexts(available)).toHaveLength(7)
  })

  it('Finish is disabled until a field is selected', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const finish = within(wizard).getByRole('button', { name: 'Finish' })
    expect(finish).toBeDisabled()
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    expect(finish).toBeEnabled()
    await user.click(within(wizard).getByRole('button', { name: 'Remove all fields' }))
    expect(finish).toBeDisabled()
  })

  it('Finish creates the form, opens it in Form View and closes the wizard', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await user.selectOptions(within(wizard).getByRole('combobox', { name: 'Tables/Queries' }), 'Table: tblMembers')
    await user.dblClick(within(wizard).getByRole('option', { name: 'Surname' }))
    await user.dblClick(within(wizard).getByRole('option', { name: 'FirstName' }))
    await user.click(within(wizard).getByRole('radio', { name: 'Tabular' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })
    await user.clear(title)
    await user.type(title, 'frmMemberList')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Form Wizard' })).toBeNull())
    expect(await screen.findByRole('tab', { name: 'frmMemberList' })).toHaveAttribute('aria-selected', 'true')
    expect(within(activeDocPanel()).getByTestId('doc-body')).toHaveAttribute('data-doc-view', 'form')
    expect(within(formsList()).getByText('frmMemberList')).toBeInTheDocument()
    const def = savedForm('frmMemberList')!
    expect(def.source).toBe('tblMembers')
    expect(def.defaultView).toBe('continuous')
    expect(def.detail.controls.map((c) => c.source)).toEqual(['Surname', 'FirstName'])
    expect(def.header.controls[0].caption).toBe('frmMemberList')
    expect(document.querySelector('.shell-main')).not.toHaveAttribute('inert')
  })

  it('Enter in the title box finishes', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })
    await user.clear(title)
    await user.type(title, 'Book titles{Enter}')
    expect(await screen.findByRole('tab', { name: 'Book titles' })).toHaveAttribute('aria-selected', 'true')
    const def = savedForm('Book titles')!
    expect(def.defaultView).toBe('single')
    expect(def.detail.controls.map((c) => c.name)).toEqual(['lblTitle', 'txtTitle'])
  })

  it('a name clash gets a numeric suffix', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })
    await user.clear(title)
    await user.type(title, 'frmBooks')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    expect(await screen.findByRole('tab', { name: 'frmBooks1' })).toHaveAttribute('aria-selected', 'true')
    expect(savedForm('frmBooks1')?.header.controls[0].caption).toBe('frmBooks')
    // the existing form is untouched
    expect(savedForm('frmBooks')).toEqual(formDef())
  })

  it('a title that cannot be a name is refused with the name rule, and the wizard stays', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })
    await user.clear(title)
    await user.type(title, 'Books.List')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    const box = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(box).toHaveTextContent('A name cannot contain a period')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Database Practice' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Form Wizard' })).toBeInTheDocument()
    expect(formsOf(api!.getState().ws.model)).toHaveLength(1)
  })

  it('Cancel (or Escape) changes nothing and gives focus back to the ribbon', async () => {
    const user = setup()
    const before = api!.getState().ws
    let wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    await user.click(within(wizard).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Form Wizard' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Form Wizard' })).toHaveFocus())
    wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Form Wizard' })).toBeNull())
    expect(api!.getState().ws).toBe(before)
    expect(screen.queryAllByRole('tab', { name: /frm|Form\d/ })).toHaveLength(0)
    expect(within(formsList()).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['frmBooks'])
  })

  it('Escape while saving, or while composing text, does not close the wizard; Cancel waits too', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await user.dblClick(within(wizard).getByRole('option', { name: 'Title' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your form?' })
    fireEvent.keyDown(title, { key: 'Escape', isComposing: true })
    expect(screen.getByRole('dialog', { name: 'Form Wizard' })).toBeInTheDocument()
    fireEvent.click(within(wizard).getByRole('button', { name: 'Finish' }))
    fireEvent.keyDown(title, { key: 'Escape' })
    fireEvent.click(within(wizard).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'Form Wizard' })).toBeInTheDocument()
    expect(await screen.findByRole('tab', { name: 'tblBooks1' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Form Wizard' })).toBeNull())
    expect(savedForm('tblBooks1')).toBeDefined()
  })

  it('Tab stays inside the wizard', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    for (let i = 0; i < 15; i++) {
      await user.tab()
      expect(wizard).toContainElement(document.activeElement as HTMLElement)
    }
  })
})

describe('quick form (Create → Form)', () => {
  it('makes a columnar form of every field of the table selected in the navigation pane and opens it', async () => {
    const user = setup()
    await user.click(within(tablesList()).getByText('tblMembers'))
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Form' }))
    // the table's own name is taken (tables, queries and forms share names)
    expect(await screen.findByRole('tab', { name: 'tblMembers1' })).toHaveAttribute('aria-selected', 'true')
    expect(within(activeDocPanel()).getByTestId('doc-body')).toHaveAttribute('data-doc-view', 'form')
    const def = savedForm('tblMembers1')!
    expect(def.source).toBe('tblMembers')
    expect(def.defaultView).toBe('single')
    expect(def.header.controls[0].caption).toBe('tblMembers')
    expect(def.detail.controls.filter((c) => c.kind !== 'label').map((c) => c.source)).toEqual([
      'MemberID',
      'FirstName',
      'Surname',
      'Year',
      'Email',
    ])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('uses the source of the active datasheet when nothing is selected in the navigation pane', async () => {
    const user = setup()
    await user.dblClick(within(tablesList()).getByText('tblLoans'))
    await screen.findByRole('tab', { name: 'tblLoans' })
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Form' }))
    expect(await screen.findByRole('tab', { name: 'tblLoans1' })).toHaveAttribute('aria-selected', 'true')
    const def = savedForm('tblLoans1')!
    expect(def.detail.controls.find((c) => c.source === 'Returned')?.kind).toBe('checkbox')
  })

  it('says so when there is no table or query to build on', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Form' }))
    const box = await screen.findByRole('dialog')
    expect(box).toHaveTextContent('Select a table or query in the Navigation Pane first, and then click Form.')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(formsOf(api!.getState().ws.model)).toHaveLength(1)
  })
})
