// Compiles a query-design grid (QueryDef) into SQLite SQL plus the Access SQL
// view text. Saved queries used as sources become WITH CTEs; parameters from
// every criteria cell and calculated field share one ?N numbering.

import { ParseError, type Expr } from '../dialect/ast'
import { autocorrectCriteria } from '../dialect/autocorrect'
import { parseCriteria, parseExpression } from '../dialect/parser'
import { emitAccessSql } from '../dialect/toAccessSql'
import { calculatedDisplay, inferType } from './exprType'
import { AccessError, emitSqlite, type Scope, type ValueType } from '../dialect/toSqlite'
import type { DatabaseModel, DataType, Field, GridColumn, QueryDef, TotalKind } from '../model/types'

export interface CompiledQuery {
  sqlite: string
  accessSql: string
  /** Parameter prompts; `?N` in `sqlite` binds `params[N-1]`. */
  params: string[]
  columnNames: string[]
  /** Type of what each parameter is compared with (aligned with `params`); null if unknown. */
  paramTypes: (DataType | 'Calculated' | null)[]
  /** The model field each result column shows directly (typed via fromStorage), else null. */
  columnFields: (Field | null)[]
  /**
   * Display type of each column (aligned with `columnNames`): the field's type for a plain field,
   * the inferred type for a calculated or aggregated one (numbers are 'Number', never Currency);
   * null when unknown. Used to format columns that have no model field.
   */
  columnTypes: (DataType | null)[]
}

/** A column a source exposes: a table field, or a saved query's result column. */
interface SourceColumn {
  name: string
  type: ValueType
  field: Field | null
  /** Display type (see CompiledQuery.columnTypes). */
  display: DataType | null
}
interface Source {
  name: string
  columns: SourceColumn[]
}

interface Context {
  model: DatabaseModel
  registry: string[]
  paramTypes: (ValueType | null)[]
  /** Saved-query CTEs in dependency order, keyed by lower-case name. */
  ctes: Map<string, { sql: string; columns: SourceColumn[] }>
  stack: string[]
}

interface Built {
  sql: string
  accessSql: string
  columns: SourceColumn[]
}

/** One grid column after resolution. */
interface Item {
  col: GridColumn
  total?: TotalKind
  star?: Source
  /** Set when the column shows a source column directly. */
  ref?: { source: Source; column: SourceColumn }
  alias?: string
  sql: string
  access: string
  type: ValueType
  /** Display type of the unaggregated column. */
  display: DataType | null
}

const AGGREGATES: Partial<Record<TotalKind, string>> = { Sum: 'Sum', Avg: 'Avg', Count: 'Count', Min: 'Min', Max: 'Max' }
/** `Name: expr`; the name before the first colon must not be inside [brackets], so `[Enter: genre]` is a prompt. */
export const ALIAS = /^\s*([A-Za-z_][A-Za-z0-9_ ]*?)\s*:(.*)$/s

const qi = (n: string) => `"${n.replace(/"/g, '""')}"`
const an = (n: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `[${n}]`)
const lower = (s: string) => s.toLowerCase()
const isDataType = (t: ValueType | null): t is DataType => t !== null && t !== 'Calculated'

function parse<T>(text: string, fn: (t: string) => T): T {
  try {
    return fn(text)
  } catch (e) {
    if (e instanceof ParseError) throw new AccessError(`Syntax error in query expression '${text.trim()}'.`)
    throw e
  }
}

function sourceOf(name: string, ctx: Context): Source {
  const table = ctx.model.tables.find((t) => lower(t.name) === lower(name))
  if (table) return { name: table.name, columns: table.fields.map((f) => ({ name: f.name, type: f.type, field: f, display: f.type })) }
  const saved = ctx.model.queries.find((x) => lower(x.name) === lower(name))
  if (!saved) throw new AccessError(`Cannot find the input table or query '${name}'.`)
  const key = lower(saved.name)
  if (ctx.stack.includes(key)) throw new AccessError(`Circular reference caused by '${saved.name}'.`)
  let cte = ctx.ctes.get(key)
  if (!cte) {
    ctx.stack.push(key)
    const built = build(saved, ctx)
    ctx.stack.pop()
    cte = { sql: `${qi(saved.name)} AS (\n${built.sql}\n)`, columns: built.columns }
    ctx.ctes.set(key, cte)
  }
  return { name: saved.name, columns: cte.columns }
}

/** Builds FROM text, chaining joined sources with INNER JOIN and cross-joining the rest. */
function fromClause(sources: Source[], joins: QueryDef['joins']): { sql: string; access: string } {
  const canon = (t: string) => sources.find((s) => lower(s.name) === lower(t))?.name
  const links = joins
    .map((j) => ({ l: canon(j.leftTable), lf: j.leftField, r: canon(j.rightTable), rf: j.rightField }))
    .filter((j): j is { l: string; lf: string; r: string; rf: string } => j.l !== undefined && j.r !== undefined && j.l !== j.r)
  const remaining = sources.map((s) => s.name)
  const sqlParts: string[] = []
  const accessParts: string[] = []
  while (remaining.length > 0) {
    const first = remaining.shift() as string
    const group = new Set([first])
    let sql = qi(first)
    let access = an(first)
    for (;;) {
      const next = remaining.find((n) => links.some((j) => (group.has(j.l) && j.r === n) || (group.has(j.r) && j.l === n)))
      if (next === undefined) break
      remaining.splice(remaining.indexOf(next), 1)
      const on = links.filter((j) => (group.has(j.l) && j.r === next) || (group.has(j.r) && j.l === next))
      const sqlOn = on.map((j) => `${qi(j.l)}.${qi(j.lf)} = ${qi(j.r)}.${qi(j.rf)}`).join(' AND ')
      const accessConds = on.map((j) => `${an(j.l)}.${an(j.lf)} = ${an(j.r)}.${an(j.rf)}`)
      const accessOn = accessConds.length > 1 ? accessConds.map((c) => `(${c})`).join(' AND ') : accessConds[0]
      sql = `${sql} INNER JOIN ${qi(next)} ON ${sqlOn}`
      access = `${group.size > 1 ? `(${access})` : access} INNER JOIN ${an(next)} ON ${accessOn}`
      group.add(next)
    }
    sqlParts.push(sql)
    accessParts.push(access)
  }
  return { sql: sqlParts.join(', '), access: accessParts.join(', ') }
}

function build(q: QueryDef, ctx: Context): Built {
  const sources = q.sources.map((s) => sourceOf(s, ctx))
  const aliases = new Map<string, string>()
  const aliasTypes = new Map<string, DataType | null>()

  const lookup = (ref: { table?: string; name: string }) => {
    const pool = ref.table ? sources.filter((s) => lower(s.name) === lower(ref.table as string)) : sources
    const hits = pool.flatMap((source) => {
      const column = source.columns.find((c) => lower(c.name) === lower(ref.name))
      return column ? [{ source, column }] : []
    })
    if (hits.length > 1) {
      throw new AccessError(
        `The specified field '${ref.name}' could refer to more than one table listed in the FROM clause of your SQL statement.`,
      )
    }
    return hits[0] ?? null
  }
  const scope: Scope = {
    resolve(ref) {
      const hit = lookup(ref)
      if (hit) return { sql: `${qi(hit.source.name)}.${qi(hit.column.name)}`, type: hit.column.type }
      const alias = ref.table ? undefined : aliases.get(lower(ref.name))
      return alias === undefined ? null : { sql: `(${alias})`, type: 'Calculated' }
    },
  }
  const isParameter = (ref: { table?: string; name: string }) => scope.resolve(ref) === null
  const refType = (ref: { table?: string; name: string }): DataType | null => {
    const hit = lookup(ref)
    if (hit) return hit.column.display
    return ref.table ? null : (aliasTypes.get(lower(ref.name)) ?? null)
  }
  /** Emits through the shared registry, recording the type of any new parameters. */
  const emit = (e: Expr, subject?: { sql: string; type: ValueType }, paramType: ValueType | null = 'Calculated') => {
    const before = ctx.registry.length
    const { sql, numericParams } = emitSqlite(e, scope, subject, ctx.registry)
    for (let i = before; i < ctx.registry.length; i++) {
      ctx.paramTypes.push(numericParams.includes(ctx.registry[i].toLowerCase()) ? 'Number' : paramType)
    }
    return sql
  }

  // ---- resolve grid columns ----
  let exprCount = 0
  const items: Item[] = q.columns.map((col) => {
    const total = q.totals ? (col.total ?? 'GroupBy') : undefined
    const text = col.field.trim()
    if (text === '*' || /\.\*$/.test(text)) {
      const tableName = col.table ?? (text === '*' ? (sources.length === 1 ? sources[0].name : undefined) : text.slice(0, -2))
      const star = sources.find((s) => tableName !== undefined && lower(s.name) === lower(tableName.replace(/^\[(.*)\]$/, '$1')))
      if (!star) throw new AccessError(`Cannot find the input table or query '${tableName ?? text}'.`)
      if (total) throw new AccessError(`Cannot group on fields selected with '*'.`)
      return { col, star, sql: '', access: `${an(star.name)}.*`, type: 'Calculated', display: null }
    }

    const direct = lookup({ table: col.table, name: text.replace(/^\[(.*)\]$/, '$1') })
    const aliased = direct ? null : ALIAS.exec(text)
    const alias = aliased ? aliased[1].trim() : undefined
    const exprText = aliased ? aliased[2] : text
    const expr: Expr | null = direct ? null : parse(exprText, parseExpression)
    const hit = direct ?? (expr?.k === 'ref' ? lookup({ table: expr.table ?? col.table, name: expr.name }) : null)
    if (hit) {
      return {
        col,
        total,
        ref: hit,
        alias,
        sql: `${qi(hit.source.name)}.${qi(hit.column.name)}`,
        access: `${an(hit.source.name)}.${an(hit.column.name)}`,
        type: hit.column.type,
        display: hit.column.display,
      }
    }
    const sql = emit(expr as Expr)
    const name = alias ?? `Expr${++exprCount}`
    const access = emitAccessSql(expr as Expr, undefined, isParameter)
    const display = calculatedDisplay(inferType(expr as Expr, refType))
    if (total !== 'Where') {
      aliases.set(lower(name), sql)
      aliasTypes.set(lower(name), display)
    }
    return { col, total, alias: name, sql, access, type: 'Calculated', display }
  })

  /** The selected/compared expression: the aggregate in a totals query, else the column itself. */
  const value = (it: Item) => {
    const agg = it.total && AGGREGATES[it.total]
    if (!agg) return { sql: it.sql, access: it.access, type: it.type, display: it.display, aggregate: false }
    // Min/Max keep a date a date (and text text); Count/Sum/Avg are numbers; money shows as a plain number.
    const display = it.total === 'Min' || it.total === 'Max' ? calculatedDisplay(it.display) : 'Number'
    return {
      sql: `${agg.toUpperCase()}(${it.sql})`,
      access: `${agg}(${it.access})`,
      type: 'Calculated' as ValueType,
      display: display as DataType | null,
      aggregate: true,
    }
  }

  // ---- SELECT list ----
  interface Out {
    name: string
    sql: string
    column: SourceColumn
    /** Set for a source column shown under its own name (subject to Table.Field renaming). */
    source?: Source
  }
  const outs: Out[] = []
  const accessSelect: string[] = []
  for (const it of items) {
    if (!it.col.show || it.total === 'Where') continue
    accessSelect.push(it.access)
    if (it.star) {
      const star = it.star
      for (const c of star.columns) outs.push({ name: c.name, sql: `${qi(star.name)}.${qi(c.name)}`, column: c, source: star })
      continue
    }
    const v = value(it)
    if (it.ref && !v.aggregate) {
      const name = it.alias ?? it.ref.column.name
      outs.push({ name, sql: v.sql, column: { ...it.ref.column, name }, source: it.alias ? undefined : it.ref.source })
      if (it.alias) accessSelect[accessSelect.length - 1] = `${v.access} AS ${an(name)}`
      continue
    }
    // Expressions always carry a name (alias or ExprN); aggregated fields default to SumOfField etc.
    const name = it.alias ?? `${it.total}Of${it.ref?.column.name}`
    outs.push({ name, sql: v.sql, column: { name, type: 'Calculated', field: null, display: v.display } })
    accessSelect[accessSelect.length - 1] = `${v.access} AS ${an(name)}`
  }
  if (outs.length === 0) throw new AccessError('Query must have at least one destination field.')

  // Access names a field shown from two different sources Table.Field.
  const clashes = outs.filter((o) => o.source && outs.some((x) => x.source && x.source !== o.source && lower(x.name) === lower(o.name)))
  for (const o of clashes) o.name = `${o.source?.name}.${o.name}`

  // ---- criteria ----
  const whereRows: { sql: string; access: string }[][] = []
  const havingRows: { sql: string; access: string }[][] = []
  for (const it of items) {
    if (it.star) continue
    const v = value(it)
    const fieldType = isDataType(v.type) ? v.type : null
    const subject = { sql: it.ref && !v.aggregate ? v.sql : `(${v.sql})`, type: v.type }
    it.col.criteria.forEach((cell, row) => {
      if (cell.trim() === '') return
      const corrected = autocorrectCriteria(cell, fieldType)
      const ast = parse(corrected, parseCriteria)
      const target = q.totals && it.total !== 'Where' ? havingRows : whereRows
      ;(target[row] ??= []).push({ sql: emit(ast, subject, v.type), access: `(${emitAccessSql(ast, `(${v.access})`, isParameter)})` })
    })
  }
  const combine = (rows: { sql: string; access: string }[][]) => {
    const used = rows.filter((r) => r && r.length > 0)
    return {
      sql: used.map((r) => `(${r.map((c) => c.sql).join(' AND ')})`).join(' OR '),
      access: used.map((r) => `(${r.map((c) => c.access).join(' AND ')})`).join(' OR '),
    }
  }
  const where = combine(whereRows)
  const having = combine(havingRows)

  // ---- GROUP BY / ORDER BY ----
  const groups = q.totals ? items.filter((it) => !it.star && it.total === 'GroupBy') : []
  const sorts = items.filter((it) => !it.star && it.col.sort && it.total !== 'Where')
  const orderSql = sorts.map((it) => {
    const v = value(it)
    const expr = it.ref && !v.aggregate ? v.sql : `(${v.sql}) COLLATE NOCASE`
    return it.col.sort === 'desc' ? `${expr} DESC` : expr
  })
  const orderAccess = sorts.map((it) => `${value(it).access}${it.col.sort === 'desc' ? ' DESC' : ''}`)

  // ---- assemble ----
  const from = fromClause(sources, q.joins)
  const sql = [`SELECT ${outs.map((o) => `${o.sql} AS ${qi(o.name)}`).join(', ')}`, `FROM ${from.sql}`]
  if (where.sql) sql.push(`WHERE ${where.sql}`)
  if (groups.length) sql.push(`GROUP BY ${groups.map((g) => g.sql).join(', ')}`)
  if (having.sql) sql.push(`HAVING ${having.sql}`)
  if (orderSql.length) sql.push(`ORDER BY ${orderSql.join(', ')}`)

  const access = [`SELECT ${accessSelect.join(', ')}`, `FROM ${from.access}`]
  if (where.access) access.push(`WHERE ${where.access}`)
  if (groups.length) access.push(`GROUP BY ${groups.map((g) => g.access).join(', ')}`)
  if (having.access) access.push(`HAVING ${having.access}`)
  if (orderAccess.length) access.push(`ORDER BY ${orderAccess.join(', ')}`)

  return {
    sql: sql.join('\n'),
    accessSql: `${access.join('\n')};`,
    columns: outs.map((o) => ({ name: o.name, type: o.column.type, field: o.column.field, display: o.column.display })),
  }
}

/** Compiles a query grid; throws AccessError with Access's wording. */
export function compileQuery(q: QueryDef, model: DatabaseModel): CompiledQuery {
  const ctx: Context = { model, registry: [], paramTypes: [], ctes: new Map(), stack: [lower(q.name)] }
  const built = build(q, ctx)
  const ctes = [...ctx.ctes.values()].map((c) => c.sql)
  return {
    sqlite: ctes.length ? `WITH ${ctes.join(',\n')}\n${built.sql}` : built.sql,
    accessSql: built.accessSql,
    params: ctx.registry,
    columnNames: built.columns.map((c) => c.name),
    paramTypes: ctx.paramTypes,
    columnFields: built.columns.map((c) => c.field),
    columnTypes: built.columns.map((c) => c.display),
  }
}
