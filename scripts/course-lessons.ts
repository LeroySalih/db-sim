// Seeds the course lessons (the units and lessons the /lessons page outlines in src/site/curriculum.ts)
// THROUGH THE REAL AUTHORING TOOLS, as scripts/seed-sample-lesson.ts does: it starts `tsx mcp/server.ts`
// and talks to it over stdio, so every lesson is validated (each checked criterion fails at the start and
// passes with the model answer) before it is published.
//
//   npx tsx scripts/seed-course-lessons.ts [--root <folder>] [--replace]   (the command line; this file holds the lessons)
//
// Each planned lesson becomes two lessons in its unit: "<title>: walkthrough" (with a Show me walkthrough
// that does the exercise on a practice copy; the pupil then does it themselves) and "<title>: on your own"
// (a different job on the same skill, no walkthrough). e2e/tour-all.spec.ts follows every walkthrough.
//
// --replace   remove these units' folders first (directly, not with delete_unit, so the ids are kept).
//
// The lesson wording is drafted by the builder for the teacher to review.
import * as path from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { generateForm } from '../src/forms/generate'
import type { DatabaseModel, Dataset, FormDef, GridColumn, QueryDef, ReportDef } from '../src/model/types'
import { generateReport } from '../src/reports/generate'
import { taskLibraryModel, taskVisibleData } from '../src/tasks/library'
import type { TourStep, TourTarget } from '../src/tour/types'
import { newWorkspace } from '../src/workspace/workspace'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any

// ---- the database a lesson starts with, and the model answer -------------------------------------

interface Start {
  scenario: 'library' | 'library-no-keys'
  relationships: boolean
  savedQueries?: QueryDef[]
  forms?: FormDef[]
  reports?: ReportDef[]
}
type Criterion = { id: string; text: string; checks: Record<string, unknown>[] } | { id: string; text: string; selfCheck: true }

interface LessonSpec {
  title: string
  bodyHtml: string
  hints: string[]
  start: Start
  criteria: Criterion[]
  /** Changes the start (model and data, copies) into the model answer. */
  answer: (model: DatabaseModel, data: Dataset) => void
  walkthrough?: TourStep[]
}

interface UnitSpec {
  title: string
  summary: string
  lessons: LessonSpec[]
}

const ws = () => newWorkspace(structuredClone(taskLibraryModel), structuredClone(taskVisibleData))
const table = (m: DatabaseModel, name: string) => m.tables.find((t) => t.name === name)!
const field = (m: DatabaseModel, t: string, f: string) => table(m, t).fields.find((x) => x.name === f)!

/** A saved query (as the design grid saves it). `cols`: [field, table, show?, criteria?, sort?]. */
function query(name: string, sources: string[], cols: [string, string, boolean?, string?, ('asc' | 'desc')?][]): QueryDef {
  const joins: QueryDef['joins'] = []
  for (const rel of taskLibraryModel.relationships) {
    if (sources.includes(rel.oneTable) && sources.includes(rel.manyTable)) {
      joins.push({ leftTable: rel.oneTable, leftField: rel.oneField, rightTable: rel.manyTable, rightField: rel.manyField })
    }
  }
  const columns: GridColumn[] = cols.map(([f, t, show = true, crit, sort]) => ({ field: f, table: t, show, criteria: crit ? [crit] : [], ...(sort ? { sort } : {}) }))
  return { name, sources, joins, columns, totals: false }
}

const addQuery = (q: QueryDef) => (m: DatabaseModel) => {
  m.queries.push(q)
}

// ---- walkthrough steps --------------------------------------------------------------------------

const ribbon: TourTarget = { role: 'region', name: 'Ribbon' }
const ribbonTab = (name: string): TourTarget => ({ role: 'tab', name, within: ribbon })
const ribbonButton = (name: string): TourTarget => ({ role: 'button', name, within: ribbon })
const navItem = (name: string): TourTarget => ({ role: 'listitem', name, within: { role: 'navigation', name: 'Navigation Pane' } })
const checkButton: TourTarget = { role: 'button', name: 'Check', within: { role: 'complementary', name: 'Task sidebar' } }
const checkStep = (text = 'Press **Check** to see whether the practice copy is right. This Check is not recorded.'): TourStep => ({
  id: 'check',
  target: checkButton,
  text,
  missing: 'Open the task sidebar on the right (the « button), then press **Check**.',
})
const openGroup = (name: string) => `Open its group in the Navigation Pane (click the group heading) to see **${name}**.`

const saveAsBox = (label: string): TourTarget => ({ role: 'textbox', name: label, within: { role: 'dialog', name: 'Save As' } })
function saveNew(label: string, name: string): TourStep[] {
  return [
    { id: 'file-tab', target: ribbonTab('File'), text: 'Click the **File** tab to find Save.', skipIf: { target: saveAsBox(label), is: 'visible' } },
    {
      id: 'save',
      target: ribbonButton('Save'),
      text: 'Click **Save**. (The keys Ctrl and S do the same.)',
      skipIf: { target: saveAsBox(label), is: 'visible' },
      missing: 'Click the **File** tab on the ribbon to find Save.',
    },
    {
      id: 'name',
      target: saveAsBox(label),
      text: `In the **${label}** box, type the name.`,
      typed: name,
      advance: { on: 'input', equals: name },
      missing: 'Click **Save** (File tab) and a box will ask for the name.',
    },
    { id: 'ok', target: { role: 'button', name: 'OK', within: { role: 'dialog', name: 'Save As' } }, text: 'Click **OK**.' },
  ]
}
const saveExisting = (what: string, p = ''): TourStep[] => [
  { id: `${p}file-tab`, target: ribbonTab('File'), text: 'Click the **File** tab to find Save.' },
  {
    id: `${p}save`,
    target: ribbonButton('Save'),
    text: `Click **Save**, so that the change to ${what} is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved.`,
    missing: 'Click the **File** tab on the ribbon to find Save.',
  },
]

/** Right-click an object in the Navigation Pane, then Design View. */
const openDesign = (name: string, p = ''): TourStep[] => [
  {
    id: `${p}right-click`,
    target: navItem(name),
    text: `Right-click **${name}** in the Navigation Pane on the left.`,
    advance: { on: 'rightClick' },
    missing: openGroup(name),
  },
  {
    id: `${p}design-view`,
    target: { role: 'menuitem', name: 'Design View' },
    text: 'Choose **Design View** from the menu.',
    missing: `Right-click **${name}** in the Navigation Pane to open its menu.`,
  },
]

// table design
const fieldsGrid: TourTarget = { role: 'grid', name: 'Fields of', match: 'prefix' }
const fieldNameBox = (nth: number): TourTarget => ({ role: 'textbox', name: 'Field Name', nth, within: fieldsGrid })
const properties: TourTarget = { role: 'region', name: 'Field Properties' }
const chooseField = (table: string, nth: number, name: string): TourStep => ({
  id: `choose-${name.toLowerCase()}`,
  target: fieldNameBox(nth),
  text: `Click the **${name}** field, so that its properties show in the lower half of the window.`,
  missing: `The design of **${table}** is not open. Right-click it in the Navigation Pane and choose **Design View**.`,
})
const typeProperty = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: { role: 'textbox', name, within: properties },
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: 'Click the field in the grid again, so that its properties show below.',
})
const pickProperty = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: { role: 'combobox', name, within: properties },
  text,
  advance: { on: 'when', condition: { target: { role: 'combobox', name, within: properties }, is: { value } } },
  missing: 'Click the field in the grid again, so that its properties show below.',
})

// datasheet: one new member on the blank row of tblMembers (MemberID, FirstName, Surname, Year, Email)
const newRecordCell = (nth: number): TourTarget => ({ role: 'gridcell', nth, within: { tour: 'new-record' } })
function addMember(first: string, surname: string, year: string, email: string): TourStep[] {
  const key = first.toLowerCase()
  const cell = (nth: number, name: string, value: string, text: string): TourStep => ({
    id: `${key}-${name}`,
    target: newRecordCell(nth),
    text,
    typed: value,
    advance: { on: 'when', condition: { target: newRecordCell(nth), is: { value } } },
    missing: 'Open **tblMembers** in Datasheet view (double-click it in the Navigation Pane).',
  })
  return [
    cell(1, 'firstname', first, `On the blank row at the bottom, click the **FirstName** box, type the first name, then press Tab.`),
    cell(2, 'surname', surname, 'Type the surname, then press Tab.'),
    cell(3, 'year', year, 'Type the year group, then press Tab.'),
    {
      id: `${key}-email`,
      target: newRecordCell(4),
      text: 'Type the email address.',
      typed: email,
      advance: { on: 'when', condition: { target: { role: 'textbox', name: 'Email' }, is: { value: email } } },
    },
    {
      id: `${key}-save-record`,
      target: newRecordCell(4),
      text: 'Press **Tab** to save the record. MemberID was filled in for you: it is the primary key.',
      advance: { on: 'when', condition: { target: { role: 'textbox', name: 'Email' }, is: 'hidden' } },
    },
  ]
}

// query design
const queryGrid: TourTarget = { role: 'grid', name: 'Query design grid' }
const showTable: TourTarget = { role: 'dialog', name: 'Show Table' }
const QUERY_MISSING = 'The query is not open. Click **Create**, then **Query Design**.'

/** Create → Query Design, then add each table (or, with `queries`, each saved query) from the Show Table box. */
function newQuery(sources: string[], opts: { queries?: boolean } = {}): TourStep[] {
  const list = opts.queries ? 'Queries' : 'Tables'
  const listbox: TourTarget = { role: 'listbox', name: list, within: showTable }
  const steps: TourStep[] = [
    { id: 'create-tab', target: ribbonTab('Create'), text: 'Click the **Create** tab on the ribbon.', skipIf: { target: ribbonTab('Create'), is: 'selected' } },
    {
      id: 'query-design',
      target: ribbonButton('Query Design'),
      text: 'Click **Query Design**. A new query opens, with a box for choosing tables.',
      missing: 'Click the **Create** tab on the ribbon first.',
    },
  ]
  if (opts.queries) {
    steps.push({
      id: 'queries-tab',
      target: { role: 'tab', name: 'Queries', within: showTable },
      text: 'Click the **Queries** tab in the Show Table box: a query can be built on a saved query.',
      missing: 'On the ribbon, under Query Design, click **Show Table** to open the box again.',
    })
  }
  sources.forEach((s, i) => {
    steps.push(
      {
        id: `choose-${s}`,
        target: listbox,
        text: i === 0 ? `In the **Show Table** box, click **${s}** in the list.` : `Now click **${s}**.`,
        advance: { on: 'when', condition: { target: listbox, is: { value: s } } },
        missing: 'On the ribbon, under Query Design, click **Show Table** to open the box again.',
      },
      { id: `add-${s}`, target: { role: 'button', name: 'Add', within: showTable }, text: 'Click **Add**.' },
    )
  })
  steps.push({
    id: 'close-show',
    target: { role: 'button', name: 'Close', within: showTable },
    text: sources.length > 1 ? 'Click **Close**. The line between the tables shows how they are linked.' : 'Click **Close**.',
  })
  return steps
}
const fieldSteps = (names: string[]): TourStep[] =>
  names.map((n, i) => ({
    id: `field-${i + 1}`,
    target: { role: 'combobox', name: 'Field', nth: i, within: queryGrid },
    text: `Click the **Field** box in column ${i + 1} of the grid, and type **${n}**. Press Tab when you have typed it.`,
    typed: n,
    advance: { on: 'input', equals: n },
    missing: QUERY_MISSING,
  }))
const criteria = (nth: number, value: string, text: string): TourStep => ({
  id: `criteria-${nth + 1}`,
  target: { role: 'textbox', name: 'Criteria', nth, within: queryGrid },
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: QUERY_MISSING,
})
const untickShow = (nth: number, f: string): TourStep => ({
  id: `untick-show-${nth + 1}`,
  target: { role: 'checkbox', name: 'Show', nth, within: queryGrid },
  text: `**${f}** is only used to choose the records, so untick its **Show** box.`,
  advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Show', nth, within: queryGrid }, is: 'unchecked' } },
  missing: QUERY_MISSING,
})
const sortStep = (nth: number, value: 'Ascending' | 'Descending', text: string): TourStep => ({
  id: `sort-${nth + 1}`,
  target: { role: 'combobox', name: 'Sort', nth, within: queryGrid },
  text,
  advance: { on: 'when', condition: { target: { role: 'combobox', name: 'Sort', nth, within: queryGrid }, is: { value } } },
  missing: QUERY_MISSING,
})

// form and report design
const designControl = (name: string): TourTarget => ({ role: 'option', name })
const sheetBox = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: { role: 'textbox', name, within: { role: 'region', name: 'Property Sheet' } },
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: 'Click the control on the design first, so the Property Sheet shows its properties.',
})
const sectionBar = (id: string, name: string, text: string, missing: string): TourStep => ({ id, target: { role: 'button', name }, text, missing })

// ---- shared wording --------------------------------------------------------------------------------

const p = (s: string) => `<p>${s}</p>`
const ol = (items: string[]) => `<ol>${items.map((i) => `<li>${i}</li>`).join('')}</ol>`
const b = (s: string) => `<strong>${s}</strong>`
const PART1 = '<h3>Part 1: Walkthrough</h3>'
const PART2 = '<h3>Part 2: On your own</h3>'
const SHOW_ME = p(`Press ${b('Show me')} to be shown every step on a practice copy. When it ends, your work is back as it was: then do it yourself and press ${b('Check')}.`)
const exam = (q: string) => `<h3>Exam question</h3>${p(q)}`
const examCriterion = (q: string): Criterion => ({ id: 'exam-question', text: `I can answer: ${q}`, selfCheck: true })

const LIB = { scenario: 'library', relationships: true } as const

// ---- the units and lessons ----------------------------------------------------------------------------

const BOOKS_FORM = generateForm({ name: 'frmBooks', source: 'tblBooks', fields: ['Title', 'Author', 'Genre', 'Price'], layout: 'columnar' }, ws())
const MEMBERS_FORM = generateForm({ name: 'frmMembers', source: 'tblMembers', fields: ['FirstName', 'Surname', 'Year', 'Email'], layout: 'columnar' }, ws())
const reportOn = (name: string, source: string, fields: string[], orientation: 'portrait' | 'landscape' = 'portrait') =>
  generateReport({ name, source, fields, groups: [], sort: [], summaries: [], layout: 'stepped', orientation }, ws())
const BOOKS_REPORT = reportOn('rptBooks', 'tblBooks', ['Title', 'Author', 'Price'])
const MEMBERS_REPORT = reportOn('rptMembers', 'tblMembers', ['FirstName', 'Surname', 'Year'])
/** Every field of tblBooks laid out for landscape, then set to portrait: too wide for the page. */
const WIDE_REPORT: ReportDef = { ...reportOn('rptAllBooks', 'tblBooks', ['Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'], 'landscape'), page: { orientation: 'portrait' } }
/** A portrait report whose Title box runs off the right of the page. */
const LONG_TITLE_REPORT: ReportDef = (() => {
  const r = reportOn('rptBookTitles', 'tblBooks', ['Title', 'Price'])
  const title = r.detail.controls.find((c) => c.source === 'Title')!
  title.rect.w = 900
  return r
})()

const report = (m: DatabaseModel, name: string) => m.reports!.find((r) => r.name === name)!
const form = (m: DatabaseModel, name: string) => m.forms!.find((f) => f.name === name)!

const UNITS: UnitSpec[] = [
  {
    title: 'Tables',
    summary: 'Building and filling a table: fields, data types, keys, entering records and every kind of validation check.',
    lessons: [
      {
        title: 'Records, fields and tables: walkthrough',
        bodyHtml: [
          PART1,
          p(`A database keeps its data in ${b('tables')}. Each table holds one kind of thing: ${b('tblMembers')} holds the library's members.`),
          p(`A ${b('record')} is one row: everything about one member. A ${b('field')} is one column: one piece of data, such as ${b('Surname')}, kept for every member.`),
          SHOW_ME,
          ol([
            `Open ${b('tblMembers')} (double-click it in the Navigation Pane).`,
            `On the blank row at the bottom, add a new record: first name ${b('Ayesha')}, surname ${b('Khan')}, year ${b('10')}, email ${b('ayesha.khan@stmarks.example')}.`,
            `Press Tab after the email to save the record, then press ${b('Check')}.`,
          ]),
        ].join(''),
        hints: [
          'Double-click tblMembers in the Navigation Pane to open it in Datasheet view.',
          'The blank row at the bottom (marked with a star) is where a new record goes. Leave MemberID: it fills itself in.',
          'Type each value and press Tab to move to the next field. Tab after the email saves the whole record.',
        ],
        start: LIB,
        criteria: [
          { id: 'new-member', text: 'tblMembers has a record for Ayesha Khan in Year 10 with her email address.', checks: [{ kind: 'record', table: 'tblMembers', match: { FirstName: 'Ayesha', Surname: 'Khan', Year: 10, Email: 'ayesha.khan@stmarks.example' } }] },
          { id: 'name-parts', text: 'I can point to a table, a record and a field.', selfCheck: true },
        ],
        answer: (_m, d) => {
          d.tblMembers.push({ MemberID: 41, FirstName: 'Ayesha', Surname: 'Khan', Year: 10, Email: 'ayesha.khan@stmarks.example' })
        },
        walkthrough: [
          {
            id: 'open-datasheet',
            target: navItem('tblMembers'),
            text: 'Double-click **tblMembers** in the Navigation Pane to open the table. Each row is a record; each column is a field.',
            advance: { on: 'doubleClick' },
            missing: openGroup('tblMembers'),
          },
          ...addMember('Ayesha', 'Khan', '10', 'ayesha.khan@stmarks.example'),
          checkStep('The new record is saved. Press **Check** to see whether the practice copy is right. This Check is not recorded.'),
        ],
      },
      {
        title: 'Records, fields and tables: on your own',
        bodyHtml: [
          PART2,
          p('Two records in the library database need correcting. Find the right record, then the right field, and change only that value.'),
          ol([
            `In ${b('tblBooks')}, the book ${b('Orbit Nine')} has gone up in price. Change its ${b('Price')} to ${b('9.49')}.`,
            `In ${b('tblMembers')}, ${b('Sophie Whitaker')} has no email address. Type ${b('sophie.whitaker@stmarks.example')} in her ${b('Email')} field.`,
            `Click away from the row you changed (so the record is saved), then press ${b('Check')}.`,
          ]),
          exam('What is the difference between a record and a field?'),
        ].join(''),
        hints: [
          'Double-click a table in the Navigation Pane to open it. Find the row (record) first.',
          'Then find the column (field) in that row, click in it and type the new value.',
          'A record is saved when you move to another row. Do both changes, then press Check.',
        ],
        start: LIB,
        criteria: [
          { id: 'orbit-price', text: 'Orbit Nine costs £9.49.', checks: [{ kind: 'record', table: 'tblBooks', match: { BookID: 5, Title: 'Orbit Nine', Price: 9.49 } }] },
          { id: 'sophie-email', text: 'Sophie Whitaker has her email address.', checks: [{ kind: 'record', table: 'tblMembers', match: { MemberID: 3, Email: 'sophie.whitaker@stmarks.example' } }] },
          examCriterion('What is the difference between a record and a field?'),
        ],
        answer: (_m, d) => {
          d.tblBooks.find((r) => r.BookID === 5)!.Price = 9.49
          d.tblMembers.find((r) => r.MemberID === 3)!.Email = 'sophie.whitaker@stmarks.example'
        },
      },
      {
        title: 'Field size and format: walkthrough',
        bodyHtml: [
          PART1,
          p(`The ${b('Field Size')} of a Short Text field is the most characters it can hold. A sensible size stops mistakes such as a genre typed twice over.`),
          p(`The ${b('Format')} of a field changes how it is shown, not what is stored: ${b('Short Date')} shows a date as dd/mm/yyyy.`),
          SHOW_ME,
          ol([
            `Open ${b('tblBooks')} in Design view.`,
            `Set the ${b('Field Size')} of ${b('Genre')} to ${b('15')}.`,
            `Set the ${b('Format')} of ${b('Published')} to ${b('Short Date')}.`,
            `Save the table, then press ${b('Check')}.`,
          ]),
        ].join(''),
        hints: [
          'Right-click tblBooks in the Navigation Pane and choose Design View.',
          'Click a field name in the top half; its properties (Field Size, Format, …) show in the lower half.',
          'Field Size is a number of characters. Format for a Date/Time field is chosen from a list. Save before you press Check.',
        ],
        start: LIB,
        criteria: [
          { id: 'genre-size', text: 'Genre holds at most 15 characters.', checks: [{ kind: 'field', table: 'tblBooks', field: 'Genre', expect: { fieldSize: 15 } }] },
          { id: 'published-format', text: 'Published is shown as a Short Date.', checks: [{ kind: 'field', table: 'tblBooks', field: 'Published', expect: { format: 'Short Date' } }] },
        ],
        answer: (m) => {
          field(m, 'tblBooks', 'Genre').fieldSize = 15
          field(m, 'tblBooks', 'Published').format = 'Short Date'
        },
        walkthrough: [
          ...openDesign('tblBooks'),
          chooseField('tblBooks', 3, 'Genre'),
          typeProperty('genre-size', 'Field Size', '15', 'In **Field Size**, type the most characters a genre needs.'),
          chooseField('tblBooks', 5, 'Published'),
          pickProperty('published-format', 'Format', 'Short Date', 'In **Format**, choose **Short Date**.'),
          ...saveExisting('tblBooks'),
          checkStep(),
        ],
      },
      {
        title: 'Field size and format: on your own',
        bodyHtml: [
          PART2,
          p('Make the fields of the library database a sensible size, and show the loan dates the same way everywhere.'),
          ol([
            `In ${b('tblMembers')}, set the ${b('Field Size')} of ${b('FirstName')} to ${b('20')} and of ${b('Surname')} to ${b('25')}.`,
            `In ${b('tblLoans')}, set the ${b('Format')} of ${b('LoanDate')} to ${b('Short Date')}.`,
            `Save both tables, then press ${b('Check')}.`,
          ]),
          exam('Suggest a field size for a customer contact number.'),
        ].join(''),
        hints: [
          'Open each table in Design view (right-click it in the Navigation Pane).',
          'Click the field, then change Field Size or Format in the lower half.',
          'Save each table before you press Check.',
        ],
        start: LIB,
        criteria: [
          { id: 'first-size', text: 'FirstName holds at most 20 characters.', checks: [{ kind: 'field', table: 'tblMembers', field: 'FirstName', expect: { fieldSize: 20 } }] },
          { id: 'surname-size', text: 'Surname holds at most 25 characters.', checks: [{ kind: 'field', table: 'tblMembers', field: 'Surname', expect: { fieldSize: 25 } }] },
          { id: 'loan-format', text: 'LoanDate is shown as a Short Date.', checks: [{ kind: 'field', table: 'tblLoans', field: 'LoanDate', expect: { format: 'Short Date' } }] },
          examCriterion('Suggest a field size for a customer contact number.'),
        ],
        answer: (m) => {
          field(m, 'tblMembers', 'FirstName').fieldSize = 20
          field(m, 'tblMembers', 'Surname').fieldSize = 25
          field(m, 'tblLoans', 'LoanDate').format = 'Short Date'
        },
      },
    ],
  },
  {
    title: 'Relationships',
    summary: 'Linking the tables of a database: primary and foreign keys, one-to-many links and referential integrity.',
    lessons: [
      {
        title: 'Primary and foreign keys: walkthrough',
        bodyHtml: [
          PART1,
          p(`${b('BookID')} is the ${b('primary key')} of ${b('tblBooks')}: it picks out one book. It also appears in ${b('tblLoans')}, where it says which book was borrowed. There it is a ${b('foreign key')}: a field that holds the primary key of another table.`),
          p(`One book can be borrowed many times, so the same BookID can appear in many loans. Setting the foreign key's ${b('Indexed')} property to ${b('Yes (Duplicates OK)')} makes searching on it quick and still allows that.`),
          SHOW_ME,
          ol([
            `Open ${b('tblLoans')} in Design view.`,
            `Click the ${b('BookID')} field and set ${b('Indexed')} to ${b('Yes (Duplicates OK)')}.`,
            `Save the table, then press ${b('Check')}.`,
          ]),
        ].join(''),
        hints: [
          'Right-click tblLoans in the Navigation Pane and choose Design View.',
          'Click BookID in the top half. Indexed is in the lower half, under the General tab.',
          'Choose Yes (Duplicates OK): No Duplicates would stop a book being borrowed twice. Save before you press Check.',
        ],
        start: LIB,
        criteria: [
          { id: 'bookid-index', text: 'The foreign key BookID in tblLoans is indexed, with duplicates allowed.', checks: [{ kind: 'field', table: 'tblLoans', field: 'BookID', expect: { indexed: 'YesDuplicates' } }] },
        ],
        answer: (m) => {
          field(m, 'tblLoans', 'BookID').indexed = 'YesDuplicates'
        },
        walkthrough: [
          ...openDesign('tblLoans'),
          chooseField('tblLoans', 1, 'BookID'),
          pickProperty('indexed', 'Indexed', 'Yes (Duplicates OK)', 'In **Indexed**, choose **Yes (Duplicates OK)**: many loans can have the same BookID.'),
          ...saveExisting('tblLoans'),
          checkStep(),
        ],
      },
      {
        title: 'Primary and foreign keys: on your own',
        bodyHtml: [
          PART2,
          p(`${b('tblLoans')} has a second foreign key, which links each loan to the member who borrowed the book.`),
          ol([
            `Find the foreign key in ${b('tblLoans')} that holds the primary key of ${b('tblMembers')}.`,
            `Set its ${b('Indexed')} property so that searching on it is quick and one member can still have many loans.`,
            `Save the table, then press ${b('Check')}.`,
          ]),
          exam('Identify one foreign key in the library database, and the table whose primary key it holds.'),
        ].join(''),
        hints: [
          'The primary key of tblMembers is MemberID. Which field of tblLoans has the same name?',
          'Open tblLoans in Design view and click that field. Indexed is in the lower half.',
          'One member borrows many books, so duplicates must be allowed. Save before you press Check.',
        ],
        start: LIB,
        criteria: [
          { id: 'memberid-index', text: 'The foreign key MemberID in tblLoans is indexed, with duplicates allowed.', checks: [{ kind: 'field', table: 'tblLoans', field: 'MemberID', expect: { indexed: 'YesDuplicates' } }] },
          examCriterion('Identify one foreign key in the library database, and the table whose primary key it holds.'),
        ],
        answer: (m) => {
          field(m, 'tblLoans', 'MemberID').indexed = 'YesDuplicates'
        },
      },
      {
        title: 'Referential integrity: walkthrough',
        bodyHtml: [
          PART1,
          p(`${b('Referential integrity')} means every foreign key must match a record that exists: a loan cannot be for a member who is not in ${b('tblMembers')}. Once it is enforced, the database refuses such a loan, and refuses to delete a member who still has loans.`),
          SHOW_ME,
          ol([
            `Open the ${b('Relationships')} window (Database Tools tab) and show ${b('tblMembers')} and ${b('tblLoans')}.`,
            `Drag ${b('MemberID')} from tblMembers onto ${b('MemberID')} in tblLoans.`,
            `Tick ${b('Enforce Referential Integrity')}, click ${b('Create')}, then press ${b('Check')}.`,
          ]),
        ].join(''),
        hints: [
          'Database Tools, then Relationships. Use Show Table to add the two tables.',
          'Drag from the primary key (in tblMembers) to the foreign key (in tblLoans). The Edit Relationships box opens.',
          'Tick Enforce Referential Integrity before you click Create. The line shows 1 at tblMembers and ∞ at tblLoans.',
        ],
        start: { scenario: 'library', relationships: false },
        criteria: [
          { id: 'members-loans', text: 'tblMembers is linked to tblLoans on MemberID, with referential integrity enforced.', checks: [{ kind: 'relationship', oneTable: 'tblMembers', oneField: 'MemberID', manyTable: 'tblLoans', manyField: 'MemberID', enforceIntegrity: true }] },
        ],
        answer: (m) => {
          m.relationships.push({ id: 'members-loans', oneTable: 'tblMembers', oneField: 'MemberID', manyTable: 'tblLoans', manyField: 'MemberID', enforceIntegrity: true, cascadeUpdate: false, cascadeDelete: false })
        },
        walkthrough: [
          { id: 'tools-tab', target: ribbonTab('Database Tools'), text: 'Click the **Database Tools** tab.', skipIf: { target: ribbonTab('Database Tools'), is: 'selected' } },
          { id: 'relationships', target: ribbonButton('Relationships'), text: 'Click **Relationships**.', missing: 'Click the **Database Tools** tab first.' },
          // tblLoans first: the walkthrough card sits under the dragged field, so the drop target must be to its left.
          ...['tblLoans', 'tblMembers'].map((t): TourStep => ({
            id: `add-${t}`,
            target: { role: 'option', name: t, within: { role: 'dialog', name: 'Show Table' } },
            text: `Double-click **${t}** to add it.`,
            advance: { on: 'doubleClick' },
            missing: 'Click **Show Table** on the ribbon to open the box again.',
          })),
          { id: 'close-show', target: { role: 'button', name: 'Close', within: { role: 'dialog', name: 'Show Table' } }, text: 'Click **Close**.' },
          {
            id: 'drag-MemberID',
            target: { role: 'listitem', name: 'MemberID', within: { role: 'list', name: 'tblMembers fields' } },
            text: 'Drag **MemberID** from **tblMembers** and drop it on **MemberID** in **tblLoans**.',
            advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: { role: 'dialog', name: 'Edit Relationships' } }, is: 'unchecked' } },
            missing: 'Show both tables in the Relationships window (use **Show Table** on the ribbon).',
          },
          {
            id: 'enforce',
            target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: { role: 'dialog', name: 'Edit Relationships' } },
            text: 'Tick **Enforce Referential Integrity**: from now on every loan must be for a member who exists.',
            advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: { role: 'dialog', name: 'Edit Relationships' } }, is: 'checked' } },
          },
          { id: 'create', target: { role: 'button', name: 'Create', within: { role: 'dialog', name: 'Edit Relationships' } }, text: 'Click **Create**.' },
          checkStep(),
        ],
      },
      {
        title: 'Referential integrity: on your own',
        bodyHtml: [
          PART2,
          p('Referential integrity is enforced on both links of the library database. A new pupil joins the library and borrows a book on the same day.'),
          ol([
            `Decide which table must be filled in first: the member, or the loan?`,
            `Add the member to ${b('tblMembers')}: ${b('Kai Turner')}, Year ${b('8')}, email ${b('kai.turner@stmarks.example')}. Note the MemberID he is given.`,
            `Add the loan to ${b('tblLoans')}: book ${b('12')}, Kai's MemberID, loan date ${b('09/12/2025')}, due date ${b('23/12/2025')}, not returned.`,
            `Press ${b('Check')}.`,
          ]),
          exam('Explain one reason why referential integrity should be enforced. Which table is filled in last?'),
        ].join(''),
        hints: [
          'A loan must point to a member who already exists, so the member comes first.',
          'Open tblMembers and add Kai on the blank row. MemberID fills itself in: it will be 41.',
          'Then open tblLoans and add the loan with BookID 12 and MemberID 41. Type the dates as dd/mm/yyyy.',
        ],
        start: LIB,
        criteria: [
          { id: 'kai', text: 'Kai Turner is a member.', checks: [{ kind: 'record', table: 'tblMembers', match: { MemberID: 41, FirstName: 'Kai', Surname: 'Turner', Year: 8 } }] },
          { id: 'kai-loan', text: 'Kai has borrowed book 12 on 09/12/2025.', checks: [{ kind: 'record', table: 'tblLoans', match: { BookID: 12, MemberID: 41, LoanDate: '2025-12-09', DueDate: '2025-12-23' } }] },
          examCriterion('Explain one reason why referential integrity should be enforced. Which table is filled in last?'),
        ],
        answer: (_m, d) => {
          d.tblMembers.push({ MemberID: 41, FirstName: 'Kai', Surname: 'Turner', Year: 8, Email: 'kai.turner@stmarks.example' })
          d.tblLoans.push({ LoanID: 51, BookID: 12, MemberID: 41, LoanDate: '2025-12-09', DueDate: '2025-12-23', Returned: false })
        },
      },
    ],
  },
  {
    title: 'Queries',
    summary: 'Finding exactly the records asked for: fields in order, sorting, criteria of every kind, and queries across linked tables.',
    lessons: [],
  },
  {
    title: 'Forms',
    summary: 'Data entry forms to a house style, and entering records through them exactly as given.',
    lessons: [],
  },
  {
    title: 'Reports',
    summary: 'Reports based on queries, with exactly the fields, order, records, titles and footers a task asks for.',
    lessons: [],
  },
]

// ---- queries ------------------------------------------------------------------------------------------

interface QueryLesson {
  title: string
  intro: string[]
  steps: string[]
  hints: string[]
  exam?: string
  start?: Start
  name: string
  def: QueryDef
  referenceSql: string
  /** Result columns in the order asked (checked when `columnOrder`). */
  shows: string[]
  columnOrder?: boolean
  sortKeys?: string[]
  sortedBy?: { field: string; dir: 'asc' | 'desc' }[]
  criterionText: string
  walkthrough?: TourStep[]
}

function queryLesson(q: QueryLesson, part: 1 | 2): LessonSpec {
  const checks: Record<string, unknown>[] = [
    {
      kind: 'query',
      query: q.name,
      referenceSql: q.referenceSql,
      orderMatters: q.sortKeys !== undefined,
      columnOrderMatters: q.columnOrder === true,
      ...(q.sortKeys ? { sortKeys: q.sortKeys } : {}),
    },
    { kind: 'queryStructure', query: q.name, showsFields: q.shows, ...(q.sortedBy ? { sortedBy: q.sortedBy } : {}) },
  ]
  return {
    title: q.title,
    bodyHtml: [part === 1 ? PART1 : PART2, ...q.intro.map(p), ...(part === 1 ? [SHOW_ME] : []), ol([...q.steps, `Save the query as ${b(q.name)}, then press ${b('Check')}.`]), ...(q.exam ? [exam(q.exam)] : [])].join(''),
    hints: q.hints,
    start: q.start ?? LIB,
    criteria: [{ id: 'query', text: q.criterionText, checks }, ...(q.exam ? [examCriterion(q.exam)] : [])],
    answer: addQuery(q.def),
    ...(q.walkthrough ? { walkthrough: q.walkthrough } : {}),
  }
}

const IN_STOCK = query('qryInStockBooks', ['tblBooks'], [['Title', 'tblBooks'], ['Author', 'tblBooks'], ['Genre', 'tblBooks'], ['Price', 'tblBooks'], ['InStock', 'tblBooks', false, 'Yes']])
const YEAR_13 = query('qryYear13', ['tblMembers'], [['FirstName', 'tblMembers'], ['Surname', 'tblMembers'], ['Email', 'tblMembers'], ['Year', 'tblMembers', false, '13']])

const QUERY_LESSONS: [QueryLesson, QueryLesson][] = [
  [
    {
      title: 'Choose fields and their order: walkthrough',
      intro: ['A query shows only the fields you put in its design grid, in the order of the columns. A task that names the fields in an order expects them in that order.'],
      steps: [`Create a query on ${b('tblBooks')}.`, `Show ${b('Author')}, ${b('Title')} and ${b('Price')}, in that order.`],
      hints: ['Create, then Query Design. Add tblBooks from the Show Table box.', 'Type (or choose) one field in each Field box of the grid, left to right.', 'Author goes in the first column, Title in the second, Price in the third.'],
      name: 'qryAuthorTitles',
      def: query('qryAuthorTitles', ['tblBooks'], [['Author', 'tblBooks'], ['Title', 'tblBooks'], ['Price', 'tblBooks']]),
      referenceSql: 'SELECT Author, Title, Price FROM tblBooks',
      shows: ['Author', 'Title', 'Price'],
      columnOrder: true,
      criterionText: 'qryAuthorTitles shows Author, Title and Price, in that order, for every book.',
      walkthrough: [...newQuery(['tblBooks']), ...fieldSteps(['Author', 'Title', 'Price']), ...saveNew('Query Name', 'qryAuthorTitles'), checkStep()],
    },
    {
      title: 'Choose fields and their order: on your own',
      intro: ['The librarian wants a list of members to print.'],
      steps: [`Create a query on ${b('tblMembers')}.`, `Show ${b('Surname')}, ${b('FirstName')}, ${b('Year')} and ${b('Email')}, in that order.`],
      hints: ['Create, then Query Design, and add tblMembers.', 'One field per column, in the order the task gives.', 'Surname comes first, before FirstName.'],
      name: 'qryMemberList',
      def: query('qryMemberList', ['tblMembers'], [['Surname', 'tblMembers'], ['FirstName', 'tblMembers'], ['Year', 'tblMembers'], ['Email', 'tblMembers']]),
      referenceSql: 'SELECT Surname, FirstName, Year, Email FROM tblMembers',
      shows: ['Surname', 'FirstName', 'Year', 'Email'],
      columnOrder: true,
      criterionText: 'qryMemberList shows Surname, FirstName, Year and Email, in that order, for every member.',
    },
  ],
  [
    {
      title: 'Sort query results: walkthrough',
      intro: [`The ${b('Sort')} row of the grid puts the results in order: ${b('Ascending')} is A to Z or smallest first; ${b('Descending')} is Z to A or largest first.`],
      steps: [`Create a query on ${b('tblBooks')} that shows ${b('Title')} and ${b('Price')}.`, `Sort it so the dearest book comes first.`],
      hints: ['Create, then Query Design, and add tblBooks. Put Title and Price in the grid.', 'The Sort row is under the Field row. Choose it under the field you sort on.', 'Dearest first means Price, Descending.'],
      name: 'qryDearestFirst',
      def: query('qryDearestFirst', ['tblBooks'], [['Title', 'tblBooks'], ['Price', 'tblBooks', true, undefined, 'desc']]),
      referenceSql: 'SELECT Title, Price FROM tblBooks ORDER BY Price DESC',
      shows: ['Title', 'Price'],
      sortKeys: ['Price'],
      sortedBy: [{ field: 'Price', dir: 'desc' }],
      criterionText: 'qryDearestFirst shows every book\'s Title and Price, dearest first.',
      walkthrough: [
        ...newQuery(['tblBooks']),
        ...fieldSteps(['Title', 'Price']).map((st, i) =>
          // The Sort box of a column appears once its field is entered (Tab), which is the moment to move on.
          i === 1 ? { ...st, advance: { on: 'when' as const, condition: { target: { role: 'combobox', name: 'Sort', nth: 1, within: queryGrid }, is: 'visible' as const } } } : st,
        ),
        sortStep(1, 'Descending', 'In the **Sort** row under **Price**, choose **Descending**: largest first.'),
        ...saveNew('Query Name', 'qryDearestFirst'),
        checkStep(),
      ],
    },
    {
      title: 'Sort query results: on your own',
      intro: ['When a query is sorted on two fields, the field in the left-hand column is sorted first; the second sort only decides the order inside each group of equal values.'],
      steps: [
        `Create a query on ${b('tblMembers')} that shows ${b('Year')}, ${b('Surname')} and ${b('FirstName')}, in that order.`,
        `Sort it by ${b('Year')} (youngest year first), and inside each year by ${b('Surname')} from A to Z.`,
      ],
      hints: ['Put Year in the first column and Surname in the second: the left sort is done first.', 'Choose Ascending in the Sort row under Year and under Surname.', 'Leave FirstName unsorted.'],
      name: 'qryMembersByYear',
      def: query('qryMembersByYear', ['tblMembers'], [['Year', 'tblMembers', true, undefined, 'asc'], ['Surname', 'tblMembers', true, undefined, 'asc'], ['FirstName', 'tblMembers']]),
      referenceSql: 'SELECT Year, Surname, FirstName FROM tblMembers ORDER BY Year, Surname COLLATE NOCASE',
      shows: ['Year', 'Surname', 'FirstName'],
      sortKeys: ['Year', 'Surname'],
      sortedBy: [{ field: 'Year', dir: 'asc' }, { field: 'Surname', dir: 'asc' }],
      criterionText: 'qryMembersByYear lists every member by Year, then by Surname A to Z.',
    },
  ],
  [
    {
      title: 'Yes/No criteria: walkthrough',
      intro: [`A ${b('Yes/No')} field holds only Yes or No (a ticked or empty box). To find the ticked records, type ${b('Yes')} in its Criteria row; for the others, type ${b('No')}. No quotation marks: Yes and No are not text.`],
      steps: [`Create a query on ${b('tblBooks')} that shows the ${b('Title')} and ${b('Genre')} of every book that is in stock.`, `Do not show the ${b('InStock')} field itself.`],
      hints: ['Put Title, Genre and InStock in the grid.', 'Type Yes in the Criteria row under InStock.', 'Untick the Show box under InStock.'],
      name: 'qryInStock',
      def: query('qryInStock', ['tblBooks'], [['Title', 'tblBooks'], ['Genre', 'tblBooks'], ['InStock', 'tblBooks', false, 'Yes']]),
      referenceSql: 'SELECT Title, Genre FROM tblBooks WHERE InStock = -1',
      shows: ['Title', 'Genre'],
      criterionText: 'qryInStock shows the Title and Genre of the books in stock, and nothing else.',
      walkthrough: [
        ...newQuery(['tblBooks']),
        ...fieldSteps(['Title', 'Genre', 'InStock']),
        criteria(2, 'Yes', 'In the **Criteria** row under **InStock**, type Yes (no quotation marks).'),
        untickShow(2, 'InStock'),
        ...saveNew('Query Name', 'qryInStock'),
        checkStep(),
      ],
    },
    {
      title: 'Yes/No criteria: on your own',
      intro: ['The librarian wants to chase the books that have not come back.'],
      steps: [
        `Create a query on ${b('tblLoans')} that shows the ${b('LoanID')}, ${b('BookID')}, ${b('MemberID')} and ${b('DueDate')} of every loan that has not been returned.`,
        `Do not show the ${b('Returned')} field.`,
      ],
      exam: 'State the data type of a field that can only hold Yes or No.',
      hints: ['Returned is a Yes/No field.', 'Not returned means Returned is No.', 'Type No in the Criteria row under Returned and untick its Show box.'],
      name: 'qryNotReturned',
      def: query('qryNotReturned', ['tblLoans'], [['LoanID', 'tblLoans'], ['BookID', 'tblLoans'], ['MemberID', 'tblLoans'], ['DueDate', 'tblLoans'], ['Returned', 'tblLoans', false, 'No']]),
      referenceSql: 'SELECT LoanID, BookID, MemberID, DueDate FROM tblLoans WHERE Returned = 0',
      shows: ['LoanID', 'BookID', 'MemberID', 'DueDate'],
      criterionText: 'qryNotReturned shows the loans that have not been returned.',
    },
  ],
  [
    {
      title: 'Dates in criteria: walkthrough',
      intro: [
        `In a criterion, a date goes between # signs, written dd/mm/yyyy: ${b('#01/10/2025#')}.`,
        `${b('Between #01/10/2025# And #31/10/2025#')} finds every date in October 2025, including the first and the last day.`,
      ],
      steps: [`Create a query on ${b('tblLoans')} that shows the ${b('LoanID')} and ${b('LoanDate')} of every loan made in October 2025.`],
      hints: ['Put LoanID and LoanDate in the grid.', 'Dates go between # signs: #01/10/2025#.', 'Type Between #01/10/2025# And #31/10/2025# in the Criteria row under LoanDate.'],
      name: 'qryOctoberLoans',
      def: query('qryOctoberLoans', ['tblLoans'], [['LoanID', 'tblLoans'], ['LoanDate', 'tblLoans', true, 'Between #01/10/2025# And #31/10/2025#']]),
      referenceSql: "SELECT LoanID, LoanDate FROM tblLoans WHERE LoanDate >= '2025-10-01' AND LoanDate <= '2025-10-31'",
      shows: ['LoanID', 'LoanDate'],
      criterionText: 'qryOctoberLoans shows the loans made in October 2025.',
      walkthrough: [
        ...newQuery(['tblLoans']),
        ...fieldSteps(['LoanID', 'LoanDate']),
        criteria(1, 'Between #01/10/2025# And #31/10/2025#', 'In the **Criteria** row under **LoanDate**, type the range: the first and last day of October, each between # signs.'),
        ...saveNew('Query Name', 'qryOctoberLoans'),
        checkStep(),
      ],
    },
    {
      title: 'Dates in criteria: on your own',
      intro: ['A whole year is a range of dates too: from the 1st of January to the 31st of December.'],
      steps: [`Create a query on ${b('tblBooks')} that shows the ${b('Title')} and ${b('Published')} date of every book published in 2019.`],
      hints: ['Put Title and Published in the grid.', 'Use Between … And with two dates.', 'Type Between #01/01/2019# And #31/12/2019# under Published.'],
      name: 'qryBooks2019',
      def: query('qryBooks2019', ['tblBooks'], [['Title', 'tblBooks'], ['Published', 'tblBooks', true, 'Between #01/01/2019# And #31/12/2019#']]),
      referenceSql: "SELECT Title, Published FROM tblBooks WHERE Published >= '2019-01-01' AND Published <= '2019-12-31'",
      shows: ['Title', 'Published'],
      criterionText: 'qryBooks2019 shows the books published in 2019.',
    },
  ],
  [
    {
      title: 'Queries across linked tables: walkthrough',
      intro: [`A query can use two linked tables. Add both: the line between them joins each loan to its book, so a criterion on ${b('tblBooks')} chooses loans too.`],
      steps: [`Create a query on ${b('tblBooks')} and ${b('tblLoans')}.`, `Show the ${b('Title')} and ${b('LoanDate')} of every loan of a ${b('Sci-Fi')} book. Do not show Genre.`],
      hints: ['In the Show Table box, add tblBooks, then tblLoans. A join line links them on BookID.', 'Put Title, LoanDate and Genre in the grid: each comes from the table that has it.', 'Type "Sci-Fi" under Genre and untick its Show box.'],
      name: 'qrySciFiLoans',
      def: query('qrySciFiLoans', ['tblBooks', 'tblLoans'], [['Title', 'tblBooks'], ['LoanDate', 'tblLoans'], ['Genre', 'tblBooks', false, '"Sci-Fi"']]),
      referenceSql: "SELECT b.Title, l.LoanDate FROM tblBooks b JOIN tblLoans l ON l.BookID = b.BookID WHERE b.Genre = 'Sci-Fi' COLLATE NOCASE",
      shows: ['Title', 'LoanDate'],
      criterionText: 'qrySciFiLoans shows the Title and LoanDate of every loan of a Sci-Fi book.',
      walkthrough: [
        ...newQuery(['tblBooks', 'tblLoans']),
        ...fieldSteps(['Title', 'LoanDate', 'Genre']),
        criteria(2, '"Sci-Fi"', 'In the **Criteria** row under **Genre**, type the genre in quotation marks.'),
        untickShow(2, 'Genre'),
        ...saveNew('Query Name', 'qrySciFiLoans'),
        checkStep(),
      ],
    },
    {
      title: 'Queries across linked tables: on your own',
      intro: ['Exam tasks often need all three tables: who has which book?'],
      steps: [
        `Create a query on ${b('tblMembers')}, ${b('tblLoans')} and ${b('tblBooks')}.`,
        `Show the ${b('Surname')} of each ${b('Year 11')} member who has a book that has ${b('not been returned')}, and the ${b('Title')} of that book.`,
        'Show only Surname and Title.',
      ],
      hints: ['Add all three tables: tblLoans sits in the middle, linked to both.', 'Put Surname, Title, Year and Returned in the grid.', 'Type 11 under Year and No under Returned on the same Criteria row, and untick both Show boxes.'],
      name: 'qryYear11OnLoan',
      def: query('qryYear11OnLoan', ['tblMembers', 'tblLoans', 'tblBooks'], [['Surname', 'tblMembers'], ['Title', 'tblBooks'], ['Year', 'tblMembers', false, '11'], ['Returned', 'tblLoans', false, 'No']]),
      referenceSql: 'SELECT m.Surname, b.Title FROM tblMembers m JOIN tblLoans l ON l.MemberID = m.MemberID JOIN tblBooks b ON b.BookID = l.BookID WHERE m.Year = 11 AND l.Returned = 0',
      shows: ['Surname', 'Title'],
      criterionText: 'qryYear11OnLoan shows the Year 11 members with a book not returned, and the book\'s title.',
    },
  ],
  [
    {
      title: 'Search within results: walkthrough',
      intro: [`${b('qryInStockBooks')} is already saved: it lists the books in stock. A new query can be built on a saved query, to search inside its results.`],
      steps: [`Create a query on the saved query ${b('qryInStockBooks')}.`, `Show the ${b('Title')} and ${b('Price')} of the in-stock ${b('Fantasy')} books. Do not show Genre.`],
      hints: ['In the Show Table box, click the Queries tab and add qryInStockBooks.', 'Put Title, Price and Genre in the grid.', 'Type "Fantasy" under Genre and untick its Show box.'],
      start: { ...LIB, savedQueries: [IN_STOCK] },
      name: 'qryInStockFantasy',
      def: query('qryInStockFantasy', ['qryInStockBooks'], [['Title', 'qryInStockBooks'], ['Price', 'qryInStockBooks'], ['Genre', 'qryInStockBooks', false, '"Fantasy"']]),
      referenceSql: "SELECT Title, Price FROM tblBooks WHERE InStock = -1 AND Genre = 'Fantasy' COLLATE NOCASE",
      shows: ['Title', 'Price'],
      criterionText: 'qryInStockFantasy shows the Title and Price of the in-stock Fantasy books.',
      walkthrough: [
        ...newQuery(['qryInStockBooks'], { queries: true }),
        ...fieldSteps(['Title', 'Price', 'Genre']),
        criteria(2, '"Fantasy"', 'In the **Criteria** row under **Genre**, type the genre in quotation marks.'),
        untickShow(2, 'Genre'),
        ...saveNew('Query Name', 'qryInStockFantasy'),
        checkStep(),
      ],
    },
    {
      title: 'Search within results: on your own',
      intro: [`${b('qryYear13')} is already saved: it lists the Year 13 members.`],
      steps: [`Create a query on ${b('qryYear13')}.`, `Show the ${b('FirstName')}, ${b('Surname')} and ${b('Email')} of the Year 13 members whose surname begins with ${b('L')}.`],
      hints: ['Add qryYear13 from the Queries tab of the Show Table box.', 'Begins with L is a wildcard search: Like "L*".', 'Type Like "L*" under Surname.'],
      start: { ...LIB, savedQueries: [YEAR_13] },
      name: 'qryYear13L',
      def: query('qryYear13L', ['qryYear13'], [['FirstName', 'qryYear13'], ['Surname', 'qryYear13', true, 'Like "L*"'], ['Email', 'qryYear13']]),
      referenceSql: "SELECT FirstName, Surname, Email FROM tblMembers WHERE Year = 13 AND Surname LIKE 'L%'",
      shows: ['FirstName', 'Surname', 'Email'],
      criterionText: 'qryYear13L shows the Year 13 members whose surname begins with L.',
    },
  ],
]

UNITS[2].lessons = QUERY_LESSONS.flatMap(([w, o]) => [queryLesson(w, 1), queryLesson(o, 2)])

// ---- forms and reports ----------------------------------------------------------------------------------

const DATE_ANY = ['=Date()', '=Now()']

UNITS[3].lessons = [
  {
    title: 'Title, header and automatic date: walkthrough',
    bodyHtml: [
      PART1,
      p(`The ${b('Form Header')} is the band at the top of a form. It is where the form's title goes, and anything else that is the same for every record.`),
      p(`A text box whose ${b('Control Source')} is ${b('=Date()')} shows today's date, and changes by itself every day. ${b('=Now()')} shows the time as well.`),
      SHOW_ME,
      ol([
        `Open ${b('frmBooks')} in Design view.`,
        `Change the title in the Form Header to ${b('Library books')}.`,
        `Add a text box to the Form Header whose Control Source is ${b('=Date()')}.`,
        `Save the form, then press ${b('Check')}.`,
      ]),
    ].join(''),
    hints: [
      'Right-click frmBooks in the Navigation Pane and choose Design View.',
      'Click the title label, then change its Caption in the Property Sheet.',
      'Click the Form Header bar, then Text Box on the ribbon. Type =Date() in its Control Source. Save before you press Check.',
    ],
    start: { ...LIB, forms: [BOOKS_FORM] },
    criteria: [
      { id: 'title', text: 'The Form Header of frmBooks has the title Library books.', checks: [{ kind: 'form', form: 'frmBooks', source: 'tblBooks', captions: [{ text: 'Library books', section: 'header' }] }] },
      { id: 'date', text: 'The Form Header shows a date that updates by itself.', checks: [{ kind: 'form', form: 'frmBooks', source: 'tblBooks', expressions: [{ anyOf: DATE_ANY, section: 'header' }] }] },
    ],
    answer: (m) => {
      const f = form(m, 'frmBooks')
      f.header.controls.find((c) => c.kind === 'label')!.caption = 'Library books'
      f.header.controls.push({ id: 'today', kind: 'textbox', name: 'txtToday', source: '=Date()', rect: { x: 300, y: 8, w: 100, h: 24 } })
    },
    walkthrough: [
      ...openDesign('frmBooks'),
      { id: 'select-title', target: designControl('Auto_Header0'), text: 'Click the title label in the **Form Header**.', missing: 'Open **frmBooks** in Design View.' },
      sheetBox('caption', 'Caption', 'Library books', 'In the Property Sheet, type the new title in **Caption**.'),
      sectionBar('header-bar', 'Form Header', 'Click the **Form Header** bar, so the new text box goes into the header.', 'Open **frmBooks** in Design View.'),
      { id: 'add-text-box', target: ribbonButton('Text Box'), text: 'Click **Text Box** on the ribbon.', missing: 'Click the **Form Design** tab on the ribbon first.' },
      sheetBox('control-source', 'Control Source', '=Date()', 'In the Property Sheet, type **=Date()** in **Control Source**: today\'s date.'),
      ...saveExisting('the form'),
      checkStep(),
    ],
  },
  {
    title: 'Title, header and automatic date: on your own',
    bodyHtml: [
      PART2,
      p(`${b('frmMembers')} still has its name as its title.`),
      ol([
        `Give ${b('frmMembers')} the title ${b('Library members')} in its Form Header.`,
        `Add a date to the Form Header that updates by itself every day.`,
        `Save the form, then press ${b('Check')}.`,
      ]),
    ].join(''),
    hints: ['Open frmMembers in Design view.', 'The title is a label: change its Caption.', 'A text box with the Control Source =Date() or =Now() shows a date that updates by itself.'],
    start: { ...LIB, forms: [MEMBERS_FORM] },
    criteria: [
      { id: 'title', text: 'The Form Header of frmMembers has the title Library members.', checks: [{ kind: 'form', form: 'frmMembers', source: 'tblMembers', captions: [{ text: 'Library members', section: 'header' }] }] },
      { id: 'date', text: 'The Form Header shows a date that updates by itself.', checks: [{ kind: 'form', form: 'frmMembers', source: 'tblMembers', expressions: [{ anyOf: DATE_ANY, section: 'header' }] }] },
    ],
    answer: (m) => {
      const f = form(m, 'frmMembers')
      f.header.controls.find((c) => c.kind === 'label')!.caption = 'Library members'
      f.header.controls.push({ id: 'today', kind: 'textbox', name: 'txtToday', source: '=Now()', rect: { x: 300, y: 8, w: 140, h: 24 } })
    },
  },
]

const deleteControl = (id: string, name: string, text: string): TourStep[] => [
  { id: `select-${id}`, target: designControl(name), text, missing: 'Switch the report to **Design View** (Home tab, View).' },
  { id: `delete-${id}`, target: ribbonButton('Delete'), text: 'Click **Delete** on the ribbon.', missing: 'Click the **Report Design** tab on the ribbon first.' },
]

UNITS[4].lessons = [
  {
    title: 'Titles, headers and footers: walkthrough',
    bodyHtml: [
      PART1,
      p(`The ${b('Report Header')} prints once, at the top: the title goes there. The ${b('Page Footer')} prints at the bottom of every page. The Report Wizard puts the date and page numbers in a report; an exam task may ask you to remove them and put something else in the footer.`),
      SHOW_ME,
      ol([
        `Open ${b('rptBooks')} in Design view.`,
        `Change the title to ${b('Library book list')}.`,
        `Delete the date (in the Report Header and in the Page Footer) and the page numbers.`,
        `Add a label to the Page Footer that says ${b('Prepared by the library team')}.`,
        `Save the report, then press ${b('Check')}.`,
      ]),
    ].join(''),
    hints: [
      'Right-click rptBooks in the Navigation Pane and choose Design View.',
      'Click a control to select it: change a label in Caption, or remove a control with Delete.',
      'Click the Page Footer bar, then Label on the ribbon, and type the words in its Caption. Save before you press Check.',
    ],
    start: { ...LIB, reports: [BOOKS_REPORT] },
    criteria: [
      { id: 'title', text: 'The title of rptBooks is Library book list.', checks: [{ kind: 'report', report: 'rptBooks', source: 'tblBooks', titleText: 'Library book list' }] },
      { id: 'no-date-pages', text: 'The report prints no date and no page numbers.', checks: [{ kind: 'report', report: 'rptBooks', source: 'tblBooks', pageFooter: { noDate: true, noPageNumbers: true } }] },
      { id: 'footer', text: 'The Page Footer says Prepared by the library team.', checks: [{ kind: 'report', report: 'rptBooks', source: 'tblBooks', pageFooter: { texts: ['Prepared by the library team'] } }] },
    ],
    answer: (m) => {
      const r = report(m, 'rptBooks')
      r.reportHeader.controls = r.reportHeader.controls.filter((c) => c.source !== '=Date()')
      r.reportHeader.controls.find((c) => c.kind === 'label')!.caption = 'Library book list'
      r.pageFooter.controls = [{ id: 'by', kind: 'label', name: 'lblBy', caption: 'Prepared by the library team', rect: { x: 0, y: 6, w: 260, h: 20 } }]
    },
    walkthrough: [
      ...openDesign('rptBooks'),
      { id: 'select-title', target: designControl('lblReportTitle'), text: 'Click the title label in the **Report Header**.', missing: 'Open **rptBooks** in Design View.' },
      sheetBox('title-caption', 'Caption', 'Library book list', 'In the Property Sheet, type the new title in **Caption**.'),
      ...deleteControl('report-date', 'txtReportDate', 'Click the date box, **=Date()**, at the right of the Report Header.'),
      ...deleteControl('footer-date', 'txtNow', 'Click the **=Now()** box at the left of the Page Footer.'),
      ...deleteControl('page-numbers', 'txtPage', 'Click the page number box at the right of the Page Footer.'),
      sectionBar('footer-bar', 'Page Footer', 'Click the **Page Footer** bar, so the new label goes into the footer.', 'Open **rptBooks** in Design View.'),
      { id: 'add-label', target: ribbonButton('Label'), text: 'Click **Label** on the ribbon.', missing: 'Click the **Report Design** tab on the ribbon first.' },
      sheetBox('footer-caption', 'Caption', 'Prepared by the library team', 'In the Property Sheet, type the words in **Caption**.'),
      ...saveExisting('the report'),
      checkStep(),
    ],
  },
  {
    title: 'Titles, headers and footers: on your own',
    bodyHtml: [
      PART2,
      p(`${b('rptMembers')} was made with the Report Wizard.`),
      ol([
        `Give ${b('rptMembers')} the title ${b('Library members')}.`,
        `Remove the date and the page numbers from the report.`,
        `Put the words ${b("St Mark's School Library")} in the Page Footer.`,
        `Save the report, then press ${b('Check')}.`,
      ]),
    ].join(''),
    hints: ['Open rptMembers in Design view.', 'The date is in two places: the Report Header and the Page Footer.', 'Add a label in the Page Footer for the words, and save before you press Check.'],
    start: { ...LIB, reports: [MEMBERS_REPORT] },
    criteria: [
      { id: 'title', text: 'The title of rptMembers is Library members.', checks: [{ kind: 'report', report: 'rptMembers', source: 'tblMembers', titleText: 'Library members' }] },
      { id: 'no-date-pages', text: 'The report prints no date and no page numbers.', checks: [{ kind: 'report', report: 'rptMembers', source: 'tblMembers', pageFooter: { noDate: true, noPageNumbers: true } }] },
      { id: 'footer', text: "The Page Footer says St Mark's School Library.", checks: [{ kind: 'report', report: 'rptMembers', source: 'tblMembers', pageFooter: { texts: ["St Mark's School Library"] } }] },
    ],
    answer: (m) => {
      const r = report(m, 'rptMembers')
      r.reportHeader.controls = r.reportHeader.controls.filter((c) => c.source !== '=Date()')
      r.reportHeader.controls.find((c) => c.kind === 'label')!.caption = 'Library members'
      r.pageFooter.controls = [{ id: 'school', kind: 'label', name: 'lblSchool', caption: "St Mark's School Library", rect: { x: 0, y: 6, w: 260, h: 20 } }]
    },
  },
  {
    title: 'No truncation, one page: walkthrough',
    bodyHtml: [
      PART1,
      p(`A report must fit the page: nothing may run past the right-hand edge, or it is cut off or spills onto extra pages. ${b('rptAllBooks')} shows every field of tblBooks, and it is too wide for a portrait page.`),
      p(`Turning the page to ${b('Landscape')} gives it more width. Print Preview shows whether it now fits.`),
      SHOW_ME,
      ol([`Open ${b('rptAllBooks')} in Design view.`, `On the ${b('Page Setup')} tab, choose ${b('Landscape')}.`, `Save the report, then press ${b('Check')}.`]),
    ].join(''),
    hints: [
      'Right-click rptAllBooks in the Navigation Pane and choose Design View. A warning shows it is wider than the page.',
      'The Page Setup tab of the ribbon has Portrait and Landscape.',
      'Choose Landscape, then save before you press Check.',
    ],
    start: { ...LIB, reports: [WIDE_REPORT] },
    criteria: [{ id: 'fits', text: 'rptAllBooks fits the width of the page.', checks: [{ kind: 'report', report: 'rptAllBooks', source: 'tblBooks', fitsPage: true }] }],
    answer: (m) => {
      report(m, 'rptAllBooks').page.orientation = 'landscape'
    },
    walkthrough: [
      ...openDesign('rptAllBooks'),
      { id: 'page-setup', target: ribbonTab('Page Setup'), text: 'Click the **Page Setup** tab on the ribbon.' },
      { id: 'landscape', target: ribbonButton('Landscape'), text: 'Click **Landscape**: the page turns on its side and is wider.', missing: 'Click the **Page Setup** tab on the ribbon first.' },
      ...saveExisting('the report'),
      checkStep(),
    ],
  },
  {
    title: 'No truncation, one page: on your own',
    bodyHtml: [
      PART2,
      p(`In ${b('rptBookTitles')} the box for the book's Title has been made far too wide: it runs past the edge of the page.`),
      ol([`Fix ${b('rptBookTitles')} so that every control fits the page, but keep it portrait.`, 'Check in Print Preview that no title is cut off.', `Save the report, then press ${b('Check')}.`]),
    ].join(''),
    hints: [
      'Open rptBookTitles in Design view and click the Title box in the Detail band.',
      'Make it narrower: drag its right edge, or change its Width in the Property Sheet.',
      'The widest book title needs about 250 pixels. Save before you press Check.',
    ],
    start: { ...LIB, reports: [LONG_TITLE_REPORT] },
    criteria: [{ id: 'fits', text: 'rptBookTitles fits the width of a portrait page.', checks: [{ kind: 'report', report: 'rptBookTitles', source: 'tblBooks', fitsPage: true, orientation: 'portrait' }] }],
    answer: (m) => {
      report(m, 'rptBookTitles').detail.controls.find((c) => c.source === 'Title')!.rect.w = 300
    },
  },
]

// ---- running the authoring tools ----------------------------------------------------------------------

class SeedError extends Error {}

export async function seedCourseLessons(root: string, opts: { replace?: boolean } = {}): Promise<{ units: string[]; lessons: string[] }> {
  const tsx = path.join(REPO, 'node_modules/.bin/tsx')
  const transport = new StdioClientTransport({
    command: tsx,
    args: [path.join(REPO, 'mcp/server.ts'), '--root', root],
    cwd: REPO,
    stderr: 'pipe',
    env: { ...process.env, LESSON_ROOT: '' } as Record<string, string>,
  })
  const client = new Client({ name: 'seed-course-lessons', version: '1.0.0' })
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Data> => {
    const r = await client.callTool({ name, arguments: args })
    if (r.isError) throw new SeedError(`${name} ${JSON.stringify(args).slice(0, 120)} was refused: ${JSON.stringify(r.structuredContent ?? r.content, null, 2)}`)
    return r.structuredContent
  }
  await client.connect(transport)
  const units: string[] = []
  const lessons: string[] = []
  try {
    const existing = (await call('list_units')).units as { id: string; title: string }[]
    for (const u of UNITS) {
      const found = existing.find((x) => x.title === u.title)
      if (found) {
        if (!opts.replace) throw new SeedError(`The unit "${u.title}" already exists under ${root}. Run with --replace to remove it and seed it again.`)
        const dir = path.join(root, 'content', 'units', found.id)
        if (existsSync(dir)) rmSync(dir, { recursive: true })
      }
    }
    for (const u of UNITS) {
      const unit = await call('create_unit', { title: u.title, summary: u.summary })
      units.push(unit.unitId)
      for (const l of u.lessons) {
        const lesson = await call('create_lesson', { unitId: unit.unitId, title: l.title })
        const id = lesson.lessonId as string
        await call('update_lesson', { lessonId: id, bodyHtml: l.bodyHtml, hints: l.hints })
        if (l.walkthrough) await call('set_walkthrough', { lessonId: id, steps: l.walkthrough })
        await call('set_exercise_start', { lessonId: id, ...l.start })
        await call('set_success_criteria', { lessonId: id, criteria: l.criteria })
        const start = await call('get_start_workspace', { lessonId: id, includeData: true })
        const model = structuredClone(start.model) as DatabaseModel
        const data = structuredClone(start.data) as Dataset
        l.answer(model, data)
        await call('set_example_solution', { lessonId: id, model, data })
        const validated = await call('validate_lesson', { lessonId: id })
        if (!validated.report.ok) throw new SeedError(`validate_lesson found problems in "${l.title}": ${JSON.stringify(validated.report, null, 2)}`)
        await call('publish_lesson', { lessonId: id })
        lessons.push(id)
      }
      await call('publish_unit', { unitId: unit.unitId })
    }
    return { units, lessons }
  } finally {
    await client.close()
  }
}

