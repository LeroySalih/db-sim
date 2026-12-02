// Known-correct and known-wrong pupil states for the form and report tasks t16-t19. Each builder is
// pure: it takes the task's start workspace and returns a new {model,data} (the input is never
// mutated). Forms and reports are made the way a pupil makes them: with the Form or Report Wizard
// (the generators the wizards use), then changed as in Design view. `fragment` is the whole message
// the failing check must give.
import { generateForm } from '../../../src/forms/generate'
import type { FormDef, ReportControl, ReportDef } from '../../../src/model/types'
import { generateReport, type GenerateReportOptions } from '../../../src/reports/generate'
import type { Workspace } from '../../../src/workspace/types'
import type { Build, State } from './batchA'

/** `misconception`: one id the failure must carry; `noMisconceptions`: the failure must carry none. */
export interface WrongD { name: string; build: Build; checkId: string; fragment: string; misconception?: string; noMisconceptions?: true }
export interface FormReportFixture { correct: Build; equivalent?: { name: string; build: Build }[]; wrong: WrongD[] }

const copy = (ws: Workspace): State => structuredClone({ model: ws.model, data: ws.data })
const withForms = (ws: Workspace, ...forms: FormDef[]): State => {
  const s = copy(ws)
  s.model.forms = [...(s.model.forms ?? []), ...structuredClone(forms)]
  return s
}
const withReports = (ws: Workspace, ...reports: ReportDef[]): State => {
  const s = copy(ws)
  s.model.reports = [...(s.model.reports ?? []), ...structuredClone(reports)]
  return s
}

// ---- t16: Form Wizard, columnar form for tblMembers ----

const membersForm = (ws: Workspace, o: { fields?: string[]; title?: string; layout?: 'columnar' | 'tabular'; name?: string; source?: string } = {}) =>
  generateForm(
    { name: o.name ?? 'frmMembers', source: o.source ?? 'tblMembers', fields: o.fields ?? ['FirstName', 'Surname', 'Year'], layout: o.layout ?? 'columnar', title: o.title ?? 'Member details' },
    ws,
  )

// ---- t17: form for tblBooks with a combo box and formatting; a book entered through it ----

const NEW_BOOK = { Title: 'The Clockwork Garden', Author: 'Mina Okafor', Genre: 'Sci-Fi', Price: 8.99, Published: null, InStock: true }

/** The Form Wizard's title style (bold, 16), before the pupil changes it. */
const WIZARD_TITLE = { bold: true, fontSize: 16 }

/**
 * The Form Wizard's form (Genre comes out as a combo box: it has a value list), then as the pupil
 * finishes it in Design view: the title made 20 point (still bold) and Price right-aligned.
 * `titleStyle: WIZARD_TITLE` leaves the title as the wizard made it.
 */
function booksForm(ws: Workspace, o: { title?: string; priceAlign?: 'left' | 'right'; titleStyle?: FormDef['header']['controls'][number]['style']; genreKind?: 'textbox' | 'combobox' } = {}): FormDef {
  const f = generateForm({ name: 'frmBooks', source: 'tblBooks', fields: ['Title', 'Author', 'Genre', 'Price'], layout: 'columnar', title: o.title ?? 'Add a book' }, ws)
  const price = f.detail.controls.find((c) => c.source === 'Price')!
  if (o.priceAlign !== 'left') price.style = { ...(price.style ?? {}), align: 'right' }
  f.header.controls[0].style = o.titleStyle ?? { bold: true, fontSize: 20 }
  if (o.genreKind === 'textbox') {
    const genre = f.detail.controls.find((c) => c.source === 'Genre')!
    genre.kind = 'textbox'
    delete genre.rowSource
  }
  return f
}
const entered = (s: State, book: Record<string, unknown> = NEW_BOOK): State => {
  const next = Math.max(...s.data.tblBooks.map((r) => Number(r.BookID))) + 1
  s.data.tblBooks.push({ BookID: next, ...(book as Record<string, string | number | boolean | null>) })
  return s
}

// ---- t18: grouped report with totals ----

const BOOKS_BY_GENRE: GenerateReportOptions = {
  name: 'rptBooksByGenre',
  source: 'tblBooks',
  fields: ['Title', 'Author', 'Genre', 'Price'],
  groups: ['Genre'],
  sort: [{ field: 'Title', dir: 'asc' }],
  summaries: [{ field: 'Price', kinds: ['Sum', 'Count'] }],
  layout: 'stepped',
  orientation: 'portrait',
  title: 'Books by genre',
}
const genreReport = (ws: Workspace, o: Partial<GenerateReportOptions> = {}) => generateReport({ ...BOOKS_BY_GENRE, ...o }, ws)
const sumIn = (r: ReportDef): ReportControl => r.groupFooters[0]!.controls.find((c) => /^=Sum/i.test(c.source ?? ''))!
/** The visible-data total of the Sci-Fi books, as the pupil would read it off the preview. */
const SCI_FI_VISIBLE = 8.99 + 14.5 + 5.99 + 18.99

// ---- t19: report from qryExpensive with a calculated control ----

function vatReport(ws: Workspace, o: { source?: string; vat?: string; label?: string; orientation?: 'portrait' | 'landscape'; sort?: GenerateReportOptions['sort']; groups?: string[]; width?: number } = {}): ReportDef {
  const r = generateReport(
    {
      name: 'rptExpensive',
      source: o.source ?? 'qryExpensive',
      fields: ['Title', 'Author', 'Genre', 'Price'],
      groups: o.groups ?? [],
      sort: o.sort ?? [{ field: 'Title', dir: 'asc' }],
      summaries: [],
      layout: 'stepped',
      orientation: o.orientation ?? 'landscape',
      title: 'Expensive books',
    },
    ws,
  )
  const right = Math.max(...r.detail.controls.map((c) => c.rect.x + c.rect.w))
  r.pageHeader.controls.push({ id: 'vatLabel', kind: 'label', name: 'lblVAT', caption: o.label ?? 'Price inc VAT', rect: { x: right + 8, y: 4, w: 100, h: 20 }, style: { bold: true } })
  r.detail.controls.push({ id: 'vat', kind: 'textbox', name: 'txtVAT', source: o.vat ?? '=[Price]*1.2', rect: { x: right + 8, y: 0, w: o.width ?? 100, h: 20 }, style: { format: 'Currency' } })
  return r
}

export const fixtures: Record<string, FormReportFixture> = {
  t16: {
    correct: (ws) => withForms(ws, membersForm(ws)),
    equivalent: [
      { name: 'saved under another name, title in capitals, Email added after Year', build: (ws) => withForms(ws, membersForm(ws, { name: 'Members entry', title: 'MEMBER DETAILS', fields: ['FirstName', 'Surname', 'Year', 'Email'] })) },
      { name: 'an older wrong form on tblMembers as well as the right one', build: (ws) => withForms(ws, membersForm(ws, { name: 'frmOld', fields: ['Surname'] }), membersForm(ws)) },
    ],
    wrong: [
      { name: 'no form made', build: copy, checkId: 't16-form', fragment: 'There is no form based on tblMembers yet. Create one with the Form Wizard.' },
      { name: 'the form is based on tblBooks', build: (ws) => withForms(ws, membersForm(ws, { source: 'tblBooks', fields: ['Title'] })), checkId: 't16-form', fragment: 'There is no form based on tblMembers yet. Create one with the Form Wizard.' },
      {
        name: 'Surname before FirstName',
        build: (ws) => withForms(ws, membersForm(ws, { fields: ['Surname', 'FirstName', 'Year'] })),
        checkId: 't16-form',
        fragment: 'On the form frmMembers the fields should be in this order: FirstName, Surname, Year.',
      },
      { name: 'Year left out', build: (ws) => withForms(ws, membersForm(ws, { fields: ['FirstName', 'Surname'] })), checkId: 't16-form', fragment: 'The form frmMembers has no control for the Year field.' },
      { name: 'title left as the form name', build: (ws) => withForms(ws, membersForm(ws, { title: 'frmMembers' })), checkId: 't16-form', fragment: 'The Form Header of frmMembers has no label saying "Member details".' },
      {
        name: 'Tabular layout',
        build: (ws) => withForms(ws, membersForm(ws, { layout: 'tabular' })),
        checkId: 't16-form',
        fragment: 'The form frmMembers should show one record at a time (Default View: Single Form). Use the Columnar layout.',
      },
    ],
  },
  t17: {
    correct: (ws) => entered(withForms(ws, booksForm(ws))),
    equivalent: [
      { name: 'title 20 point and centred, the book typed with its title in lower case', build: (ws) => entered(withForms(ws, booksForm(ws, { titleStyle: { bold: true, fontSize: 20, align: 'center' } })), { ...NEW_BOOK, Title: 'the clockwork garden' }) },
      // Bold clicked twice (off, then on again) and the size set to 24: the stored style is bold and 24.
      { name: 'title un-bolded then bolded again, and made 24 point', build: (ws) => entered(withForms(ws, booksForm(ws, { titleStyle: { bold: true, fontSize: 24 } }))) },
    ],
    wrong: [
      {
        name: 'title left as the Form Wizard made it (bold, 16 point)',
        build: (ws) => entered(withForms(ws, booksForm(ws, { titleStyle: WIZARD_TITLE }))),
        checkId: 't17-form',
        fragment: 'On the form frmBooks, make "Add a book" at least 20 point: its Font Size is 16.',
      },
      {
        name: 'title made 20 point, but Bold clicked once (which un-bolds the wizard title)',
        build: (ws) => entered(withForms(ws, booksForm(ws, { titleStyle: { fontSize: 20 } }))),
        checkId: 't17-form',
        fragment: 'On the form frmBooks, "Add a book" should be bold.',
      },
      { name: 'Genre changed to a text box', build: (ws) => entered(withForms(ws, booksForm(ws, { genreKind: 'textbox' }))), checkId: 't17-form', fragment: 'On the form frmBooks, Genre should be a combo box.' },
      { name: 'Price left-aligned', build: (ws) => entered(withForms(ws, booksForm(ws, { priceAlign: 'left' }))), checkId: 't17-form', fragment: 'On the form frmBooks, Price should be right-aligned.' },
      {
        name: 'title made smaller (12 point)',
        build: (ws) => entered(withForms(ws, booksForm(ws, { titleStyle: { bold: true, fontSize: 12 } }))),
        checkId: 't17-form',
        fragment: 'On the form frmBooks, make "Add a book" at least 20 point: its Font Size is 12.',
      },
      { name: 'the book was not entered', build: (ws) => withForms(ws, booksForm(ws)), checkId: 't17-entered', fragment: "There's no record in tblBooks with Title The Clockwork Garden." },
      {
        name: 'the book entered with the wrong price',
        build: (ws) => entered(withForms(ws, booksForm(ws)), { ...NEW_BOOK, Price: 9.99 }),
        checkId: 't17-details',
        fragment: 'tblBooks has no record of The Clockwork Garden by Mina Okafor, Sci-Fi, £8.99. Check each value you typed in the form.',
      },
    ],
  },
  t18: {
    correct: (ws) => withReports(ws, genreReport(ws)),
    equivalent: [
      {
        name: 'built by hand: =sum(Price) and =Count([Title]) in their own words, title "BOOKS BY GENRE 2026"',
        build: (ws) => {
          const r = genreReport(ws, { title: 'BOOKS BY GENRE 2026', name: 'Report1' })
          sumIn(r).source = '= sum(Price)'
          r.reportFooter.controls.find((c) => /Count/.test(c.source ?? ''))!.source = '=Count([Title])'
          return withReports(ws, r)
        },
      },
    ],
    wrong: [
      { name: 'no report made', build: copy, checkId: 't18-structure', fragment: 'There is no report based on tblBooks yet. Create one with the Report Wizard.' },
      {
        name: 'the Sci-Fi total typed in as a number',
        build: (ws) => {
          const r = genreReport(ws)
          sumIn(r).source = `=${SCI_FI_VISIBLE.toFixed(2)}`
          return withReports(ws, r)
        },
        checkId: 't18-structure',
        fragment: 'The Group Footer for Genre should show the Sum of Price.',
        misconception: 'typed-total',
      },
      {
        name: 'the Sum of Price put in the Detail section',
        build: (ws) => {
          const r = genreReport(ws)
          const sum = sumIn(r)
          r.groupFooters[0]!.controls = r.groupFooters[0]!.controls.filter((c) => c !== sum)
          r.detail.controls.push({ ...sum, rect: { ...sum.rect, x: 600, w: 90 } })
          return withReports(ws, r)
        },
        checkId: 't18-structure',
        fragment: 'The Group Footer for Genre should show the Sum of Price.',
        misconception: 'total-in-wrong-band',
      },
      {
        name: 'Group Header switched off',
        build: (ws) => {
          const r = genreReport(ws)
          r.groups[0].header = false
          return withReports(ws, r)
        },
        checkId: 't18-structure',
        fragment: 'The Genre group of rptBooksByGenre should have a Group Header.',
        misconception: 'group-without-header',
      },
      {
        name: 'grouped by Genre but not sorted by Title',
        build: (ws) => withReports(ws, genreReport(ws, { sort: [] })),
        checkId: 't18-structure',
        fragment: 'Inside each group, rptBooksByGenre should be sorted by Title (Ascending). Add a sort in Group, Sort, and Total.',
        misconception: 'no-sort-after-group',
      },
      {
        name: 'landscape',
        build: (ws) => withReports(ws, genreReport(ws, { orientation: 'landscape' })),
        checkId: 't18-structure',
        fragment: 'The report rptBooksByGenre should be portrait. Choose Portrait on the Page Setup tab.',
      },
      {
        name: 'the Sci-Fi total typed in: every group shows the same number',
        build: (ws) => {
          const r = genreReport(ws)
          sumIn(r).source = `=${SCI_FI_VISIBLE.toFixed(2)}`
          return withReports(ws, r)
        },
        checkId: 't18-totals',
        fragment: 'The Group Footer for Genre should show the Sum of Price.',
        misconception: 'typed-total',
      },
      {
        name: 'the number of books typed in as 40: right for the visible data only',
        build: (ws) => {
          const r = genreReport(ws)
          r.reportFooter.controls.find((c) => /Count/.test(c.source ?? ''))!.source = '=40'
          return withReports(ws, r)
        },
        checkId: 't18-totals',
        fragment: "Your report's totals are right for this data, but not for other data. Check each total is worked out by Access, for example =Sum([Price]), and not typed in.",
        misconception: 'typed-total',
      },
      {
        name: 'the Report Footer counts =Count([Price]): right on the visible data, but a hidden book has no price',
        build: (ws) => {
          const r = genreReport(ws)
          r.reportFooter.controls.find((c) => /Count/.test(c.source ?? ''))!.source = '=Count([Price])'
          return withReports(ws, r)
        },
        checkId: 't18-totals',
        fragment: '=Count([Price]) counts only the records that have a Price, so it gives the wrong number when a Price is missing. To count every record, use =Count(*).',
        noMisconceptions: true,
      },
    ],
  },
  t19: {
    correct: (ws) => withReports(ws, vatReport(ws)),
    equivalent: [{ name: 'the calculation written as =Price*1.2 with no Currency format', build: (ws) => {
      const r = vatReport(ws, { vat: '=Price*1.2' })
      r.detail.controls.find((c) => c.id === 'vat')!.style = {}
      return withReports(ws, r)
    } }],
    wrong: [
      { name: 'no report made', build: copy, checkId: 't19-report', fragment: 'There is no report based on qryExpensive yet. Create one with the Report Wizard.' },
      {
        name: 'made from tblBooks instead of qryExpensive',
        build: (ws) => withReports(ws, vatReport(ws, { source: 'tblBooks' })),
        checkId: 't19-report',
        fragment: 'There is no report based on qryExpensive yet. Create one with the Report Wizard.',
      },
      { name: 'left as portrait', build: (ws) => withReports(ws, vatReport(ws, { orientation: 'portrait' })), checkId: 't19-report', fragment: 'The report rptExpensive should be landscape. Choose Landscape on the Page Setup tab.' },
      {
        name: 'sorted Z to A',
        build: (ws) => withReports(ws, vatReport(ws, { sort: [{ field: 'Title', dir: 'desc' }] })),
        checkId: 't19-report',
        fragment: 'The report rptExpensive should be sorted by Title (Ascending). Add a sort in Group, Sort, and Total.',
      },
      {
        name: 'the VAT text box stretched past the edge of the page',
        build: (ws) => withReports(ws, vatReport(ws, { width: 600 })),
        checkId: 't19-report',
        fragment: 'Some controls on rptExpensive go past the right edge of the page. Make them narrower or move them left so the report fits the page.',
      },
      { name: 'only the VAT worked out (=[Price]*0.2)', build: (ws) => withReports(ws, vatReport(ws, { vat: '=[Price]*0.2' })), checkId: 't19-report', fragment: 'The Detail section of rptExpensive has no text box showing =[Price]*1.2.' },
      { name: 'label missing', build: (ws) => withReports(ws, vatReport(ws, { label: 'VAT' })), checkId: 't19-report', fragment: 'rptExpensive has no label saying "Price inc VAT".' },
      {
        name: 'two reports, neither complete: a landscape one without the VAT box and a portrait one with it',
        build: (ws) => {
          const a = vatReport(ws)
          a.name = 'rptExpensiveLandscape'
          a.pageHeader.controls = a.pageHeader.controls.filter((c) => c.id !== 'vatLabel')
          a.detail.controls = a.detail.controls.filter((c) => c.id !== 'vat')
          const b = vatReport(ws, { orientation: 'portrait' })
          b.name = 'rptExpensivePortrait'
          return withReports(ws, a, b)
        },
        checkId: 't19-report',
        // The portrait report gets further through the rules, so its feedback is shown.
        fragment: 'The report rptExpensivePortrait should be landscape. Choose Landscape on the Page Setup tab.',
      },
    ],
  },
}
