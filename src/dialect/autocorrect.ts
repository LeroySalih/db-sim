// Conservative criteria autocorrect, as Access applies when you leave a
// criteria cell. Only the safe rules below are applied; anything else is
// returned unchanged for the misconception detector to explain.

import { parseUkDate } from '../model/dates'
import type { DataType } from '../model/types'

const KEYWORDS = new Set(['and', 'or', 'not', 'like', 'between', 'in', 'is', 'null', 'true', 'false', 'yes', 'no'])

/** Words, digits, spaces, apostrophes and hyphens, starting with a letter. */
const BARE_WORDS = /^[A-Za-z][A-Za-z0-9' -]*$/
/** Bare text with Access wildcards; must start with a letter or wildcard so `5*2` stays arithmetic. */
const BARE_WILDCARD = /^[A-Za-z*?][A-Za-z0-9*?' -]*$/
const QUOTED = /^"([^"]*)"$/
const NOT_PREFIX = /^(not)\s+(.+)$/i
/** A date-shaped operand after a comparison operator, Between/And, In ( or a list comma. */
const DATE_OPERAND =
  /(<=|>=|<>|<|>|=|\bbetween\s|\band\s|\bin\s*\(|,)(\s*)(\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2}))(?=\s|\)|,|$)/gi

/** Wraps valid date operands in #…#, skipping text already inside quotes or # delimiters. */
function wrapDateOperands(s: string): string {
  return s
    .split(/("[^"]*"|#[^#]*#)/)
    .map((part, i) =>
      i % 2 === 1 ? part : part.replace(DATE_OPERAND, (m, op: string, gap: string, date: string) => (parseUkDate(date) === null ? m : `${op}${gap}#${date}#`)),
    )
    .join('')
}

const isText = (t: DataType | null) => t === 'ShortText' || t === 'LongText'
const hasKeyword = (s: string) => s.split(/\s+/).some((w) => KEYWORDS.has(w.toLowerCase()))
const hasWildcard = (s: string) => /[*?]/.test(s)

/** A bare word (or words) with no keywords, quoted for a text field; else null. */
function quoteBareWords(s: string, fieldType: DataType | null): string | null {
  if (!isText(fieldType) || !BARE_WORDS.test(s) || hasKeyword(s)) return null
  return `"${s}"`
}

/** One word (letters, digits, apostrophes, hyphens) starting with a letter. */
const SINGLE_WORD = /^[A-Za-z][A-Za-z0-9'-]*$/
/** Operands left as they are in an Or/And/In list: quoted text, numbers, [refs] and Null. */
const KEEP_OPERAND = /^("[^"]*"|-?\d+(\.\d+)?|\[[^\]]*\]|null)$/i
const IN_LIST = /^(not\s+)?(in)\s*\((.*)\)$/is

/** A single bare word (optionally after Not) quoted; a kept operand unchanged; else null. */
function quoteOperand(op: string): string | null {
  if (KEEP_OPERAND.test(op)) return op
  if (SINGLE_WORD.test(op) && !KEYWORDS.has(op.toLowerCase())) return `"${op}"`
  const not = NOT_PREFIX.exec(op)
  if (not) {
    const rest = quoteOperand(not[2].trim())
    if (rest !== null) return `${not[1]} ${rest}`
  }
  return null
}

/**
 * Splits `s` at `sep` outside double quotes, keeping the separators. Returns parts at even
 * indexes and separators at odd ones.
 */
function splitOutsideQuotes(s: string, sep: RegExp): string[] {
  const out: string[] = []
  let current = ''
  for (const piece of s.split(/("[^"]*")/)) {
    if (piece.startsWith('"')) {
      current += piece
      continue
    }
    const bits = piece.split(sep)
    current += bits[0]
    for (let i = 1; i < bits.length; i += 2) {
      out.push(current, bits[i])
      current = bits[i + 1]
    }
  }
  out.push(current)
  return out
}

/**
 * Bare single words that are Or/And operands or In (…) items, quoted for a text field, as
 * Access does: `M Or F` → `"M" Or "F"`. Only applied when every operand is a bare word or
 * one left alone (quoted text, a number, a [ref], Null); else null.
 */
function quoteListOperands(s: string, fieldType: DataType | null): string | null {
  if (!isText(fieldType) || /\bbetween\b/i.test(s)) return null
  const inList = IN_LIST.exec(s)
  if (inList) {
    const items = splitOutsideQuotes(inList[3], /(,)/).filter((_, i) => i % 2 === 0).map((x) => x.trim())
    const quoted = items.map(quoteOperand)
    if (quoted.some((x) => x === null) || quoted.every((x, i) => x === items[i])) return null
    return `${inList[1] ?? ''}${inList[2]} (${quoted.join(',')})`
  }
  const parts = splitOutsideQuotes(s, /(\s+(?:or|and)\s+)/i)
  if (parts.length < 3) return null
  const operands = parts.filter((_, i) => i % 2 === 0).map((x) => x.trim())
  const quoted = operands.map(quoteOperand)
  if (quoted.some((x) => x === null) || quoted.every((x, i) => x === operands[i])) return null
  return parts.map((p, i) => (i % 2 === 0 ? quoted[i / 2] : p)).join('')
}

/** Returns the corrected cell text, shown back in the grid. */
export function autocorrectCriteria(cell: string, fieldType: DataType | null): string {
  const s = cell.trim()
  if (s === '') return cell

  const quoted = QUOTED.exec(s)
  if (quoted && hasWildcard(quoted[1])) return `Like ${s}`
  if (BARE_WILDCARD.test(s) && hasWildcard(s) && !hasKeyword(s)) return `Like "${s}"`

  const word = quoteBareWords(s, fieldType)
  if (word) return word

  if (fieldType === 'DateTime' && !s.includes('#') && /^[0-9]/.test(s) && parseUkDate(s) !== null) return `#${s}#`
  if (fieldType === 'DateTime') {
    const wrapped = wrapDateOperands(s)
    if (wrapped !== s) return wrapped
  }

  const listed = quoteListOperands(s, fieldType)
  if (listed) return listed

  const not = NOT_PREFIX.exec(s)
  if (not) {
    const rest = quoteBareWords(not[2], fieldType)
    if (rest) return `${not[1]} ${rest}`
  }
  return cell
}
