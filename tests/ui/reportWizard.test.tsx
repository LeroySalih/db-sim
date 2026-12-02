// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import { reportsOf, type QueryDef, type ReportDef } from '../../src/model/types'
import { starterLibraryNoRelationships } from '../../src/starter/library'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'
import { reportDef } from '../fixtures/formsReports'

// saveReport can be made to fail, to check the wizard shows the message and stays open.
const saveControl = vi.hoisted(() => ({ fail: null as string | null }))
vi.mock('../../src/workspace/reports', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/workspace/reports')>()
  return {
    ...m,
    saveReport: (...args: Parameters<typeof m.saveReport>) =>
      saveControl.fail === null ? m.saveReport(...args) : { ok: false as const, message: saveControl.fail },
  }
})

const qryMembers: QueryDef = {
  name: 'qryMembers',
  sources: ['tblMembers'],
  joins: [],
  columns: [
    { field: 'FirstName', table: 'tblMembers', show: true, criteria: [] },
    { field: 'Year', table: 'tblMembers', show: true, criteria: [] },
  ],
  totals: false,
}

function baseWs(): Workspace {
  const ws = newWorkspace(starterLibraryNoRelationships.model, starterLibraryNoRelationships.data)
  return { ...ws, model: { ...ws.model, reports: [reportDef()], queries: [qryMembers] } }
}

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
}
const savedReport = (name: string): ReportDef | undefined => reportsOf(api!.getState().ws.model).find((r) => r.name === name)

function setup(ws = baseWs()) {
  saveControl.fail = null
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  return user
}

const tablesList = () => screen.getByRole('list', { name: 'Tables' })
const reportsList = () => screen.getByRole('list', { name: 'Reports' })
const optionTexts = (list: HTMLElement) => within(list).queryAllByRole('option').map((o) => o.textContent)

async function openWizard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: 'Create' }))
  await user.click(screen.getByRole('button', { name: 'Report Wizard' }))
  return screen.findByRole('dialog', { name: 'Report Wizard' })
}

async function addFields(user: ReturnType<typeof userEvent.setup>, wizard: HTMLElement, names: string[]) {
  const available = within(wizard).getByRole('listbox', { name: 'Available Fields' })
  for (const n of names) await user.dblClick(within(available).getByRole('option', { name: n }))
}

const previewOf = (name: string) => screen.findByRole('region', { name: `${name}: Print Preview` })

describe('Report Wizard', () => {
  it('opens on the first table, with the rest of the window inert', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const source = within(wizard).getByRole('combobox', { name: 'Tables/Queries' })
    expect(source).toHaveDisplayValue('Table: tblBooks')
    expect(source).toHaveFocus()
    expect(optionTexts(within(wizard).getByRole('listbox', { name: 'Available Fields' }))).toEqual([
      'BookID',
      'Title',
      'Author',
      'Genre',
      'Price',
      'Published',
      'InStock',
    ])
    expect(within(wizard).getByRole('radio', { name: 'Stepped' })).toBeChecked()
    expect(within(wizard).getByRole('radio', { name: 'Portrait' })).toBeChecked()
    expect(within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })).toHaveValue('tblBooks')
    expect(document.querySelector('.shell-main')).toHaveAttribute('inert')
  })

  it('grouping choices come only from the selected fields; up to two levels, in order', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const groupField = within(wizard).getByRole('combobox', { name: 'Group by field' })
    const addGroup = within(wizard).getByRole('button', { name: 'Add group' })
    expect(optionTexts(groupField)).toEqual([])
    expect(addGroup).toBeDisabled()
    await addFields(user, wizard, ['Genre', 'Author', 'Title'])
    expect(optionTexts(groupField)).toEqual(['Genre', 'Author', 'Title'])
    await user.click(addGroup)
    const levels = within(wizard).getByRole('listbox', { name: 'Grouping levels' })
    expect(optionTexts(levels)).toEqual(['Genre'])
    // a grouped field is not offered again
    expect(optionTexts(groupField)).toEqual(['Author', 'Title'])
    await user.selectOptions(groupField, 'Author')
    await user.click(addGroup)
    expect(optionTexts(levels)).toEqual(['Genre', 'Author'])
    expect(addGroup).toBeDisabled()
    // order: move Author up
    await user.click(within(levels).getByRole('option', { name: 'Author' }))
    await user.click(within(wizard).getByRole('button', { name: 'Move group up' }))
    expect(optionTexts(levels)).toEqual(['Author', 'Genre'])
    await user.click(within(wizard).getByRole('button', { name: 'Move group down' }))
    expect(optionTexts(levels)).toEqual(['Genre', 'Author'])
    // removing the field from Selected Fields removes its group
    const selected = within(wizard).getByRole('listbox', { name: 'Selected Fields' })
    await user.dblClick(within(selected).getByRole('option', { name: 'Genre' }))
    expect(optionTexts(levels)).toEqual(['Author'])
    await user.click(within(levels).getByRole('option', { name: 'Author' }))
    await user.click(within(wizard).getByRole('button', { name: 'Remove group' }))
    expect(optionTexts(levels)).toEqual([])
  })

  it('summary options only for number and currency fields, plus Count rows', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const summary = within(wizard).getByRole('group', { name: 'Summary Options' })
    await addFields(user, wizard, ['BookID', 'Title', 'Price', 'Published', 'InStock'])
    const boxes = within(summary).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label') ?? c.closest('label')?.textContent)
    expect(boxes).toEqual(['Sum of Price', 'Avg of Price', 'Min of Price', 'Max of Price', 'Count rows'])
    await user.selectOptions(within(wizard).getByRole('combobox', { name: 'Tables/Queries' }), 'Table: tblMembers')
    await addFields(user, wizard, ['FirstName', 'Year'])
    expect(within(summary).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label') ?? c.closest('label')?.textContent)).toEqual([
      'Sum of Year',
      'Avg of Year',
      'Min of Year',
      'Max of Year',
      'Count rows',
    ])
  })

  it('Finish is disabled with no fields', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    const finish = within(wizard).getByRole('button', { name: 'Finish' })
    expect(finish).toBeDisabled()
    await addFields(user, wizard, ['Title'])
    expect(finish).toBeEnabled()
    await user.click(within(wizard).getByRole('button', { name: 'Remove all fields' }))
    expect(finish).toBeDisabled()
  })

  it('Finish builds the report, saves it under the title and opens Print Preview', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Genre', 'Title', 'Price'])
    await user.click(within(wizard).getByRole('button', { name: 'Add group' }))
    await user.selectOptions(within(wizard).getByRole('combobox', { name: 'Sort field 1' }), 'Title')
    const order = within(wizard).getByRole('button', { name: 'Sort order 1' })
    expect(order).toHaveTextContent('Ascending')
    await user.click(order)
    expect(order).toHaveTextContent('Descending')
    // a grouped field is not offered for sorting
    expect(optionTexts(within(wizard).getByRole('combobox', { name: 'Sort field 1' }))).toEqual(['(none)', 'Title', 'Price'])
    await user.click(within(wizard).getByRole('checkbox', { name: 'Sum of Price' }))
    await user.click(within(wizard).getByRole('checkbox', { name: 'Count rows' }))
    await user.click(within(wizard).getByRole('radio', { name: 'Block' }))
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })
    await user.clear(title)
    await user.type(title, 'Books by genre')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Report Wizard' })).toBeNull())
    expect(await screen.findByRole('tab', { name: 'Books by genre' })).toHaveAttribute('aria-selected', 'true')
    expect(await previewOf('Books by genre')).toHaveAttribute('data-doc-view', 'preview')
    expect(within(reportsList()).getByText('Books by genre')).toBeInTheDocument()
    const def = savedReport('Books by genre')!
    expect(def.source).toBe('tblBooks')
    expect(def.groups).toEqual([{ field: 'Genre', dir: 'asc', header: true, footer: true }])
    expect(def.sort).toEqual([{ field: 'Title', dir: 'desc' }])
    expect(def.pageHeader.controls).toEqual([])
    expect(def.reportHeader.controls[0].caption).toBe('Books by genre')
    expect(def.groupFooters[0]!.controls.filter((c) => c.kind === 'textbox').map((c) => c.source)).toEqual(['=Sum([Price])', '=Count(*)'])
    expect(document.querySelector('.shell-main')).not.toHaveAttribute('inert')
  })

  it('a name already used by a saved object or an open draft gets a number; an empty title uses the source name', async () => {
    const user = setup()
    // an unsaved draft named Report1 is open
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Report Design' }))
    await screen.findByRole('tab', { name: 'Report1' })
    let wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    let title = within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })
    await user.clear(title)
    await user.type(title, 'report1')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    expect(await screen.findByRole('tab', { name: 'report2' })).toHaveAttribute('aria-selected', 'true')
    expect(savedReport('report2')!.reportHeader.controls[0].caption).toBe('report1')

    wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    title = within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })
    await user.clear(title)
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    // tblBooks is a table's name
    expect(await screen.findByRole('tab', { name: 'tblBooks1' })).toHaveAttribute('aria-selected', 'true')
    expect(savedReport('tblBooks1')!.reportHeader.controls[0].caption).toBe('tblBooks1')
    expect(savedReport('rptBooks')).toEqual(reportDef())
  })

  it('a report too wide for portrait says it will be landscape', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Title', 'Author'])
    expect(within(wizard).queryByRole('status')).toBeEmptyDOMElement()
    await user.click(within(wizard).getByRole('button', { name: 'Add all fields' }))
    expect(within(wizard).getByRole('status')).toHaveTextContent('The report was made landscape so every column fits.')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    await previewOf('tblBooks1')
    expect(savedReport('tblBooks1')!.page.orientation).toBe('landscape')
  })

  it('a failed save is shown and the wizard stays open', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    saveControl.fail = 'Something went wrong.'
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    const box = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(box).toHaveTextContent('Something went wrong.')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Database Practice' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Report Wizard' })).toBeInTheDocument()
    expect(within(wizard).getByRole('button', { name: 'Finish' })).toBeEnabled()
    expect(reportsOf(api!.getState().ws.model)).toHaveLength(1)
  })

  it('a title that cannot be a name is refused and the wizard stays', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })
    await user.clear(title)
    await user.type(title, 'Books.List')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    const box = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(box).toHaveTextContent('A name cannot contain a period')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Database Practice' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Report Wizard' })).toBeInTheDocument()
    expect(reportsOf(api!.getState().ws.model)).toHaveLength(1)
  })

  it('Escape while saving, or while composing text, does not close the wizard', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    const title = within(wizard).getByRole('textbox', { name: 'What title do you want for your report?' })
    fireEvent.keyDown(title, { key: 'Escape', isComposing: true })
    expect(screen.getByRole('dialog', { name: 'Report Wizard' })).toBeInTheDocument()
    fireEvent.click(within(wizard).getByRole('button', { name: 'Finish' }))
    fireEvent.keyDown(title, { key: 'Escape' })
    fireEvent.click(within(wizard).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'Report Wizard' })).toBeInTheDocument()
    expect(await previewOf('tblBooks1')).toBeInTheDocument()
    expect(savedReport('tblBooks1')).toBeDefined()
  })

  it('no hidden sort or count comes back: grouping, clearing row 1 and changing the source reset them', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Genre', 'Title', 'Price'])
    const sort1 = () => within(wizard).getByRole('combobox', { name: 'Sort field 1' })
    const sort2 = () => within(wizard).getByRole('combobox', { name: 'Sort field 2' })
    // grouping a sorted field drops its sort row; row 2 moves up
    await user.selectOptions(sort1(), 'Genre')
    await user.selectOptions(sort2(), 'Title')
    await user.click(within(wizard).getByRole('button', { name: 'Add group' }))
    expect(sort1()).toHaveDisplayValue('Title')
    expect(sort2()).toHaveDisplayValue('(none)')
    await user.click(within(wizard).getByRole('button', { name: 'Remove group' }))
    expect(sort1()).toHaveDisplayValue('Title')
    expect(sort2()).toHaveDisplayValue('(none)')
    // clearing row 1 clears row 2
    await user.selectOptions(sort2(), 'Price')
    await user.click(within(wizard).getByRole('button', { name: 'Sort order 2' }))
    await user.selectOptions(sort1(), '(none)')
    expect(sort2()).toHaveDisplayValue('(none)')
    expect(sort2()).toBeDisabled()
    // changing the source clears the sort and Count rows
    await user.selectOptions(sort1(), 'Title')
    await user.click(within(wizard).getByRole('checkbox', { name: 'Count rows' }))
    const source = within(wizard).getByRole('combobox', { name: 'Tables/Queries' })
    await user.selectOptions(source, 'Table: tblLoans')
    await user.selectOptions(source, 'Table: tblBooks')
    expect(within(wizard).getByRole('checkbox', { name: 'Count rows' })).not.toBeChecked()
    await addFields(user, wizard, ['Title'])
    expect(sort1()).toHaveDisplayValue('(none)')
    await user.click(within(wizard).getByRole('button', { name: 'Finish' }))
    await previewOf('tblBooks1')
    const def = savedReport('tblBooks1')!
    expect(def.sort).toEqual([])
    expect(def.reportFooter.controls).toEqual([])
  })

  it('Cancel (or Escape) changes nothing and gives focus back to the ribbon', async () => {
    const user = setup()
    const before = api!.getState().ws
    let wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    await user.click(within(wizard).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Report Wizard' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Report Wizard' })).toHaveFocus())
    wizard = await openWizard(user)
    await addFields(user, wizard, ['Title'])
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Report Wizard' })).toBeNull())
    expect(api!.getState().ws).toBe(before)
    expect(within(reportsList()).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['rptBooks'])
  })

  it('Tab stays inside the wizard', async () => {
    const user = setup()
    const wizard = await openWizard(user)
    await addFields(user, wizard, ['Genre', 'Price'])
    for (let i = 0; i < 25; i++) {
      await user.tab()
      expect(wizard).toContainElement(document.activeElement as HTMLElement)
    }
  })
})

describe('quick report (Create → Report)', () => {
  it('makes a stepped portrait report of every field of the selected table and opens Print Preview', async () => {
    const user = setup()
    await user.click(within(tablesList()).getByText('tblMembers'))
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    expect(await screen.findByRole('tab', { name: 'tblMembers1' })).toHaveAttribute('aria-selected', 'true')
    expect(await previewOf('tblMembers1')).toBeInTheDocument()
    const def = savedReport('tblMembers1')!
    expect(def.source).toBe('tblMembers')
    expect(def.groups).toEqual([])
    expect(def.sort).toEqual([])
    expect(def.page.orientation).toBe('portrait')
    expect(def.reportHeader.controls[0].caption).toBe('tblMembers')
    expect(def.pageHeader.controls.filter((c) => c.kind === 'label').map((c) => c.caption)).toEqual(['MemberID', 'FirstName', 'Surname', 'Year', 'Email'])
    expect(def.detail.controls.map((c) => c.source)).toEqual(['MemberID', 'FirstName', 'Surname', 'Year', 'Email'])
    // portrait fits: no message
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a table too wide for portrait opens landscape and says so', async () => {
    const user = setup()
    await user.click(within(tablesList()).getByText('tblBooks'))
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    expect(await previewOf('tblBooks1')).toBeInTheDocument()
    const box = await screen.findByRole('dialog', { name: 'Database Practice' })
    expect(box).toHaveTextContent('The report was made landscape so every column fits.')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(savedReport('tblBooks1')!.page.orientation).toBe('landscape')
  })

  it('says so when there is no table or query to build on', async () => {
    const user = setup()
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    const box = await screen.findByRole('dialog')
    expect(box).toHaveTextContent('Select a table or query in the Navigation Pane first, and then click Report.')
    await user.click(within(box).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(reportsOf(api!.getState().ws.model)).toHaveLength(1)
  })
})
