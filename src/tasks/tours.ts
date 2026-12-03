// Walkthrough ("Show me") steps for the built-in tasks. Plain data: see src/tour/types.ts and
// docs/superpowers/plans/2026-12-02-spotlight-tour-authoring.md. A task that carries its own `tour`
// (a lesson, later) uses that; otherwise the steps here, found by task id, are used.
import type { TourCondition, TourStep, TourTarget } from '../tour/types'
import type { TaskDef } from './types'

// ---- targets used by several walkthroughs ------------------------------------------------------

const ribbon: TourTarget = { role: 'region', name: 'Ribbon' }
const ribbonTab = (name: string): TourTarget => ({ role: 'tab', name, within: ribbon })
const ribbonButton = (name: string): TourTarget => ({ role: 'button', name, within: ribbon })
const navItem = (name: string): TourTarget => ({ role: 'listitem', name, within: { role: 'navigation', name: 'Navigation Pane' } })
const checkButton: TourTarget = { role: 'button', name: 'Check', within: { role: 'complementary', name: 'Task sidebar' } }

const selected = (target: TourTarget): TourCondition => ({ target, is: 'selected' })
const visible = (target: TourTarget): TourCondition => ({ target, is: 'visible' })

/** The first screen of every walkthrough (added by the sidebar): says it is a practice copy. */
export const PRACTICE_INTRO: TourStep = {
  id: 'practice-copy',
  text:
    'This walkthrough works on a **practice copy** of your work. When it ends, everything done in it is undone and your work is back as it was. '
    + 'Nothing here is saved, counted as a Check or used up as a hint.',
  advance: { on: 'next' },
}

const CHECK_STEP: TourStep = {
  id: 'check',
  target: checkButton,
  text: 'Press **Check** to see whether the practice copy is right. This Check is not recorded.',
  missing: 'Open the task sidebar on the right (the « button), then press **Check**.',
}

// ---- table design ------------------------------------------------------------------------------

const fieldsGrid: TourTarget = { role: 'grid', name: 'Fields of', match: 'prefix' }
const fieldNameBox = (nth: number): TourTarget => ({ role: 'textbox', name: 'Field Name', nth, within: fieldsGrid })
const dataTypeBox = (nth: number): TourTarget => ({ role: 'combobox', name: 'Data Type', nth, within: fieldsGrid })
const rowSelector = (nth: number): TourTarget => ({ role: 'rowheader', nth, within: fieldsGrid })

const saveAsBox = (label: string): TourTarget => ({ role: 'textbox', name: label, within: { role: 'dialog', name: 'Save As' } })
const saveAsOk: TourTarget = { role: 'button', name: 'OK', within: { role: 'dialog', name: 'Save As' } }

/** File → Save, then the Save As box: for a table or query that has not been saved yet. */
function saveNew(label: string, name: string): TourStep[] {
  return [
    {
      id: 'file-tab',
      target: ribbonTab('File'),
      text: 'Click the **File** tab to find Save.',
      skipIf: visible(saveAsBox(label)),
    },
    {
      id: 'save',
      target: ribbonButton('Save'),
      text: 'Click **Save**. (The keys Ctrl and S do the same.)',
      skipIf: visible(saveAsBox(label)),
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
    { id: 'ok', target: saveAsOk, text: 'Click **OK**.' },
  ]
}

/** File → Save for something that already has a name (no box asks for one). */
const saveExisting = (what: string): TourStep[] => [
  { id: 'file-tab', target: ribbonTab('File'), text: 'Click the **File** tab to find Save.' },
  {
    id: 'save',
    target: ribbonButton('Save'),
    text: `Click **Save**, so that the change to ${what} is kept. (The keys Ctrl and S do the same.) Check only sees what has been saved.`,
    missing: 'Click the **File** tab on the ribbon to find Save.',
  },
]

// ---- the walkthroughs --------------------------------------------------------------------------

/** Task 2: set the primary key of tblLoans. */
const t02: TourStep[] = [
  {
    id: 'right-click-table',
    target: navItem('tblLoans'),
    text: 'Right-click **tblLoans** in the Navigation Pane on the left.',
    advance: { on: 'rightClick' },
    missing: 'Open the **Tables** group in the Navigation Pane (click its heading) to see **tblLoans**.',
  },
  {
    id: 'design-view',
    target: { role: 'menuitem', name: 'Design View' },
    text: 'Choose **Design View** from the menu.',
    missing: 'Right-click **tblLoans** in the Navigation Pane to open its menu.',
  },
  {
    id: 'select-loanid',
    target: rowSelector(0),
    text: 'Click the small grey box to the left of **LoanID**, to select that whole row.',
    missing: 'The design of **tblLoans** is not open. Right-click **tblLoans** in the Navigation Pane and choose **Design View**.',
  },
  {
    id: 'primary-key',
    target: ribbonButton('Primary Key'),
    text: 'Click **Primary Key** on the ribbon.',
    missing: 'Click the **Table Design** tab at the top of the ribbon first.',
  },
  ...saveExisting('tblLoans'),
  { ...CHECK_STEP, text: 'A key symbol is saved next to **LoanID**. Press **Check** to see whether the practice copy is right. This Check is not recorded.' },
]

/** One more field of tblAuthors on row `nth`: its name, its type and (for Short Text) its size. */
function authorField(nth: number, name: string, type: string, size?: string): TourStep[] {
  const key = name.toLowerCase()
  const steps: TourStep[] = [
    {
      id: `${key}-name`,
      target: fieldNameBox(nth),
      text: 'Click the next empty **Field Name** box, type the name, then press Tab.',
      typed: name,
      advance: { on: 'when', condition: visible(dataTypeBox(nth)) },
    },
    {
      id: `${key}-type`,
      target: dataTypeBox(nth),
      text: `Make sure **Data Type** says **${type}** (choose it if it does not).`,
      advance: { on: 'when', condition: { target: dataTypeBox(nth), is: { value: type } } },
    },
  ]
  if (size) {
    steps.push({
      id: `${key}-size`,
      target: { role: 'textbox', name: 'Field Size', within: { role: 'region', name: 'Field Properties' } },
      text: 'Set **Field Size** in the lower half of the window.',
      typed: size,
      advance: { on: 'input', equals: size },
      missing: `Click in the **${name}** row of the grid, so that its properties show below.`,
    })
  }
  return steps
}

/** Task 7: create tblAuthors in Design view. */
const t07: TourStep[] = [
  {
    id: 'create-tab',
    target: ribbonTab('Create'),
    text: 'Click the **Create** tab on the ribbon.',
    skipIf: selected(ribbonTab('Create')),
  },
  {
    id: 'table-design',
    target: ribbonButton('Table Design'),
    text: 'Click **Table Design**. A new table opens in Design view.',
    missing: 'Click the **Create** tab on the ribbon first.',
  },
  {
    id: 'first-field',
    target: fieldNameBox(0),
    text: 'Click the first **Field Name** box, type the name of the first field, then press Tab.',
    typed: 'AuthorID',
    // The Data Type box appears once the name has been entered (Tab), which is the moment to move on.
    advance: { on: 'when', condition: visible(dataTypeBox(0)) },
    missing: 'Click **Create**, then **Table Design**, to open a new table.',
  },
  {
    id: 'first-type',
    target: dataTypeBox(0),
    text: 'In the **Data Type** box beside it, choose **AutoNumber**.',
    advance: { on: 'when', condition: { target: dataTypeBox(0), is: { value: 'AutoNumber' } } },
  },
  {
    id: 'select-row',
    target: rowSelector(0),
    text: 'Click the small grey box to the left of **AuthorID**, to select that row.',
  },
  {
    id: 'primary-key',
    target: ribbonButton('Primary Key'),
    text: 'Click **Primary Key** on the ribbon.',
    missing: 'Click the **Table Design** tab at the top of the ribbon first.',
  },
  ...authorField(1, 'AuthorName', 'Short Text', '50'),
  ...authorField(2, 'Country', 'Short Text', '30'),
  ...authorField(3, 'Born', 'Date/Time'),
  ...saveNew('Table Name', 'tblAuthors'),
  CHECK_STEP,
]

// ---- opening things ----------------------------------------------------------------------------

const openGroupHint = (name: string) => `Open its group in the Navigation Pane (click the group heading) to see **${name}**.`

/** Right-click a table, then Design View. */
const openDesign = (table: string): TourStep[] => [
  {
    id: 'right-click-table',
    target: navItem(table),
    text: `Right-click **${table}** in the Navigation Pane on the left.`,
    advance: { on: 'rightClick' },
    missing: openGroupHint(table),
  },
  {
    id: 'design-view',
    target: { role: 'menuitem', name: 'Design View' },
    text: 'Choose **Design View** from the menu.',
    missing: `Right-click **${table}** in the Navigation Pane to open its menu.`,
  },
]

const properties: TourTarget = { role: 'region', name: 'Field Properties' }
const property = (role: 'textbox' | 'combobox', name: string): TourTarget => ({ role, name, within: properties })
const designMissing = (table: string) => `The design of **${table}** is not open. Right-click it in the Navigation Pane and choose **Design View**.`

/** Click a field's name, which shows that field's properties below. */
const chooseField = (table: string, nth: number, name: string): TourStep => ({
  id: 'choose-field',
  target: fieldNameBox(nth),
  text: `Click the **${name}** field, so that its properties show in the lower half of the window.`,
  missing: designMissing(table),
})

/** Type into a property box. */
const typeProperty = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: property('textbox', name),
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: 'Click the field in the grid again, so that its properties show below.',
})

/** Choose from a property's drop-down list. */
const pickProperty = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: property('combobox', name),
  text,
  advance: { on: 'when', condition: { target: property('combobox', name), is: { value } } },
  missing: 'Click the field in the grid again, and the **Lookup** tab below, to see this property.',
})

// ---- datasheet ---------------------------------------------------------------------------------

const newRecordCell = (nth: number): TourTarget => ({ role: 'gridcell', nth, within: { tour: 'new-record' } })

interface Member {
  first: string
  surname: string
  year: string
  email: string
}

/** One new record typed on the blank row of tblMembers (MemberID, FirstName, Surname, Year, Email). */
function addMember(m: Member): TourStep[] {
  const key = m.first.toLowerCase()
  const cell = (nth: number, name: string, value: string, text: string): TourStep => ({
    id: `${key}-${name.toLowerCase()}`,
    target: newRecordCell(nth),
    text,
    typed: value,
    advance: { on: 'when', condition: { target: newRecordCell(nth), is: { value } } },
    missing: 'Open **tblMembers** in Datasheet view (double-click it in the Navigation Pane).',
  })
  return [
    cell(1, 'FirstName', m.first, `On the blank row at the bottom, click the **FirstName** box, type ${m.first}'s first name, then press Tab.`),
    cell(2, 'Surname', m.surname, 'Type the surname, then press Tab.'),
    cell(3, 'Year', m.year, 'Type the year group, then press Tab.'),
    {
      id: `${key}-email`,
      target: newRecordCell(4),
      text: 'Type the email address.',
      typed: m.email,
      advance: { on: 'when', condition: { target: { role: 'textbox', name: 'Email' }, is: { value: m.email } } },
    },
    {
      id: `${key}-save-record`,
      target: newRecordCell(4),
      text: 'Press **Tab** to save the record. MemberID was filled in for you.',
      advance: { on: 'when', condition: { target: { role: 'textbox', name: 'Email' }, is: 'hidden' } },
    },
  ]
}

const enterMembers = (members: Member[]): TourStep[] => [
  {
    id: 'open-datasheet',
    target: navItem('tblMembers'),
    text: 'Double-click **tblMembers** in the Navigation Pane to open it.',
    advance: { on: 'doubleClick' },
    missing: openGroupHint('tblMembers'),
  },
  ...members.flatMap(addMember),
  CHECK_STEP,
]

// ---- queries -----------------------------------------------------------------------------------

const queryGrid: TourTarget = { role: 'grid', name: 'Query design grid' }
const showTableDialog: TourTarget = { role: 'dialog', name: 'Show Table' }
const fieldBox = (nth: number): TourTarget => ({ role: 'combobox', name: 'Field', nth, within: queryGrid })
const QUERY_MISSING = 'The query is not open. Click **Create**, then **Query Design**.'

/** Create → Query Design, then add tblBooks from the Show Table box. `p` keeps step ids unique. */
const newBooksQuery = (p = ''): TourStep[] => [
  {
    id: `${p}create-tab`,
    target: ribbonTab('Create'),
    text: 'Click the **Create** tab on the ribbon.',
    skipIf: selected(ribbonTab('Create')),
  },
  {
    id: `${p}query-design`,
    target: ribbonButton('Query Design'),
    text: 'Click **Query Design**. A new query opens, with a box for choosing tables.',
    missing: 'Click the **Create** tab on the ribbon first.',
  },
  {
    id: `${p}choose-table`,
    target: { role: 'listbox', name: 'Tables', within: showTableDialog },
    text: 'In the **Show Table** box, click **tblBooks** in the list.',
    advance: { on: 'when', condition: { target: { role: 'listbox', name: 'Tables', within: showTableDialog }, is: { value: 'tblBooks' } } },
    missing: 'On the ribbon, under Query Design, click **Show Table** to open the box again.',
  },
  { id: `${p}add-table`, target: { role: 'button', name: 'Add', within: showTableDialog }, text: 'Click **Add**.' },
  { id: `${p}close-show`, target: { role: 'button', name: 'Close', within: showTableDialog }, text: 'Click **Close**.' },
]

const fieldStep = (nth: number, name: string, p = ''): TourStep => ({
  id: `${p}field-${nth + 1}`,
  target: fieldBox(nth),
  text: `Click the **Field** box in column ${nth + 1} of the grid, and type the field name. Press Tab when you have typed it.`,
  typed: name,
  advance: { on: 'input', equals: name },
  missing: QUERY_MISSING,
})

const fieldSteps = (names: string[], p = ''): TourStep[] => names.map((n, i) => fieldStep(i, n, p))

const cellBox = (row: 'Criteria' | 'or', nth: number): TourTarget => ({ role: 'textbox', name: row, nth, within: queryGrid })

const criteria = (nth: number, value: string, text: string, row: 'Criteria' | 'or' = 'Criteria', p = ''): TourStep => ({
  id: `${p}criteria-${row}-${nth + 1}`,
  target: cellBox(row, nth),
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: QUERY_MISSING,
})

const untickShow = (nth: number, field: string, p = ''): TourStep => ({
  id: `${p}untick-show`,
  target: { role: 'checkbox', name: 'Show', nth, within: queryGrid },
  text: `**${field}** is only used to choose the books, so untick its **Show** box.`,
  advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Show', nth, within: queryGrid }, is: 'unchecked' } },
  missing: QUERY_MISSING,
})

const pickInGrid = (id: string, name: 'Sort' | 'Total', nth: number, value: string, text: string): TourStep => ({
  id,
  target: { role: 'combobox', name, nth, within: queryGrid },
  text,
  advance: { on: 'when', condition: { target: { role: 'combobox', name, nth, within: queryGrid }, is: { value } } },
  missing: QUERY_MISSING,
})

const saveQuery = (name: string, p = ''): TourStep[] => saveNew('Query Name', name).map((s) => ({ ...s, id: `${p}${s.id}` }))

// ---- wizards -----------------------------------------------------------------------------------

type Wizard = 'Form Wizard' | 'Report Wizard'

const wizardSteps = (wizard: Wizard, source: string, fields: string[]) => {
  const box: TourTarget = { role: 'dialog', name: wizard }
  const missing = `Click **Create** on the ribbon, then **${wizard}**.`
  const choose: TourStep[] = [
    { id: 'create-tab', target: ribbonTab('Create'), text: 'Click the **Create** tab on the ribbon.', skipIf: selected(ribbonTab('Create')) },
    { id: 'open-wizard', target: ribbonButton(wizard), text: `Click **${wizard}**.`, missing: 'Click the **Create** tab on the ribbon first.' },
    {
      id: 'source',
      target: { role: 'combobox', name: 'Tables/Queries', within: box },
      text: `In **Tables/Queries**, choose **${source}**.`,
      advance: { on: 'when', condition: { target: { role: 'combobox', name: 'Tables/Queries', within: box }, is: { value: source } } },
      missing,
    },
    ...fields.map((f): TourStep => ({
      id: `add-${f.toLowerCase()}`,
      target: { role: 'option', name: f, within: { role: 'listbox', name: 'Available Fields', within: box } },
      text: `Double-click **${f}** to move it to Selected Fields.`,
      advance: { on: 'doubleClick' },
      missing,
    })),
  ]
  const pick = (id: string, name: string, value: string, text: string): TourStep => ({
    id,
    target: { role: 'combobox', name, within: box },
    text,
    advance: { on: 'when', condition: { target: { role: 'combobox', name, within: box }, is: { value } } },
    missing,
  })
  const tick = (id: string, role: 'checkbox' | 'radio', name: string, text: string): TourStep => ({
    id,
    target: { role, name, within: box },
    text,
    advance: { on: 'when', condition: { target: { role, name, within: box }, is: 'checked' } },
    missing,
  })
  const title = (name: string, value: string): TourStep => ({
    id: 'title',
    target: { role: 'textbox', name, within: box },
    text: 'Type the title.',
    typed: value,
    advance: { on: 'input', equals: value },
    missing,
  })
  const button = (id: string, name: string, text: string): TourStep => ({ id, target: { role: 'button', name, within: box }, text, missing })
  return { choose, pick, tick, title, button }
}

/** Home → View → a view of the open form or report. */
const switchView = (p: string, view: 'Design View' | 'Form View'): TourStep[] => [
  { id: `${p}home-tab`, target: ribbonTab('Home'), text: 'Click the **Home** tab.', skipIf: selected(ribbonTab('Home')) },
  { id: `${p}view-button`, target: ribbonButton('View'), text: 'Click **View**.', missing: 'Click the **Home** tab on the ribbon first.' },
  { id: `${p}view-item`, target: { role: 'menuitem', name: view }, text: `Choose **${view}**.`, missing: 'Click **View** on the Home tab to open the menu.' },
]

const sheet: TourTarget = { role: 'region', name: 'Property Sheet' }
const sheetBox = (id: string, name: string, value: string, text: string): TourStep => ({
  id,
  target: { role: 'textbox', name, within: sheet },
  text,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: 'Click the control on the design first, so the Property Sheet shows its properties.',
})

const saveDesign = (what: string, p = ''): TourStep[] => saveExisting(what).map((s) => ({ ...s, id: `${p}${s.id}`, text: s.id === 'save' ? `Click **Save**, so that the change to ${what} is kept. (The keys Ctrl and S do the same.)` : s.text }))

// ---- the walkthroughs, tasks 1 to 19 -----------------------------------------------------------

const t01: TourStep[] = enterMembers([
  { first: 'Priya', surname: 'Nair', year: '9', email: 'priya.nair@stmarks.example' },
  { first: 'Daniel', surname: 'Reid', year: '11', email: 'daniel.reid@stmarks.example' },
])

const t03: TourStep[] = [
  ...openDesign('tblMembers'),
  {
    id: 'new-field',
    target: fieldNameBox(4),
    text: 'Click the first empty **Field Name** box, type the name of the new field, then press Tab.',
    typed: 'Email',
    advance: { on: 'when', condition: visible(dataTypeBox(4)) },
    missing: designMissing('tblMembers'),
  },
  {
    id: 'field-size',
    target: property('textbox', 'Field Size'),
    text: 'Check **Data Type** says Short Text, then set **Field Size**. Leave **Required** as No.',
    typed: '50',
    advance: { on: 'input', equals: '50' },
    missing: 'Click in the **Email** row of the grid, so that its properties show below.',
  },
  ...saveExisting('tblMembers'),
  CHECK_STEP,
]

const t04: TourStep[] = [
  ...openDesign('tblBooks'),
  chooseField('tblBooks', 4, 'Price'),
  typeProperty('rule', 'Validation Rule', 'Between 0 And 50', 'In **Validation Rule**, type the rule.'),
  typeProperty('rule-text', 'Validation Text', 'Price must be between £0 and £50', 'In **Validation Text**, type the message exactly as shown, with no full stop.'),
  ...saveExisting('tblBooks'),
  CHECK_STEP,
]

const t05: TourStep[] = [
  ...openDesign('tblMembers'),
  chooseField('tblMembers', 5, 'CardNumber'),
  typeProperty('mask', 'Input Mask', 'LL0000', 'In **Input Mask**, type two L characters (letters) and four zeros (digits).'),
  ...saveExisting('tblMembers'),
  CHECK_STEP,
]

const GENRE_LIST = 'Fantasy;Sci-Fi;Mystery;Biography;History;Cooking;Science;Poetry;Adventure;Romance'

const t06: TourStep[] = [
  ...openDesign('tblBooks'),
  chooseField('tblBooks', 3, 'Genre'),
  { id: 'lookup-tab', target: { role: 'tab', name: 'Lookup', within: properties }, text: 'Click the **Lookup** tab in the lower half.' },
  pickProperty('display-control', 'Display Control', 'Combo Box', 'In **Display Control**, choose **Combo Box**.'),
  pickProperty('source-type', 'Row Source Type', 'Value List', 'In **Row Source Type**, choose **Value List**.'),
  typeProperty('row-source', 'Row Source', GENRE_LIST, 'In **Row Source**, type the ten genres in this order, with semicolons between them.'),
  ...saveExisting('tblBooks'),
  CHECK_STEP,
]

const t08: TourStep[] = enterMembers([
  { first: 'Zainab', surname: 'Malik', year: '7', email: 'zainab.malik@stmarks.example' },
  { first: 'Oliver', surname: 'Grant', year: '13', email: 'oliver.grant@stmarks.example' },
])

const relShow: TourTarget = { role: 'dialog', name: 'Show Table' }
const relEdit: TourTarget = { role: 'dialog', name: 'Edit Relationships' }
const boxField = (table: string, field: string): TourTarget => ({ role: 'listitem', name: field, within: { role: 'list', name: `${table} fields` } })

const addRelTable = (table: string): TourStep => ({
  id: `add-${table}`,
  target: { role: 'option', name: table, within: relShow },
  text: `Double-click **${table}** to add it.`,
  advance: { on: 'doubleClick' },
  missing: 'Click **Show Table** on the ribbon to open the box again.',
})

const link = (from: string, field: string): TourStep[] => [
  {
    id: `drag-${field}`,
    target: boxField(from, field),
    text: `Drag **${field}** from **${from}** and drop it on **${field}** in **tblLoans**.`,
    // An unticked box, so the box of the relationship made just before (still closing) does not count.
    advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: relEdit }, is: 'unchecked' } },
    missing: 'Show all three tables in the Relationships window (use **Show Table** on the ribbon).',
  },
  {
    id: `enforce-${field}`,
    target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: relEdit },
    text: 'Tick **Enforce Referential Integrity**.',
    advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Enforce Referential Integrity', within: relEdit }, is: 'checked' } },
  },
  { id: `create-${field}`, target: { role: 'button', name: 'Create', within: relEdit }, text: 'Click **Create**.' },
]

const t09: TourStep[] = [
  { id: 'tools-tab', target: ribbonTab('Database Tools'), text: 'Click the **Database Tools** tab.', skipIf: selected(ribbonTab('Database Tools')) },
  { id: 'relationships', target: ribbonButton('Relationships'), text: 'Click **Relationships**.', missing: 'Click the **Database Tools** tab first.' },
  addRelTable('tblBooks'),
  addRelTable('tblLoans'),
  addRelTable('tblMembers'),
  { id: 'close-show', target: { role: 'button', name: 'Close', within: relShow }, text: 'Click **Close**.' },
  ...link('tblBooks', 'BookID'),
  ...link('tblMembers', 'MemberID'),
  CHECK_STEP,
]

/** Task 10: the Sci-Fi books query. */
const t10: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Title', 'Author', 'Price', 'Genre']),
  { ...criteria(3, '"Sci-Fi"', 'In the **Criteria** row under **Genre**, type the genre you want, with quotation marks round it. Press Enter when you have typed it.'), id: 'criteria' },
  untickShow(3, 'Genre'),
  ...saveQuery('qrySciFiBooks'),
  CHECK_STEP,
]

const t11: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Title', 'Genre', 'Price', 'InStock']),
  pickInGrid('sort', 'Sort', 0, 'Ascending', 'In the **Sort** row under **Title**, choose **Ascending**.'),
  criteria(2, '>10', 'In the **Criteria** row under **Price**, type the condition for “over £10”.'),
  criteria(3, 'Yes', 'In the same **Criteria** row under **InStock**, type Yes.'),
  untickShow(3, 'InStock'),
  ...saveQuery('qryInStockOver10'),
  CHECK_STEP,
]

const t12: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Title', 'Genre', 'Price']),
  criteria(1, 'Poetry', 'In the **Criteria** row under **Genre**, type the genre.'),
  criteria(2, '<7.50', 'One row lower, in the **or** row under **Price**, type the condition. Different rows mean OR.', 'or'),
  ...saveQuery('qryPoetryOrCheap'),
  CHECK_STEP,
]

const t13: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Title', 'Author', 'Published']),
  criteria(0, 'Like "S*"', 'In the **Criteria** row under **Title**, type the pattern for titles that begin with S.'),
  criteria(2, 'Between #01/01/2000# And #31/12/2009#', 'In the same row under **Published**, type the range of dates.'),
  ...saveQuery('qryTitlesStartingS'),
  CHECK_STEP,
]

const t14: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Title', 'Price']),
  {
    ...fieldStep(2, 'PriceWithVAT: [Price]*1.2'),
    text: 'In the **Field** box of the third column, type the calculated field: its name, a colon, then the calculation. Press Tab.',
  },
  criteria(2, '>18', 'In the **Criteria** row under the calculated field, type the condition.'),
  ...saveQuery('qryPriceWithVAT'),
  CHECK_STEP,
]

const t15: TourStep[] = [
  ...newBooksQuery(),
  ...fieldSteps(['Genre', 'BookID']),
  { id: 'totals', target: ribbonButton('Totals'), text: 'Click **Totals** on the ribbon. A **Total** row appears in the grid.', missing: 'Click the **Query Design** tab on the ribbon first.' },
  pickInGrid('count', 'Total', 1, 'Count', 'In the **Total** row under **BookID**, choose **Count**.'),
  ...saveQuery('qryBooksPerGenre'),
  ...newBooksQuery('second-'),
  ...fieldSteps(['Title', 'Author', 'Price', 'Genre'], 'second-'),
  criteria(3, '[Enter genre]', 'In the **Criteria** row under **Genre**, type the prompt, with square brackets.', 'Criteria', 'second-'),
  untickShow(3, 'Genre', 'second-'),
  ...saveQuery('qryGenreSearch', 'second-'),
  CHECK_STEP,
]

const memberForm = wizardSteps('Form Wizard', 'Table: tblMembers', ['FirstName', 'Surname', 'Year'])

const t16: TourStep[] = [
  ...memberForm.choose,
  { ...memberForm.tick('columnar', 'radio', 'Columnar', 'Make sure **Columnar** is chosen, so the form shows one record at a time.'), skipIf: { target: { role: 'radio', name: 'Columnar' }, is: 'checked' } },
  memberForm.title('What title do you want for your form?', 'Member details'),
  memberForm.button('finish', 'Finish', 'Click **Finish**.'),
  CHECK_STEP,
]

const bookForm = wizardSteps('Form Wizard', 'Table: tblBooks', ['Title', 'Author', 'Genre', 'Price'])
const designControl = (name: string): TourTarget => ({ role: 'option', name })
const formInput = (role: 'textbox' | 'combobox', name: string): TourTarget => ({ role, name })
const newRecord: TourTarget = { role: 'button', name: 'New (blank) record' }
const FORM_VIEW_MISSING = 'Switch the form to **Form View** (Home tab, View).'

const typeInForm = (name: string, label: string, value: string): TourStep => ({
  id: `enter-${label.toLowerCase()}`,
  target: formInput('textbox', name),
  text: `Click the **${label}** box and type it.`,
  typed: value,
  advance: { on: 'input', equals: value },
  missing: FORM_VIEW_MISSING,
})

const t17: TourStep[] = [
  ...bookForm.choose,
  bookForm.title('What title do you want for your form?', 'Add a book'),
  bookForm.button('finish', 'Finish', 'Click **Finish**. The form opens in Form View.'),
  ...switchView('design-', 'Design View'),
  { id: 'select-title', target: designControl('Auto_Header0'), text: 'Click the title label in the Form Header.' },
  sheetBox('font-size', 'Font Size', '20', 'In the Property Sheet, set **Font Size**. The title stays bold.'),
  { id: 'select-price', target: designControl('txtPrice'), text: 'Click the **Price** text box.' },
  { id: 'align-right', target: ribbonButton('Align Right'), text: 'Click **Align Right** on the ribbon.', missing: 'Click the **Form Design** tab on the ribbon first.' },
  ...saveDesign('the form'),
  ...switchView('form-', 'Form View'),
  { id: 'new-record', target: newRecord, text: 'Click the **New (blank) record** button at the bottom of the form.', missing: FORM_VIEW_MISSING },
  typeInForm('txtTitle', 'Title', 'The Clockwork Garden'),
  typeInForm('txtAuthor', 'Author', 'Mina Okafor'),
  {
    id: 'enter-genre',
    target: formInput('combobox', 'cboGenre'),
    text: 'Choose **Sci-Fi** from the **Genre** list.',
    advance: { on: 'when', condition: { target: formInput('combobox', 'cboGenre'), is: { value: 'Sci-Fi' } } },
    missing: FORM_VIEW_MISSING,
  },
  typeInForm('txtPrice', 'Price', '8.99'),
  { id: 'save-record', target: newRecord, text: 'Click **New (blank) record** again. That saves the book you typed.', missing: FORM_VIEW_MISSING },
  CHECK_STEP,
]

const genreReport = wizardSteps('Report Wizard', 'Table: tblBooks', ['Title', 'Author', 'Genre', 'Price'])

const t18: TourStep[] = [
  ...genreReport.choose,
  genreReport.pick('group-field', 'Group by field', 'Genre', 'In **Group by field**, choose **Genre**.'),
  genreReport.button('add-group', 'Add group', 'Click **Add group**.'),
  genreReport.pick('sort', 'Sort field 1', 'Title', 'In **Sort field 1**, choose **Title**.'),
  genreReport.tick('sum', 'checkbox', 'Sum of Price', 'Tick **Sum of Price**: a total for each genre.'),
  genreReport.tick('count', 'checkbox', 'Count rows', 'Tick **Count rows**: this counts the books.'),
  genreReport.title('What title do you want for your report?', 'Books by genre'),
  genreReport.button('finish', 'Finish', 'Keep **Portrait**, then click **Finish**.'),
  CHECK_STEP,
]

const vatReport = wizardSteps('Report Wizard', 'Query: qryExpensive', ['Title', 'Author', 'Genre', 'Price'])
const REPORT_DESIGN_MISSING = 'Switch the report to **Design View** (Home tab, View).'

const t19: TourStep[] = [
  ...vatReport.choose,
  vatReport.pick('sort', 'Sort field 1', 'Title', 'In **Sort field 1**, choose **Title**.'),
  vatReport.tick('landscape', 'radio', 'Landscape', 'Choose **Landscape**.'),
  vatReport.button('finish', 'Finish', 'Click **Finish**. The report opens in Print Preview.'),
  ...switchView('design-', 'Design View'),
  { id: 'detail-section', target: { role: 'button', name: 'Detail' }, text: 'Click the **Detail** section bar, so new controls go into Detail.', missing: REPORT_DESIGN_MISSING },
  { id: 'add-text-box', target: ribbonButton('Text Box'), text: 'Click **Text Box** on the ribbon.', missing: 'Click the **Report Design** tab on the ribbon first.' },
  sheetBox('control-source', 'Control Source', '=[Price]*1.2', 'In the Property Sheet, type the calculation in **Control Source**.'),
  { id: 'page-header', target: { role: 'button', name: 'Page Header' }, text: 'Click the **Page Header** section bar, so the label goes above.', missing: REPORT_DESIGN_MISSING },
  { id: 'add-label', target: ribbonButton('Label'), text: 'Click **Label** on the ribbon.', missing: 'Click the **Report Design** tab on the ribbon first.' },
  sheetBox('caption', 'Caption', 'Price inc VAT', 'In the Property Sheet, type the label’s words in **Caption**.'),
  ...saveDesign('the report'),
  CHECK_STEP,
]

const BUILT_IN: Record<string, TourStep[]> = {
  t01, t02, t03, t04, t05, t06, t07, t08, t09, t10, t11, t12, t13, t14, t15, t16, t17, t18, t19,
}

/** The walkthrough for a task, if it has one: its own, else the built-in one for its id. */
export function tourFor(task: Pick<TaskDef, 'id' | 'tour'>): TourStep[] | null {
  const steps = task.tour ?? BUILT_IN[task.id]
  return steps && steps.length > 0 ? steps : null
}
