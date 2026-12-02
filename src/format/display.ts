// Pure UK display formatting for the datasheet and query results.
// Everything is formatted by hand (no Intl) so Node and all browsers agree.
import type { CellValue, DataType, Field } from '../model/types'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']

const pad = (n: number) => String(n).padStart(2, '0')

interface Parts { y: number; m: number; d: number; time: [number, number, number] | null }

function parseIso(iso: string): Parts | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(iso)
  if (!r) return null
  // An impossible month or day (bad data) is shown as stored rather than formatted.
  const m = Number(r[2])
  const d = Number(r[3])
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  return {
    y: Number(r[1]), m: Number(r[2]), d: Number(r[3]),
    time: r[4] === undefined ? null : [Number(r[4]), Number(r[5]), Number(r[6] ?? 0)],
  }
}

const shortDate = (p: Parts) => `${pad(p.d)}/${pad(p.m)}/${String(p.y).padStart(4, '0')}`
const longTime = (t: [number, number, number]) => `${pad(t[0])}:${pad(t[1])}:${pad(t[2])}`

function formatDate(format: string | undefined, iso: string): string {
  const p = parseIso(iso)
  if (!p) return iso
  const time: [number, number, number] = p.time ?? [0, 0, 0]
  switch (format) {
    case 'Medium Date':
      return `${pad(p.d)}-${MONTHS[p.m - 1].slice(0, 3)}-${pad(p.y % 100)}`
    case 'Long Date':
      return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`
    case 'Short Time':
      return `${pad(time[0])}:${pad(time[1])}`
    case 'Medium Time':
      return `${pad(time[0] % 12 === 0 ? 12 : time[0] % 12)}:${pad(time[1])} ${time[0] < 12 ? 'AM' : 'PM'}`
    case 'Long Time':
      return longTime(time)
    case 'Short Date':
      return shortDate(p)
    default: // General Date, unset or unknown: keep a time part if there is one
      return p.time ? `${shortDate(p)} ${longTime(p.time)}` : shortDate(p)
  }
}

/** Rounds half away from zero to `dp` places, avoiding binary artefacts such as 1.005. */
function fixed(n: number, dp: number): string {
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  const scaled = Math.round(Number(`${abs}e${dp}`))
  const s = Number.isFinite(scaled) && !String(scaled).includes('e')
    ? Number(`${scaled}e-${dp}`).toFixed(dp)
    : abs.toFixed(dp)
  return Number(s) === 0 ? s : sign + s
}

function group(fixedText: string): string {
  const [int, frac] = fixedText.split('.')
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return frac === undefined ? g : `${g}.${frac}`
}

function currency(n: number): string {
  const text = group(fixed(Math.abs(n), 2))
  return n < 0 && Number(fixed(n, 2)) !== 0 ? `-£${text}` : `£${text}`
}

/** Up to 10 significant digits, trailing zeros trimmed. */
function general(n: number): string {
  return String(Number(n.toPrecision(10)))
}

function formatNumber(format: string | undefined, n: number, fallbackCurrency: boolean): string {
  switch (format) {
    case 'Fixed': return fixed(n, 2)
    case 'Standard': return group(fixed(n, 2))
    case 'Percent': return `${fixed(n * 100, 2)}%`
    case 'Currency': return currency(n)
    case 'General Number': return general(n)
    default: return fallbackCurrency ? currency(n) : general(n)
  }
}

function formatBool(format: string | undefined, b: boolean): string {
  if (format === 'True/False') return b ? 'True' : 'False'
  if (format === 'On/Off') return b ? 'On' : 'Off'
  return b ? 'Yes' : 'No'
}

/** Datasheet display text for a stored value. */
export function formatValue(field: Field, value: CellValue): string {
  if (value === null || value === undefined) return ''
  switch (field.type) {
    case 'YesNo':
      return typeof value === 'boolean' ? formatBool(field.format, value) : String(value)
    case 'DateTime':
      return typeof value === 'string' ? formatDate(field.format, value) : String(value)
    case 'Currency':
      return typeof value === 'number' ? formatNumber(field.format, value, true) : String(value)
    case 'Number':
    case 'AutoNumber':
      return typeof value === 'number' ? formatNumber(field.format, value, false) : String(value)
    default: {
      const text = String(value)
      if (field.format === '>') return text.toUpperCase()
      if (field.format === '<') return text.toLowerCase()
      return text
    }
  }
}

/** Text shown in a cell while it is being edited. */
export function editText(field: Field, value: CellValue): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (field.type === 'DateTime' && typeof value === 'string') {
    const p = parseIso(value)
    if (!p) return value
    return p.time ? `${shortDate(p)} ${longTime(p.time)}` : shortDate(p)
  }
  if (typeof value === 'number') return general(value)
  return String(value)
}

/**
 * Query-result display: uses the source field when the column maps to one; otherwise the
 * column's computed `type` (dates as dd/mm/yyyy, Yes/No), else the plain value.
 */
export function formatColumn(_columnName: string, value: CellValue, field: Field | null, type?: DataType | null): string {
  if (value === null || value === undefined) return ''
  if (field) return formatValue(field, value)
  if (type === 'DateTime' && typeof value === 'string') return formatDate(undefined, value)
  if (type === 'YesNo' && (typeof value === 'number' || typeof value === 'boolean')) return value ? 'Yes' : 'No'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return general(value)
  return String(value)
}
