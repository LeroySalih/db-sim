// Emits SQLite SQL for an Access expression AST. Access functions map to the
// ACC_* UDFs registered by the engine; unresolved names become parameters.

import type { Expr } from './ast'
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
export interface EmitResult {
  sql: string
  /** Parameter prompt texts in order of first use; `?N` in `sql` binds `params[N-1]`. */
  params: string[]
}

const MISMATCH = 'Data type mismatch in criteria expression.'
const NUMERIC: ReadonlySet<ValueType> = new Set(['Number', 'Currency', 'AutoNumber'])
const COMPARISON = new Set(['=', '<>', '<', '>', '<=', '>='])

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

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`

class Emitter {
  readonly params: string[] = []
  private readonly scope: Scope
  private readonly subject?: { sql: string; type: ValueType }

  constructor(scope: Scope, subject?: { sql: string; type: ValueType }) {
    this.scope = scope
    this.subject = subject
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
      const n = Number(t)
      if (t === '' || !Number.isFinite(n)) throw new AccessError(MISMATCH)
      return String(n)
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
      case 'unary':
        return e.op === 'Not' ? `(NOT ${this.emit(e.e)})` : `(-${this.emit(e.e)})`
      case 'bin': {
        if (COMPARISON.has(e.op)) {
          const [l, r] = this.pair(e.l, e.r)
          return `(${l} ${e.op} ${r})`
        }
        const l = this.emit(e.l)
        const r = this.emit(e.r)
        switch (e.op) {
          case '&':
            return `(COALESCE(${l}, '') || COALESCE(${r}, ''))`
          case '/':
            return `(${l} * 1.0 / ${r})` // Access / is never integer division
          case 'And':
            return `(${l} AND ${r})`
          case 'Or':
            return `(${l} OR ${r})`
          default:
            return `(${l} ${e.op} ${r})`
        }
      }
      case 'like':
        return `(${e.not ? 'NOT ' : ''}ACC_LIKE(${this.emit(e.e)}, ${this.emit(e.pattern)}))`
      case 'between': {
        const type = this.typeOf(e.e)
        const lo = this.operand(e.lo, type)
        const hi = this.operand(e.hi, type)
        return `(${this.emit(e.e)} ${e.not ? 'NOT ' : ''}BETWEEN ${lo} AND ${hi})`
      }
      case 'in': {
        const type = this.typeOf(e.e)
        const list = e.list.map((x) => this.operand(x, type))
        return `(${this.emit(e.e)} ${e.not ? 'NOT ' : ''}IN (${list.join(', ')}))`
      }
      case 'isnull':
        return `(${this.emit(e.e)} IS ${e.not ? 'NOT ' : ''}NULL)`
      case 'call':
        return this.call(e.name, e.args)
    }
  }

  private call(name: string, args: Expr[]): string {
    const lower = name.toLowerCase()
    if (lower === 'iif') {
      this.arity(name, args, 3, 3)
      const [c, t, f] = args.map((a) => this.emit(a))
      return `(CASE WHEN ${c} THEN ${t} ELSE ${f} END)`
    }
    const fn = FUNCTIONS.get(lower)
    if (!fn) throw new AccessError(`Undefined function '${name}' in expression.`)
    const [udf, min, max] = fn
    this.arity(name, args, min, max)
    const sql = args.map((a) => this.emit(a))
    if (udf === 'ACC_ROUND' && sql.length === 1) sql.push('0')
    return `${udf}(${sql.join(', ')})`
  }

  private arity(name: string, args: Expr[], min: number, max: number): void {
    if (args.length < min || args.length > max) {
      throw new AccessError(`Wrong number of arguments used with function '${name}' in query expression.`)
    }
  }
}

/** Emits SQLite SQL; `subject.sql` is inserted verbatim wherever the criteria subject appears. */
export function emitSqlite(e: Expr, scope: Scope, subject?: { sql: string; type: ValueType }): EmitResult {
  const emitter = new Emitter(scope, subject)
  const sql = emitter.emit(e)
  return { sql, params: emitter.params }
}
