// Emits SQLite SQL for an Access expression AST. Access functions map to the
// ACC_* UDFs registered by the engine; unresolved names become parameters.

import type { Expr } from './ast'
import { emitAccessSql } from './toAccessSql'
import { parseUkDate } from '../model/dates'
import type { DataType } from '../model/types'

/** An error that carries an exact Access message. */
export class AccessError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccessError'
  }
}

export type ValueType = DataType | 'Calculated'
export interface Scope {
  resolve(ref: { table?: string; name: string }): { sql: string; type: ValueType } | null
}
export interface EmitOptions {
  /**
   * Allow the aggregate functions Sum, Avg, Count (with `Count(*)`), Min and Max (report and form
   * control expressions only). Without it they are undefined functions, as in query grids.
   */
  aggregates?: boolean
}
export interface EmitResult {
  sql: string
  /** Parameter prompt texts in order of first use; `?N` in `sql` binds `params[N-1]`. */
  params: string[]
  /** Lower-cased prompts used as the day count in date ± n; they take a number, not a date. */
  numericParams: string[]
}

const MISMATCH = 'Data type mismatch in criteria expression.'
const NUMERIC: ReadonlySet<ValueType> = new Set(['Number', 'Currency', 'AutoNumber'])
const COMPARISON = new Set(['=', '<>', '<', '>', '<=', '>='])
const DECIMAL = /^-?\d+(\.\d+)?$/
const NOCASE = 'COLLATE NOCASE'

/** Access function name (lower case) → [UDF, min args, max args]. */
const FUNCTIONS = new Map<string, [string, number, number]>([
  ['year', ['ACC_YEAR', 1, 1]],
  ['month', ['ACC_MONTH', 1, 1]],
  ['day', ['ACC_DAY', 1, 1]],
  ['date', ['ACC_DATE', 0, 0]],
  ['now', ['ACC_NOW', 0, 0]],
  ['round', ['ACC_ROUND', 1, 2]],
  ['ucase', ['ACC_UCASE', 1, 1]],
  ['lcase', ['ACC_LCASE', 1, 1]],
  ['left', ['ACC_LEFT', 2, 2]],
  ['right', ['ACC_RIGHT', 2, 2]],
  ['len', ['ACC_LEN', 1, 1]],
])

/** Aggregate function name (lower case) → SQLite aggregate; the same SQL a Totals query uses. */
const AGGREGATES = new Map<string, string>([
  ['sum', 'SUM'],
  ['avg', 'AVG'],
  ['count', 'COUNT'],
  ['min', 'MIN'],
  ['max', 'MAX'],
])

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`

class Emitter {
  readonly params: string[]
  readonly numericParams = new Set<string>()
  private readonly scope: Scope
  private readonly subject?: { sql: string; type: ValueType }
  private readonly aggregates: boolean
  /** The aggregate whose argument is being emitted; another aggregate inside it is not allowed. */
  private outer: Expr | null = null

  constructor(scope: Scope, subject: { sql: string; type: ValueType } | undefined, params: string[], options: EmitOptions) {
    this.scope = scope
    this.subject = subject
    this.params = params
    this.aggregates = options.aggregates === true
  }

  /** The field type of a subject or resolvable ref, else null (no type check). */
  private typeOf(e: Expr): ValueType | null {
    if (e.k === 'subject') return this.subject?.type ?? null
    if (e.k === 'ref') return this.scope.resolve(e)?.type ?? null
    return null
  }

  /** Emits `value` compared against a field of `type`, converting or rejecting string literals. */
  private operand(value: Expr, type: ValueType | null): string {
    if (value.k !== 'str' || type === null) return this.emit(value)
    if (NUMERIC.has(type)) {
      const t = value.v.trim()
      if (!DECIMAL.test(t)) throw new AccessError(MISMATCH)
      return String(Number(t))
    }
    if (type === 'DateTime') {
      const iso = parseUkDate(value.v)
      if (iso === null) throw new AccessError(MISMATCH)
      return sqlString(iso)
    }
    return this.emit(value)
  }

  /** Emits both sides of a comparison, type-checking each against the other. */
  private pair(l: Expr, r: Expr): [string, string] {
    return [this.operand(l, this.typeOf(r)), this.operand(r, this.typeOf(l))]
  }

  /** True when `e` is a name that resolves to no field, i.e. a [Prompt]. */
  private isPrompt(e: Expr): boolean {
    return e.k === 'ref' && this.scope.resolve(e) === null
  }

  /** Whether the right operand of `+`/`-` is a date; a prompt after a date is a day count. */
  private rightIsDate(l: Expr, r: Expr): boolean {
    return !(this.isPrompt(r) && this.isDate(l)) && this.isDate(r)
  }

  private parameter(ref: { table?: string; name: string }): string {
    const prompt = ref.table ? `${ref.table}.${ref.name}` : ref.name
    let i = this.params.findIndex((p) => p.toLowerCase() === prompt.toLowerCase())
    if (i < 0) i = this.params.push(prompt) - 1
    return `?${i + 1}`
  }

  emit(e: Expr): string {
    switch (e.k) {
      case 'num':
        return String(e.v)
      case 'str':
        return sqlString(e.v)
      case 'date':
        return sqlString(e.iso)
      case 'bool':
        return e.v ? '-1' : '0'
      case 'null':
        return 'NULL'
      case 'ref':
        return this.scope.resolve(e)?.sql ?? this.parameter(e)
      case 'subject':
        if (!this.subject) throw new Error('Criteria subject used but no subject was given')
        return this.subject.sql
      // Boolean-valued nodes are negated so True is -1, as Access (and stored Yes/No) uses;
      // -(NULL) stays NULL, so three-valued logic is preserved and WHERE treats -1 as true.
      // Text compares case-insensitively everywhere via COLLATE NOCASE on the left operand.
      case 'unary':
        return e.op === 'Not' ? `-(NOT ${this.emit(e.e)})` : `(-${this.emit(e.e)})`
      case 'bin': {
        if (COMPARISON.has(e.op)) {
          const [l, r] = this.pair(e.l, e.r)
          return `-(${l} ${NOCASE} ${e.op} ${r})`
        }
        const l = this.emit(e.l)
        const r = this.emit(e.r)
        if (e.op === '+' || e.op === '-') {
          if (this.isPrompt(e.r) && this.isDate(e.l)) {
            const ref = e.r as Extract<Expr, { k: 'ref' }>
            this.numericParams.add((ref.table ? `${ref.table}.${ref.name}` : ref.name).toLowerCase())
          }
          const dated = this.dateArithmetic(e.op, e.l, l, e.r, r)
          if (dated !== null) return dated
        }
        switch (e.op) {
          case '&':
            return this.concat(e.l, l, e.r, r)
          case '/':
            return `(${l} * 1.0 / ${r})` // Access / is never integer division
          case 'And':
            return `-(${l} AND ${r})`
          case 'Or':
            return `-(${l} OR ${r})`
          default:
            return `(${l} ${e.op} ${r})`
        }
      }
      case 'like':
        return `-(${e.not ? 'NOT ' : ''}ACC_LIKE(${this.emit(e.e)}, ${this.emit(e.pattern)}))`
      case 'between': {
        const type = this.typeOf(e.e)
        const lo = this.operand(e.lo, type)
        const hi = this.operand(e.hi, type)
        return `-(${this.emit(e.e)} ${NOCASE} ${e.not ? 'NOT ' : ''}BETWEEN ${lo} AND ${hi})`
      }
      case 'in': {
        const type = this.typeOf(e.e)
        const list = e.list.map((x) => this.operand(x, type))
        return `-(${this.emit(e.e)} ${NOCASE} ${e.not ? 'NOT ' : ''}IN (${list.join(', ')}))`
      }
      case 'isnull':
        return `-(${this.emit(e.e)} IS ${e.not ? 'NOT ' : ''}NULL)`
      case 'call':
        return this.call(e)
      case 'star':
        // Only reachable outside Count(*), which call() handles; the parser never produces it elsewhere.
        throw new AccessError(`Syntax error in query expression '*'.`)
    }
  }

  /**
   * True when `e` is a Date/Time value: a date literal, a Date/Time field or subject, Date(),
   * Now(), a parameter compared with a Date/Time field, or a date plus or minus days.
   */
  private isDate(e: Expr): boolean {
    switch (e.k) {
      case 'date':
        return true
      case 'subject':
        return this.subject?.type === 'DateTime'
      case 'ref': {
        const hit = this.scope.resolve(e)
        // An unresolved name is a parameter; in a criteria cell it takes the subject's type.
        return hit ? hit.type === 'DateTime' : this.subject?.type === 'DateTime'
      }
      case 'call': {
        const lower = e.name.toLowerCase()
        // Min/Max of a date is a date (only reachable when aggregates are allowed).
        if (this.aggregates && (lower === 'min' || lower === 'max')) return e.args.length === 1 && this.isDate(e.args[0])
        return ['date', 'now'].includes(lower)
      }
      case 'bin':
        if (e.op === '+') return this.isDate(e.l) || this.rightIsDate(e.l, e.r)
        if (e.op === '-') return this.isDate(e.l) && !this.rightIsDate(e.l, e.r)
        return false
      default:
        return false
    }
  }

  /**
   * Access date arithmetic counts in days: date ± n is a date, date − date a number of days.
   * Returns null when neither side is a date (plain arithmetic).
   */
  private dateArithmetic(op: '+' | '-', le: Expr, l: string, re: Expr, r: string): string | null {
    const ld = this.isDate(le)
    const rd = this.rightIsDate(le, re)
    if (!ld && !rd) return null
    if (op === '-' && ld && rd) return `(julianday(${l}) - julianday(${r}))`
    if (op === '-' && ld) return `ACC_DATEADD(${l}, -(${r}))`
    if (op === '+' && ld !== rd) return ld ? `ACC_DATEADD(${l}, ${r})` : `ACC_DATEADD(${r}, ${l})`
    // Date + date and number − date are legal in Access but meaningless; don't guess.
    throw new Error(`Can't work out ${op === '+' ? 'adding two dates' : 'taking a date away from a number'}.`)
  }

  /** Access `&`: Null only when both sides are Null; otherwise Null counts as ''. */
  private concat(le: Expr, l: string, re: Expr, r: string): string {
    const part = (e: Expr, sql: string) => (e.k === 'str' ? sql : `COALESCE(${sql}, '')`)
    const joined = `${part(le, l)} || ${part(re, r)}`
    if (le.k === 'str' || re.k === 'str') return `(${joined})`
    return `(CASE WHEN ${l} IS NULL AND ${r} IS NULL THEN NULL ELSE ${joined} END)`
  }

  private call(e: Extract<Expr, { k: 'call' }>): string {
    const { name, args } = e
    const lower = name.toLowerCase()
    if (lower === 'iif') {
      this.arity(e, 3, 3)
      const [c, t, f] = args.map((a) => this.emit(a))
      return `(CASE WHEN ${c} THEN ${t} ELSE ${f} END)`
    }
    const agg = this.aggregates ? AGGREGATES.get(lower) : undefined
    if (agg !== undefined) return this.aggregate(e, agg)
    const fn = FUNCTIONS.get(lower)
    if (!fn) throw new AccessError(`Undefined function '${name}' in expression.`)
    const [udf, min, max] = fn
    this.arity(e, min, max)
    const sql = args.map((a) => this.emit(a))
    if (udf === 'ACC_ROUND' && sql.length === 1) sql.push('0')
    return `${udf}(${sql.join(', ')})`
  }

  /** Sum/Avg/Count/Min/Max over the rows; `Count(*)` counts rows, the others ignore Nulls (SQL semantics). */
  private aggregate(e: Extract<Expr, { k: 'call' }>, sqlName: string): string {
    if (this.outer) throw new AccessError(`Cannot have aggregate function in expression (${emitAccessSql(this.outer)}).`)
    this.arity(e, 1, 1)
    const arg = e.args[0]
    if (arg.k === 'star') return `${sqlName}(*)`
    this.outer = e
    try {
      return `${sqlName}(${this.emit(arg)})`
    } finally {
      this.outer = null
    }
  }

  private arity(e: Extract<Expr, { k: 'call' }>, min: number, max: number): void {
    if (e.args.length < min || e.args.length > max) {
      throw new AccessError(`Wrong number of arguments used with function in query expression '${emitAccessSql(e)}'.`)
    }
  }
}

/**
 * Emits SQLite SQL; `subject.sql` is inserted verbatim wherever the criteria subject appears.
 * `registry`, when given, is a shared prompt list that this call appends to, so several
 * expressions can share one `?N` numbering; `params` is then that same list. `options.aggregates`
 * allows Sum/Avg/Count/Min/Max (report and form controls only; never query grids).
 */
export function emitSqlite(
  e: Expr,
  scope: Scope,
  subject?: { sql: string; type: ValueType },
  registry?: string[],
  options: EmitOptions = {},
): EmitResult {
  const emitter = new Emitter(scope, subject, registry ?? [], options)
  const sql = emitter.emit(e)
  return { sql, params: emitter.params, numericParams: [...emitter.numericParams] }
}
