// Column widths for datasheets (tables and query results).
import type { DataType } from '../../model/types'

export const COLUMN_WIDTHS: Record<DataType, number> = {
  ShortText: 150,
  LongText: 220,
  Number: 90,
  Currency: 100,
  DateTime: 130,
  YesNo: 70,
  AutoNumber: 100,
}

/** Rough width of one character of a column heading at the datasheet font size. */
const CHAR_WIDTH = 7.5
/** Cell padding and borders. */
const PADDING = 12

/**
 * The width a column opens at: the usual width for its data type, but never narrower than its
 * heading (e.g. a Yes/No field called "Returned"), so the heading is not cut off or wrapped.
 * `extra` is room for anything else in the heading, such as the sort button.
 */
export function columnWidth(type: DataType | undefined, heading: string, extra = 0): number {
  const base = COLUMN_WIDTHS[type ?? 'ShortText']
  return Math.max(base, Math.ceil(heading.length * CHAR_WIDTH) + PADDING + extra)
}
