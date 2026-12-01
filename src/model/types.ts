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

export interface DatabaseModel {
  tables: Table[]
  relationships: Relationship[]
  queries: QueryDef[]
}

/** App-level value: dates as ISO strings, Yes/No as boolean. */
export type CellValue = string | number | boolean | null
export type Dataset = Record<string, Record<string, CellValue>[]>
