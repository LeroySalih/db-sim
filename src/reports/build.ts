// Builds a report for Print Preview: reads the record source once in report order, walks the rows
// placing Report/Group Headers, Detail and Group/Report Footers, works out every control's text,
// then splits the bands into A4 pages (paginate.ts) and fills in each page's Page Header/Footer.
// Headless and pure: never throws to callers, never mutates its inputs, closes the database it opens.
//
// Order: group fields first (each in its own direction), then the sort fields. Null sorts first
// ascending and last descending, text ignores case (as Access, and as the Totals queries group).
//
// Values (Review Focus 1: the numbers are the SQL engine's own):
// - a text box bound to a field shows the row's value, formatted with the control's Format, else
//   the field's. Detail uses its own row; a Group/Report Header the first row of its group/report,
//   a Group/Report Footer the last; a Page Header the first row on its page, a Page Footer the last.
// - `=expr` without a total is worked out against that same row (evaluateRowExpr).
// - `=expr` with Sum/Avg/Count/Min/Max is worked out in SQL over the section's rows
//   (evaluateRecordExpr 'aggregate'): a Group Header/Footer over its group (matched on the group
//   fields of its level and every outer level), Detail over its innermost group, the Report and Page
//   sections over every row. Outside the totals it may only use the fields the section is grouped
//   on (never a value from an arbitrary row of the group).
// - [Page] and [Pages] (Page Header/Footer only) are the page number and page count; Date() and
//   Now() are read once per build.
// - results are formatted by type: a Currency field, or a total or sum of Currency, shows £ with 2
//   decimal places; other numbers up to 10 significant digits (no floating-point noise); dates
//   dd/mm/yyyy; Yes/No as Yes/No. A control's Format overrides this.
import { ParseError, type Expr } from '../dialect/ast'
import { tokenize, type Token } from '../dialect/lexer'
import { parseExpression } from '../dialect/parser'
import { INVALID_SYNTAX, UNKNOWN_FIELD, evaluateRecordExpr, evaluateRowExpr, type EvalContext, type RowWhere } from '../exprs/evaluate'
import { resolveRecordSource, type RecordSource } from '../exprs/recordSource'
import { formatValue } from '../format/display'
import { fromStorage } from '../model/storage'
import type { Band, CellValue, DataType, Field, ReportControl, ReportDef } from '../model/types'
import { inferType } from '../query/exprType'
import { prepareQuery } from '../workspace/queryRun'
import { openDb } from '../workspace/records'
import { reportSourceProblem } from '../workspace/reports'
import type { Workspace } from '../workspace/types'
import { paginate, widerThanPage, WIDER_THAN_PAGE, type FlowBand } from './paginate'
import type { BandKind, PlacedBand, PlacedControl, RenderedPage, RenderedReport } from './types'

/** Access's own text for a control whose expression fails. */
export const ERROR_TEXT = '#Error'
// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const MIXED_TOTAL = (name: string) => `The field '${name}' can't be combined with a total in this section.`
export const REPORT_FAILED = 'The report could not be built.'

export interface BuildOptions {
  /** The time Date() and Now() read (default: the time of the build). */
  now?: Date
}

export type BuildResult = { ok: true; report: RenderedReport } | { ok: false; message: string }

type Row = Record<string, CellValue>

const qi = (n: string) => `"${n.replace(/"/g, '""')}"`
const lower = (s: string) => s.toLowerCase()
const isText = (t: DataType | null | undefined) => t === 'ShortText' || t === 'LongText'
/** SQLite's NOCASE folds ASCII letters only; group changes are detected the same way. */
const fold = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase())
const AGGREGATES = new Set(['sum', 'avg', 'count', 'min', 'max'])

class BuildFailure extends Error {}

/** Index of the source column `ref` names, or -1 (`[T].[F]` also matches a column named "T.F"). */
function columnIndex(rs: RecordSource, ref: { table?: string; name: string }): number {
  if (ref.table !== undefined) {
    const qualified = rs.columns.findIndex((c) => lower(c) === lower(`${ref.table}.${ref.name}`))
    if (qualified >= 0) return qualified
  }
  return rs.columns.findIndex((c) => lower(c) === lower(ref.name))
}

/** The model field behind each source column (null for a calculated query column). */
function sourceFields(ws: Workspace, source: string, rs: RecordSource): (Field | null)[] {
  const table = ws.model.tables.find((t) => lower(t.name) === lower(source))
  if (table) return rs.columns.map((c) => table.fields.find((f) => f.name === c) ?? null)
  const query = ws.model.queries.find((q) => lower(q.name) === lower(source))
  const prepared = query ? prepareQuery(ws, query) : null
  return rs.columns.map((_, i) => (prepared?.ok ? (prepared.cq.columnFields[i] ?? null) : null))
}

/** A raw SQLite value as the app value (Yes/No as boolean, dates as ISO text). */
function toApp(v: CellValue, field: Field | null, type: DataType | null): CellValue {
  if (field) return fromStorage(field, v)
  if (v === null || v === undefined) return null
  if (type === 'YesNo') return Number(v) !== 0
  if (type === 'DateTime') return String(v)
  return v
}

function sameKey(a: CellValue, b: CellValue, type: DataType | null): boolean {
  if (a === null || b === null) return a === b
  if (isText(type) && typeof a === 'string' && typeof b === 'string') return fold(a) === fold(b)
  return a === b
}

const shown = (b: Band | null | undefined): b is Band => b !== null && b !== undefined && b.height > 0

// ---- expression helpers ----

function isAggregateCall(e: Expr): boolean {
  return e.k === 'call' && AGGREGATES.has(lower(e.name))
}

function children(e: Expr): Expr[] {
  switch (e.k) {
    case 'unary':
      return [e.e]
    case 'bin':
      return [e.l, e.r]
    case 'like':
      return [e.e, e.pattern]
    case 'between':
      return [e.e, e.lo, e.hi]
    case 'in':
      return [e.e, ...e.list]
    case 'isnull':
      return [e.e]
    case 'call':
      return e.args
    default:
      return []
  }
}

function containsAggregate(e: Expr): boolean {
  return isAggregateCall(e) || children(e).some(containsAggregate)
}

/** Field references outside any total. */
function bareRefs(e: Expr, out: { table?: string; name: string }[] = []): { table?: string; name: string }[] {
  if (e.k === 'ref') out.push(e)
  else if (!isAggregateCall(e)) for (const c of children(e)) bareRefs(c, out)
  return out
}

/** True when a numeric result is money: a Currency field, or a total, sum or multiple of one. */
function isMoney(e: Expr, rs: RecordSource): boolean {
  const m = (x: Expr | undefined) => (x === undefined ? false : isMoney(x, rs))
  switch (e.k) {
    case 'ref': {
      const i = columnIndex(rs, e)
      return i >= 0 && rs.types[i] === 'Currency'
    }
    case 'unary':
      return e.op === '-' && m(e.e)
    case 'bin':
      if (e.op === '+' || e.op === '-') return m(e.l) || m(e.r)
      if (e.op === '*' || e.op === '/') return m(e.l) !== m(e.r)
      return false
    case 'call':
      switch (lower(e.name)) {
        case 'sum':
        case 'avg':
        case 'min':
        case 'max':
        case 'round':
          return m(e.args[0])
        case 'iif':
          return m(e.args[1]) && m(e.args[2])
        default:
          return false
      }
    default:
      return false
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const isoDateTime = (d: Date) => `${isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

/**
 * Replaces Date() and Now() with date literals of `now`, and (in a Page Header/Footer) [Page] and
 * [Pages] with the numbers. Works on tokens, so text inside strings is left alone.
 */
function substitute(text: string, now: Date, page: { page: number; pages: number } | null): string {
  let tokens: Token[]
  try {
    tokens = tokenize(text)
  } catch {
    return text // evaluation reports the syntax error
  }
  const isOp = (t: Token | undefined, v: string) => t !== undefined && t.t === 'op' && t.v === v
  let out = ''
  let last = 0
  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k]
    if (tok.t !== 'field' && tok.t !== 'ident') continue
    if (isOp(tokens[k - 1], '.') || isOp(tokens[k + 1], '.')) continue
    const name = lower(tok.v.trim())
    let replacement: string | null = null
    let end = tok.end
    if (tok.t === 'ident' && (name === 'now' || name === 'date') && isOp(tokens[k + 1], '(') && isOp(tokens[k + 2], ')')) {
      replacement = `#${name === 'now' ? isoDateTime(now) : isoDate(now)}#`
      end = tokens[k + 2].end
      k += 2
    } else if (page && (name === 'page' || name === 'pages') && !isOp(tokens[k + 1], '(')) {
      replacement = String(name === 'page' ? page.page : page.pages)
    }
    if (replacement === null) continue
    out += text.slice(last, tok.pos) + replacement
    last = end
  }
  return out + text.slice(last)
}

// ---- building ----

interface Scope {
  /** The row bound fields and per-record expressions read (empty when there are no rows). */
  row: Row
  /** Index of that row, or null when there is none. */
  rowIndex: number | null
  /** The rows totals run over: undefined for every row. */
  where?: RowWhere
  /** Columns the section is grouped on (allowed next to a total). */
  keys: number[]
}

interface FlowItem {
  kind: BandKind
  level?: number
  band: Band
  scope: Scope
}

interface Env {
  ctx: EvalContext
  rs: RecordSource
  fields: (Field | null)[]
  now: Date
  /** Messages of expressions that failed, each once. */
  messages: string[]
}

function fail(env: Env, message: string): string {
  if (!env.messages.includes(message)) env.messages.push(message)
  return ERROR_TEXT
}

function formatResult(value: CellValue, type: DataType | null, format: string | undefined): string {
  if (value === null || value === undefined) return ''
  const effective: DataType = type ?? (typeof value === 'number' ? 'Number' : typeof value === 'boolean' ? 'YesNo' : 'ShortText')
  return formatValue({ name: '', type: effective, format: format || undefined }, value)
}

function formatBound(env: Env, i: number, value: CellValue, format: string | undefined): string {
  const field: Field = env.fields[i] ?? {
    name: env.rs.columns[i],
    type: env.rs.types[i] ?? (typeof value === 'number' ? 'Number' : typeof value === 'boolean' ? 'YesNo' : 'ShortText'),
  }
  return formatValue({ ...field, format: format || field.format }, value)
}

async function controlText(env: Env, c: ReportControl, scope: Scope, page: { page: number; pages: number } | null): Promise<string> {
  if (c.kind === 'label') return c.caption ?? ''
  if (c.kind === 'line') return ''
  const source = (c.source ?? '').trim()
  if (source === '') return ''
  const format = c.style?.format
  if (!source.startsWith('=')) {
    const i = columnIndex(env.rs, { name: source })
    if (i < 0) return fail(env, UNKNOWN_FIELD(source))
    const key = Object.keys(scope.row).find((k) => lower(k) === lower(env.rs.columns[i]))
    return formatBound(env, i, key === undefined ? null : scope.row[key], format)
  }
  const text = substitute(source.slice(1), env.now, page)
  let ast: Expr
  try {
    ast = parseExpression(text, { aggregates: true })
  } catch (e) {
    if (e instanceof ParseError) return fail(env, INVALID_SYNTAX)
    throw e
  }
  let result
  if (containsAggregate(ast)) {
    for (const ref of bareRefs(ast)) {
      const i = columnIndex(env.rs, ref)
      if (i >= 0 && !scope.keys.includes(i)) return fail(env, MIXED_TOTAL(ref.name))
    }
    result = await evaluateRecordExpr(env.ctx, text, scope.where, 'aggregate')
  } else {
    result = await evaluateRowExpr(env.ctx, text, scope.row)
  }
  if (!result.ok) return fail(env, result.message)
  let type = inferType(ast, (ref) => {
    const i = columnIndex(env.rs, ref)
    return i < 0 ? null : (env.rs.types[i] ?? null)
  })
  if (type === 'Number' && isMoney(ast, env.rs)) type = 'Currency'
  return formatResult(result.value, type, format)
}

async function placeBand(
  env: Env,
  kind: BandKind,
  level: number | undefined,
  band: Band,
  scope: Scope,
  page: { page: number; pages: number } | null,
): Promise<PlacedBand> {
  const controls: PlacedControl[] = []
  for (const c of band.controls) {
    controls.push({
      id: c.id,
      kind: c.kind,
      x: c.rect.x,
      y: c.rect.y,
      w: c.rect.w,
      h: c.rect.h,
      text: await controlText(env, c, scope, page),
      style: { ...(c.style ?? {}) },
    })
  }
  return level === undefined ? { kind, height: band.height, controls } : { kind, level, height: band.height, controls }
}

/** Reads the source once in report order (group fields, then sort fields). */
function orderedRows(env: Env, def: ReportDef): Row[] {
  const { rs } = env
  const order = [...def.groups.map((g) => ({ field: g.field, dir: g.dir })), ...def.sort]
  const orderSql = order.map(({ field, dir }) => {
    const i = columnIndex(rs, { name: field })
    if (i < 0) throw new BuildFailure(`The field '${field}' is not in '${def.source}'.`)
    return `src.${qi(rs.columns[i])}${isText(rs.types[i]) ? ' COLLATE NOCASE' : ''}${dir === 'desc' ? ' DESC' : ''}`
  })
  const sql = [`SELECT ${rs.columns.map((c) => `src.${qi(c)}`).join(', ')} FROM (\n${rs.sql}\n) AS src`]
  if (orderSql.length) sql.push(`ORDER BY ${orderSql.join(', ')}`)
  const raw = env.ctx.db.exec(sql.join('\n'), [...rs.params])
  return raw.rows.map((r) => {
    const row: Row = {}
    rs.columns.forEach((c, i) => {
      row[c] = toApp(r[i], env.fields[i], rs.types[i])
    })
    return row
  })
}

/** The flow of the report: Report Header, then per group change headers, rows and footers, then Report Footer. */
function flowItems(env: Env, def: ReportDef, rows: Row[]): FlowItem[] {
  const { rs } = env
  const groupCols = def.groups.map((g) => columnIndex(rs, { name: g.field }))
  const G = groupCols.length
  const items: FlowItem[] = []
  const at = (r: number | null): Row => (r === null ? {} : rows[r])
  const first = rows.length ? 0 : null
  const last = rows.length ? rows.length - 1 : null
  const where = (level: number, r: number): RowWhere =>
    groupCols.slice(0, level + 1).map((i) => ({ column: rs.columns[i], value: rows[r][rs.columns[i]] }))
  const keysTo = (level: number) => groupCols.slice(0, level + 1)

  if (shown(def.reportHeader)) items.push({ kind: 'reportHeader', band: def.reportHeader, scope: { row: at(first), rowIndex: first, keys: [] } })

  const starts: number[] = []
  const closeFooters = (from: number, lastRow: number) => {
    for (let level = G - 1; level >= from; level--) {
      const band = def.groupFooters[level]
      if (!def.groups[level].footer || !shown(band)) continue
      items.push({ kind: 'groupFooter', level, band, scope: { row: rows[lastRow], rowIndex: lastRow, where: where(level, starts[level]), keys: keysTo(level) } })
    }
  }
  rows.forEach((row, r) => {
    let change = r === 0 ? 0 : G
    if (r > 0) {
      for (let level = 0; level < G; level++) {
        const col = rs.columns[groupCols[level]]
        if (!sameKey(rows[r - 1][col], row[col], rs.types[groupCols[level]])) {
          change = level
          break
        }
      }
      closeFooters(change, r - 1)
    }
    for (let level = change; level < G; level++) {
      starts[level] = r
      const band = def.groupHeaders[level]
      if (!def.groups[level].header || !shown(band)) continue
      items.push({ kind: 'groupHeader', level, band, scope: { row, rowIndex: r, where: where(level, r), keys: keysTo(level) } })
    }
    if (shown(def.detail)) {
      items.push({ kind: 'detail', band: def.detail, scope: { row, rowIndex: r, where: G ? where(G - 1, starts[G - 1]) : undefined, keys: keysTo(G - 1) } })
    }
  })
  if (rows.length) closeFooters(0, rows.length - 1)

  if (shown(def.reportFooter)) items.push({ kind: 'reportFooter', band: def.reportFooter, scope: { row: at(last), rowIndex: last, keys: [] } })
  return items
}

function allBands(def: ReportDef): Band[] {
  return [def.reportHeader, def.pageHeader, ...def.groupHeaders, def.detail, ...def.groupFooters, def.pageFooter, def.reportFooter].filter(
    (b): b is Band => b !== null && b !== undefined,
  )
}

/**
 * Builds `def` over its record source. `answers` answer a source query's parameter prompts (an
 * unanswered prompt is Null). A missing source or field gives `reportSourceProblem`'s message.
 */
export async function buildReport(ws: Workspace, def: ReportDef, answers: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  const problem = reportSourceProblem(ws, def)
  if (problem) return { ok: false, message: problem }
  const resolved = resolveRecordSource(ws, def.source, answers)
  if (!resolved.ok) return resolved
  const rs = resolved.rs
  let db
  try {
    db = await openDb(ws)
    const env: Env = { ctx: { db, rs }, rs, fields: sourceFields(ws, def.source, rs), now: options.now ?? new Date(), messages: [] }
    const rows = orderedRows(env, def)
    const items = flowItems(env, def, rows)
    const placed: PlacedBand[] = []
    for (const it of items) placed.push(await placeBand(env, it.kind, it.level, it.band, it.scope, null))

    const orientation = def.page.orientation
    const pageHeader = shown(def.pageHeader) ? def.pageHeader : null
    const pageFooter = shown(def.pageFooter) ? def.pageFooter : null
    const flow: FlowBand[] = items.map((it) => (it.level === undefined ? { kind: it.kind, height: it.band.height } : { kind: it.kind, level: it.level, height: it.band.height }))
    const layout = paginate({ orientation, pageHeaderHeight: pageHeader?.height ?? 0, pageFooterHeight: pageFooter?.height ?? 0, bands: flow })

    const pages: RenderedPage[] = []
    let seen: number | null = null
    for (const [p, indexes] of layout.pages.entries()) {
      const onPage = indexes.map((i) => items[i].scope.rowIndex).filter((r): r is number => r !== null)
      const firstRow: number | null = onPage.length ? onPage[0] : seen
      const lastRow: number | null = onPage.length ? onPage[onPage.length - 1] : seen
      seen = lastRow
      const vars = { page: p + 1, pages: layout.pages.length }
      const pageScope = (r: number | null): Scope => ({ row: r === null ? {} : rows[r], rowIndex: r, keys: [] })
      const bands: PlacedBand[] = indexes.map((i) => placed[i])
      const lead = bands.length && bands[0].kind === 'reportHeader' ? [bands.shift()!] : []
      if (pageHeader) lead.push(await placeBand(env, 'pageHeader', undefined, pageHeader, pageScope(firstRow), vars))
      if (pageFooter) bands.push(await placeBand(env, 'pageFooter', undefined, pageFooter, pageScope(lastRow), vars))
      pages.push({ number: p + 1, width: layout.width, height: layout.height, bands: [...lead, ...bands] })
    }

    const wide = widerThanPage(allBands(def).flatMap((b) => b.controls.map((c) => c.rect)), orientation)
    const warnings = [...(wide ? [WIDER_THAN_PAGE] : []), ...layout.warnings, ...env.messages]
    return { ok: true, report: { pages, warnings, rowCount: rows.length } }
  } catch (e) {
    return { ok: false, message: e instanceof BuildFailure ? e.message : REPORT_FAILED }
  } finally {
    db?.close()
  }
}
