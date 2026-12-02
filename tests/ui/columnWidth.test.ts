import { describe, expect, it } from 'vitest'
import { COLUMN_WIDTHS, columnWidth } from '../../src/ui/datasheet/columnWidth'

describe('columnWidth', () => {
  it("uses the data type's width when the heading fits", () => {
    expect(columnWidth('ShortText', 'Title')).toBe(COLUMN_WIDTHS.ShortText)
    expect(columnWidth('YesNo', 'Paid')).toBe(COLUMN_WIDTHS.YesNo)
  })

  it('widens a column whose heading would not fit', () => {
    expect(columnWidth('YesNo', 'Returned', 18)).toBeGreaterThan(COLUMN_WIDTHS.YesNo)
    expect(columnWidth('Number', 'SumOfPriceIncludingVAT')).toBeGreaterThan(COLUMN_WIDTHS.Number)
  })

  it('treats a column of unknown type (e.g. a calculated one) as text', () => {
    expect(columnWidth(undefined, 'Total')).toBe(COLUMN_WIDTHS.ShortText)
  })
})
