// Plain-English documentation of every check kind, for the authoring tools (describe_check_kinds) and
// the guide. Pure and browser-safe. Drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md.
import type { Check } from '../checks/types'
import { CHECK_KINDS } from './validate'

export interface CheckKindDoc {
  kind: Check['kind']
  purpose: string
  /** Field name -> what to put there (the common fields id, kind and failMessage are described in COMMON_CHECK_FIELDS). */
  fields: Record<string, string>
  /** A complete, valid check of this kind (it passes validateCheckDetails). */
  example: unknown
}

/** Fields every check has. */
export const COMMON_CHECK_FIELDS: Record<string, string> = {
  id: 'Required. A short id, unique in the lesson (the compiler renames it <criterionId>/<n>).',
  kind: 'Required. One of the kinds below.',
  failMessage: 'Optional. Shown to the pupil instead of the built-in message when the check fails (not when it is unsure).',
}

const START_ONLY = 'Query and report checks run against the lesson\'s START database plus the data: they can only use tables and fields that exist at the start. A lesson that makes the pupil create a table cannot also check a query on it.'

const SQL_RULES = 'SQLite SQL run on the scenario\'s data: Yes/No values are -1/0, round with ACC_ROUND(x, n), today is ACC_DATE(), dates are ISO text (\'2018-01-01\'), add COLLATE NOCASE to text comparisons.'

/** One entry per check kind; TypeScript refuses to compile if a kind of `Check` is missing here. */
const DOCS: { [K in Check['kind']]: Omit<CheckKindDoc, 'kind'> } = {
  tableExists: {
    purpose: 'Passes when the pupil\'s database has a table with this name (case is ignored).',
    fields: { table: 'Required. The table name.' },
    example: { id: 'has-fines', kind: 'tableExists', table: 'tblFines' },
  },
  field: {
    purpose: 'Passes when the table has this field and every property listed in "expect" has the value given. Properties left out are not checked.',
    fields: {
      table: 'Required. The table name.',
      field: 'Required. The field name.',
      expect: 'Required. Any of: type (ShortText, LongText, Number, Currency, DateTime, YesNo, AutoNumber), fieldSize (1-255 for text, or Byte, Integer, LongInteger, Single, Double), format, inputMask, defaultValue, validationText (text), required (true/false), indexed (No, YesDuplicates, YesNoDuplicates), lookupValues (list of text). Use a validationRule check for validation rules.',
    },
    example: { id: 'email-field', kind: 'field', table: 'tblMembers', field: 'Email', expect: { type: 'ShortText', fieldSize: 50, required: false } },
  },
  primaryKey: {
    purpose: 'Passes when the table\'s primary key is exactly these fields (in any order).',
    fields: { table: 'Required. The table name.', fields: 'Required. The key field names (one for a simple key).' },
    example: { id: 'loan-key', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] },
  },
  validationRule: {
    purpose: 'Tries each sample value in the field the way a pupil would type it: values in shouldPass must be accepted and values in shouldFail refused, by the validation rule, input mask, field size or type. Any rule with the same effect passes.',
    fields: {
      table: 'Required. The table name.',
      field: 'Required. The field name.',
      shouldPass: 'Required. Values (as typed) that must be accepted; include the boundaries.',
      shouldFail: 'Required. Values (as typed) that must be refused; include just past the boundaries.',
    },
    example: { id: 'price-rule', kind: 'validationRule', table: 'tblBooks', field: 'Price', shouldPass: ['0', '50'], shouldFail: ['-0.01', '50.01'] },
  },
  record: {
    purpose: 'Passes when the table has at least one record whose fields equal all the values in "match" (text ignores case and surrounding spaces).',
    fields: { table: 'Required. The table name.', match: 'Required. Field name -> value (text, number, true/false or null).' },
    example: { id: 'priya', kind: 'record', table: 'tblMembers', match: { FirstName: 'Priya', Surname: 'Nair', Year: 9 } },
  },
  recordCount: {
    purpose: 'Passes when the table has exactly this many records.',
    fields: { table: 'Required. The table name.', count: 'Required. A whole number of 0 or more.' },
    example: { id: 'members-count', kind: 'recordCount', table: 'tblMembers', count: 42 },
  },
  noInvalidData: {
    purpose: 'Passes when every record in the table obeys the table\'s current rules (validation rules, required fields, field sizes, types).',
    fields: { table: 'Required. The table name.' },
    example: { id: 'clean-books', kind: 'noInvalidData', table: 'tblBooks' },
  },
  relationship: {
    purpose: 'Passes when there is a one-to-many relationship between these fields, with referential integrity as given.',
    fields: {
      oneTable: 'Required. The table on the "one" side.',
      oneField: 'Required. Its key field.',
      manyTable: 'Required. The table on the "many" side.',
      manyField: 'Required. Its matching field.',
      enforceIntegrity: 'Required. true if referential integrity must be enforced.',
    },
    example: { id: 'books-loans', kind: 'relationship', oneTable: 'tblBooks', oneField: 'BookID', manyTable: 'tblLoans', manyField: 'BookID', enforceIntegrity: true },
  },
  query: {
    purpose: `Runs the pupil's saved query and the reference SQL on the scenario's visible data and on its hidden data, and passes when the results match on both (so a hard-coded answer fails). The reference model and the datasets are filled in from the lesson's scenario: do not write them. ${START_ONLY} validate_lesson reports a reference that returns no rows on the visible data (a pupil query that finds nothing would pass) and warns about one that returns every record.`,
    fields: {
      query: 'Required. The name the pupil must save the query under.',
      referenceSql: `Required. The right answer as SQL. ${SQL_RULES}`,
      orderMatters: 'Required. true if the rows must come out in the reference order (give sortKeys too).',
      columnOrderMatters: 'Required. true if the columns must be in the reference order.',
      sortKeys: 'Optional. Reference column names in sort priority; rows that tie on them may come out in any order.',
      parameterRuns: 'Optional. For a parameter query: a list of runs, each { pupil: { "<prompt text>": "<typed value>" }, reference: [values for the ? placeholders in referenceSql] }.',
      allowEmptyResult: 'Optional, lesson-only. true if the right answer really is no rows (otherwise an empty reference result is a problem).',
      allowAllRows: 'Optional, lesson-only. true if the right answer really is every record of the table (otherwise validate_lesson warns).',
      allowKeyLiterals: 'Optional, lesson-only. true if the reference may pick records by ID numbers (BookID IN (5, 6)); otherwise that is a problem, because the hidden data has different IDs.',
    },
    example: { id: 'scifi', kind: 'query', query: 'qrySciFiBooks', referenceSql: "SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", orderMatters: false, columnOrderMatters: false },
  },
  queryStructure: {
    purpose: 'Looks at the design of the pupil\'s saved query: the fields it shows, its sort, a calculated field\'s name, a parameter. Use it alongside a query check.',
    fields: {
      query: 'Required. The saved query name.',
      showsFields: 'Optional. Field names that must be shown.',
      sortedBy: 'Optional. The sort, exactly: a list of { field, dir: "asc" | "desc" }.',
      calcAlias: 'Optional. The name of a calculated field the query must have.',
      hasParameter: 'Optional. true if the query must ask for a parameter.',
    },
    example: { id: 'scifi-fields', kind: 'queryStructure', query: 'qrySciFiBooks', showsFields: ['Title', 'Author', 'Price'], sortedBy: [{ field: 'Title', dir: 'asc' }] },
  },
  form: {
    purpose: 'Looks at a saved form. With "form" that form is checked; otherwise every form on the record source is tried and the check passes if any of them passes.',
    fields: {
      source: 'Required. The form\'s record source (table or query name).',
      form: 'Optional. The form name, if the pupil must use that name.',
      fields: 'Optional. Fields bound in this order (header, detail, footer; top to bottom, left to right); others may be there too.',
      controlKinds: 'Optional. Field name -> the kind of control bound to it: label, textbox, checkbox or combobox.',
      captions: 'Optional. Labels that must exist: a list of { text (contained, case ignored), section?: header | detail | footer }.',
      expressions: 'Optional. Calculated text boxes that must exist: a list of { anyOf: Control Sources such as ["=Date()", "=Now()"] (case and spaces ignored), section?: header | detail | footer }.',
      defaultView: 'Optional. single or continuous.',
      style: 'Optional. A list of { field (the bound control, or a label containing that text), bold?, minFontSize?, align?: left | center | right }.',
      records: 'Optional. { table, match }: a record entered through the form must exist (as a record check).',
    },
    example: { id: 'member-form', kind: 'form', source: 'tblMembers', fields: ['FirstName', 'Surname', 'Year'], captions: [{ text: 'Member details', section: 'header' }] },
  },
  report: {
    purpose: `Looks at a saved report (found by name or record source, like form). With "result", the report is built on the scenario's visible and hidden data and each total it prints is compared with its reference SQL; the reference model and datasets are filled in from the scenario. ${START_ONLY}`,
    fields: {
      source: 'Required. The report\'s record source (table or query name).',
      report: 'Optional. The report name, if the pupil must use that name.',
      groupBy: 'Optional. Grouping levels in order: a list of { field, dir?, header?, footer? }.',
      sortedBy: 'Optional. The sort after the groups, exactly: a list of { field, dir }.',
      titleText: 'Optional. Text a label in the Report Header must contain.',
      aggregates: 'Optional. Totals that must exist: a list of { band: "reportFooter" or { groupFooter: <level> }, fn: Sum | Avg | Count | Min | Max, field? }.',
      orientation: 'Optional. portrait or landscape.',
      pageFooter: 'Optional. { texts?: text the Page Footer must show (in a label or text box), noDate?: true (no Date() or Now() anywhere in the report), noPageNumbers?: true (no [Page] or [Pages] there) }.',
      fitsPage: 'Optional. true: no control may reach past the right margin.',
      calculated: 'Optional. A list of { expression, label }: a Detail text box printing the expression for every record and a label containing the text (needs result).',
      result: `Optional. { totals: [ { band, fn, field?, referenceSql, groupKey? } ] }: the first value of the reference SQL is the expected total; a Group Footer total needs groupKey (the group value as printed). ${SQL_RULES}`,
    },
    example: { id: 'genre-report', kind: 'report', source: 'tblBooks', groupBy: [{ field: 'Genre' }], aggregates: [{ band: { groupFooter: 0 }, fn: 'Count' }],
      result: { totals: [{ band: { groupFooter: 0 }, fn: 'Count', referenceSql: "SELECT COUNT(*) FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", groupKey: 'Sci-Fi' }] } },
  },
}

/** Every check kind with its purpose, fields and a valid example; fresh copies on each call. */
export function describeCheckKinds(): CheckKindDoc[] {
  return CHECK_KINDS.map((kind) => ({ kind, ...structuredClone(DOCS[kind]) }))
}
