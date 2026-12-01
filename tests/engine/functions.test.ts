import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import type { CellValue } from '../../src/model/types'

let db: AccessDb
beforeAll(async () => {
  db = await AccessDb.create({ tables: [], relationships: [], queries: [] }, {})
})
afterAll(() => db.close())

const call = (fn: string, ...args: (string | number | null)[]): CellValue =>
  db.exec(`select ${fn}(${args.map(() => '?').join(', ')})`, args).rows[0][0]
const like = (v: string | null, p: string | null) => call('ACC_LIKE', v, p)
const round = (x: number | null, n: number) => call('ACC_ROUND', x, n)

describe('ACC_LIKE', () => {
  test('brief cases', () => {
    expect(like('Smith', 's*')).toBe(1)
    expect(like('Ann', '?nn')).toBe(1)
    expect(like('A1', 'A#')).toBe(1)
    expect(like('Bob', '[!A]*')).toBe(1)
    expect(like('Bob', '[A-C]ob')).toBe(1)
    expect(like(null, '*')).toBeNull()
  })
  test('non-matches', () => {
    expect(like('Smith', 's')).toBe(0)
    expect(like('Ann', '?n')).toBe(0)
    expect(like('AB', 'A#')).toBe(0)
    expect(like('Ann', '[!A]*')).toBe(0)
    expect(like('Dob', '[A-C]ob')).toBe(0)
    expect(like('Bob', '[abc]ob')).toBe(1)
  })
  test('regex metacharacters are literal', () => {
    expect(like('a.c', 'a.c')).toBe(1)
    expect(like('abc', 'a.c')).toBe(0)
    expect(like('(1+1)', '(1+1)')).toBe(1)
    expect(like('$5^', '$5^')).toBe(1)
    expect(like('a\\b', 'a\\b')).toBe(1)
  })
  test('brackets escape Access wildcards', () => {
    expect(like('5*', '5[*]')).toBe(1)
    expect(like('55', '5[*]')).toBe(0)
    expect(like('what?', '*[?]')).toBe(1)
  })
  test('case-insensitive and multiline', () => {
    expect(like('SMITH', '*ith')).toBe(1)
    expect(like('line1\nline2', 'line1*')).toBe(1)
  })
  test('number values and null pattern', () => {
    expect(like(2026 as unknown as string, '20##')).toBe(1)
    expect(like('x', null)).toBeNull()
  })
})

describe('ACC_ROUND', () => {
  test('uses bankers rounding', () => {
    expect(round(2.5, 0)).toBe(2)
    expect(round(3.5, 0)).toBe(4)
    expect(round(1.005 * 100, 0)).toBe(100)
  })
  test('decimal places and negatives', () => {
    expect(round(2.675, 2)).toBe(2.68)
    expect(round(2.665, 2)).toBe(2.66)
    expect(round(1.2345, 3)).toBe(1.234)
    expect(round(-2.5, 0)).toBe(-2)
    expect(round(-3.5, 0)).toBe(-4)
    expect(round(-1.26, 1)).toBe(-1.3)
    expect(round(7, 0)).toBe(7)
    expect(round(null, 0)).toBeNull()
  })
})

describe('date functions', () => {
  test('year, month, day from ISO text', () => {
    expect(call('ACC_YEAR', '2026-02-13')).toBe(2026)
    expect(call('ACC_MONTH', '2026-02-13')).toBe(2)
    expect(call('ACC_DAY', '2026-01-15 14:30:00')).toBe(15)
    expect(call('ACC_YEAR', null)).toBeNull()
  })
  test('date and now', () => {
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const today = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    expect(call('ACC_DATE')).toBe(today)
    expect(call('ACC_NOW')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})

describe('text functions', () => {
  test('case, left, right, len', () => {
    expect(call('ACC_UCASE', 'Smith')).toBe('SMITH')
    expect(call('ACC_LCASE', 'Smith')).toBe('smith')
    expect(call('ACC_LEFT', 'Smith', 2)).toBe('Sm')
    expect(call('ACC_RIGHT', 'Smith', 3)).toBe('ith')
    expect(call('ACC_RIGHT', 'Smith', 0)).toBe('')
    expect(call('ACC_LEFT', 'Smith', 10)).toBe('Smith')
    expect(call('ACC_LEN', 'Smith')).toBe(5)
    expect(call('ACC_LEN', 123)).toBe(3)
    for (const f of ['ACC_UCASE', 'ACC_LCASE', 'ACC_LEN']) expect(call(f, null)).toBeNull()
    expect(call('ACC_LEFT', null, 2)).toBeNull()
  })
})
