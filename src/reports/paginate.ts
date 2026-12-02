// Splits a report's bands into A4 pages. Pure: no database, never mutates its input, always ends.
//
// Rules (spec 2026-12-02-forms-reports-design §5.3): A4 at 96 dpi, 48px margins; the usable height
// of a page is the page height less both margins, the Page Header and the Page Footer. Bands are
// never split. A Group Header is kept with the band after it (with nested Group Headers, the run of
// deeper headers and the band after them move together), so a Group Header never ends a page unless
// the next band is a header of the same or an outer level (a summary report). A section
// that cannot fit an empty page is placed on a page of its own anyway (it runs past the page) and
// a warning is recorded.
import type { Rect } from '../model/types'
import type { BandKind } from './types'

export const PAGE_MARGIN = 48

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const TALL_SECTION = 'A section is taller than the page.'
export const WIDER_THAN_PAGE = 'This report is wider than the page.'

export type Orientation = 'portrait' | 'landscape'

/** A4 at 96 dpi. */
export function pageSize(orientation: Orientation): { width: number; height: number } {
  return orientation === 'landscape' ? { width: 1123, height: 794 } : { width: 794, height: 1123 }
}

/** True when any control reaches past the right margin (x + w > page width - both margins). */
export function widerThanPage(rects: Rect[], orientation: Orientation): boolean {
  const limit = pageSize(orientation).width - 2 * PAGE_MARGIN
  return rects.some((r) => r.x + r.w > limit)
}

/** A band in the flow of the report (everything except the Page Header and Page Footer). */
export interface FlowBand {
  kind: BandKind
  level?: number
  height: number
}

export interface PaginateInput {
  orientation: Orientation
  /** 0 when the report shows no Page Header. */
  pageHeaderHeight: number
  /** 0 when the report shows no Page Footer. */
  pageFooterHeight: number
  /** In print order. */
  bands: FlowBand[]
}

export interface Pagination {
  width: number
  height: number
  usableHeight: number
  /** Indexes into `input.bands`, page by page; always at least one (possibly empty) page. */
  pages: number[][]
  warnings: string[]
}

export function paginate(input: PaginateInput): Pagination {
  const { width, height } = pageSize(input.orientation)
  const usableHeight = height - 2 * PAGE_MARGIN - input.pageHeaderHeight - input.pageFooterHeight
  const bands = input.bands
  const pages: number[][] = [[]]
  const warnings: string[] = []
  let used = 0
  let i = 0
  while (i < bands.length) {
    // The run that must share a page: a Group Header and the band after it, through nested headers
    // (each deeper than the one before) to the first band that is not a header. A header followed by
    // a header of the same or an outer level (a summary report with no Detail) is a normal break point.
    let end = i
    while (bands[end].kind === 'groupHeader' && end + 1 < bands.length) {
      const next = bands[end + 1]
      if (next.kind === 'groupHeader' && (next.level ?? 0) <= (bands[end].level ?? 0)) break
      end++
    }
    let chain = 0
    for (let j = i; j <= end; j++) chain += bands[j].height
    const page = pages[pages.length - 1]
    if (used + chain > usableHeight) {
      if (page.length > 0) {
        // Start a new page and try again there; an empty page always takes the run, so this ends.
        pages.push([])
        used = 0
        continue
      }
      if (!warnings.includes(TALL_SECTION)) warnings.push(TALL_SECTION)
    }
    for (let j = i; j <= end; j++) page.push(j)
    used += chain
    i = end + 1
  }
  return { width, height, usableHeight, pages, warnings }
}
