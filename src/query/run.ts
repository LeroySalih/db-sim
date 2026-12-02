// Runs a compiled query: converts parameter answers by the type they are
// compared with, binds them to ?N, and types result columns via fromStorage.

import type { AccessDb, ResultSet } from '../engine/database'
import { AccessError } from '../dialect/toSqlite'
import { parseUkDate } from '../model/dates'
import { fromStorage } from '../model/storage'
import type { CellValue } from '../model/types'
import type { CompiledQuery } from './compile'

const MISMATCH = 'Data type mismatch in criteria expression.'
const DECIMAL = /^-?\d+(\.\d+)?$/

/** Converts one typed-in parameter answer; an empty or missing answer is Null. */
export function paramValue(text: string | undefined, type: CompiledQuery['paramTypes'][number]): string | number | null {
  if (text === undefined || text.trim() === '') return null
  const t = text.trim()
  switch (type) {
    case 'ShortText':
    case 'LongText':
      return text
    case 'DateTime': {
      const iso = parseUkDate(t)
      if (iso === null) throw new AccessError(MISMATCH)
      return iso
    }
    case 'Number':
    case 'Currency':
    case 'AutoNumber':
      if (!DECIMAL.test(t)) throw new AccessError(MISMATCH)
      return Number(t)
    case 'YesNo':
      if (/^(yes|true|on|-1)$/i.test(t)) return -1
      if (/^(no|false|off|0)$/i.test(t)) return 0
      throw new AccessError(MISMATCH)
    default:
      if (DECIMAL.test(t)) return Number(t)
      return parseUkDate(t) ?? text
  }
}

/** Looks up a prompt's answer, matching the prompt text case-insensitively as Access does. */
export function answerFor(prompt: string, values: Record<string, string>): string | undefined {
  if (prompt in values) return values[prompt]
  const key = Object.keys(values).find((k) => k.toLowerCase() === prompt.toLowerCase())
  return key === undefined ? undefined : values[key]
}

export function runQuery(db: AccessDb, cq: CompiledQuery, paramValues: Record<string, string>): ResultSet {
  const values = cq.params.map((p, i) => paramValue(answerFor(p, paramValues), cq.paramTypes[i]))
  const raw = db.exec(cq.sqlite, values)
  const rows = raw.rows.map((row) =>
    row.map((v, i): CellValue => {
      const field = cq.columnFields[i]
      return field ? fromStorage(field, v) : v
    }),
  )
  return { columns: cq.columnNames, rows }
}
