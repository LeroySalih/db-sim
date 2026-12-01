// Conservative criteria autocorrect, as Access applies when you leave a
// criteria cell. Only the four safe rules are applied; anything else is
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

  const not = NOT_PREFIX.exec(s)
  if (not) {
    const rest = quoteBareWords(not[2], fieldType)
    if (rest) return `${not[1]} ${rest}`
  }
  return cell
}
