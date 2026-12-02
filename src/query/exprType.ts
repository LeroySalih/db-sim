// Infers the display type of a calculated query column from its expression, so results can be
// shown as dates / Yes-No. Pure; unknown (e.g. a parameter) is null. Numbers are 'Number' even
// when built from Currency fields: a calculated number is not known to be money.

import type { Expr } from '../dialect/ast'
import type { DataType } from '../model/types'

const NUMERIC: ReadonlySet<DataType> = new Set(['Number', 'Currency', 'AutoNumber'])
const BOOLEAN_OPS = new Set(['=', '<>', '<', '>', '<=', '>=', 'And', 'Or'])

/** Display type of a field or column type: numeric kinds collapse to 'Number'. */
export function calculatedDisplay(t: DataType | null): DataType | null {
  return t !== null && NUMERIC.has(t) ? 'Number' : t
}

/** `refType` gives the type of a field/alias reference, or null for a parameter or unknown. */
export function inferType(e: Expr, refType: (ref: { table?: string; name: string }) => DataType | null): DataType | null {
  const t = (x: Expr) => inferType(x, refType)
  switch (e.k) {
    case 'num':
      return 'Number'
    case 'str':
      return 'ShortText'
    case 'date':
      return 'DateTime'
    case 'bool':
      return 'YesNo'
    case 'null':
    case 'subject':
    case 'star':
      return null
    case 'ref':
      return calculatedDisplay(refType(e))
    case 'unary':
      return e.op === 'Not' ? 'YesNo' : t(e.e) === 'Number' ? 'Number' : null
    case 'like':
    case 'between':
    case 'in':
    case 'isnull':
      return 'YesNo'
    case 'bin': {
      if (BOOLEAN_OPS.has(e.op)) return 'YesNo'
      if (e.op === '&') return 'ShortText'
      if (e.op === '*' || e.op === '/') return 'Number'
      const l = t(e.l)
      const r = t(e.r)
      // Access date arithmetic counts in days: date ± n is a date, date − date a number.
      if (e.op === '-' && l === 'DateTime') return r === 'DateTime' ? 'Number' : 'DateTime'
      if (e.op === '+' && (l === 'DateTime' || r === 'DateTime')) return 'DateTime'
      return l === 'Number' && r === 'Number' ? 'Number' : null
    }
    case 'call':
      switch (e.name.toLowerCase()) {
        case 'year':
        case 'month':
        case 'day':
        case 'round':
        case 'len':
          return 'Number'
        case 'date':
        case 'now':
          return 'DateTime'
        case 'ucase':
        case 'lcase':
        case 'left':
        case 'right':
          return 'ShortText'
        // Aggregates (report and form controls only): counts and sums are numbers, Min/Max keep the type.
        case 'sum':
        case 'avg':
        case 'count':
          return 'Number'
        case 'min':
        case 'max':
          return e.args[0] ? t(e.args[0]) : null
        case 'iif': {
          const yes = e.args[1] ? t(e.args[1]) : null
          const no = e.args[2] ? t(e.args[2]) : null
          return yes === no ? yes : null
        }
        default:
          return null
      }
  }
}
