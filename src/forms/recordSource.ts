// The records behind a form's Form View: a table's stored rows (the very row objects, so an edit
// can find its record again by reference), or a saved query's rows converted as running the query
// converts them (read-only). Pure and headless: never throws, never changes the workspace.
import type { CellValue, Field, FormDef, QueryDef, Table } from '../model/types'
import type { CompiledQuery } from '../query/compile'
import type { ResultSet } from '../engine/database'
import { formSourceProblem, sameName } from '../workspace/forms'
import { executeQuery, prepareQuery } from '../workspace/queryRun'
import type { Workspace } from '../workspace/types'

export type Row = Record<string, CellValue>

export type FormSource =
  | { ok: true; kind: 'table'; table: Table; readOnly: false }
  | { ok: true; kind: 'query'; query: QueryDef; readOnly: true }
  | { ok: false; message: string }

/**
 * What a form's Record Source is: a table (editable) or a saved query (read-only). A missing source
 * or bound field gives the `formSourceProblem` message. Tables are found first, as in queries.
 */
export function formRecordSource(ws: Workspace, def: FormDef): FormSource {
  const problem = formSourceProblem(ws, def)
  if (problem) return { ok: false, message: problem }
  const table = ws.model.tables.find((t) => sameName(t.name, def.source))
  if (table) return { ok: true, kind: 'table', table, readOnly: false }
  const query = ws.model.queries.find((q) => sameName(q.name, def.source))
  if (query) return { ok: true, kind: 'query', query, readOnly: true }
  return { ok: false, message: `Cannot find the input table or query '${def.source}'.` }
}

export interface FormRecords {
  columns: string[]
  /** The field behind each column (for display formats and lookup values); null when calculated. */
  fields: (Field | null)[]
  rows: Row[]
}

/** A table's records: its stored rows themselves, in stored order. */
export function tableRecords(ws: Workspace, table: Table): FormRecords {
  return {
    columns: table.fields.map((f) => f.name),
    fields: [...table.fields],
    rows: ws.data[table.name] ?? [],
  }
}

/** A query run's rows as records keyed by column name. */
export function recordsFromResult(cq: CompiledQuery, result: ResultSet): FormRecords {
  const columns = [...cq.columnNames]
  return {
    columns,
    fields: [...cq.columnFields],
    rows: result.rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null]))),
  }
}

/** Runs a saved query for a form (with answers to its parameter prompts). */
export async function queryRecords(
  ws: Workspace,
  query: QueryDef,
  answers: Record<string, string>,
): Promise<{ ok: true; records: FormRecords } | { ok: false; message: string }> {
  const prepared = prepareQuery(ws, query)
  if (!prepared.ok) return prepared
  const r = await executeQuery(ws, prepared.cq, answers)
  if (!r.ok) return r
  return { ok: true, records: recordsFromResult(prepared.cq, r.result) }
}

/** Where `row` is now among `rows` (by reference), or -1 when it has gone or been replaced. */
export function storedIndex(rows: Row[], row: Row): number {
  return rows.indexOf(row)
}

/** Index of the column `name` (ignoring case), or -1. */
export function columnIndex(columns: string[], name: string): number {
  return columns.findIndex((c) => sameName(c, name))
}

/** True when a control source expression uses Sum/Avg/Count/Min/Max (evaluated over all records). */
export function isAggregateExpr(source: string): boolean {
  return /(^|[^\w\]])(sum|avg|count|min|max)\s*\(/i.test(source)
}
