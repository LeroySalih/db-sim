// Running a query against the workspace (Task 14), headless and pure: `prepareQuery` cleans the
// design grid and compiles it; `executeQuery` builds a database from the workspace, runs the
// compiled query with the parameter answers and closes the database. Neither ever throws: every
// problem comes back as `{ ok: false, message }`, in Access's wording where Plan 1 has it.
import { ParseError } from '../dialect/ast'
import { AccessError } from '../dialect/toSqlite'
import { SqlError, type ResultSet } from '../engine/database'
import type { QueryDef } from '../model/types'
import { compileQuery, type CompiledQuery } from '../query/compile'
import { runQuery } from '../query/run'
import { openDb } from './records'
import type { Workspace } from './types'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const QUERY_FAILED = 'The query could not be run.'

/**
 * Access ignores grid columns with nothing in the Field row. A blank column that still carries
 * criteria or a sort is kept, so compiling it reports the problem. This covers everything
 * `cleanQuery` (trailing blank columns) does, except that it keeps a trailing blank column that
 * has criteria or a sort (controller ruling), so `cleanQuery` itself is not used here.
 */
export function dropBlankColumns(q: QueryDef): QueryDef {
  const columns = q.columns.filter((c) => c.field.trim() !== '' || c.sort !== undefined || c.criteria.some((x) => x.trim() !== ''))
  return columns.length === q.columns.length ? q : { ...q, columns }
}

function messageOf(e: unknown): string {
  // compileQuery turns ParseError into AccessError("Syntax error in query expression '…'."),
  // so a ParseError here would be unexpected; it gets the general message.
  if (e instanceof AccessError) return e.message
  if (e instanceof ParseError) return QUERY_FAILED
  if (e instanceof SqlError) {
    const fn = /no such function: (\w+)/i.exec(e.message)
    if (fn) return `Undefined function '${fn[1]}' in expression.`
    return QUERY_FAILED
  }
  return QUERY_FAILED
}

export function prepareQuery(ws: Workspace, q: QueryDef): { ok: true; cq: CompiledQuery } | { ok: false; message: string } {
  try {
    return { ok: true, cq: compileQuery(dropBlankColumns(q), ws.model) }
  } catch (e) {
    return { ok: false, message: messageOf(e) }
  }
}

export async function executeQuery(
  ws: Workspace,
  cq: CompiledQuery,
  answers: Record<string, string>,
): Promise<{ ok: true; result: ResultSet } | { ok: false; message: string }> {
  let db
  try {
    db = await openDb(ws)
    return { ok: true, result: runQuery(db, cq, answers) }
  } catch (e) {
    return { ok: false, message: messageOf(e) }
  } finally {
    db?.close()
  }
}
