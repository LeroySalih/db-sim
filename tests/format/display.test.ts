import { describe, expect, test } from 'vitest'
import type { Field } from '../../src/model/types'
import { editText, formatColumn, formatValue } from '../../src/format/display'
import { parseUkDate } from '../../src/model/dates'

const f = (type: Field['type'], format?: string): Field => ({ name: 'F', type, format })
const D = '2026-01-15'
const DT = '2026-01-15 14:30:00'

describe('formatValue', () => {
  test('null is empty', () => {
    expect(formatValue(f('ShortText'), null)).toBe('')
    expect(formatValue(f('DateTime'), null)).toBe('')
  })
  test('Yes/No formats', () => {
    expect(formatValue(f('YesNo'), true)).toBe('Yes')
    expect(formatValue(f('YesNo'), false)).toBe('No')
    expect(formatValue(f('YesNo', 'True/False'), true)).toBe('True')
    expect(formatValue(f('YesNo', 'True/False'), false)).toBe('False')
    expect(formatValue(f('YesNo', 'On/Off'), true)).toBe('On')
    expect(formatValue(f('YesNo', 'On/Off'), false)).toBe('Off')
  })
  test('date formats', () => {
    expect(formatValue(f('DateTime'), D)).toBe('15/01/2026')
    expect(formatValue(f('DateTime', 'Short Date'), D)).toBe('15/01/2026')
    expect(formatValue(f('DateTime', 'Medium Date'), D)).toBe('15-Jan-26')
    expect(formatValue(f('DateTime', 'Long Date'), D)).toBe('15 January 2026')
    expect(formatValue(f('DateTime', 'General Date'), D)).toBe('15/01/2026')
  })
  test('time part is kept in General Date', () => {
    expect(formatValue(f('DateTime', 'General Date'), DT)).toBe('15/01/2026 14:30:00')
    expect(formatValue(f('DateTime'), DT)).toBe('15/01/2026 14:30:00')
  })
  test('31/12/1999 midnight shows no time in Short Date', () => {
    expect(formatValue(f('DateTime', 'Short Date'), '1999-12-31 00:00:00')).toBe('31/12/1999')
  })
  test('time formats', () => {
    expect(formatValue(f('DateTime', 'Short Time'), DT)).toBe('14:30')
    expect(formatValue(f('DateTime', 'Medium Time'), DT)).toBe('02:30 PM')
    expect(formatValue(f('DateTime', 'Long Time'), DT)).toBe('14:30:00')
    expect(formatValue(f('DateTime', 'Medium Time'), '2026-01-15 00:05:00')).toBe('12:05 AM')
    expect(formatValue(f('DateTime', 'Medium Time'), '2026-01-15 12:00:00')).toBe('12:00 PM')
  })
  test('currency', () => {
    expect(formatValue(f('Currency'), 1234.5)).toBe('£1,234.50')
    expect(formatValue(f('Currency', 'Currency'), 1234.5)).toBe('£1,234.50')
  })
  test('negative currency', () => {
    expect(formatValue(f('Currency'), -12)).toBe('-£12.00')
  })
  test('number formats', () => {
    expect(formatValue(f('Number'), 1234.5)).toBe('1234.5')
    expect(formatValue(f('Number', 'General Number'), 1234.5)).toBe('1234.5')
    expect(formatValue(f('Number', 'Fixed'), 1234.5)).toBe('1234.50')
    expect(formatValue(f('Number', 'Standard'), 1234.5)).toBe('1,234.50')
    expect(formatValue(f('Number', 'Standard'), 1234567)).toBe('1,234,567.00')
    expect(formatValue(f('Number', 'Percent'), 0.25)).toBe('25.00%')
    expect(formatValue(f('Number', 'Currency'), 1234.5)).toBe('£1,234.50')
  })
  test('Percent of 0.255 is 25.50%', () => {
    expect(formatValue(f('Number', 'Percent'), 0.255)).toBe('25.50%')
  })
  test('text case formats are display only', () => {
    expect(formatValue(f('ShortText', '>'), 'Ab c')).toBe('AB C')
    expect(formatValue(f('ShortText', '<'), 'Ab C')).toBe('ab c')
    expect(formatValue(f('ShortText'), 'Ab C')).toBe('Ab C')
  })
  test('unknown format falls back', () => {
    expect(formatValue(f('DateTime', 'Bogus'), D)).toBe('15/01/2026')
    expect(formatValue(f('Number', 'Bogus'), 3)).toBe('3')
    expect(formatValue(f('Currency', 'Bogus'), 3)).toBe('£3.00')
    expect(formatValue(f('YesNo', 'Bogus'), true)).toBe('Yes')
    expect(formatValue(f('ShortText', 'Bogus'), 'x')).toBe('x')
  })
  test('autonumber', () => {
    expect(formatValue(f('AutoNumber'), 7)).toBe('7')
  })
})

describe('editText', () => {
  test('values', () => {
    expect(editText(f('ShortText'), null)).toBe('')
    expect(editText(f('DateTime', 'Long Date'), D)).toBe('15/01/2026')
    expect(editText(f('DateTime'), DT)).toBe('15/01/2026 14:30:00')
    expect(editText(f('Currency'), 1234.5)).toBe('1234.5')
    expect(editText(f('Number', 'Percent'), 0.25)).toBe('0.25')
    expect(editText(f('YesNo', 'On/Off'), true)).toBe('Yes')
    expect(editText(f('YesNo'), false)).toBe('No')
    expect(editText(f('ShortText', '>'), 'abc')).toBe('abc')
  })
  test('editText round-trips through parseUkDate', () => {
    for (const v of [D, DT, '1999-12-31', '2024-02-29 00:00:00']) {
      expect(parseUkDate(editText(f('DateTime'), v))).toBe(v)
    }
  })
})

describe('formatColumn', () => {
  test('uses the field when present', () => {
    expect(formatColumn('Price', 1234.5, f('Currency'))).toBe('£1,234.50')
  })
  test('formatColumn trims 3.5000000001 to 3.5', () => {
    expect(formatColumn('x', 3.5000000001, null)).toBe('3.5')
    expect(formatColumn('x', 0.1 + 0.2, null)).toBe('0.3')
    expect(formatColumn('x', 42, null)).toBe('42')
  })
  test('other values', () => {
    expect(formatColumn('x', true, null)).toBe('Yes')
    expect(formatColumn('x', false, null)).toBe('No')
    expect(formatColumn('x', null, null)).toBe('')
    expect(formatColumn('x', 'hi', null)).toBe('hi')
  })
})

describe('formatColumn with a type and no field', () => {
  test('DateTime shows dd/mm/yyyy, with the time if present', () => {
    expect(formatColumn('x', '2015-03-26', null, 'DateTime')).toBe('26/03/2015')
    expect(formatColumn('x', '2015-03-26 14:05:09', null, 'DateTime')).toBe('26/03/2015 14:05:09')
  })
  test('YesNo shows Yes/No for stored -1/0 and booleans', () => {
    expect(formatColumn('x', -1, null, 'YesNo')).toBe('Yes')
    expect(formatColumn('x', 0, null, 'YesNo')).toBe('No')
    expect(formatColumn('x', true, null, 'YesNo')).toBe('Yes')
  })
  test('other types and null are unchanged; a field still wins', () => {
    expect(formatColumn('x', 3.5000000001, null, 'Number')).toBe('3.5')
    expect(formatColumn('x', 'hi', null, 'ShortText')).toBe('hi')
    expect(formatColumn('x', null, null, 'DateTime')).toBe('')
    expect(formatColumn('x', 'not a date', null, 'DateTime')).toBe('not a date')
    expect(formatColumn('Price', 1234.5, f('Currency'), 'Number')).toBe('£1,234.50')
  })
})

describe('impossible stored dates (I2)', () => {
  test('a month outside 1–12 or a day outside 1–31 never throws and shows the raw text', () => {
    for (const fmt of ['Medium Date', 'Long Date', 'Short Date', undefined]) {
      expect(() => formatValue(f('DateTime', fmt), '2026-13-01')).not.toThrow()
      expect(formatValue(f('DateTime', fmt), '2026-13-01')).toBe('2026-13-01')
      expect(formatValue(f('DateTime', fmt), '2026-00-10')).toBe('2026-00-10')
      expect(formatValue(f('DateTime', fmt), '2026-01-32')).toBe('2026-01-32')
    }
  })
})
