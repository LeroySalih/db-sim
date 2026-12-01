// Access built-in functions registered as SQLite UDFs. The ACC_* names are a
// fixed contract used by the SQL emitter.

import type { Database } from 'sql.js'

type Sv = string | number | null

const REGEX_META = /[\\^$.*+?()[\]{}|/-]/g
const escapeRegex = (s: string) => s.replace(REGEX_META, '\\$&')

/** Converts an Access Like pattern (* ? # [abc] [!abc] [a-z]) to an anchored regex source. */
export function likePatternToRegex(pattern: string): string {
  let out = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '*') out += '[\\s\\S]*'
    else if (c === '?') out += '[\\s\\S]'
    else if (c === '#') out += '[0-9]'
    else if (c === '[') {
      const end = pattern.indexOf(']', i + 1)
      if (end === -1) {
        out += escapeRegex(c)
        continue
      }
      let body = pattern.slice(i + 1, end)
      i = end
      const negate = body.startsWith('!') && body.length > 1
      if (negate) body = body.slice(1)
      if (body === '') continue // [] matches the zero-length string
      // Keep '-' between two characters as a range; escape everything else.
      let cls = ''
      for (let j = 0; j < body.length; j++) {
        const ch = body[j]
        if (ch === '-' && j > 0 && j < body.length - 1) cls += '-'
        else cls += escapeRegex(ch)
      }
      out += `[${negate ? '^' : ''}${cls}]`
    } else out += escapeRegex(c)
  }
  return `^${out}$`
}

const regexCache = new Map<string, RegExp>()
export function accLike(value: Sv, pattern: Sv): number | null {
  if (value === null || pattern === null) return null
  const p = String(pattern)
  let re = regexCache.get(p)
  if (!re) {
    re = new RegExp(likePatternToRegex(p), 'i')
    regexCache.set(p, re)
  }
  return re.test(String(value)) ? 1 : 0
}

/** Shifts the decimal point of `x` by `places` using its shortest decimal text (no float multiply). */
const shift = (x: number, places: number): number => {
  const [mant, exp] = String(x).split('e')
  return Number(`${mant}e${Number(exp ?? 0) + places}`)
}

/** Round half to even on the decimal value, as Access Round does. */
export function accRound(x: Sv, places: Sv): number | null {
  if (x === null) return null
  const n = Number(x)
  const p = places === null ? 0 : Math.trunc(Number(places))
  if (!Number.isFinite(n)) return n
  const scaled = shift(Math.abs(n), p)
  const floor = Math.floor(scaled)
  const frac = scaled - floor
  const r = frac > 0.5 || (frac === 0.5 && floor % 2 === 1) ? floor + 1 : floor
  const result = shift(r, -p)
  return n < 0 && result !== 0 ? -result : result
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const isoDateTime = (d: Date) => `${isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

const datePart = (index: 1 | 2 | 3) => (v: Sv): number | null => {
  if (v === null) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v))
  return m ? Number(m[index]) : null
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/
const DAY_MS = 86_400_000

/**
 * Access date + days: the ISO date `days` later (fractions are part days). The result is
 * date-only when it falls at midnight, else a date-time. Text that isn't an ISO date throws,
 * so the query errors instead of quietly giving a wrong answer.
 */
export function accDateAdd(v: Sv, days: Sv): string | null {
  if (v === null || days === null) return null
  const m = ISO_DATE.exec(String(v))
  const n = Number(days)
  if (!m || !Number.isFinite(n)) throw new Error(`Can't add ${String(days)} days to '${String(v)}'.`)
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0))
  const t = new Date(Math.round((Date.UTC(y, mo - 1, d, h, mi, s) + n * DAY_MS) / 1000) * 1000)
  const date = `${String(t.getUTCFullYear()).padStart(4, '0')}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
  const hh = t.getUTCHours(), mm = t.getUTCMinutes(), ss = t.getUTCSeconds()
  return hh === 0 && mm === 0 && ss === 0 ? date : `${date} ${pad(hh)}:${pad(mm)}:${pad(ss)}`
}

const text = <T>(f: (s: string) => T) => (v: Sv): T | null => (v === null ? null : f(String(v)))
const count = (n: Sv) => Math.max(0, Math.trunc(Number(n)))

export function registerAccessFunctions(db: Database): void {
  db.create_function('ACC_LIKE', (v: Sv, p: Sv) => accLike(v, p))
  db.create_function('ACC_YEAR', (v: Sv) => datePart(1)(v))
  db.create_function('ACC_MONTH', (v: Sv) => datePart(2)(v))
  db.create_function('ACC_DAY', (v: Sv) => datePart(3)(v))
  db.create_function('ACC_DATE', () => isoDate(new Date()))
  db.create_function('ACC_NOW', () => isoDateTime(new Date()))
  db.create_function('ACC_DATEADD', (v: Sv, n: Sv) => accDateAdd(v, n))
  db.create_function('ACC_ROUND', (x: Sv, n: Sv) => accRound(x, n))
  db.create_function('ACC_UCASE', (v: Sv) => text((s) => s.toUpperCase())(v))
  db.create_function('ACC_LCASE', (v: Sv) => text((s) => s.toLowerCase())(v))
  db.create_function('ACC_LEFT', (v: Sv, n: Sv) => (v === null || n === null ? null : String(v).slice(0, count(n))))
  db.create_function('ACC_RIGHT', (v: Sv, n: Sv) => {
    if (v === null || n === null) return null
    const s = String(v)
    return s.slice(s.length - Math.min(count(n), s.length))
  })
  db.create_function('ACC_LEN', (v: Sv) => text((s) => s.length)(v))
}
