import { describe, expect, test } from 'vitest'
import { isoToUsLiteral, parseUkDate } from '../../src/model/dates'

describe('parseUkDate', () => {
  test('reads dd/mm/yyyy as day first', () => {
    expect(parseUkDate('01/02/2026')).toBe('2026-02-01')
    expect(parseUkDate('1/2/2026')).toBe('2026-02-01')
  })

  test('reads a date only valid as m/d that way', () => {
    expect(parseUkDate('02/13/2026')).toBe('2026-02-13')
  })

  test('rejects 31/02/2026', () => {
    expect(parseUkDate('31/02/2026')).toBeNull()
  })

  test('rejects text that is not a date', () => {
    expect(parseUkDate('')).toBeNull()
    expect(parseUkDate('hello')).toBeNull()
    expect(parseUkDate('13/13/2026')).toBeNull()
    expect(parseUkDate('2026-02-30')).toBeNull()
    expect(parseUkDate('01/02/2026 25:00')).toBeNull()
  })

  test('two-digit year pivot', () => {
    expect(parseUkDate('1/2/29')).toBe('2029-02-01')
    expect(parseUkDate('1/2/30')).toBe('1930-02-01')
    expect(parseUkDate('01/02/00')).toBe('2000-02-01')
    expect(parseUkDate('01/02/99')).toBe('1999-02-01')
  })

  test('accepts leap day only in leap years', () => {
    expect(parseUkDate('29/02/2024')).toBe('2024-02-29')
    expect(parseUkDate('29/02/2026')).toBeNull()
  })

  test('accepts an optional time', () => {
    expect(parseUkDate('01/02/2026 14:30')).toBe('2026-02-01 14:30:00')
    expect(parseUkDate('01/02/2026 9:05:07')).toBe('2026-02-01 09:05:07')
  })

  test('accepts ISO dates', () => {
    expect(parseUkDate('2026-02-01')).toBe('2026-02-01')
    expect(parseUkDate('2026-02-01 14:30:00')).toBe('2026-02-01 14:30:00')
  })
})

describe('isoToUsLiteral', () => {
  test('writes month first without leading zeros', () => {
    expect(isoToUsLiteral('2026-02-01')).toBe('#2/1/2026#')
    expect(isoToUsLiteral('2026-12-25')).toBe('#12/25/2026#')
  })

  test('keeps a time part', () => {
    expect(isoToUsLiteral('2026-02-01 14:30:00')).toBe('#2/1/2026 14:30:00#')
  })
})
