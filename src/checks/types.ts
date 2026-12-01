// Check definitions written by task authors, and the results shown to pupils.

import type { CellValue, DatabaseModel, Dataset, Field, SortDir } from '../model/types'

export interface QueryCheck { kind: 'query'; query: string;          // pupil's saved query name
  referenceSql: string;                                      // SQLite SQL written by the task author
  referenceModel: DatabaseModel; visible: Dataset; hidden: Dataset;
  orderMatters: boolean; columnOrderMatters: boolean;
  sortKeys?: string[];                                       // reference column names in sort priority; ties may come out in any order
  parameterRuns?: { pupil: Record<string, string>; reference: (string | number)[] }[]; }
  // one comparison per run: pupil prompt text → typed value; reference = positional ? params for referenceSql
export interface QueryStructureCheck { kind: 'queryStructure'; query: string;
  showsFields?: string[]; sortedBy?: { field: string; dir: SortDir }[]; calcAlias?: string; hasParameter?: boolean; }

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
