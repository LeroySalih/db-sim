// Tasks 16-19: forms and reports. Content is a draft for teacher review.
// Form and report checks inspect the pupil's saved form or report (any name unless the task names
// one; every form/report on the source is tried). Report result checks build the pupil's report on
// fresh databases made from `referenceModel` with the visible AND the hidden data and compare the
// printed totals with the reference SQL (src/checks/types.ts states the SQL contract).
import type { ReportTotal } from '../checks/types'
import type { QueryDef } from '../model/types'
import { taskHiddenData, taskVisibleData } from './library'
import { baseSnapshot, withFieldChanged, withRecordsRemoved, withSavedQuery } from './snapshot'
import type { TaskDef } from './types'

/** The genres of the visible books, as the value list on Genre in task 17. */
export const GENRES = ['Adventure', 'Biography', 'Cooking', 'Fantasy', 'History', 'Mystery', 'Poetry', 'Romance', 'Science', 'Sci-Fi']

/** The saved query task 19's report is made from. */
export const QRY_EXPENSIVE: QueryDef = {
  name: 'qryExpensive',
  sources: ['tblBooks'],
  joins: [],
  totals: false,
  columns: [
    { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Author', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Genre', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Price', table: 'tblBooks', show: true, criteria: ['>10'] },
  ],
}

const t16: TaskDef = {
  id: 't16',
  number: 16,
  title: 'A form for new members',
  skill: 'Form Wizard',
  instructions: [
    'The librarian wants a simple screen for typing in new members. Use the **Form Wizard** to create a form for the **tblMembers** table.',
    'The form must show the **FirstName**, **Surname** and **Year** fields, in that order, one record at a time (the **Columnar** layout). Give the form the title **Member details**.',
  ],
  hints: [
    'On the Create tab, choose Form Wizard. The first step asks which table the form is for and which fields it shows.',
    'Move the fields across in the order the task gives, one at a time. On the next step, choose the Columnar layout so the form shows one record at a time.',
    'Choose tblMembers, then add FirstName, Surname and Year (in that order), choose Columnar, and type Member details as the title before you click Finish.',
  ],
  start: baseSnapshot(),
  checks: [
    {
      id: 't16-form',
      kind: 'form',
      source: 'tblMembers',
      fields: ['FirstName', 'Surname', 'Year'],
      captions: [{ text: 'Member details', section: 'header' }],
      defaultView: 'single',
    },
  ],
  reference:
    'Any form whose Record Source is tblMembers is checked (the form name is not; if there are several, the task passes if any one is right). '
    + 'The three fields must each have a bound control and come in this order (header, then Detail, top to bottom then left to right); other fields such as Email may be on the form too. '
    + 'The title is any label in the Form Header containing "Member details" (case is ignored). A Tabular form (Continuous Forms) fails.',
}

const t17: TaskDef = {
  id: 't17',
  number: 17,
  title: 'A book entry form with a combo box',
  skill: 'Form controls, formatting and data entry',
  instructions: [
    'Create a form for the **tblBooks** table that shows **Title**, **Author**, **Genre** and **Price**, with the title **Add a book** in the Form Header. **Genre** already has a value list, so it should appear as a **combo box**. Make the title label bigger, at least 20 point, and keep it bold. Right-align the **Price** text box.',
    'Then use the form, in **Form View**, to add this book: **The Clockwork Garden** by **Mina Okafor**, genre **Sci-Fi**, price £8.99.',
  ],
  hints: [
    'The Form Wizard makes a combo box for a field that has a value list. Formatting such as bold, font size and alignment is changed in Design view, on the ribbon or in the Property Sheet.',
    'Select the title label and type 20 in Font Size in the Property Sheet. The Form Wizard already made the title bold, so clicking Bold would turn bold off. Select the Price text box and set Text Align to Right. Save the form before you switch to Form View.',
    'Use the Form Wizard with Title, Author, Genre and Price and the title Add a book. In Design view set the title\'s Font Size to 20 (keep Font Bold ticked), and right-align Price. Save, switch to Form View, go to a new record and type the book in, choosing Sci-Fi from the Genre list.',
  ],
  start: withFieldChanged(baseSnapshot(), 'tblBooks', 'Genre', { lookupValues: GENRES }),
  checks: [
    {
      id: 't17-form',
      kind: 'form',
      source: 'tblBooks',
      fields: ['Title', 'Author', 'Genre', 'Price'],
      captions: [{ text: 'Add a book', section: 'header' }],
      controlKinds: { Genre: 'combobox' },
      style: [
        { field: 'Add a book', bold: true, minFontSize: 20 },
        { field: 'Price', align: 'right' },
      ],
    },
    { id: 't17-entered', kind: 'form', source: 'tblBooks', records: { table: 'tblBooks', match: { Title: 'The Clockwork Garden' } } },
    {
      id: 't17-details',
      kind: 'record',
      table: 'tblBooks',
      match: { Title: 'The Clockwork Garden', Author: 'Mina Okafor', Genre: 'Sci-Fi', Price: 8.99 },
      failMessage: 'tblBooks has no record of The Clockwork Garden by Mina Okafor, Sci-Fi, £8.99. Check each value you typed in the form.',
    },
  ],
  reference:
    'The start database gives Genre a value list of the ten visible genres, so the Form Wizard makes it a combo box. The Form Wizard\'s own title label is already bold and 16 point, so the task asks for at least 20 point (the wizard\'s title fails with "make ... at least 20 point") and keeps bold: a pupil who clicks Bold un-bolds the title and is told it should be bold. '
    + 'The size is in the same units as the Font Size box in the Property Sheet (the task says "point", as Access does; the simulator draws it at that many pixels). '
    + 'The record is checked by its title (t17-entered, which also needs a form on tblBooks to exist) and then by every value (t17-details). The simulator cannot tell whether the record was typed in Form View or in the datasheet; either passes. '
    + 'Published and InStock are not checked.',
}

/** Task 18's hidden data: the hidden library less its last two books (and their loans), so the number of books differs from the visible 40. */
const T18_HIDDEN = withRecordsRemoved({ model: baseSnapshot().model, data: taskHiddenData }, 'tblBooks', 2).data

const T18_TOTALS: ReportTotal[] = [
  { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', groupKey: 'Sci-Fi', referenceSql: "SELECT SUM(Price) FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE" },
  { band: { groupFooter: 0 }, fn: 'Sum', field: 'Price', groupKey: 'Biography', referenceSql: "SELECT SUM(Price) FROM tblBooks WHERE Genre = 'Biography' COLLATE NOCASE" },
  { band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblBooks' },
]

const t18: TaskDef = {
  id: 't18',
  number: 18,
  title: 'Books grouped by genre',
  skill: 'Report grouping and totals',
  instructions: [
    'Create a report from **tblBooks** that shows the **Title**, **Author** and **Price** of every book, grouped by **Genre**, with the books in each genre in ascending order of **Title**. Each genre needs a **Group Header**.',
    'In the **Group Footer** for each genre, show the total (Sum) of **Price**. In the **Report Footer**, show a count of all the books. Put the title **Books by genre** in the **Report Header**, and keep the report portrait.',
  ],
  hints: [
    'The Report Wizard can do most of this: it asks for grouping levels, a sort order and Summary Options. You can also add groups, sorts and totals in Design view with Group, Sort, and Total.',
    'A total for each group goes in the Group Footer, and a total for the whole report goes in the Report Footer. A total is a text box whose Control Source is worked out by Access, such as =Sum([Price]), never a number you type in.',
    'In the Report Wizard choose tblBooks with Title, Author, Genre and Price, group by Genre, sort by Title, and in Summary Options tick Sum for Price. Type Books by genre as the title and keep Portrait. Check the Report Footer has =Count(*).',
  ],
  start: baseSnapshot(),
  checks: [
    {
      id: 't18-structure',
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
    },
    {
      id: 't18-totals',
      kind: 'report',
      source: 'tblBooks',
      result: { referenceModel: baseSnapshot().model, visible: taskVisibleData, hidden: T18_HIDDEN, totals: T18_TOTALS },
    },
  ],
  reference:
    'Structure: a group on Genre with its header and footer on, a sort on Title (ascending) after it, a Report Header label containing "Books by genre", portrait, a text box =Sum([Price]) in the Genre footer and any =Count(...) in the Report Footer. '
    + 'Totals are found by their Control Source (=Sum(Price), =sum([price]) all count), never by their name. '
    + 'Totals: the pupil\'s report is built on the visible data and on hidden data and the printed Sci-Fi and Biography sums and the book count are compared with SQL by value (£ and decimal places do not matter). '
    + 'The hidden genres sci-fi/SCI-FI/Sci-Fi form one group, as in Access; the hidden Biography group has a book with no price. The hidden data has two books fewer (38) than the visible data (40), so a count typed in as 40 fails. '
    + 'The Report Wizard\'s Count(*) rows count every book; =Count([Title]) also passes, =Count([Price]) fails on the hidden data (a missing price is not counted) with feedback saying so and suggesting =Count(*), not the typed-in-total message. Extra totals (the Wizard also adds a Sum in the Report Footer) are allowed.',
}

const t19: TaskDef = {
  id: 't19',
  number: 19,
  title: 'Expensive books with VAT',
  skill: 'Report from a query, calculated control, page layout',
  instructions: [
    'The saved query **qryExpensive** lists the books that cost more than £10. Create a report from **qryExpensive** that shows the **Title**, **Author**, **Genre** and **Price** of each book, sorted into ascending order of **Title**.',
    'Add a calculated text box to the **Detail** section that shows each price including VAT, using the expression =[Price]*1.2, with a label **Price inc VAT** above or beside it. Make the report **landscape** and make sure every control fits on the page.',
  ],
  hints: [
    'Make the report from the query, not from tblBooks: choose qryExpensive as the Record Source (or in the Report Wizard). A calculated control is a text box whose Control Source starts with =.',
    'In Design view add a Text Box to the Detail section and type the calculation as its Control Source. Landscape is on the Page Setup tab. If Design view or Print Preview says the report is wider than the page, make controls narrower or move them left.',
    'Use the Report Wizard with qryExpensive, all four fields, sorted by Title, Landscape. In Design view add a text box in Detail with Control Source =[Price]*1.2 and a label Price inc VAT in the Page Header above it. Check the right edge of every control is inside the page.',
  ],
  start: withSavedQuery(baseSnapshot(), QRY_EXPENSIVE),
  checks: [
    // One check, so a single report must do everything (two checks could each pass on a different report).
    {
      id: 't19-report',
      kind: 'report',
      source: 'qryExpensive',
      sortedBy: [{ field: 'Title', dir: 'asc' }],
      orientation: 'landscape',
      fitsPage: true,
      calculated: [{ expression: '=[Price]*1.2', label: 'Price inc VAT' }],
      result: { referenceModel: withSavedQuery(baseSnapshot(), QRY_EXPENSIVE).model, visible: taskVisibleData, hidden: taskHiddenData, totals: [] },
    },
  ],
  reference:
    'One check (t19-report): a single report must meet every point below; a landscape report without the VAT box plus a portrait report with it does not pass. '
    + 'Any report whose Record Source is qryExpensive (a report from tblBooks does not count). Layout: exactly one sort, Title ascending; landscape; no control past the right margin (the same rule as the "wider than the page" warning in Design view and Print Preview). '
    + 'The calculated text box is checked by building the report on the visible and hidden data: some text box in the Detail section must print the same as =[Price]*1.2 for every book, so =Price*1.2, =1.2*[Price] or =[Price]+[Price]*0.2 also pass. '
    + 'The label is any label in the report containing "Price inc VAT". The pupil\'s own copy of qryExpensive is not used: the report is built on the task\'s qryExpensive, so changing the query does not change the result.',
}

export const batchD: TaskDef[] = [t16, t17, t18, t19]
