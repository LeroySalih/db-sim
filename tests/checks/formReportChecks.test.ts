// Form and report checks (Plan 4 Task 11): structural rules on the pupil's saved definitions, and
// result checks that build the pupil's report on the task's visible and hidden datasets.
import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { Check, CheckResult, FormCheck, PupilState, ReportCheck } from '../../src/checks/types'
import { AccessDb } from '../../src/engine/database'
import { generateForm } from '../../src/forms/generate'
import type { FormDef, QueryDef, ReportControl, ReportDef } from '../../src/model/types'
import { generateReport } from '../../src/reports/generate'
import { taskHiddenData, taskLibraryModel, taskVisibleData } from '../../src/tasks/library'
import { newWorkspace } from '../../src/workspace/workspace'

const ws0 = () => newWorkspace(structuredClone(taskLibraryModel), structuredClone(taskVisibleData))

function state(o: { forms?: FormDef[]; reports?: ReportDef[]; queries?: QueryDef[] } = {}): PupilState {
  const model = structuredClone(taskLibraryModel)
  model.forms = structuredClone(o.forms ?? [])
  model.reports = structuredClone(o.reports ?? [])
  model.queries = structuredClone(o.queries ?? [])
  return { model, data: structuredClone(taskVisibleData) }
}

async function run1(c: Check, s: PupilState): Promise<CheckResult> {
  const [r] = await runChecks([c], s)
  return r
}
const ids = (r: CheckResult) => r.misconceptions.map((m) => m.id)

// ---- forms ----

const membersForm = (over: Partial<{ name: string; fields: string[]; title: string; layout: 'columnar' | 'tabular'; source: string }> = {}) =>
  generateForm(
    { name: over.name ?? 'frmMembers', source: over.source ?? 'tblMembers', fields: over.fields ?? ['FirstName', 'Surname', 'Year'], layout: over.layout ?? 'columnar', title: over.title ?? 'Member details' },
    ws0(),
  )

const formCheck = (over: Partial<FormCheck> = {}): Check => ({
  id: 'f',
  kind: 'form',
  source: 'tblMembers',
  fields: ['FirstName', 'Surname', 'Year'],
  captions: [{ text: 'Member details', section: 'header' }],
  defaultView: 'single',
  ...over,
})

describe('form checks', () => {
  it('no form on the source fails with a specific message', async () => {
    const r = await run1(formCheck(), state())
    expect([r.status, r.message]).toEqual(['fail', 'There is no form based on tblMembers yet. Create one with the Form Wizard.'])
  })
  it('a form on another source does not count', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ source: 'tblBooks', fields: ['Title'] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'There is no form based on tblMembers yet. Create one with the Form Wizard.'])
  })
  it('the Form Wizard columnar form passes', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm()] }))
    expect([r.status, r.message]).toEqual(['pass', 'The form frmMembers is set up correctly.'])
  })
  it('a renamed form is still found by its source', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ name: 'My members form' })] }))
    expect(r.status).toBe('pass')
  })
  it('a source matched ignoring case', async () => {
    const f = { ...membersForm(), source: 'TBLMEMBERS' }
    expect((await run1(formCheck(), state({ forms: [f] }))).status).toBe('pass')
  })
  it('a named form must exist under that name', async () => {
    const r = await run1(formCheck({ form: 'frmMemberDetails' }), state({ forms: [membersForm()] }))
    expect([r.status, r.message]).toEqual(['fail', "There's no saved form called 'frmMemberDetails'."])
  })
  it('a named form on the wrong source fails', async () => {
    const r = await run1(formCheck({ form: 'frmMembers' }), state({ forms: [membersForm({ source: 'tblBooks', fields: ['Title'] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The form frmMembers is based on tblBooks. It should be based on tblMembers.'])
  })
  it('a missing field fails', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ fields: ['FirstName', 'Surname'] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The form frmMembers has no control for the Year field.'])
  })
  it('fields in the wrong order fail', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ fields: ['Surname', 'FirstName', 'Year'] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'On the form frmMembers the fields should be in this order: FirstName, Surname, Year.'])
  })
  it('extra fields are allowed', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ fields: ['MemberID', 'FirstName', 'Surname', 'Year', 'Email'] })] }))
    expect(r.status).toBe('pass')
  })
  it('a missing title fails', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ title: 'Members' })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Form Header of frmMembers has no label saying "Member details".'])
  })
  it('the title matches ignoring case and extra words', async () => {
    expect((await run1(formCheck(), state({ forms: [membersForm({ title: 'MEMBER DETAILS form' })] }))).status).toBe('pass')
  })
  it('a tabular (continuous) form fails the default view', async () => {
    const r = await run1(formCheck(), state({ forms: [membersForm({ layout: 'tabular' })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The form frmMembers should show one record at a time (Default View: Single Form). Use the Columnar layout.'])
  })
  it('two forms on the source: passes when either passes', async () => {
    const bad = membersForm({ name: 'frmOld', fields: ['Surname'] })
    expect((await run1(formCheck(), state({ forms: [bad, membersForm()] }))).status).toBe('pass')
    expect((await run1(formCheck(), state({ forms: [membersForm(), bad] }))).status).toBe('pass')
  })
  it('two wrong forms: the feedback is for the one that got furthest', async () => {
    const worse = membersForm({ name: 'frmA', fields: ['Surname'] })
    const nearer = membersForm({ name: 'frmB', title: 'Members' })
    const r = await run1(formCheck(), state({ forms: [worse, nearer] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Form Header of frmB has no label saying "Member details".'])
  })

  const booksWs = () => {
    const ws = ws0()
    ws.model.tables[0].fields.find((f) => f.name === 'Genre')!.lookupValues = ['Fantasy', 'Sci-Fi', 'Mystery']
    return ws
  }
  const booksForm = () => generateForm({ name: 'frmBooks', source: 'tblBooks', fields: ['Title', 'Author', 'Genre', 'Price'], layout: 'columnar', title: 'Add a book' }, booksWs())
  const kindCheck: Check = { id: 'k', kind: 'form', source: 'tblBooks', controlKinds: { Genre: 'combobox' } }

  it('control kinds: a combo box passes, a text box fails', async () => {
    expect((await run1(kindCheck, state({ forms: [booksForm()] }))).status).toBe('pass')
    const f = booksForm()
    const genre = f.detail.controls.find((c) => c.source === 'Genre')!
    genre.kind = 'textbox'
    delete genre.rowSource
    const r = await run1(kindCheck, state({ forms: [f] }))
    expect([r.status, r.message]).toEqual(['fail', 'On the form frmBooks, Genre should be a combo box.'])
  })

  const styleCheck: Check = {
    id: 's',
    kind: 'form',
    source: 'tblBooks',
    style: [
      { field: 'Add a book', bold: true, minFontSize: 16 },
      { field: 'Price', align: 'right' },
    ],
  }
  it('style: bold, minimum size and alignment', async () => {
    const f = booksForm()
    expect((await run1(styleCheck, state({ forms: [f] }))).message).toBe('On the form frmBooks, Price should be right-aligned.')
    const price = f.detail.controls.find((c) => c.source === 'Price')!
    price.style = { align: 'right' }
    expect((await run1(styleCheck, state({ forms: [f] }))).status).toBe('pass')
    const title = f.header.controls[0]
    title.style = { bold: true, fontSize: 12 }
    expect((await run1(styleCheck, state({ forms: [f] }))).message).toBe('On the form frmBooks, make "Add a book" at least 16 point: its Font Size is 12.')
    title.style = { bold: true }
    expect((await run1(styleCheck, state({ forms: [f] }))).message).toBe('On the form frmBooks, make "Add a book" at least 16 point: its Font Size is not set.')
    title.style = { fontSize: 20 }
    expect((await run1(styleCheck, state({ forms: [f] }))).message).toBe('On the form frmBooks, "Add a book" should be bold.')
  })

  it('records: the record must exist in the table', async () => {
    const c: Check = { id: 'r', kind: 'form', source: 'tblBooks', records: { table: 'tblBooks', match: { Title: 'The Clockwork Garden', Price: 8.99 } } }
    const s = state({ forms: [booksForm()] })
    const r = await run1(c, s)
    expect([r.status, r.message]).toEqual(['fail', "There's no record in tblBooks with Title The Clockwork Garden, Price 8.99."])
    s.data.tblBooks.push({ BookID: 41, Title: 'The Clockwork Garden', Author: 'Mina Okafor', Genre: 'Sci-Fi', Price: 8.99, Published: null, InStock: true })
    expect((await run1(c, s)).status).toBe('pass')
  })

  it('never changes the check or the pupil state', async () => {
    const c = formCheck({ records: { table: 'tblMembers', match: { FirstName: 'Nobody' } } })
    const s = state({ forms: [membersForm()] })
    const [c0, s0] = [structuredClone(c), structuredClone(s)]
    await run1(c, s)
    expect(c).toEqual(c0)
    expect(s).toEqual(s0)
  })
})

// ---- reports ----

/** The Report Wizard's grouped report: Genre groups, sorted by Title, Sum and Count of Price. */
const booksReport = (over: Partial<{ name: string; orientation: 'portrait' | 'landscape'; title: string; groups: string[]; sort: { field: string; dir: 'asc' | 'desc' }[] }> = {}) =>
  generateReport(
    {
      name: over.name ?? 'rptBooks',
      source: 'tblBooks',
      fields: ['Title', 'Author', 'Genre', 'Price'],
      groups: over.groups ?? ['Genre'],
      sort: over.sort ?? [{ field: 'Title', dir: 'asc' }],
      summaries: [{ field: 'Price', kinds: ['Sum', 'Count'] }],
      layout: 'stepped',
      orientation: over.orientation ?? 'portrait',
      title: over.title ?? 'Books by genre',
    },
    ws0(),
  )

const SCI_FI = "SELECT SUM(Price) FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE"
const BIOGRAPHY = "SELECT SUM(Price) FROM tblBooks WHERE Genre = 'Biography' COLLATE NOCASE"
const result = (totals: NonNullable<ReportCheck['result']>['totals']): ReportCheck['result'] => ({
  referenceModel: taskLibraryModel,
  visible: taskVisibleData,
  hidden: taskHiddenData,
  totals,
})
const SUM_TOTALS = [
  { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', referenceSql: SCI_FI, groupKey: 'Sci-Fi' },
  { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', referenceSql: BIOGRAPHY, groupKey: 'Biography' },
  { band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblBooks' },
] as const

const reportCheck = (over: Partial<ReportCheck> = {}): Check => ({
  id: 'rep',
  kind: 'report',
  source: 'tblBooks',
  groupBy: [{ field: 'Genre', header: true, footer: true }],
  sortedBy: [{ field: 'Title', dir: 'asc' }],
  titleText: 'Books by genre',
  aggregates: [
    { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price' },
    { band: 'reportFooter', fn: 'Count' },
  ],
  orientation: 'portrait',
  fitsPage: true,
  ...over,
})
const totalsCheck = (totals = SUM_TOTALS as unknown as NonNullable<ReportCheck['result']>['totals'], source = 'tblBooks'): Check => ({
  id: 'tot',
  kind: 'report',
  source,
  result: result(totals),
})

/** Every control of a band. */
const controlsIn = (r: ReportDef, band: 'reportFooter' | 'detail' | number) =>
  band === 'reportFooter' ? r.reportFooter.controls : band === 'detail' ? r.detail.controls : r.groupFooters[band]!.controls
const findSource = (r: ReportDef, band: 'reportFooter' | 'detail' | number, re: RegExp) => controlsIn(r, band).find((c) => re.test(c.source ?? ''))!

async function referenceValue(sql: string, hidden: boolean): Promise<number> {
  const db = await AccessDb.create(taskLibraryModel, hidden ? taskHiddenData : taskVisibleData)
  try {
    return Number(db.exec(sql).rows[0][0])
  } finally {
    db.close()
  }
}

describe('report structure checks', () => {
  it('no report on the source fails with a specific message', async () => {
    const r = await run1(reportCheck(), state())
    expect([r.status, r.message]).toEqual(['fail', 'There is no report based on tblBooks yet. Create one with the Report Wizard.'])
  })
  it("the Report Wizard's grouped report passes", async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport()] }))
    expect([r.status, r.message]).toEqual(['pass', 'The report rptBooks is set up correctly.'])
  })
  it('a named report must exist under that name', async () => {
    const r = await run1(reportCheck({ report: 'rptGenres' }), state({ reports: [booksReport()] }))
    expect([r.status, r.message]).toEqual(['fail', "There's no saved report called 'rptGenres'."])
  })
  it('no group fails', async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport({ groups: [] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The report rptBooks has no group on Genre. Add one in Group, Sort, and Total.'])
  })
  it('a group without its header fails with group-without-header', async () => {
    const rep = booksReport()
    rep.groups[0].header = false
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Genre group of rptBooks should have a Group Header.'])
    expect(ids(r)).toEqual(['group-without-header'])
  })
  it('a group footer that is switched off fails', async () => {
    const rep = booksReport()
    rep.groups[0].footer = false
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Genre group of rptBooks should have a Group Footer.'])
  })
  it('no sort after the group fails with no-sort-after-group', async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport({ sort: [] })] }))
    expect([r.status, r.message]).toEqual(['fail', 'Inside each group, rptBooks should be sorted by Title (Ascending). Add a sort in Group, Sort, and Total.'])
    expect(ids(r)).toEqual(['no-sort-after-group'])
  })
  it('a wrong sort direction fails without the misconception', async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport({ sort: [{ field: 'Title', dir: 'desc' }] })] }))
    expect(r.status).toBe('fail')
    expect(ids(r)).toEqual([])
  })
  it('a missing title fails', async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport({ title: 'Library books' })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Report Header of rptBooks has no title saying "Books by genre".'])
  })
  it('a missing group total fails with a specific message', async () => {
    const rep = booksReport()
    rep.groupFooters[0]!.controls = rep.groupFooters[0]!.controls.filter((c) => !/Sum/.test(c.source ?? ''))
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Group Footer for Genre should show the Sum of Price.'])
    expect(ids(r)).toEqual([])
  })
  it('a missing report count fails with a specific message', async () => {
    const rep = booksReport()
    rep.reportFooter.controls = rep.reportFooter.controls.filter((c) => !/Count/.test(c.source ?? ''))
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Report Footer should show a Count of the records.'])
  })
  it('a typed number instead of a total fails with typed-total', async () => {
    const rep = booksReport()
    const sum = findSource(rep, 0, /Sum/)
    sum.source = '=48.47'
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Group Footer for Genre should show the Sum of Price.'])
    expect(ids(r)).toEqual(['typed-total'])
    // a label holding the number counts too
    const rep2 = booksReport()
    const s2 = findSource(rep2, 0, /Sum/)
    Object.assign(s2, { kind: 'label', caption: '£48.47' })
    delete s2.source
    expect(ids(await run1(reportCheck(), state({ reports: [rep2] })))).toEqual(['typed-total'])
  })
  it('a total in the Detail section fails with total-in-wrong-band', async () => {
    const rep = booksReport()
    const sum = findSource(rep, 0, /Sum/)
    rep.groupFooters[0]!.controls = rep.groupFooters[0]!.controls.filter((c) => c !== sum)
    rep.detail.controls.push({ ...sum, id: 'moved' })
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Group Footer for Genre should show the Sum of Price.'])
    expect(ids(r)).toEqual(['total-in-wrong-band'])
  })
  it('a total is recognised by its Control Source, not its name, with any spacing and case', async () => {
    for (const src of ['=Sum(Price)', '= sum( [price] )', '=SUM([tblBooks].[Price])']) {
      const rep = booksReport()
      const sum = findSource(rep, 0, /Sum/)
      sum.source = src
      sum.name = 'Text99'
      expect((await run1(reportCheck(), state({ reports: [rep] }))).status, src).toBe('pass')
    }
  })
  it('orientation is checked', async () => {
    const r = await run1(reportCheck(), state({ reports: [booksReport({ orientation: 'landscape' })] }))
    expect([r.status, r.message]).toEqual(['fail', 'The report rptBooks should be portrait. Choose Portrait on the Page Setup tab.'])
  })
  it('a control wider than the page fails fitsPage', async () => {
    const rep = booksReport()
    rep.detail.controls[0].rect.w = 900
    const r = await run1(reportCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'Some controls on rptBooks go past the right edge of the page. Make them narrower or move them left so the report fits the page.'])
  })
  it('two reports on the source: passes when either passes', async () => {
    const bad = booksReport({ name: 'rptOld', groups: [] })
    expect((await run1(reportCheck(), state({ reports: [bad, booksReport()] }))).status).toBe('pass')
  })
})

describe('report result checks', () => {
  it('the right totals pass on the visible and hidden data', async () => {
    const r = await run1(totalsCheck(), state({ reports: [booksReport()] }))
    expect([r.status, r.message]).toEqual(['pass', 'The totals on rptBooks are right.'])
  })
  it('the datasets really differ, so a typed total cannot pass both', async () => {
    expect(await referenceValue(SCI_FI, false)).not.toBeCloseTo(await referenceValue(SCI_FI, true), 2)
    expect(await referenceValue(BIOGRAPHY, false)).not.toBeCloseTo(await referenceValue(BIOGRAPHY, true), 2)
  })
  it('a typed number fails on the hidden data', async () => {
    // The visible Sci-Fi total typed in, as a text box and as a label: right for the visible rows only.
    const visible = await referenceValue(SCI_FI, false)
    const sciFi = [SUM_TOTALS[0]] as unknown as NonNullable<ReportCheck['result']>['totals']
    const asTextBox = booksReport()
    findSource(asTextBox, 0, /Sum/).source = `=${visible}`
    const asLabel = booksReport()
    const lbl = findSource(asLabel, 0, /Sum/)
    Object.assign(lbl, { kind: 'label', caption: `£${visible.toFixed(2)}` })
    delete lbl.source
    for (const rep of [asTextBox, asLabel]) {
      const r = await run1(totalsCheck(sciFi), state({ reports: [rep] }))
      expect([r.status, r.message]).toEqual([
        'fail',
        "Your report's totals are right for this data, but not for other data. Check each total is worked out by Access, for example =Sum([Price]), and not typed in.",
      ])
      expect(ids(r)).toEqual(['typed-total'])
    }
  })
  it('a real =Count([Price]) right on the visible data only says why, with no typed-total misconception', async () => {
    // Every visible book has a price; a hidden book has none, so Count([Price]) is one short there.
    expect(await referenceValue('SELECT COUNT(Price) FROM tblBooks', false)).toBe(await referenceValue('SELECT COUNT(*) FROM tblBooks', false))
    expect(await referenceValue('SELECT COUNT(Price) FROM tblBooks', true)).toBeLessThan(await referenceValue('SELECT COUNT(*) FROM tblBooks', true))
    const rep = booksReport()
    findSource(rep, 'reportFooter', /Count/).source = '=count([Price])'
    const r = await run1(totalsCheck([SUM_TOTALS[2]] as unknown as NonNullable<ReportCheck['result']>['totals']), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual([
      'fail',
      '=Count([Price]) counts only the records that have a Price, so it gives the wrong number when a Price is missing. To count every record, use =Count(*).',
    ])
    expect(ids(r)).toEqual([])
  })
  it('any other real total right on the visible data only gets the generic message, with no misconception', async () => {
    // References that equal the pupil's real total on the visible data only: a constant for the Sum,
    // and COUNT(Price) against the pupil's =Count(*) (a hidden book has no price).
    const sum = await referenceValue(SCI_FI, false)
    const cases = [
      {
        total: { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', groupKey: 'Sci-Fi', referenceSql: `SELECT ${sum}` },
        message: 'The Group Footer for Genre works out a total, but it gives the wrong answer on other data. Check its Control Source: it should show the Sum of Price.',
      },
      {
        total: { band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(Price) FROM tblBooks' },
        message: 'The Report Footer works out a total, but it gives the wrong answer on other data. Check its Control Source: it should show a Count of the records.',
      },
    ]
    for (const { total, message } of cases) {
      const r = await run1(totalsCheck([total] as unknown as NonNullable<ReportCheck['result']>['totals']), state({ reports: [booksReport()] }))
      expect([r.status, r.message]).toEqual(['fail', message])
      expect(ids(r)).toEqual([])
    }
  })
  it('a wrong visible total names the group and both values', async () => {
    const off = "SELECT SUM(Price) + 1 FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE"
    const want = (await referenceValue(SCI_FI, false)) + 1
    const got = await referenceValue(SCI_FI, false)
    const r = await run1(totalsCheck([{ band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', referenceSql: off, groupKey: 'Sci-Fi' }]), state({ reports: [booksReport()] }))
    expect([r.status, r.message]).toEqual(['fail', `The total for Genre 'Sci-Fi' should be ${want.toFixed(2)} but your report shows ${got.toFixed(2)}.`])
  })
  it('a Count of a field with empty values is not a count of the records', async () => {
    const rep = generateReport(
      { name: 'rptMembers', source: 'tblMembers', fields: ['FirstName', 'Surname', 'Email'], groups: [], sort: [], summaries: [], layout: 'stepped', orientation: 'portrait' },
      ws0(),
    )
    rep.reportFooter = { height: 24, controls: [{ id: 'cnt', kind: 'textbox', name: 'cnt', source: '=Count([Email])', rect: { x: 0, y: 0, w: 80, h: 20 } }] }
    const r = await run1(totalsCheck([{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblMembers' }], 'tblMembers'), state({ reports: [rep] }))
    const emails = await referenceValue('SELECT COUNT(Email) FROM tblMembers', false)
    expect([r.status, r.message]).toEqual(['fail', `The Count in the Report Footer should be 40 but your report shows ${emails}.`])
  })
  it('formatting does not matter: Currency, Fixed and General all compare by value', async () => {
    for (const format of ['Currency', 'Fixed', 'Standard', '']) {
      const rep = booksReport()
      findSource(rep, 0, /Sum/).style = { format }
      expect((await run1(totalsCheck(), state({ reports: [rep] }))).status, format).toBe('pass')
    }
  })
  it('a report that cannot be built because a field is missing fails with the build message', async () => {
    const rep = booksReport()
    rep.sort = [{ field: 'Titel', dir: 'asc' }]
    const r = await run1(totalsCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', "The field 'Titel' used for sorting is not in 'tblBooks'."])
  })
  it('a total missing from the report fails', async () => {
    const rep = booksReport()
    rep.reportFooter.controls = rep.reportFooter.controls.filter((c) => !/Count/.test(c.source ?? ''))
    const r = await run1(totalsCheck(), state({ reports: [rep] }))
    expect([r.status, r.message]).toEqual(['fail', 'The Report Footer should show a Count of the records.'])
  })
  it('a total showing #Error fails with its reason', async () => {
    const rep = booksReport()
    findSource(rep, 0, /Sum/).source = '=Sum([Price]) & [Title]'
    const r = await run1(totalsCheck(), state({ reports: [rep] }))
    expect(r.status).toBe('fail')
  })
  it('an error in the task author reference SQL is unsure, not fail', async () => {
    const r = await run1(totalsCheck([{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM nope' }]), state({ reports: [booksReport()] }))
    expect(r.status).toBe('unsure')
    expect(r.message).toMatch(/^Couldn't check this report/)
  })
  it('a group the data does not have is unsure (the task is wrong)', async () => {
    const r = await run1(
      totalsCheck([{ band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', referenceSql: SCI_FI, groupKey: 'Westerns' }]),
      state({ reports: [booksReport()] }),
    )
    expect(r.status).toBe('unsure')
  })
  it('never changes the check or the pupil state', async () => {
    const c = totalsCheck()
    const s = state({ reports: [booksReport()] })
    const [c0, s0] = [structuredClone(c), structuredClone(s)]
    await run1(c, s)
    await run1(reportCheck(), s)
    expect(c).toEqual(c0)
    expect(s).toEqual(s0)
  })
})

describe('calculated controls', () => {
  const qry: QueryDef = {
    name: 'qryExpensive',
    sources: ['tblBooks'],
    joins: [],
    totals: false,
    columns: ['Title', 'Author', 'Genre', 'Price'].map((f) => ({ field: f, table: 'tblBooks', show: true, criteria: f === 'Price' ? ['>10'] : [] })),
  }
  const refModel = { ...structuredClone(taskLibraryModel), queries: [qry] }
  const calcCheck: Check = {
    id: 'calc',
    kind: 'report',
    source: 'qryExpensive',
    calculated: [{ expression: '=[Price]*1.2', label: 'Price inc VAT' }],
    result: { referenceModel: refModel, visible: taskVisibleData, hidden: taskHiddenData, totals: [] },
  }
  const calcReport = (source: string, label = 'Price inc VAT') => {
    const rep = generateReport(
      { name: 'rptExpensive', source: 'qryExpensive', fields: ['Title', 'Price'], groups: [], sort: [{ field: 'Title', dir: 'asc' }], summaries: [], layout: 'stepped', orientation: 'landscape' },
      newWorkspace(refModel, structuredClone(taskVisibleData)),
    )
    const ctl: ReportControl = { id: 'vat', kind: 'textbox', name: 'txtVAT', source, rect: { x: 300, y: 0, w: 80, h: 20 } }
    rep.detail.controls.push(ctl)
    rep.pageHeader.controls.push({ id: 'vatl', kind: 'label', name: 'lblVAT', caption: label, rect: { x: 300, y: 0, w: 100, h: 20 } })
    return rep
  }
  const withQuery = (rep: ReportDef) => state({ reports: [rep], queries: [qry] })

  it('the expression, or one that gives the same values, passes', async () => {
    for (const src of ['=[Price]*1.2', '=Price * 1.2', '=1.2*[Price]', '=[Price]+[Price]*0.2']) {
      const r = await run1(calcCheck, withQuery(calcReport(src)))
      expect([r.status, src]).toEqual(['pass', src])
    }
  })
  it('a different calculation fails', async () => {
    const r = await run1(calcCheck, withQuery(calcReport('=[Price]*0.2')))
    expect([r.status, r.message]).toEqual(['fail', 'The Detail section of rptExpensive has no text box showing =[Price]*1.2.'])
  })
  it('the label must be there', async () => {
    const r = await run1(calcCheck, withQuery(calcReport('=[Price]*1.2', 'VAT')))
    expect([r.status, r.message]).toEqual(['fail', 'rptExpensive has no label saying "Price inc VAT".'])
  })
})

describe('form expressions and report page footers (lesson checks)', () => {
  const withDate = (source: string, section: 'header' | 'detail' = 'header') => {
    const f = membersForm()
    f[section].controls.push({ id: 'd1', kind: 'textbox', name: 'txtToday', source, rect: { x: 300, y: 10, w: 100, h: 20 } })
    return f
  }
  const dateCheck = formCheck({ expressions: [{ anyOf: ['=Date()', '=Now()'], section: 'header' }] })
  it('a form with no date box fails with what is missing', async () => {
    const r = await run1(dateCheck, state({ forms: [membersForm()] }))
    expect([r.status, r.message]).toEqual(['fail', 'There is no text box in the Form Header of frmMembers whose Control Source is =Date() or =Now().'])
  })
  it('=Date() or = now ( ) in the header passes, ignoring case and spaces', async () => {
    expect((await run1(dateCheck, state({ forms: [withDate('=Date()')] }))).status).toBe('pass')
    expect((await run1(dateCheck, state({ forms: [withDate('= now ( )')] }))).status).toBe('pass')
  })
  it('a date box in the wrong section, or another expression, fails', async () => {
    expect((await run1(dateCheck, state({ forms: [withDate('=Date()', 'detail')] }))).status).toBe('fail')
    expect((await run1(dateCheck, state({ forms: [withDate('=Date()+1')] }))).status).toBe('fail')
  })

  const footerCheck = reportCheck({ pageFooter: { texts: ['Library team'], noDate: true, noPageNumbers: true } })
  const footerReport = (keep: { date?: boolean; pages?: boolean; text?: string } = {}) => {
    const rep = booksReport()
    rep.reportHeader.controls = rep.reportHeader.controls.filter((c) => keep.date || !/date\(/i.test(c.source ?? ''))
    rep.pageFooter.controls = rep.pageFooter.controls.filter((c) => (keep.date || !/now\(/i.test(c.source ?? '')) && (keep.pages || !/\[page/i.test(c.source ?? '')))
    if (keep.text) rep.pageFooter.controls.push({ id: 'pf1', kind: 'label', name: 'lblBy', caption: keep.text, rect: { x: 0, y: 4, w: 200, h: 20 } })
    return rep
  }
  it('the wizard report still prints the date and page numbers, so it fails', async () => {
    const r = await run1(footerCheck, state({ reports: [footerReport({ date: true, pages: true, text: 'Prepared by the Library team' })] }))
    expect([r.status, r.message]).toEqual(['fail', 'rptBooks still prints the date. Click that text box in Design View and delete it.'])
  })
  it('page numbers left in fail', async () => {
    const r = await run1(footerCheck, state({ reports: [footerReport({ pages: true, text: 'Library team' })] }))
    expect(r.message).toBe('rptBooks still prints page numbers in its Page Header or Footer. Click that text box in Design View and delete it.')
  })
  it('a footer without the text fails; with it (any case) and nothing else, it passes', async () => {
    expect((await run1(footerCheck, state({ reports: [footerReport()] }))).message).toBe('The Page Footer of rptBooks has nothing saying "Library team".')
    expect((await run1(footerCheck, state({ reports: [footerReport({ text: 'Made by the LIBRARY TEAM' })] }))).status).toBe('pass')
  })
})
