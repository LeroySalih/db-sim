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
  {
    id: 'other-fields',
    target: fieldsGrid,
    text:
      'Add the other three fields on the next rows: **AuthorName** (Short Text), **Country** (Short Text) and **Born** (Date/Time). '
      + 'For each Short Text field, click its row and set **Field Size** in the box below (50 for AuthorName, 30 for Country). Press **Next** when all four fields are there.',
    advance: { on: 'next' },
  },
  ...saveNew('Table Name', 'tblAuthors'),
  CHECK_STEP,
]

const queryGrid: TourTarget = { role: 'grid', name: 'Query design grid' }
const showTableDialog: TourTarget = { role: 'dialog', name: 'Show Table' }
const fieldBox = (nth: number): TourTarget => ({ role: 'combobox', name: 'Field', nth, within: queryGrid })

const fieldStep = (nth: number, name: string): TourStep => ({
  id: `field-${nth + 1}`,
  target: fieldBox(nth),
  text: `Click the **Field** box in column ${nth + 1} of the grid, and type the field name. Press Tab when you have typed it.`,
  typed: name,
  advance: { on: 'input', equals: name },
  missing: 'The query is not open. Click **Create**, then **Query Design**.',
})

/** Task 10: the Sci-Fi books query. */
const t10: TourStep[] = [
  {
    id: 'create-tab',
    target: ribbonTab('Create'),
    text: 'Click the **Create** tab on the ribbon.',
    skipIf: selected(ribbonTab('Create')),
  },
  {
    id: 'query-design',
    target: ribbonButton('Query Design'),
    text: 'Click **Query Design**. A new query opens, with a box for choosing tables.',
    missing: 'Click the **Create** tab on the ribbon first.',
  },
  {
    id: 'choose-table',
    target: { role: 'listbox', name: 'Tables', within: showTableDialog },
    text: 'In the **Show Table** box, click **tblBooks** in the list.',
    advance: { on: 'when', condition: { target: { role: 'listbox', name: 'Tables', within: showTableDialog }, is: { value: 'tblBooks' } } },
    missing: 'On the ribbon, under Query Design, click **Show Table** to open the box again.',
  },
  { id: 'add-table', target: { role: 'button', name: 'Add', within: showTableDialog }, text: 'Click **Add**.' },
  { id: 'close-show', target: { role: 'button', name: 'Close', within: showTableDialog }, text: 'Click **Close**.' },
  fieldStep(0, 'Title'),
  fieldStep(1, 'Author'),
  fieldStep(2, 'Price'),
  fieldStep(3, 'Genre'),
  {
    id: 'criteria',
    target: { role: 'textbox', name: 'Criteria', nth: 3, within: queryGrid },
    text: 'In the **Criteria** row under **Genre**, type the genre you want, with quotation marks round it. Press Enter when you have typed it.',
    typed: '"Sci-Fi"',
    advance: { on: 'input', equals: '"Sci-Fi"' },
  },
  {
    id: 'untick-show',
    target: { role: 'checkbox', name: 'Show', nth: 3, within: queryGrid },
    text: 'Genre is only used to choose the books, so untick its **Show** box.',
    advance: { on: 'when', condition: { target: { role: 'checkbox', name: 'Show', nth: 3, within: queryGrid }, is: 'unchecked' } },
  },
  ...saveNew('Query Name', 'qrySciFiBooks'),
  CHECK_STEP,
]

const BUILT_IN: Record<string, TourStep[]> = { t02, t07, t10 }

/** The walkthrough for a task, if it has one: its own, else the built-in one for its id. */
export function tourFor(task: Pick<TaskDef, 'id' | 'tour'>): TourStep[] | null {
  const steps = task.tour ?? BUILT_IN[task.id]
  return steps && steps.length > 0 ? steps : null
}
