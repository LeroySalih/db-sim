// Check definitions written by task authors, and the results shown to pupils.

import type { CellValue, DatabaseModel, Dataset, Field, FormControlKind, SortDir } from '../model/types'

export interface QueryCheck { kind: 'query'; query: string;          // pupil's saved query name
  /**
   * SQLite SQL written by the task author, compared with the pupil's compiled query.
   * It must produce values the way the simulator stores and computes them:
   * - Yes/No and comparison results are -1/0: write `-(Price > 10)` or a CASE, not `Price > 10`.
   * - Rounding is `ACC_ROUND(x, n)` (Access's half-to-even), never SQLite `ROUND`.
   * - Today is `ACC_DATE()` / `ACC_NOW()`, never `date('now')` (UTC, not local time).
   * - Dates are ISO text: `Published >= '2018-01-01'`; date + n days is `ACC_DATEADD(d, n)`.
   * - Text comparisons are case-insensitive: add `COLLATE NOCASE` (e.g. `Genre = ? COLLATE NOCASE`).
   */
  referenceSql: string;
  referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset;
  orderMatters: boolean; columnOrderMatters: boolean;
  sortKeys?: string[];                                       // reference column names in sort priority; ties may come out in any order
  parameterRuns?: { pupil: Record<string, string>; reference: (string | number)[] }[]; }
  // one comparison per run: pupil prompt text → typed value; reference = positional ? params for referenceSql
export interface QueryStructureCheck { kind: 'queryStructure'; query: string;
  showsFields?: string[]; sortedBy?: { field: string; dir: SortDir }[]; calcAlias?: string; hasParameter?: boolean; }

export type AggregateFn = 'Sum' | 'Avg' | 'Count' | 'Min' | 'Max'
/** Where a total belongs: the Report Footer, or the Group Footer of group level n (0 = outermost). */
export type TotalBand = 'reportFooter' | { groupFooter: number }

/**
 * A saved form. With `form` the form of that name is checked; otherwise every form whose Record
 * Source is `source` is tried and the check passes if any of them passes (the feedback is for the
 * form that got furthest).
 */
export interface FormCheck { kind: 'form'; form?: string; source: string;
  /** Bound in this relative order (header, detail, footer; then top to bottom, left to right); other bound fields may be there too. */
  fields?: string[];
  /** Field name -> the kind of control bound to it. */
  controlKinds?: Record<string, FormControlKind>;
  /** A label with this text (case-insensitive contains), in the section if given. */
  captions?: { text: string; section?: 'header' | 'detail' | 'footer' }[];
  /** A text box whose Control Source is one of `anyOf` (an expression such as `=Date()`; case and spaces ignored), in the section if given. */
  expressions?: { anyOf: string[]; section?: 'header' | 'detail' | 'footer' }[];
  defaultView?: 'single' | 'continuous';
  /** `field`: the control bound to that field, or else a label whose caption contains that text. */
  style?: { field: string; bold?: boolean; minFontSize?: number; align?: 'left' | 'center' | 'right' }[];
  /** A record entered through the form exists (checked like a `record` check). */
  records?: { table: string; match: Record<string, CellValue> } }

/**
 * A total in a report, worked out by building the pupil's report on the task's datasets. Same
 * authoring contract as QueryCheck.referenceSql (see above); the first column of the first row is
 * the expected value. A Group Footer total needs `groupKey`: the group's value as the report prints
 * it (compared ignoring case), e.g. 'Sci-Fi'; dates as dd/mm/yyyy.
 */
export interface ReportTotal { band: TotalBand; fn: AggregateFn; field?: string; referenceSql: string; groupKey?: string }

/** A saved report; found by name or by source as FormCheck is. */
export interface ReportCheck { kind: 'report'; report?: string; source: string;
  groupBy?: { field: string; dir?: SortDir; header?: boolean; footer?: boolean }[];
  /** The sort fields after the groups, exactly these in this order. */
  sortedBy?: { field: string; dir: SortDir }[];
  /** A label in the Report Header with this text (case-insensitive contains). */
  titleText?: string;
  /** A text box in the band whose Control Source is fn([field]); Count without a field matches any Count. */
  aggregates?: { band: TotalBand; fn: AggregateFn; field?: string }[];
  orientation?: 'portrait' | 'landscape';
  /**
   * The Page Footer: `texts`, a label or text box there containing each text (case ignored); `noDate`,
   * no control anywhere in the report shows Date() or Now(); `noPageNumbers`, none shows [Page] or [Pages].
   */
  pageFooter?: { texts?: string[]; noDate?: true; noPageNumbers?: true };
  /** No control reaches past the right margin (the engine's "wider than the page" rule). */
  fitsPage?: true;
  /**
   * A Detail text box that prints the same as `expression` for every record (needs `result` for the
   * data), and a label whose caption contains `label` anywhere in the report.
   */
  calculated?: { expression: string; label: string }[];
  /**
   * When present, the pupil's saved report is built on fresh databases made from `referenceModel`
   * with `visible`, then with `hidden`, and each total's printed value is compared with `referenceSql`.
   */
  result?: { referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset; totals: ReportTotal[] } }

export type Check = { id: string; failMessage?: string } & (
  | { kind: 'tableExists'; table: string }
  | { kind: 'field'; table: string; field: string; expect: Partial<Omit<Field, 'name' | 'validationRule'>> }
  | { kind: 'primaryKey'; table: string; fields: string[] }
  | { kind: 'validationRule'; table: string; field: string; shouldPass: string[]; shouldFail: string[] }
  | { kind: 'record'; table: string; match: Record<string, CellValue> }
  | { kind: 'recordCount'; table: string; count: number }
  | { kind: 'noInvalidData'; table: string }
  | { kind: 'relationship'; oneTable: string; oneField: string; manyTable: string; manyField: string; enforceIntegrity: boolean }
  | QueryCheck
  | QueryStructureCheck
  | FormCheck
  | ReportCheck
)

export type CheckStatus = 'pass' | 'fail' | 'unsure'

export interface CheckResult {
  checkId: string
  status: CheckStatus
  message: string
  misconceptions: { id: string; message: string }[]
}

export interface PupilState {
  model: DatabaseModel
  data: Dataset
}
