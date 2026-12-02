// Validates a value typed into a datasheet cell the way Access does: Required,
// type conversion, input mask, field size, then the field's validation rule.

import { autocorrectCriteria } from '../dialect/autocorrect'
import { parseCriteria } from '../dialect/parser'
import { emitSqlite, type Scope } from '../dialect/toSqlite'
import type { AccessDb } from '../engine/database'
import { parseUkDate } from '../model/dates'
import { toStorage } from '../model/storage'
import { matchInputMask } from './inputMask'
import type { CellValue, Field, NumberSize } from '../model/types'

export type ValueResult = { ok: true; value: CellValue } | { ok: false; message: string }

const INVALID = "The value you entered isn't valid for this field."
const DECIMAL = /^-?\d+(\.\d+)?$/
const YES = /^(yes|true|on|-1)$/i
const NO = /^(no|false|off|0)$/i
const RANGES: Partial<Record<NumberSize, [number, number]>> = {
  Byte: [0, 255],
  Integer: [-32768, 32767],
  LongInteger: [-2147483647, 2147483647],
}
const NO_REFS: Scope = { resolve: () => null }

const invalid = (message = INVALID): ValueResult => ({ ok: false, message })

/** Rounds half to even, as Access does when storing a whole-number field. */
function roundHalfEven(n: number): number {
  const r = Math.round(n)
  return Math.abs(n % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r
}

/** Typed text → app-level value for the field's type, or undefined when not convertible. */
function convert(field: Field, text: string): CellValue | undefined {
  const t = text.trim()
  switch (field.type) {
    case 'ShortText':
    case 'LongText':
      return text
    case 'YesNo':
      return YES.test(t) ? true : NO.test(t) ? false : undefined
    case 'DateTime':
      return parseUkDate(t) ?? undefined
    case 'AutoNumber':
      return undefined
    case 'Currency':
      return DECIMAL.test(t) ? Number(Number(t).toFixed(4)) : undefined
    case 'Number': {
      if (!DECIMAL.test(t)) return undefined
      const size = typeof field.fieldSize === 'string' ? field.fieldSize : 'LongInteger'
      const range = RANGES[size]
      if (!range) return Number(t)
      const n = roundHalfEven(Number(t))
      return n < range[0] || n > range[1] ? undefined : n
    }
  }
}

type RuleResult = { ok: true; passes: boolean } | { ok: false; reason: string }

/** Evaluates a field's validation rule for one value, or says why it can't be evaluated. */
function evaluateRule(db: AccessDb, field: Field, rule: string, value: CellValue): RuleResult {
  try {
    const expr = parseCriteria(autocorrectCriteria(rule, field.type))
    const emitted = emitSqlite(expr, NO_REFS, { sql: '$subject', type: field.type })
    if (emitted.params.length > 0) {
      return { ok: false, reason: `it uses [${emitted.params[0]}], which Access can't work out. Check any text values are in "quotation marks".` }
    }
    const result = db.exec(`SELECT (${emitted.sql})`, { $subject: toStorage(field, value) }).rows[0]?.[0]
    return { ok: true, passes: result === null || Number(result) !== 0 }
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
}

/** Why the field's validation rule can't be evaluated at all (tried on a Null value), or null. */
export function validationRuleProblem(db: AccessDb, field: Field): string | null {
  const rule = field.validationRule?.trim()
  if (!rule) return null
  const r = evaluateRule(db, field, rule, null)
  return r.ok ? null : r.reason
}

export function validateValue(db: AccessDb, field: Field, input: string): ValueResult {
  // Access never stores Null in a Yes/No field: an untouched box is No (Required is satisfied, and
  // the validation rule below still checks it).
  const blank = input.trim() === ''
  if (blank && field.type !== 'YesNo') {
    return field.required ? invalid(`You must enter a value in the '${field.name}' field.`) : { ok: true, value: null }
  }

  let value = blank ? false : convert(field, input)
  if (value === undefined) return invalid()

  if (typeof value === 'string' && (field.type === 'ShortText' || field.type === 'LongText')) {
    if (field.inputMask) {
      const m = matchInputMask(field.inputMask, value)
      if (!m.ok) return invalid(`The value you entered isn't appropriate for the input mask '${field.inputMask}' specified for this field.`)
      value = m.stored
    }
    // Field size limits what is stored, so it is checked after the mask drops its literals.
    const size = field.type === 'ShortText' ? (typeof field.fieldSize === 'number' ? field.fieldSize : 255) : undefined
    if (size !== undefined && value.length > size) return invalid()
  }

  const rule = field.validationRule?.trim()
  // A rule that can't be evaluated rejects every value, as an invalid rule would in Access.
  const verdict = rule ? evaluateRule(db, field, rule, value) : null
  if (rule && verdict && !(verdict.ok && verdict.passes)) {
    return invalid(
      field.validationText ||
        `One or more values are prohibited by the validation rule '${rule}' set for '${field.name}'. Enter a value that the expression for this field can accept.`,
    )
  }
  return { ok: true, value }
}
