// Plan 4 Task 7: A4 pagination of report bands (pure: no database).
import { describe, expect, it } from 'vitest'
import {
  PAGE_MARGIN,
  TALL_SECTION,
  pageSize,
  paginate,
  widerThanPage,
  type FlowBand,
  type PaginateInput,
} from '../../src/reports/paginate'

const d = (height = 100): FlowBand => ({ kind: 'detail', height })
const gh = (height = 30, level = 0): FlowBand => ({ kind: 'groupHeader', level, height })
const gf = (height = 30, level = 0): FlowBand => ({ kind: 'groupFooter', level, height })

const input = (bands: FlowBand[], over: Partial<PaginateInput> = {}): PaginateInput => ({
  orientation: 'portrait',
  pageHeaderHeight: 40,
  pageFooterHeight: 40,
  bands,
  ...over,
})

/** Kinds per page, e.g. [['detail','detail'],['groupHeader','detail']]. */
const kinds = (bands: FlowBand[], pages: number[][]) => pages.map((p) => p.map((i) => bands[i].kind))

describe('page size', () => {
  it('A4 at 96 dpi, portrait and landscape', () => {
    expect(pageSize('portrait')).toEqual({ width: 794, height: 1123 })
    expect(pageSize('landscape')).toEqual({ width: 1123, height: 794 })
    expect(PAGE_MARGIN).toBe(48)
  })

  it('usable height is the page less the margins, Page Header and Page Footer', () => {
    expect(paginate(input([])).usableHeight).toBe(1123 - 96 - 40 - 40)
    expect(paginate(input([], { orientation: 'landscape', pageHeaderHeight: 0, pageFooterHeight: 24 })).usableHeight).toBe(794 - 96 - 24)
  })
})

describe('paginate', () => {
  it('no bands still gives one page', () => {
    const r = paginate(input([]))
    expect(r.pages).toEqual([[]])
    expect(r.warnings).toEqual([])
  })

  it('bands fill a page exactly and the next band starts a new page', () => {
    // usable 947: nine 100px bands (900) and one 47px band fit exactly.
    const bands = [...Array.from({ length: 9 }, () => d()), d(47), d(1)]
    const r = paginate(input(bands))
    expect(r.pages).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [10]])
    expect(r.width).toBe(794)
    expect(r.height).toBe(1123)
  })

  it('bands are never split and every band appears once, in order', () => {
    const bands = Array.from({ length: 50 }, (_, i) => d(37 + (i % 5) * 11))
    const r = paginate(input(bands))
    expect(r.pages.flat()).toEqual(bands.map((_, i) => i))
    for (const page of r.pages) {
      expect(page.reduce((s, i) => s + bands[i].height, 0)).toBeLessThanOrEqual(r.usableHeight)
    }
    expect(r.pages.length).toBeGreaterThan(1)
  })

  it('a Group Header that would be last on a page moves to the next page with its first row', () => {
    // 9 x 100 = 900 used; the header (30) fits but header + detail (130) does not.
    const bands = [...Array.from({ length: 9 }, () => d()), gh(), d()]
    const r = paginate(input(bands))
    expect(kinds(bands, r.pages)).toEqual([Array(9).fill('detail'), ['groupHeader', 'detail']])
  })

  it('nested Group Headers stay with the first row too', () => {
    const bands = [...Array.from({ length: 8 }, () => d()), gh(30, 0), gh(30, 1), d()]
    // 800 used; 30 + 30 fit but not with the detail.
    const r = paginate(input(bands))
    expect(r.pages[1]).toEqual([8, 9, 10])
    for (const page of r.pages) expect(bands[page[page.length - 1]].kind).not.toBe('groupHeader')
  })

  it('a Group Footer may end a page', () => {
    const bands = [...Array.from({ length: 9 }, () => d()), gf(40), d()]
    const r = paginate(input(bands))
    expect(kinds(bands, r.pages)[0].at(-1)).toBe('groupFooter')
  })

  it('landscape pages are shorter', () => {
    const bands = Array.from({ length: 10 }, () => d())
    const portrait = paginate(input(bands))
    const landscape = paginate(input(bands, { orientation: 'landscape' }))
    expect(portrait.pages.length).toBe(2)
    expect(landscape.usableHeight).toBe(794 - 96 - 80)
    expect(landscape.pages.map((p) => p.length)).toEqual([6, 4])
    expect(landscape.width).toBe(1123)
    expect(landscape.height).toBe(794)
  })

  it('a band taller than the page is placed on a page of its own with one warning, and does not loop', () => {
    const bands = [d(), d(2000), d(), d(3000)]
    const r = paginate(input(bands))
    expect(r.pages).toEqual([[0], [1], [2], [3]])
    expect(r.warnings).toEqual([TALL_SECTION])
    expect(TALL_SECTION).toBe('A section is taller than the page.')
  })

  it('a Group Header whose first row is taller than the page stays with it', () => {
    const bands = [d(), gh(), d(2000), d()]
    const r = paginate(input(bands))
    expect(r.pages).toEqual([[0], [1, 2], [3]])
    expect(r.warnings).toEqual([TALL_SECTION])
  })

  it('terminates when the Page Header and Footer leave no room at all', () => {
    const bands = [d(), gh(), d(), d(0)]
    const r = paginate(input(bands, { pageHeaderHeight: 600, pageFooterHeight: 600 }))
    expect(r.usableHeight).toBeLessThan(0)
    expect(r.pages.flat()).toEqual([0, 1, 2, 3])
    expect(r.warnings).toEqual([TALL_SECTION])
  })

  it('summary report (no Detail): Group Headers in a row break between pages normally', () => {
    const bands = Array.from({ length: 200 }, () => gh(20))
    const r = paginate(input(bands))
    expect(r.pages.length).toBeGreaterThan(1)
    expect(r.warnings).toEqual([])
    expect(r.pages.flat()).toEqual(bands.map((_, i) => i))
    for (const page of r.pages) expect(page.reduce((s, i) => s + bands[i].height, 0)).toBeLessThanOrEqual(r.usableHeight)
    // 947 / 20 = 47 headers a page.
    expect(r.pages[0]).toHaveLength(47)
  })

  it('summary report with two levels: an outer header stays with its first inner header only', () => {
    // 46 x 20 = 920 used; the next outer + inner pair (40) does not fit, so both move.
    const bands = [...Array.from({ length: 46 }, () => gh(20, 1)), gh(20, 0), gh(20, 1), gh(20, 1), gh(20, 0), gh(20, 1)]
    const r = paginate(input(bands))
    expect(r.pages).toEqual([Array.from({ length: 46 }, (_, i) => i), [46, 47, 48, 49, 50]])
    expect(r.warnings).toEqual([])
    // With room for the outer header alone, it is not left at the bottom.
    const tight = [...Array.from({ length: 46 }, () => gh(20, 1)), gh(10, 0), gh(20, 1)]
    expect(paginate(input(tight)).pages[1]).toEqual([46, 47])
  })

  it('a Group Header followed by a Group Footer stays with it', () => {
    const bands = [...Array.from({ length: 9 }, () => d()), gh(30), gf(30)]
    expect(paginate(input(bands)).pages[1]).toEqual([9, 10])
  })

  it('does not change its input', () => {
    const bands = [d(), gh(), d(2000)]
    const i = input(bands)
    const before = JSON.stringify(i)
    paginate(i)
    expect(JSON.stringify(i)).toBe(before)
  })
})

describe('widerThanPage', () => {
  it('a control past the right margin is wider than the page', () => {
    // Portrait printable width: 794 - 96 = 698.
    expect(widerThanPage([{ x: 0, y: 0, w: 698, h: 20 }], 'portrait')).toBe(false)
    expect(widerThanPage([{ x: 600, y: 0, w: 99, h: 20 }], 'portrait')).toBe(true)
    expect(widerThanPage([{ x: 600, y: 0, w: 99, h: 20 }], 'landscape')).toBe(false)
    expect(widerThanPage([], 'portrait')).toBe(false)
  })
})
