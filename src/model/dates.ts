// UK regional settings: dates are day-first. A date only valid month-first
// (e.g. 02/13/2026) is read that way, as Access does.

const UK = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/

const pad = (n: number) => String(n).padStart(2, '0')

function isValidDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function build(y: number, m: number, d: number, time: (string | undefined)[]): string | null {
  if (!isValidDate(y, m, d)) return null
  const date = `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`
  const [hh, mm, ss] = time
  if (hh === undefined) return date
  const h = Number(hh), min = Number(mm), s = Number(ss ?? 0)
  if (h > 23 || min > 59 || s > 59) return null
  return `${date} ${pad(h)}:${pad(min)}:${pad(s)}`
}

/** Parses a UK or ISO date (optionally with a time) to ISO text, or null if invalid. */
export function parseUkDate(text: string): string | null {
  const t = text.trim()
  const iso = ISO.exec(t)
  if (iso) return build(Number(iso[1]), Number(iso[2]), Number(iso[3]), iso.slice(4))
  const uk = UK.exec(t)
  if (!uk) return null
  const a = Number(uk[1]), b = Number(uk[2])
  let y = Number(uk[3])
  if (uk[3].length === 2) y += y <= 29 ? 2000 : 1900
  const time = uk.slice(4)
  return build(y, b, a, time) ?? build(y, a, b, time)
}

/** ISO date (or date-time) to the US-order literal Access shows in SQL view. */
export function isoToUsLiteral(iso: string): string {
  const [date, time] = iso.split(' ')
  const [y, m, d] = date.split('-').map(Number)
  return `#${m}/${d}/${y}${time ? ` ${time}` : ''}#`
}
