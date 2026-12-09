// The course outline shown to pupils on the lessons page: five units in the order the course
// builds them, each lesson in two parts, a walkthrough and a do-it-on-your-own task. Drawn
// from the 4IT1 specification (6.2.x) and the Paper 2 past papers; see docs/4it1-database-review.md.
// `spec`, `status` and `needs` are notes for the teacher and are not shown on the page; `existing`
// points at a current task that practises the same skill, linked as "Practise it now".

export type PlanStatus = 'existing' | 'new' | 'needs-feature'

export interface PlannedLesson {
  title: string
  /** Specification points, e.g. "6.2.3". */
  spec: string[]
  walkthrough: string
  onYourOwn: string
  /** An exam-style theory question asked at the end, where one fits. */
  theory?: string
  status: PlanStatus
  /** The current task or lesson that covers this skill (its id), if any. */
  existing?: string[]
  /** What the simulator needs first, when status is "needs-feature". */
  needs?: string
}

export interface PlannedUnit {
  id: string
  title: string
  summary: string
  lessons: PlannedLesson[]
}

export const CURRICULUM: PlannedUnit[] = [
  {
    id: 'tables',
    title: 'Tables',
    summary: 'Building and filling a table: fields, data types, keys, entering records and every kind of validation check.',
    lessons: [
      {
        title: 'Records, fields and tables',
        spec: ['6.2.2'],
        walkthrough: 'Open a given three-table database and name a table, a record and a field in Datasheet and Design view.',
        onYourOwn: 'In a new database, find how many records a table holds and which field holds each piece of data.',
        theory: 'What is the difference between a record and a field?',
        status: 'existing',
        existing: ['lesson:records-fields-and-tables-walkthrough', 'lesson:records-fields-and-tables-on-your-own'],
      },
      {
        title: 'Create and save a table',
        spec: ['6.2.2', '6.2.7'],
        walkthrough: 'Create a table in Design view, type its field names and save it with a given name.',
        onYourOwn: 'Create a second table from a printed field list and save it.',
        status: 'existing',
        existing: ['t07'],
      },
      {
        title: 'Choose data types',
        spec: ['6.2.1'],
        walkthrough: 'Set Short Text, Number, Currency, Date/Time and Yes/No, and see why a phone number is Text.',
        onYourOwn: 'Set the right data type for every field from a printed table description.',
        theory: 'Give one reason why Number is not used as the data type for a telephone number.',
        status: 'existing',
        existing: ['t03'],
      },
      {
        title: 'Set a primary key',
        spec: ['6.2.2'],
        walkthrough: 'Choose the field that picks out one record and make it the primary key.',
        onYourOwn: 'Set the primary key of two more tables and explain each choice.',
        theory: 'Explain one reason why a primary key is used.',
        status: 'existing',
        existing: ['lesson:choose-a-primary-key', 't02'],
      },
      {
        title: 'Enter and edit records',
        spec: ['6.2.5'],
        walkthrough: 'Add a record in Datasheet view, using UK dates (dd/mm/yyyy) and £ amounts, then correct a mistake.',
        onYourOwn: 'Enter three given records exactly, with the same format as the records already there.',
        status: 'existing',
        existing: ['t01'],
      },
      {
        title: 'Field size and format',
        spec: ['6.2.3', '6.2.5'],
        walkthrough: 'Set a field size to limit the length of text and a format for dates and currency.',
        onYourOwn: 'Set sensible field sizes for a phone number, a postcode and a name.',
        theory: 'Suggest a field size for a customer contact number.',
        status: 'existing',
        existing: ['lesson:field-size-and-format-walkthrough', 'lesson:field-size-and-format-on-your-own'],
      },
      {
        title: 'Range checks: validation rule and text',
        spec: ['6.2.3'],
        walkthrough: 'Write a rule such as Between 0 And 50 with a helpful validation message, then test it.',
        onYourOwn: 'Add a range check to a number field and a date field in a new database.',
        theory: 'Explain the need for validation.',
        status: 'existing',
        existing: ['t04'],
      },
      {
        title: 'Presence, type and length checks',
        spec: ['6.2.3'],
        walkthrough: 'Use Required for a presence check, see the type check on a Date field, and a length check with Len().',
        onYourOwn: 'Add the right check to each of three fields, then enter records that pass them.',
        theory: 'Name the validation check that makes sure a field cannot be left blank.',
        status: 'existing',
        existing: ['t08'],
      },
      {
        title: 'Format checks with an input mask',
        spec: ['6.2.3'],
        walkthrough: 'Add an input mask so a code must follow a pattern such as two letters then four digits.',
        onYourOwn: 'Add a format check to a postcode field.',
        theory: 'Name a validation check that could be used on a postcode field.',
        status: 'existing',
        existing: ['t05'],
      },
      {
        title: 'Lookup lists and Limit to List',
        spec: ['6.2.3'],
        walkthrough: 'Turn a text field into a drop-down list and limit it to the list.',
        onYourOwn: 'Add a lookup list to a Title or Payment method field.',
        theory: 'Explain one reason why a lookup list is used.',
        status: 'existing',
        existing: ['t06'],
      },
      {
        title: 'Sort a table',
        spec: ['6.2.4'],
        walkthrough: 'Sort a table A to Z on one field, then on two fields.',
        onYourOwn: 'Sort a table into the order a printed list asks for.',
        status: 'needs-feature',
        needs: "The table's sort order is not saved with the table, so Check cannot see it.",
      },
    ],
  },
  {
    id: 'relationships',
    title: 'Relationships',
    summary: 'Linking the tables of a database: primary and foreign keys, one-to-many links and referential integrity.',
    lessons: [
      {
        title: 'Primary and foreign keys',
        spec: ['6.2.2'],
        walkthrough: 'Find the field that appears in two tables and see which end is the primary key.',
        onYourOwn: 'Identify the foreign key in each table of a new three-table database.',
        theory: 'Identify one foreign key in the linked tables.',
        status: 'existing',
        existing: ['lesson:primary-and-foreign-keys-walkthrough', 'lesson:primary-and-foreign-keys-on-your-own'],
      },
      {
        title: 'Create one-to-many relationships',
        spec: ['6.2.2', '6.2.7'],
        walkthrough: 'Open the Relationships window, add the tables and drag a key onto its foreign key, showing 1 and ∞.',
        onYourOwn: 'Link all three tables of a new database and screenshot the Relationships window.',
        theory: 'State the type of relationship between the tables.',
        status: 'existing',
        existing: ['t09'],
      },
      {
        title: 'Referential integrity',
        spec: ['6.2.2', '6.2.3'],
        walkthrough: 'Enforce referential integrity, then try to add an order for a customer who does not exist.',
        onYourOwn: 'Decide the order in which to enter records into three linked tables, and enter them.',
        theory: 'Explain one reason why referential integrity should be enforced. Which table is filled last?',
        status: 'existing',
        existing: ['lesson:referential-integrity-walkthrough', 'lesson:referential-integrity-on-your-own'],
      },
    ],
  },
  {
    id: 'queries',
    title: 'Queries',
    summary: 'Finding exactly the records asked for: fields in order, sorting, criteria of every kind, and queries across linked tables.',
    lessons: [
      {
        title: 'Choose fields and their order',
        spec: ['6.2.6', '6.2.7'],
        walkthrough: 'Build a query that shows only the named fields, in the order asked, and save it with a given name.',
        onYourOwn: 'Build a query that shows four given fields in a given order.',
        status: 'existing',
        existing: ['lesson:choose-fields-and-their-order-walkthrough', 'lesson:choose-fields-and-their-order-on-your-own'],
      },
      {
        title: 'Sort query results',
        spec: ['6.2.4'],
        walkthrough: 'Sort the results ascending, then descending, then on two fields.',
        onYourOwn: 'Sort a query on the field the task names, in the direction it names.',
        status: 'existing',
        existing: ['lesson:sort-query-results-walkthrough', 'lesson:sort-query-results-on-your-own'],
      },
      {
        title: 'One criterion and relational operators',
        spec: ['6.2.6'],
        walkthrough: 'Find records equal to a text value, then use >, <, >= and <> on numbers and £ amounts.',
        onYourOwn: 'Find the records that cost more than £10.',
        status: 'existing',
        existing: ['t10'],
      },
      {
        title: 'AND: several criteria',
        spec: ['6.2.6'],
        walkthrough: 'Put criteria on the same row so every one must be true.',
        onYourOwn: 'Find the holidays of 14 nights in one resort that include a ski pass.',
        status: 'existing',
        existing: ['t11'],
      },
      {
        title: 'OR and NOT',
        spec: ['6.2.6'],
        walkthrough: 'Use the or row and the Or operator, then Not to leave records out.',
        onYourOwn: 'Find two customers\' orders that cost more than £10, and the clients who are not in the UK.',
        theory: 'Give one reason why a query may need a logical operator.',
        status: 'existing',
        existing: ['t12'],
      },
      {
        title: 'Yes/No criteria',
        spec: ['6.2.1', '6.2.6'],
        walkthrough: 'Find records where a Yes/No field is ticked, then where two Yes/No fields are both ticked.',
        onYourOwn: 'Find the loyalty club members.',
        theory: 'State the data type of a Yes/No field.',
        status: 'existing',
        existing: ['lesson:yes-no-criteria-walkthrough', 'lesson:yes-no-criteria-on-your-own'],
      },
      {
        title: 'Dates in criteria',
        spec: ['6.2.6'],
        walkthrough: 'Write dates as #dd/mm/yyyy#, then find a whole month and a whole year with Between … And.',
        onYourOwn: 'Find the bookings made in September, and the guests born in 1990.',
        status: 'existing',
        existing: ['lesson:dates-in-criteria-walkthrough', 'lesson:dates-in-criteria-on-your-own'],
      },
      {
        title: 'Wildcards with Like',
        spec: ['6.2.6'],
        walkthrough: 'Use Like "S*" and Like "*pad*" to find part of a value.',
        onYourOwn: 'Find every product with a given word anywhere in its name.',
        theory: 'Explain one reason why Like "*pad*" could be used in a search.',
        status: 'existing',
        existing: ['t13'],
      },
      {
        title: 'Queries across linked tables',
        spec: ['6.2.6'],
        walkthrough: 'Add two linked tables to a query and put criteria on fields from both.',
        onYourOwn: 'Answer an exam-style question with criteria on all three tables.',
        status: 'existing',
        existing: ['lesson:queries-across-linked-tables-walkthrough', 'lesson:queries-across-linked-tables-on-your-own'],
      },
      {
        title: 'Search within results',
        spec: ['6.2.6'],
        walkthrough: 'Base a new query on a saved query to narrow the results further.',
        onYourOwn: 'Search the results of a saved query for one value.',
        status: 'existing',
        existing: ['lesson:search-within-results-walkthrough', 'lesson:search-within-results-on-your-own'],
      },
      {
        title: 'Calculated fields, totals and parameters',
        spec: ['6.2.6'],
        walkthrough: 'Add a field that works out a price with VAT, count records by group and ask for a value when the query runs.',
        onYourOwn: 'Count the books in each genre and search by a genre typed in.',
        status: 'existing',
        existing: ['t14', 't15'],
      },
    ],
  },
  {
    id: 'forms',
    title: 'Forms',
    summary: 'Data entry forms to a house style, and entering records through them exactly as given.',
    lessons: [
      {
        title: 'Create a data entry form',
        spec: ['6.2.5', '6.2.7'],
        walkthrough: 'Use the Form Wizard to make a columnar form on one table, then a tabular one, and save each with a given name.',
        onYourOwn: 'Create a form on a new table and save it with the name the task gives.',
        status: 'existing',
        existing: ['t16'],
      },
      {
        title: 'Enter a record using a form',
        spec: ['6.2.5'],
        walkthrough: 'Add a new record through the form, choosing from a combo box and ticking a check box.',
        onYourOwn: 'Enter a given record of five values exactly, with no spelling mistakes.',
        status: 'existing',
        existing: ['t17'],
      },
      {
        title: 'Title, header and automatic date',
        spec: ['6.2.7'],
        walkthrough: 'Add a title label in the form header and a text box showing =Date() or =Now().',
        onYourOwn: 'Give a form a suitable title and a date that updates by itself.',
        status: 'existing',
        existing: ['lesson:title-header-and-automatic-date-walkthrough', 'lesson:title-header-and-automatic-date-on-your-own'],
      },
      {
        title: 'Sizes in centimetres',
        spec: ['6.2.7'],
        walkthrough: 'Set a field width of 2 cm, a header height of 2 cm and field headings in size 14, and show them on the property sheet.',
        onYourOwn: 'Set two field widths and a font size from a task, and take the design-view evidence.',
        status: 'needs-feature',
        needs: 'The property sheet shows pixels; it needs centimetres.',
      },
      {
        title: 'House style: colours, fonts and borders',
        spec: ['6.2.7'],
        walkthrough: 'Give the title white text on a dark background, a pale form background, a serif font, and remove the label borders.',
        onYourOwn: 'Match a form to a house style printed in the task.',
        status: 'needs-feature',
        needs: 'Back colour, fore colour, font name, border style and width, special effect (shadowed).',
      },
      {
        title: 'Logo and a Save Record button',
        spec: ['6.2.7'],
        walkthrough: 'Insert a logo at the top right of the header and add a button that saves the record.',
        onYourOwn: 'Add the company logo and a save button to a form.',
        status: 'needs-feature',
        needs: 'Images in form sections and a command button with a Save Record action.',
      },
    ],
  },
  {
    id: 'reports',
    title: 'Reports',
    summary: 'Reports based on queries, with exactly the fields, order, records, titles and footers a task asks for.',
    lessons: [
      {
        title: 'A report from a query',
        spec: ['6.2.7'],
        walkthrough: 'Use the Report Wizard on a saved query, showing only the named fields in order.',
        onYourOwn: 'Build the query and the report for an exam-style task, and check the record count.',
        status: 'existing',
        existing: ['t19'],
      },
      {
        title: 'Sort and group a report',
        spec: ['6.2.4', '6.2.7'],
        walkthrough: 'Group a report on one field and sort the records inside each group.',
        onYourOwn: 'Group a report on the field a task names and sort it as asked.',
        status: 'existing',
        existing: ['t18'],
      },
      {
        title: 'Titles, headers and footers',
        spec: ['6.2.7'],
        walkthrough: 'Give the report a suitable title, put your name and candidate number in the page footer, and remove the date and page numbers.',
        onYourOwn: 'Add the company name to the footer and remove the date and page numbers.',
        status: 'existing',
        existing: ['lesson:titles-headers-and-footers-walkthrough', 'lesson:titles-headers-and-footers-on-your-own'],
      },
      {
        title: 'No truncation, one page',
        spec: ['6.2.7'],
        walkthrough: 'Widen controls until nothing is cut off, change the orientation and check Print Preview fits one page.',
        onYourOwn: 'Fix a report whose headings and values are cut off.',
        status: 'existing',
        existing: ['lesson:no-truncation-one-page-walkthrough', 'lesson:no-truncation-one-page-on-your-own'],
      },
      {
        title: 'Columnar and tabular layouts',
        spec: ['6.2.7'],
        walkthrough: 'Make the same report in columnar and tabular layout and compare them.',
        onYourOwn: 'Produce a report in the layout a task asks for.',
        status: 'needs-feature',
        needs: 'The Report Wizard has Stepped and Block layouts only; it needs a Columnar one.',
      },
      {
        title: 'House style: logo and serif fonts',
        spec: ['6.2.7'],
        walkthrough: 'Put the logo at the top right of the report header and set the title and headings in a serif font.',
        onYourOwn: 'Match a report to a house style printed in the task.',
        status: 'needs-feature',
        needs: 'Images in report bands and a font name on report controls.',
      },
    ],
  },
]

/** Lessons in the plan, across all units. */
export const PLANNED_TOTAL = CURRICULUM.reduce((n, u) => n + u.lessons.length, 0)
