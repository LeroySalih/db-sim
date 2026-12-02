// @vitest-environment jsdom
// The Group, Sort, and Total pane of Report Design (Plan 4 Task 10): opened from the ribbon's
// Group & Sort; rows "Group on <field>" and "Sort by <field>" with their order, header and footer
// choices and Up/Down/Delete; Add a group / Add a sort; at most two of each; turning a section off
// or deleting a group whose sections hold controls asks first.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../src/App'
import { useApp, type AppApi } from '../../src/app/store'
import { reportsOf, type ReportDef } from '../../src/model/types'
import { generateReport } from '../../src/reports/generate'
import { starterLibrary } from '../../src/starter/library'
import { NO_MORE_FIELDS, TOO_MANY_GROUPS, TOO_MANY_SORTS } from '../../src/ui/reports/GroupSortPane'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

type User = ReturnType<typeof userEvent.setup>

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
}

const base = () => newWorkspace(starterLibrary.model, starterLibrary.data)
function report(groups: string[], sums: boolean): ReportDef {
  return generateReport(
    {
      name: 'rptBooks',
      source: 'tblBooks',
      fields: ['Genre', 'Author', 'Title', 'Price'],
      groups,
      sort: [],
      summaries: sums ? [{ field: 'Price', kinds: ['Sum'] }] : [],
      layout: 'stepped',
      orientation: 'portrait',
    },
    base(),
  )
}
function wsWith(def: ReportDef): Workspace {
  const ws = base()
  return { ...ws, model: { ...ws.model, reports: [def] } }
}

const draft = (): ReportDef | undefined => {
  const d = api!.getState().docs.find((x) => x.kind === 'report' && x.name === 'rptBooks')
  return d && d.kind === 'report' ? d.draft : undefined
}
const current = () => draft() ?? reportsOf(api!.getState().ws.model)[0]
const design = () => screen.getByRole('region', { name: 'rptBooks: Design View' })
const pane = () => within(design()).getByRole('region', { name: 'Group, Sort, and Total' })
const row = (name: string) => within(pane()).getByRole('group', { name })
const bandNames = () => Array.from(design().querySelectorAll('[data-fd-section]')).map((b) => b.getAttribute('aria-label'))
const dialog = () => screen.findByRole('dialog')
const answer = async (user: User, button: string) => user.click(within(await dialog()).getByRole('button', { name: button }))
const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

async function openPane(def: ReportDef) {
  const user = userEvent.setup()
  render(<App initialWorkspace={wsWith(def)} sidebar={<Probe />} />)
  const item = within(screen.getByRole('list', { name: 'Reports' })).getByText('rptBooks').closest('li') as HTMLElement
  await user.pointer({ keys: '[MouseRight]', target: item })
  await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
  await screen.findByRole('region', { name: 'rptBooks: Design View' })
  const ribbon = screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
  expect(within(design()).queryByRole('region', { name: 'Group, Sort, and Total' })).toBeNull()
  await user.click(within(ribbon).getByRole('button', { name: 'Group & Sort' }))
  expect(within(ribbon).getByRole('button', { name: 'Group & Sort' })).toHaveAttribute('aria-pressed', 'true')
  await screen.findByRole('region', { name: 'Group, Sort, and Total' })
  return user
}

async function addVia(user: User, button: 'Add a group' | 'Add a sort', field: string) {
  await user.click(within(pane()).getByRole('button', { name: button }))
  const chooser = within(pane()).getByRole('listbox', { name: 'Choose a field' })
  await user.click(within(chooser).getByRole('option', { name: field }))
}

describe('Group, Sort, and Total pane', () => {
  it('Group & Sort pane adds a group and a Group Header band appears', async () => {
    const user = await openPane(report([], false))
    expect(within(pane()).queryAllByRole('group')).toHaveLength(0)
    await addVia(user, 'Add a group', 'Genre')
    const g = row('Group on Genre')
    expect(within(g).getByRole('combobox', { name: 'Order' })).toHaveDisplayValue('ascending')
    expect(within(g).getByRole('combobox', { name: 'Header section' })).toHaveDisplayValue('with a header section')
    expect(within(g).getByRole('combobox', { name: 'Footer section' })).toHaveDisplayValue('without a footer section')
    expect(bandNames()).toContain('Group Header (Genre)')
    expect(bandNames()).not.toContain('Group Footer (Genre)')
    expect(draft()?.groups).toEqual([{ field: 'Genre', dir: 'asc', header: true, footer: false }])
    // turning the footer on adds its band; descending
    await user.selectOptions(within(g).getByRole('combobox', { name: 'Footer section' }), 'with a footer section')
    await user.selectOptions(within(g).getByRole('combobox', { name: 'Order' }), 'descending')
    expect(bandNames()).toEqual(['Report Header', 'Page Header', 'Group Header (Genre)', 'Detail', 'Group Footer (Genre)', 'Page Footer', 'Report Footer'])
    expect(draft()?.groups[0]).toEqual({ field: 'Genre', dir: 'desc', header: true, footer: true })
    // the chooser offers only fields not grouped yet; Escape closes it
    await user.click(within(pane()).getByRole('button', { name: 'Add a group' }))
    const chooser = within(pane()).getByRole('listbox', { name: 'Choose a field' })
    expect(within(chooser).queryByRole('option', { name: 'Genre' })).toBeNull()
    within(chooser).getByRole('option', { name: 'Author' }).focus()
    await user.keyboard('{Escape}')
    expect(within(pane()).queryByRole('listbox', { name: 'Choose a field' })).toBeNull()
  })

  it('turning off the footer removes its band after confirming that its controls are deleted', async () => {
    const user = await openPane(report(['Genre'], true))
    const footer = () => within(row('Group on Genre')).getByRole('combobox', { name: 'Footer section' })
    expect(footer()).toHaveDisplayValue('with a footer section')
    await user.selectOptions(footer(), 'without a footer section')
    expect(await dialog()).toHaveTextContent("The Group Footer section of 'Genre' and the controls in it will be deleted.")
    await answer(user, 'Cancel')
    await noDialog()
    expect(bandNames()).toContain('Group Footer (Genre)')
    expect(footer()).toHaveDisplayValue('with a footer section')
    expect(draft()).toBeUndefined()
    await user.selectOptions(footer(), 'without a footer section')
    await answer(user, 'OK')
    await waitFor(() => expect(bandNames()).not.toContain('Group Footer (Genre)'))
    expect(draft()?.groupFooters).toEqual([null])
    expect(draft()?.groups[0].footer).toBe(false)
    // the header holds the Genre text box: asked too
    await user.selectOptions(within(row('Group on Genre')).getByRole('combobox', { name: 'Header section' }), 'without a header section')
    expect(await dialog()).toHaveTextContent("The Group Header section of 'Genre' and the controls in it will be deleted.")
    await answer(user, 'OK')
    await waitFor(() => expect(bandNames()).not.toContain('Group Header (Genre)'))
  })

  it('at most two groups and two sorts: a third is refused with a message', async () => {
    const user = await openPane(report([], false))
    await addVia(user, 'Add a group', 'Genre')
    await addVia(user, 'Add a group', 'Author')
    await user.click(within(pane()).getByRole('button', { name: 'Add a group' }))
    expect(await dialog()).toHaveTextContent(TOO_MANY_GROUPS)
    await answer(user, 'OK')
    await noDialog()
    expect(current().groups.map((g) => g.field)).toEqual(['Genre', 'Author'])
    await addVia(user, 'Add a sort', 'Title')
    await addVia(user, 'Add a sort', 'Price')
    expect(row('Sort by Title')).toBeInTheDocument()
    await user.click(within(pane()).getByRole('button', { name: 'Add a sort' }))
    expect(await dialog()).toHaveTextContent(TOO_MANY_SORTS)
    await answer(user, 'OK')
    await noDialog()
    expect(current().sort).toEqual([
      { field: 'Title', dir: 'asc' },
      { field: 'Price', dir: 'asc' },
    ])
  })

  it('Up, Down and Delete: a group moves with its bands; deleting one whose sections hold controls asks first', async () => {
    const user = await openPane(report(['Genre', 'Author'], false))
    expect(bandNames()).toEqual(['Report Header', 'Page Header', 'Group Header (Genre)', 'Group Header (Author)', 'Detail', 'Page Footer', 'Report Footer'])
    await user.click(within(row('Group on Author')).getByRole('button', { name: 'Move up' }))
    expect(bandNames()).toEqual(['Report Header', 'Page Header', 'Group Header (Author)', 'Group Header (Genre)', 'Detail', 'Page Footer', 'Report Footer'])
    expect(within(row('Group on Author')).getByRole('button', { name: 'Move up' })).toBeDisabled()
    await user.click(within(row('Group on Author')).getByRole('button', { name: 'Move down' }))
    expect(draft()?.groups.map((g) => g.field)).toEqual(['Genre', 'Author'])
    await user.click(within(row('Group on Genre')).getByRole('button', { name: 'Delete' }))
    expect(await dialog()).toHaveTextContent("The Group Header and Footer sections of 'Genre' and the controls in them will be deleted.")
    await answer(user, 'OK')
    await waitFor(() => expect(within(pane()).queryByRole('group', { name: 'Group on Genre' })).toBeNull())
    expect(bandNames()).not.toContain('Group Header (Genre)')
    expect(draft()?.groups.map((g) => g.field)).toEqual(['Author'])
    // sort rows: order and delete
    await addVia(user, 'Add a sort', 'Title')
    await user.selectOptions(within(row('Sort by Title')).getByRole('combobox', { name: 'Order' }), 'descending')
    expect(draft()?.sort).toEqual([{ field: 'Title', dir: 'desc' }])
    await user.click(within(row('Sort by Title')).getByRole('button', { name: 'Delete' }))
    expect(draft()?.sort).toEqual([])
    // Ctrl+Z undoes the last change
    await user.keyboard('{Control>}z{/Control}')
    await waitFor(() => expect(draft()?.sort).toEqual([{ field: 'Title', dir: 'desc' }]))
  })

  it("a level's Field list leaves out the fields the other levels use", async () => {
    const user = await openPane(report([], false))
    await addVia(user, 'Add a group', 'Genre')
    await addVia(user, 'Add a group', 'Author')
    const options = (r: string) => within(within(row(r)).getByRole('combobox', { name: 'Field' })).getAllByRole('option').map((o) => o.textContent)
    expect(options('Group on Author')).toContain('Author')
    expect(options('Group on Author')).not.toContain('Genre')
    expect(options('Group on Genre')).not.toContain('Author')
    await addVia(user, 'Add a sort', 'Title')
    await addVia(user, 'Add a sort', 'Price')
    expect(options('Sort by Price')).not.toContain('Title')
    expect(options('Sort by Title')).not.toContain('Price')
    expect(options('Sort by Title')).toContain('Genre') // sorting on a grouped field is allowed
  })

  it('Choose a field with nothing left to choose shows a note', async () => {
    const ws0 = base()
    const qry = {
      name: 'qryTitles',
      sources: ['tblBooks'],
      joins: [],
      columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [] }],
      totals: false,
    }
    const def = { ...report([], false), source: 'qryTitles' }
    def.pageHeader = { height: 0, controls: [] }
    def.detail = { height: 20, controls: [] }
    const ws = { ...ws0, model: { ...ws0.model, queries: [qry], reports: [def] } }
    const user = userEvent.setup()
    render(<App initialWorkspace={ws} sidebar={<Probe />} />)
    const item = within(screen.getByRole('list', { name: 'Reports' })).getByText('rptBooks').closest('li') as HTMLElement
    await user.pointer({ keys: '[MouseRight]', target: item })
    await user.click(screen.getByRole('menuitem', { name: 'Design View' }))
    await screen.findByRole('region', { name: 'rptBooks: Design View' })
    const ribbon = screen.getAllByRole('tabpanel').find((p) => p.id === 'ribbon-panel') as HTMLElement
    await user.click(within(ribbon).getByRole('button', { name: 'Group & Sort' }))
    await screen.findByRole('region', { name: 'Group, Sort, and Total' })
    await addVia(user, 'Add a group', 'Title')
    await user.click(within(pane()).getByRole('button', { name: 'Add a group' }))
    expect(within(pane()).getByText(NO_MORE_FIELDS)).toBeInTheDocument()
    expect(within(pane()).queryByRole('listbox', { name: 'Choose a field' })).toBeNull()
  })

  it('a group or sort on a field the new Record Source lacks is flagged', async () => {
    const def = report(['Genre'], false)
    def.sort = [{ field: 'Title', dir: 'asc' }]
    const user = await openPane(def)
    expect(within(row('Group on Genre')).queryByRole('alert')).toBeNull()
    await user.click(within(design()).getByRole('button', { name: 'Report selector' }))
    await user.selectOptions(within(within(design()).getByRole('region', { name: 'Property Sheet' })).getByLabelText('Record Source'), 'tblMembers')
    await waitFor(() => expect(within(row('Group on Genre')).getByRole('alert')).toHaveTextContent("The Record Source 'tblMembers' has no field named 'Genre'."))
    expect(within(row('Sort by Title')).getByRole('alert')).toHaveTextContent("The Record Source 'tblMembers' has no field named 'Title'.")
  })
})
