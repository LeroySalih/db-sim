// Saved queries in the workspace: saving a query-design draft, which saved queries a query may use
// as a source (never itself or a query that depends on it), and whether two fields can be joined.
// Pure: every function returns new values and never mutates its inputs.
import { compileQuery } from '../query/compile'
import type { DatabaseModel, DataType, QueryDef } from '../model/types'
import { cleanQuery } from './queryEdit'
import type { OpResult, Workspace } from './types'
import { checkObjectName } from './workspace'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** True when saved query `from` uses `target` as a source, directly or through other saved queries. */
function dependsOn(model: DatabaseModel, from: string, target: string, seen = new Set<string>()): boolean {
  const key = from.toLowerCase()
  if (seen.has(key)) return false
  seen.add(key)
  const q = model.queries.find((x) => same(x.name, from))
  if (!q) return false
  return q.sources.some((s) => same(s, target) || dependsOn(model, s, target, seen))
}

/** Saved queries that the query `queryName` may use as a source: not itself, nor any query depending on it. */
export function querySourceChoices(model: DatabaseModel, queryName: string): string[] {
  return model.queries.filter((q) => !same(q.name, queryName) && !dependsOn(model, q.name, queryName)).map((q) => q.name)
}

/**
 * Saves `cleanQuery(q)` under `q.name`. With `replaceName`, it replaces that saved query in place
 * (the name is checked ignoring the query itself); otherwise it is added as a new query.
 */
export function saveQuery(ws: Workspace, q: QueryDef, replaceName?: string): OpResult {
  const index = replaceName === undefined ? -1 : ws.model.queries.findIndex((x) => same(x.name, replaceName))
  if (replaceName !== undefined && index === -1) return { ok: false, message: `The query '${replaceName}' does not exist.` }
  const problem = checkObjectName(ws, q.name, replaceName)
  if (problem) return { ok: false, message: problem }
  const saved = cleanQuery(q)
  const queries = index === -1 ? [...ws.model.queries, saved] : ws.model.queries.map((x, i) => (i === index ? saved : x))
  const model = { ...ws.model, queries }
  // As compiling the query in Access would: every source must still exist.
  const missing = saved.sources.find((src) => !model.tables.some((t) => same(t.name, src)) && !model.queries.some((x) => same(x.name, src)))
  if (missing !== undefined) return { ok: false, message: `Cannot find the input table or query '${missing}'.` }
  // Defensive: Show Table never offers these, but a query must not read from itself.
  if (saved.sources.some((s) => same(s, saved.name)) || dependsOn(model, saved.name, saved.name)) {
    return { ok: false, message: `Circular reference caused by '${saved.name}'.` }
  }
  return { ok: true, value: { ...ws, model } }
}

/** The data type of a source's column: a table field's type, or the field a saved query column shows (null when unknown). */
function columnType(model: DatabaseModel, source: string, column: string): DataType | null {
  const table = model.tables.find((t) => same(t.name, source))
  if (table) return table.fields.find((f) => same(f.name, column))?.type ?? null
  const saved = model.queries.find((x) => same(x.name, source))
  if (!saved) return null
  try {
    const compiled = compileQuery(saved, model)
    const i = compiled.columnNames.findIndex((n) => same(n, column))
    return i === -1 ? null : (compiled.columnFields[i]?.type ?? null)
  } catch {
    return null
  }
}

// Numbers join numbers (AutoNumber is a Long Integer), text joins text; dates and Yes/No only themselves.
const FAMILY: Record<DataType, string> = {
  AutoNumber: 'number',
  Number: 'number',
  Currency: 'number',
  ShortText: 'text',
  LongText: 'text',
  DateTime: 'date',
  YesNo: 'yesno',
}

/** Whether a join between the two columns is allowed. A column whose type is unknown (calculated) is allowed. */
export function joinFieldsCompatible(model: DatabaseModel, aSource: string, aField: string, bSource: string, bField: string): boolean {
  const a = columnType(model, aSource, aField)
  const b = columnType(model, bSource, bField)
  return a === null || b === null || FAMILY[a] === FAMILY[b]
}
