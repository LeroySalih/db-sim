// @vitest-environment jsdom
// Print Preview (Plan 4 Task 9): pages of the built report on a grey desk, page navigation, zoom,
// orientation, warnings, parameter prompts, lazy building while hidden, and printing.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { reportDoc } from '../../src/app/state'
import { useApp, type AppApi } from '../../src/app/store'
import { reportsOf, type QueryDef, type ReportDef } from '../../src/model/types'
import * as build from '../../src/reports/build'
import { generateReport } from '../../src/reports/generate'
import { WIDER_THAN_PAGE } from '../../src/reports/paginate'
import { starterLibrary } from '../../src/starter/library'
import { PARAMETERS_CANCELLED } from '../../src/ui/reports/ReportPreview'
import { missingSourceMessage } from '../../src/workspace/forms'
import { updateRecord } from '../../src/workspace/records'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

vi.mock('../../src/reports/build', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/reports/build')>()
  return { ...real, buildReport: vi.fn(real.buildReport) }
})
const buildSpy = vi.mocked(build.buildReport)

let api: AppApi | null = null
function Probe() {
  api = useApp()
  return null
}

beforeEach(() => buildSpy.mockClear())
afterEach(() => vi.restoreAllMocks())

/** A Stepped report on tblBooks without Date()/Now() (so two builds give the same text). */
function booksReport(over: Partial<ReportDef> = {}, ws: Workspace = baseWs()): ReportDef {
  const def = generateReport(
    { name: 'rptBooks', source: 'tblBooks', fields: ['Title', 'Genre', 'Price'], groups: [], sort: [], summaries: [], layout: 'stepped', orientation: 'portrait', title: 'Books Report' },
    ws,
  )
  return {
    ...def,
    reportHeader: { ...def.reportHeader, controls: def.reportHeader.controls.filter((c) => c.name !== 'txtReportDate') },
    pageFooter: { ...def.pageFooter, controls: def.pageFooter.controls.filter((c) => c.name !== 'txtNow') },
    ...over,
  }
}
/** Detail 300px high: three or so rows a page, so tblBooks' 10 rows take 4 pages. */
const tall = (def: ReportDef): ReportDef => ({ ...def, detail: { ...def.detail, height: 300 } })

const baseWs = () => newWorkspace(starterLibrary.model, starterLibrary.data)
function wsWith(reports: ReportDef[], queries: QueryDef[] = []): Workspace {
  const ws = baseWs()
  return { ...ws, model: { ...ws.model, reports, queries } }
}

async function openReport(ws: Workspace, name = 'rptBooks') {
  const user = userEvent.setup()
  render(<App initialWorkspace={ws} sidebar={<Probe />} />)
  const item = within(screen.getByRole('list', { name: 'Reports' })).getByText(name).closest('li') as HTMLElement
  await user.dblClick(item)
  await screen.findByRole('region', { name: `${name}: Print Preview` })
  return user
}

const preview = (name = 'rptBooks') => screen.getByRole('region', { name: `${name}: Print Preview` })
const pages = () => within(preview()).queryAllByRole('group', { name: /^Page \d+$/ })
const page = (n: number) => within(preview()).getByRole('group', { name: `Page ${n}` })
const navBar = () => within(preview()).getByRole('toolbar', { name: 'Page navigation' })
const pageInput = () => within(navBar()).getByRole('textbox', { name: 'Current Page' })
const ribbonButton = (group: string, name: string) => within(screen.getByRole('group', { name: group })).getByRole('button', { name })
const desk = () => within(preview()).getByRole('document', { name: 'Report pages' })
const scaler = () => preview().querySelector('.rp-scale') as HTMLElement
const shownPage = () => pages().find((p) => p.getAttribute('data-current') === 'true')

async function atPage(n: number, of: number) {
  await waitFor(() => expect(pageInput()).toHaveValue(String(n)))
  expect(navBar()).toHaveTextContent('Page:')
  expect(navBar()).toHaveTextContent(`of ${of}`)
  expect(shownPage()).toBe(page(n))
}

describe('Print Preview', () => {
  it('shows page 1 of N with the report header on page 1 only', async () => {
    await openReport(wsWith([tall(booksReport())]))
    await waitFor(() => expect(pages().length).toBe(4))
    await atPage(1, 4)
    expect(within(page(1)).getByText('Books Report')).toBeInTheDocument()
    for (const n of [2, 3, 4]) expect(within(page(n)).queryByText('Books Report')).toBeNull()
    // the Page Header repeats on every page, and the Page Footer says which page it is
    for (const n of [1, 2, 3, 4]) {
      expect(within(page(n)).getByText('Title')).toBeInTheDocument()
      expect(within(page(n)).getByText(`Page ${n} of 4`)).toBeInTheDocument()
    }
    expect(within(page(1)).getByText('The Silent Harbour')).toBeInTheDocument()
    // the page is an A4 box at the placed size
    expect(page(1)).toHaveClass('page')
    expect(page(1).style.width).toBe('794px')
    expect(page(1).style.height).toBe('1123px')
  })

  it('page navigation buttons and keyboard', async () => {
    const user = await openReport(wsWith([tall(booksReport())]))
    await waitFor(() => expect(pages().length).toBe(4))
    await atPage(1, 4)
    expect(within(navBar()).getByRole('button', { name: 'First page' })).toBeDisabled()
    expect(within(navBar()).getByRole('button', { name: 'Previous page' })).toBeDisabled()
    await user.click(within(navBar()).getByRole('button', { name: 'Next page' }))
    await atPage(2, 4)
    await user.click(within(navBar()).getByRole('button', { name: 'Last page' }))
    await atPage(4, 4)
    expect(within(navBar()).getByRole('button', { name: 'Next page' })).toBeDisabled()
    await user.click(within(navBar()).getByRole('button', { name: 'Previous page' }))
    await atPage(3, 4)
    await user.click(within(navBar()).getByRole('button', { name: 'First page' }))
    await atPage(1, 4)
    // typing a page number
    await user.clear(pageInput())
    await user.type(pageInput(), '3{Enter}')
    await atPage(3, 4)
    // the ribbon buttons
    await user.click(ribbonButton('Navigation', 'Next Page'))
    await atPage(4, 4)
    await user.click(ribbonButton('Navigation', 'First Page'))
    await atPage(1, 4)
    // PageDown / PageUp on the pages
    desk().focus()
    await user.keyboard('{PageDown}')
    await atPage(2, 4)
    await user.keyboard('{PageDown}{PageDown}{PageDown}{PageDown}')
    await atPage(4, 4)
    await user.keyboard('{PageUp}')
    await atPage(3, 4)
  })

  it('a click on a page navigation button gives the focus back to the pages (the button may now be disabled)', async () => {
    const user = await openReport(wsWith([tall(booksReport())]))
    await waitFor(() => expect(pages().length).toBe(4))
    await user.click(within(navBar()).getByRole('button', { name: 'Last page' }))
    await atPage(4, 4)
    expect(within(navBar()).getByRole('button', { name: 'Last page' })).toBeDisabled()
    expect(desk()).toHaveFocus()
    await user.keyboard('{PageUp}')
    await atPage(3, 4)
    await user.click(within(navBar()).getByRole('button', { name: 'Previous page' }))
    await atPage(2, 4)
    expect(desk()).toHaveFocus()
  })

  it('the warnings region is there (empty) when there are no warnings', async () => {
    await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBeGreaterThan(0))
    const status = within(preview()).getByRole('status')
    expect(status).toBeEmptyDOMElement()
  })

  it('zoom changes the page scale', async () => {
    const user = await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    await user.click(ribbonButton('Zoom', '50%'))
    await waitFor(() => expect(scaler().style.transform).toBe('scale(0.5)'))
    expect(ribbonButton('Zoom', '50%')).toHaveAttribute('aria-pressed', 'true')
    // the sized wrapper follows, so the scroll size matches the zoom
    const sizer = scaler().parentElement as HTMLElement
    expect(sizer.style.width).toBe('397px')
    await user.click(ribbonButton('Zoom', '100%'))
    await waitFor(() => expect(scaler().style.transform).toBe('scale(1)'))
    expect(sizer.style.width).toBe('794px')
    // the placed geometry is never changed by zoom
    expect(page(1).style.width).toBe('794px')
    await user.click(ribbonButton('Zoom', 'Fit Page'))
    await waitFor(() => expect(ribbonButton('Zoom', 'Fit Page')).toHaveAttribute('aria-pressed', 'true'))
  })

  it('Landscape changes the page size', async () => {
    const user = await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    expect(ribbonButton('Page Layout', 'Portrait')).toHaveAttribute('aria-pressed', 'true')
    await user.click(ribbonButton('Page Layout', 'Landscape'))
    await waitFor(() => expect(page(1).style.width).toBe('1123px'))
    expect(page(1).style.height).toBe('794px')
    expect(ribbonButton('Page Layout', 'Landscape')).toHaveAttribute('aria-pressed', 'true')
    // the saved report changed
    expect(reportsOf(api!.getState().ws.model)[0].page.orientation).toBe('landscape')
    await user.click(ribbonButton('Page Layout', 'Portrait'))
    await waitFor(() => expect(page(1).style.width).toBe('794px'))
    expect(reportsOf(api!.getState().ws.model)[0].page.orientation).toBe('portrait')
  })

  it('Landscape on a draft report changes the draft, not the saved reports', async () => {
    const ws = wsWith([])
    const user = userEvent.setup()
    render(<App initialWorkspace={ws} sidebar={<Probe />} />)
    const draft = booksReport({ name: 'Report1' })
    act(() => api!.dispatch({ type: 'openDoc', doc: { id: 'report-draft-test', kind: 'report', name: 'Report1', view: 'preview', draft, isNew: true } }))
    await screen.findByRole('region', { name: 'Report1: Print Preview' })
    await waitFor(() => expect(within(preview('Report1')).getAllByRole('group', { name: /^Page/ }).length).toBe(1))
    await user.click(ribbonButton('Page Layout', 'Landscape'))
    await waitFor(() => expect(within(preview('Report1')).getByRole('group', { name: 'Page 1' }).style.width).toBe('1123px'))
    const doc = api!.getState().docs.find((d) => d.kind === 'report')
    expect(doc?.kind === 'report' ? doc.draft?.page.orientation : null).toBe('landscape')
    expect(reportsOf(api!.getState().ws.model)).toHaveLength(0)
  })

  it('warning banner for a wide control', async () => {
    const def = booksReport()
    const wide: ReportDef = {
      ...def,
      detail: { ...def.detail, controls: [...def.detail.controls, { id: 'wide1', kind: 'label', name: 'lblWide', caption: 'Wide', rect: { x: 600, y: 0, w: 300, h: 20 } }] },
    }
    await openReport(wsWith([wide]))
    const status = await within(preview()).findByRole('status')
    await waitFor(() => expect(status).toHaveTextContent(WIDER_THAN_PAGE))
  })

  it('no warning banner text for a report that fits', async () => {
    await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    expect(within(preview()).getByRole('status')).toHaveTextContent('')
  })

  it('a source query with a parameter asks for it once', async () => {
    const qry: QueryDef = {
      name: 'qryGenre',
      sources: ['tblBooks'],
      joins: [],
      columns: [
        { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
        { field: 'Genre', table: 'tblBooks', show: true, criteria: ['[Which genre?]'] },
      ],
      totals: false,
    }
    const ws = wsWith([], [qry])
    const def = generateReport(
      { name: 'rptGenre', source: 'qryGenre', fields: ['Title', 'Genre'], groups: [], sort: [], summaries: [], layout: 'stepped', orientation: 'portrait' },
      ws,
    )
    const user = await openReport({ ...ws, model: { ...ws.model, reports: [def] } }, 'rptGenre')
    const dialog = await screen.findByRole('dialog', { name: 'Enter Parameter Value' })
    expect(buildSpy).not.toHaveBeenCalled()
    await user.type(within(dialog).getByRole('textbox', { name: 'Which genre?' }), 'Mystery')
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(within(preview('rptGenre')).getByText('River of Glass')).toBeInTheDocument())
    expect(within(preview('rptGenre')).queryByText('Stars Over Leeds')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(buildSpy).toHaveBeenCalledTimes(1)
    expect(buildSpy.mock.calls[0][2]).toEqual({ 'Which genre?': 'Mystery' })

    // the data changes while another tab is in front: rebuilt on return with the same answer
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    await act(async () => {
      await api!.run((w) => updateRecord(w, 'tblBooks', 3, { Title: 'River of Ice' }))
    })
    await user.click(screen.getByRole('tab', { name: 'rptGenre' }))
    await waitFor(() => expect(within(preview('rptGenre')).getByText('River of Ice')).toBeInTheDocument())
    expect(screen.queryByRole('dialog')).toBeNull()

    // Refresh All asks again
    await user.click(ribbonButton('Data', 'Refresh All'))
    const again = await screen.findByRole('dialog', { name: 'Enter Parameter Value' })
    await user.type(within(again).getByRole('textbox', { name: 'Which genre?' }), 'Sci-Fi')
    await user.click(within(again).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(within(preview('rptGenre')).getByText('Stars Over Leeds')).toBeInTheDocument())
    expect(within(preview('rptGenre')).queryByText('River of Ice')).toBeNull()
  })

  it('Cancel on the parameter prompt shows a message instead of pages', async () => {
    const qry: QueryDef = {
      name: 'qryGenre',
      sources: ['tblBooks'],
      joins: [],
      columns: [
        { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
        { field: 'Genre', table: 'tblBooks', show: true, criteria: ['[Which genre?]'] },
      ],
      totals: false,
    }
    const ws = wsWith([], [qry])
    const def = generateReport(
      { name: 'rptGenre', source: 'qryGenre', fields: ['Title', 'Genre'], groups: [], sort: [], summaries: [], layout: 'stepped', orientation: 'portrait' },
      ws,
    )
    const user = await openReport({ ...ws, model: { ...ws.model, reports: [def] } }, 'rptGenre')
    const dialog = await screen.findByRole('dialog', { name: 'Enter Parameter Value' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(await within(preview('rptGenre')).findByText(PARAMETERS_CANCELLED)).toBeInTheDocument()
    expect(within(preview('rptGenre')).queryAllByRole('group', { name: /^Page \d+$/ })).toHaveLength(0)
    expect(buildSpy).not.toHaveBeenCalled()
  })

  it('missing source shows the message', async () => {
    await openReport(wsWith([booksReport({ source: 'tblGone' })]))
    expect(await within(preview()).findByText(missingSourceMessage('tblGone'))).toBeInTheDocument()
    expect(pages()).toHaveLength(0)
  })

  it('a missing report shows a message', async () => {
    render(<App initialWorkspace={wsWith([])} sidebar={<Probe />} />)
    act(() => api!.dispatch({ type: 'openDoc', doc: reportDoc('rptNowhere', 'preview') }))
    expect(await within(preview('rptNowhere')).findByText("The report 'rptNowhere' does not exist.")).toBeInTheDocument()
  })

  it('hidden preview does not build; becomes active and builds', async () => {
    const user = userEvent.setup()
    render(<App initialWorkspace={wsWith([booksReport()])} sidebar={<Probe />} />)
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    const tableId = api!.getState().activeId as string
    act(() => {
      api!.dispatch({ type: 'openDoc', doc: reportDoc('rptBooks', 'preview') })
      api!.dispatch({ type: 'activate', id: tableId })
    })
    expect(screen.getByRole('tab', { name: 'rptBooks' })).toHaveAttribute('aria-selected', 'false')
    await new Promise((r) => setTimeout(r, 50))
    expect(buildSpy).not.toHaveBeenCalled()
    expect(document.querySelector('[data-doc-kind="report"]')?.contains(document.activeElement)).toBe(false)
    await user.click(screen.getByRole('tab', { name: 'rptBooks' }))
    await waitFor(() => expect(buildSpy).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(pages().length).toBe(1))
    expect(within(page(1)).getByText('The Silent Harbour')).toBeInTheDocument()
  })

  it('data changed while hidden refreshes on return', async () => {
    const user = await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(within(preview()).getByText('The Silent Harbour')).toBeInTheDocument())
    await waitFor(() => expect(desk()).toHaveFocus())
    expect(buildSpy).toHaveBeenCalledTimes(1)
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    await act(async () => {
      await api!.run((w) => updateRecord(w, 'tblBooks', 0, { Title: 'Harbour Lights' }))
    })
    await new Promise((r) => setTimeout(r, 50))
    // nothing built while hidden, and focus stays where the pupil is
    expect(buildSpy).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[data-doc-kind="report"]')?.contains(document.activeElement)).toBe(false)
    await user.click(screen.getByRole('tab', { name: 'rptBooks' }))
    await waitFor(() => expect(within(preview()).getByText('Harbour Lights')).toBeInTheDocument())
    expect(buildSpy).toHaveBeenCalledTimes(2)
  })

  it('Print calls window.print (spy) and sets the page size style', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const user = await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    await user.click(ribbonButton('Print', 'Print'))
    expect(print).toHaveBeenCalledTimes(1)
    const style = () => document.head.querySelector('style[data-print-page]')
    expect(style()?.textContent).toMatch(/@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*0;?\s*\}/)
    // Ctrl+P on the preview prints the current orientation
    await user.click(ribbonButton('Page Layout', 'Landscape'))
    await waitFor(() => expect(page(1).style.width).toBe('1123px'))
    desk().focus()
    await user.keyboard('{Control>}p{/Control}')
    expect(print).toHaveBeenCalledTimes(2)
    expect(style()?.textContent).toContain('size: A4 landscape')
    // closing the preview removes the style
    await user.click(ribbonButton('Close Preview', 'Close Print Preview'))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'rptBooks: Print Preview' })).toBeNull())
    expect(style()).toBeNull()
  })

  it('Ctrl+P does nothing while the preview is hidden', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const user = await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    await user.dblClick(within(screen.getByRole('list', { name: 'Tables' })).getByText('tblBooks').closest('li') as HTMLElement)
    await waitFor(() => expect(screen.getByRole('tab', { name: 'tblBooks' })).toHaveAttribute('aria-selected', 'true'))
    // the page size rule belongs to the preview in front only
    expect(document.head.querySelector('style[data-print-page]')).toBeNull()
    await user.keyboard('{Control>}p{/Control}')
    expect(print).not.toHaveBeenCalled()
  })

  it('the preview text equals buildReport\'s text', async () => {
    const def = tall(booksReport({ groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }] }))
    const ws = wsWith([def])
    const expected = await build.buildReport(ws, def, {})
    if (!expected.ok) throw new Error(expected.message)
    buildSpy.mockClear()
    await openReport(ws)
    await waitFor(() => expect(pages().length).toBe(expected.report.pages.length))
    for (const p of expected.report.pages) {
      const el = page(p.number)
      const want = p.bands.flatMap((b) => b.controls.filter((c) => c.kind !== 'line').map((c) => [c.id, c.text]))
      const got = Array.from(el.querySelectorAll<HTMLElement>('[data-ctl]'))
        .filter((c) => c.dataset.kind !== 'line')
        .map((c) => [c.dataset.ctl, c.textContent])
      expect(got).toEqual(want)
    }
  })

  it('controls keep their placed geometry and style', async () => {
    await openReport(wsWith([booksReport()]))
    await waitFor(() => expect(pages().length).toBe(1))
    const title = within(page(1)).getByText('Books Report')
    expect(title.style.left).toBe('0px')
    expect(title.style.top).toBe('8px')
    expect(title.style.fontWeight).toBe('700')
    expect(title.style.fontSize).toBe('18px')
    const line = page(1).querySelector('[data-kind="line"]') as HTMLElement
    expect(line).not.toBeNull()
    expect(line.style.borderTopWidth).toBe('1px')
  })
})
