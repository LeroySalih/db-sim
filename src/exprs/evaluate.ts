// Evaluates form and report control expressions in SQL against a Record Source, so totals are the
// SQL engine's own numbers (the same SUM/AVG/COUNT/MIN/MAX a Totals query runs). Headless and pure:
// never throws, never changes its inputs; the caller owns (opens and closes) the AccessDb.
//
// - kind 'record': a per-record expression, against the first source row matching `rowWhere`.
// - kind 'aggregate': Sum/Avg/Count/Min/Max allowed; over all rows matching `rowWhere` (a group),
//   or the whole source when `rowWhere` is absent.
// - evaluateRowExpr: a per-record expression against a row the caller already has (a form's
//   current record), whose values are bound as a one-row table.
// Field names resolve to the source's columns; a name that is one of the source query's parameter
// prompts shows the answer; any other unknown name is an error (no new prompts). [Page]/[Pages]
// are not handled here. A leading "=" (as in a Control Source) is ignored.

import { ParseError, type Expr } from '../dialect/ast'
import { parseExpression } from '../dialect/parser'
import { AccessError, emitSqlite, type Scope } from '../dialect/toSqlite'
import { SqlError, type AccessDb } from '../engine/database'
import type { CellValue, DataType } from '../model/types'
import { inferType } from '../query/exprType'
import type { RecordSource } from './recordSource'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const INVALID_SYNTAX = 'The expression you entered contains invalid syntax.'
export const UNKNOWN_FIELD = (name: string) => `Can't find the field '${name}' referred to in your expression.`
export const EVAL_FAILED = 'The expression could not be worked out.'

export interface EvalContext {
  db: AccessDb
  /**
   * The record source. Its `params` (the parameter answers bound when it was resolved, Null when
   * not answered) are the only answers evaluation uses: resolve the source with the answers.
   */
  rs: RecordSource
}

export type EvalResult = { ok: true; value: CellValue } | { ok: false; message: string }
export type RowWhere = { column: string; value: CellValue }[]

type SqlValue = string | number | null

const qi = (n: string) => `"${n.replace(/"/g, '""')}"`
const lower = (s: string) => s.toLowerCase()

class EvalFailure extends Error {}

/** Index of the source column `ref` names, or -1. `[T].[F]` also matches a column named "T.F". */
function columnIndex(rs: RecordSource, ref: { table?: string; name: string }): number {
  if (ref.table !== undefined) {
    const qualified = rs.columns.findIndex((c) => lower(c) === lower(`${ref.table}.${ref.name}`))
    if (qualified >= 0) return qualified
  }
  return rs.columns.findIndex((c) => lower(c) === lower(ref.name))
}

function toSqlValue(v: CellValue | undefined): SqlValue {
  if (v === undefined || v === null) return null
  if (typeof v === 'boolean') return v ? -1 : 0
  return v
}

/** Converts a raw SQLite result to an app value by its inferred type (Yes/No → boolean). */
function fromSql(v: unknown, type: DataType | null): CellValue {
  if (v === null || v === undefined) return null
  if (type === 'YesNo' && typeof v === 'number') return v !== 0
  if (type === 'DateTime') return String(v)
  return v as CellValue
}

interface Compiled {
  sql: string
  type: DataType | null
  /** Values for the source's prompts (`?1..?N`); later placeholders are numbered after them. */
  params: SqlValue[]
}

/** Parses and emits `text`; field refs become `columnSql(i)`. */
function compile(ctx: EvalContext, text: string, aggregates: boolean, columnSql: (i: number) => string): Compiled {
  const body = text.trim().replace(/^=/, '')
  let ast: Expr
  try {
    ast = parseExpression(body, { aggregates })
  } catch (e) {
    if (e instanceof ParseError) throw new EvalFailure(INVALID_SYNTAX)
    throw e
  }
  const { rs } = ctx
  const scope: Scope = {
    resolve(ref) {
      const i = columnIndex(rs, ref)
      return i < 0 ? null : { sql: columnSql(i), type: rs.types[i] ?? 'Calculated' }
    },
  }
  // Seeding the prompt list with the source's prompts makes a name that is one of them reuse its ?N.
  const registry = [...rs.prompts]
  const { sql } = emitSqlite(ast, scope, undefined, registry, { aggregates })
  if (registry.length > rs.prompts.length) throw new EvalFailure(UNKNOWN_FIELD(registry[rs.prompts.length]))
  const type = inferType(ast, (ref) => {
    const i = columnIndex(rs, ref)
    return i < 0 ? null : (rs.types[i] ?? null)
  })
  return { sql, type, params: [...rs.params] }
}

function messageOf(e: unknown): string {
  if (e instanceof EvalFailure || e instanceof AccessError) return e.message
  if (e instanceof SqlError) {
    const fn = /no such function: (\w+)/i.exec(e.message)
    return fn ? `Undefined function '${fn[1]}' in expression.` : EVAL_FAILED
  }
  // The emitter's own plain errors (e.g. adding two dates) carry pupil-facing wording.
  if (e instanceof Error && !(e instanceof TypeError) && !(e instanceof RangeError)) return e.message
  return EVAL_FAILED
}

function run(ctx: EvalContext, sql: string, params: SqlValue[], type: DataType | null): CellValue {
  const rows = ctx.db.exec(sql, params).rows
  return rows.length === 0 ? null : fromSql(rows[0][0], type)
}

/**
 * Evaluates `expr` over the record source: per record (`kind: 'record'`, first row matching
 * `rowWhere`, Null when none) or as an aggregate (`kind: 'aggregate'`, over every row matching
 * `rowWhere`, or all rows). `rowWhere` matches like Group By: Null matches Null, text ignores case.
 */
export async function evaluateRecordExpr(
  ctx: EvalContext,
  expr: string,
  rowWhere: RowWhere | undefined,
  kind: 'record' | 'aggregate',
): Promise<EvalResult> {
  try {
    const c = compile(ctx, expr, kind === 'aggregate', (i) => `src.${qi(ctx.rs.columns[i])}`)
    const params = [...c.params]
    const conds = (rowWhere ?? []).map(({ column, value }) => {
      const i = columnIndex(ctx.rs, { name: column })
      if (i < 0) throw new EvalFailure(UNKNOWN_FIELD(column))
      params.push(toSqlValue(value))
      // Text matches ignoring case, as Access groups it, also for a saved query's calculated text column.
      const text = ctx.rs.types[i] === 'ShortText' || ctx.rs.types[i] === 'LongText'
      return `src.${qi(ctx.rs.columns[i])} IS ?${params.length}${text ? ' COLLATE NOCASE' : ''}`
    })
    const sql = [`SELECT ${c.sql} FROM (\n${ctx.rs.sql}\n) AS src`]
    if (conds.length) sql.push(`WHERE ${conds.join(' AND ')}`)
    if (kind === 'record') sql.push('LIMIT 1')
    return { ok: true, value: run(ctx, sql.join('\n'), params, c.type) }
  } catch (e) {
    return { ok: false, message: messageOf(e) }
  }
}

/**
 * Evaluates a per-record `expr` against `row` (values keyed by column name, matched ignoring case;
 * a column the row lacks is Null). Aggregates are not allowed. The source's rows are not read.
 */
export async function evaluateRowExpr(ctx: EvalContext, expr: string, row: Record<string, CellValue>): Promise<EvalResult> {
  try {
    const c = compile(ctx, expr, false, (i) => `src.${qi(ctx.rs.columns[i])}`)
    const params = [...c.params]
    const keys = Object.keys(row)
    const cols = ctx.rs.columns.map((name) => {
      const key = keys.find((k) => lower(k) === lower(name))
      params.push(toSqlValue(key === undefined ? null : row[key]))
      return `?${params.length} AS ${qi(name)}`
    })
    const sql = `WITH src AS (SELECT ${cols.join(', ')})\nSELECT ${c.sql} FROM src`
    return { ok: true, value: run(ctx, sql, params, c.type) }
  } catch (e) {
    return { ok: false, message: messageOf(e) }
  }
}
