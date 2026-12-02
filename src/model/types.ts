// Access database model shared by every engine module.

export type DataType = 'ShortText' | 'LongText' | 'Number' | 'Currency' | 'DateTime' | 'YesNo' | 'AutoNumber'
export type NumberSize = 'Byte' | 'Integer' | 'LongInteger' | 'Single' | 'Double'
export type Indexed = 'No' | 'YesDuplicates' | 'YesNoDuplicates'

export interface Field {
  name: string
  type: DataType
  /** Text length (default 255) for text fields, or the Number field size. */
  fieldSize?: number | NumberSize
  format?: string
  inputMask?: string
  defaultValue?: string
  validationRule?: string
  validationText?: string
  required?: boolean
  indexed?: Indexed
  lookupValues?: string[]
}

export interface Table {
  name: string
  fields: Field[]
  primaryKey: string[]
}

export interface Relationship {
  id: string
  oneTable: string
  oneField: string
  manyTable: string
  manyField: string
  enforceIntegrity: boolean
  cascadeUpdate: boolean
  cascadeDelete: boolean
}

export type SortDir = 'asc' | 'desc'
export type TotalKind = 'GroupBy' | 'Sum' | 'Avg' | 'Count' | 'Min' | 'Max' | 'Where'

/**
 * One column of the query design grid. `criteria[0]` is the Criteria row,
 * `criteria[1..]` are the "or" rows. `field` is a field name, `*`, or a
 * calculated expression `Alias: expr`.
 */
export interface GridColumn {
  field: string
  table?: string
  total?: TotalKind
  sort?: SortDir
  show: boolean
  criteria: string[]
}

export interface QueryDef {
  name: string
  /** Table or saved-query names. */
  sources: string[]
  joins: { leftTable: string; leftField: string; rightTable: string; rightField: string }[]
  columns: GridColumn[]
  totals: boolean
}

/** A control's bounds in pixels (96 per inch). */
export interface Rect { x: number; y: number; w: number; h: number }

export interface ControlStyle {
  bold?: boolean
  italic?: boolean
  fontSize?: number
  align?: 'left' | 'center' | 'right'
  format?: string
}

export type FormControlKind = 'label' | 'textbox' | 'checkbox' | 'combobox'

export interface FormControl {
  id: string
  kind: FormControlKind
  name: string
  caption?: string
  /** A field name, or `=expression`. */
  source?: string
  rect: Rect
  style?: ControlStyle
  /** A combo box's own value list. */
  rowSource?: string[]
}

export interface FormSection { height: number; controls: FormControl[] }

export interface FormDef {
  name: string
  /** Table or saved-query name. */
  source: string
  defaultView: 'single' | 'continuous'
  width: number
  header: FormSection
  detail: FormSection
  footer: FormSection
}

export type ReportControlKind = 'label' | 'textbox' | 'line'

export interface ReportControl {
  id: string
  kind: ReportControlKind
  name: string
  caption?: string
  source?: string
  rect: Rect
  style?: ControlStyle
}

export interface Band { height: number; controls: ReportControl[] }

export interface ReportGroup { field: string; dir: SortDir; header: boolean; footer: boolean }

export interface ReportDef {
  name: string
  source: string
  groups: ReportGroup[]
  sort: { field: string; dir: SortDir }[]
  page: { orientation: 'portrait' | 'landscape' }
  reportHeader: Band
  pageHeader: Band
  groupHeaders: (Band | null)[]
  detail: Band
  groupFooters: (Band | null)[]
  pageFooter: Band
  reportFooter: Band
}

export interface DatabaseModel {
  tables: Table[]
  relationships: Relationship[]
  queries: QueryDef[]
  /** Optional: older saved work has none. Read through `formsOf`. */
  forms?: FormDef[]
  /** Optional: older saved work has none. Read through `reportsOf`. */
  reports?: ReportDef[]
}

export const formsOf = (m: DatabaseModel): FormDef[] => m.forms ?? []
export const reportsOf = (m: DatabaseModel): ReportDef[] => m.reports ?? []

/** App-level value: dates as ISO strings, Yes/No as boolean. */
export type CellValue = string | number | boolean | null
export type Dataset = Record<string, Record<string, CellValue>[]>
