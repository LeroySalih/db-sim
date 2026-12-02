// A form's or report's Record Source (a table or a saved query) as SQL that expression evaluation
// can wrap as a subselect. Pure and headless: never throws, never changes the workspace.

import type { DataType } from '../model/types'
import { answerFor, paramValue } from '../query/run'
import { prepareQuery } from '../workspace/queryRun'
import type { Workspace } from '../workspace/types'
import { AccessError } from '../dialect/toSqlite'

export interface RecordSource {
  /** SQLite SELECT for the source's rows; a saved query's `?N` bind `params[N-1]`. */
  sql: string
  /**
   * Values bound to the source's `?N`: the answers passed to `resolveRecordSource` converted as the
   * query run converts them (Null when not answered). Empty for a table.
   */
  params: (string | number | null)[]
  /** Column names, in order. */
  columns: string[]
  /** Display type of each column (a table field's own type; see CompiledQuery.columnTypes). */
  types: (DataType | null)[]
  /** Parameter prompts of a saved query (aligned with `params`); the caller supplies answers. */
  prompts: string[]
  /** What each prompt is compared with, used to convert answers (aligned with `prompts`). */
  paramTypes: (DataType | 'Calculated' | null)[]
}

export type RecordSourceResult = { ok: true; rs: RecordSource } | { ok: false; message: string }

const qi = (n: string) => `"${n.replace(/"/g, '""')}"`
const lower = (s: string) => s.toLowerCase()

/**
 * Converts parameter answers for `prompts` by type, as running the query does.
 * Throws AccessError ("Data type mismatch in criteria expression.") for an answer of the wrong type.
 */
export function bindAnswers(
  prompts: string[],
  paramTypes: RecordSource['paramTypes'],
  answers: Record<string, string>,
): (string | number | null)[] {
  return prompts.map((p, i) => paramValue(answerFor(p, answers), paramTypes[i] ?? null))
}

/**
 * Resolves `source` (a table or saved query name, case-insensitive; tables first, as in queries).
 * A table gives `SELECT * FROM "table"`; a saved query its compiled SQL and parameter prompts.
 */
export function resolveRecordSource(ws: Workspace, source: string, answers: Record<string, string> = {}): RecordSourceResult {
  const table = ws.model.tables.find((t) => lower(t.name) === lower(source))
  if (table) {
    return {
      ok: true,
      rs: {
        sql: `SELECT * FROM ${qi(table.name)}`,
        params: [],
        columns: table.fields.map((f) => f.name),
        types: table.fields.map((f) => f.type),
        prompts: [],
        paramTypes: [],
      },
    }
  }
  const query = ws.model.queries.find((q) => lower(q.name) === lower(source))
  if (!query) return { ok: false, message: `Cannot find the input table or query '${source}'.` }
  const prepared = prepareQuery(ws, query)
  if (!prepared.ok) return prepared
  const cq = prepared.cq
  let params: (string | number | null)[]
  try {
    params = bindAnswers(cq.params, cq.paramTypes, answers)
  } catch (e) {
    return { ok: false, message: e instanceof AccessError ? e.message : String(e) }
  }
  return {
    ok: true,
    rs: {
      sql: cq.sqlite,
      params,
      columns: [...cq.columnNames],
      types: [...cq.columnTypes],
      prompts: [...cq.params],
      paramTypes: [...cq.paramTypes],
    },
  }
}
