// Emits Access-style SQL text (as shown in SQL view) for an expression AST.

import type { Expr } from './ast'
import { isoToUsLiteral } from '../model/dates'

/** Canonical capitalisation of built-in functions, keyed by lower-case name. */
const FUNCTION_NAMES = new Map(
  ['Year', 'Month', 'Day', 'Date', 'Now', 'Round', 'UCase', 'LCase', 'Left', 'Right', 'Len', 'IIf', 'Sum', 'Avg', 'Count', 'Min', 'Max'].map((n) => [n.toLowerCase(), n]),
)

// Binding strength, loosest first.
const OR = 1, AND = 2, NOT = 3, COMPARE = 4, CONCAT = 5, ADD = 6, MUL = 7, NEG = 8, ATOM = 9

const BIN_PREC: Record<string, number> = {
  Or: OR, And: AND, '&': CONCAT, '+': ADD, '-': ADD, '*': MUL, '/': MUL,
  '=': COMPARE, '<>': COMPARE, '<': COMPARE, '>': COMPARE, '<=': COMPARE, '>=': COMPARE,
}

const name = (n: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `[${n}]`)

function precedence(e: Expr): number {
  switch (e.k) {
    case 'bin':
      return BIN_PREC[e.op]
    case 'unary':
      return e.op === 'Not' ? NOT : NEG
    case 'like':
    case 'between':
    case 'in':
    case 'isnull':
      return COMPARE
    default:
      return ATOM
  }
}

class AccessSqlEmitter {
  private readonly subjectText?: string
  private readonly isParameter?: (ref: { table?: string; name: string }) => boolean

  constructor(subjectText?: string, isParameter?: (ref: { table?: string; name: string }) => boolean) {
    this.subjectText = subjectText
    this.isParameter = isParameter
  }

  /** Emits `e`, parenthesised if it binds looser than `min`. */
  private at(e: Expr, min: number): string {
    const text = this.emit(e)
    return precedence(e) < min ? `(${text})` : text
  }

  emit(e: Expr): string {
    switch (e.k) {
      case 'num':
        return String(e.v)
      case 'str':
        return `"${e.v.replace(/"/g, '""')}"`
      case 'date':
        return isoToUsLiteral(e.iso)
      case 'bool':
        return e.v ? 'True' : 'False'
      case 'null':
        return 'Null'
      case 'ref':
        // Access always writes a parameter prompt in brackets, however plain its name.
        if (this.isParameter?.(e)) return `[${e.table ? `${e.table}.${e.name}` : e.name}]`
        return e.table ? `${name(e.table)}.${name(e.name)}` : name(e.name)
      case 'subject':
        if (this.subjectText === undefined) throw new Error('Criteria subject used but no subject text was given')
        return this.subjectText
      case 'unary':
        return e.op === 'Not' ? `Not ${this.at(e.e, NOT)}` : `-${this.at(e.e, NEG)}`
      case 'bin': {
        const p = BIN_PREC[e.op]
        // Left-associative: an equal-precedence right operand needs brackets.
        const l = this.at(e.l, p)
        const r = this.at(e.r, p + 1)
        const spaced = p === OR || p === AND || p === CONCAT
        return spaced ? `${l} ${e.op} ${r}` : `${l}${e.op}${r}`
      }
      case 'like':
        return `${this.at(e.e, CONCAT)} ${e.not ? 'Not ' : ''}Like ${this.at(e.pattern, CONCAT)}`
      case 'between':
        return `${this.at(e.e, CONCAT)} ${e.not ? 'Not ' : ''}Between ${this.at(e.lo, CONCAT)} And ${this.at(e.hi, CONCAT)}`
      case 'in':
        return `${this.at(e.e, CONCAT)} ${e.not ? 'Not ' : ''}In (${e.list.map((x) => this.emit(x)).join(',')})`
      case 'isnull':
        return `${this.at(e.e, CONCAT)} Is ${e.not ? 'Not ' : ''}Null`
      case 'star':
        return '*'
      case 'call':
        return `${FUNCTION_NAMES.get(e.name.toLowerCase()) ?? e.name}(${e.args.map((a) => this.emit(a)).join(',')})`
    }
  }
}

/**
 * Access SQL view text; `subjectText` is inserted verbatim for the criteria subject.
 * `isParameter` says which refs are parameter prompts (printed `[Prompt]`); other refs keep
 * Access's usual style (brackets only when the name is not a plain identifier).
 */
export function emitAccessSql(
  e: Expr,
  subjectText?: string,
  isParameter?: (ref: { table?: string; name: string }) => boolean,
): string {
  return new AccessSqlEmitter(subjectText, isParameter).emit(e)
}
