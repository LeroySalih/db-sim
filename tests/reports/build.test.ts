// Plan 4 Task 7: the report engine. Totals are cross-checked against Totals queries run through
// the ordinary query path, so a report's numbers are the SQL engine's own numbers.
import { describe, expect, it } from 'vitest'
import { formatValue } from '../../src/format/display'
import type { Band, CellValue, Dataset, DatabaseModel, GridColumn, QueryDef, ReportControl, ReportDef } from '../../src/model/types'
import { buildReport, MIXED_TOTAL } from '../../src/reports/build'
import { TALL_SECTION, WIDER_THAN_PAGE } from '../../src/reports/paginate'
import type { PlacedBand, RenderedReport } from '../../src/reports/types'
import { starterLibrary } from '../../src/starter/library'
import { taskHiddenData, taskLibraryModel, taskVisibleData } from '../../src/tasks/library'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import { reportSourceProblem } from '../../src/workspace/reports'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'
import { reportDef } from '../fixtures/formsReports'

// ---- helpers ----

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({ table, field, show: true, criteria: [], ...extra })
const query = (name: string, sources: string[], columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name,
  sources,
  joins: [],
  columns,
  totals: false,
  ...extra,
})

const ws0 = (data: Dataset = starterLibrary.data, queries: QueryDef[] = [], model: DatabaseModel = starterLibrary.model): Workspace =>
  newWorkspace({ ...model, queries }, data)

let nextId = 0
const tb = (source: string, over: Partial<ReportControl> = {}): ReportControl => ({
  id: `c${++nextId}`,
  kind: 'textbox',
  name: `txt${nextId}`,
  source,
  rect: { x: 0, y: 0, w: 100, h: 20 },
  ...over,
})
const label = (caption: string, over: Partial<ReportControl> = {}): ReportControl => ({
  id: `c${++nextId}`,
  kind: 'label',
  name: `lbl${nextId}`,
  caption,
  rect: { x: 0, y: 0, w: 100, h: 20 },
  ...over,
})
const band = (height: number, ...controls: ReportControl[]): Band => ({ height, controls })

/** A report over tblBooks with no grouping, every band empty unless given. */
const plain = (over: Partial<ReportDef> = {}): ReportDef =>
  reportDef({ groups: [], sort: [], groupHeaders: [], groupFooters: [], reportHeader: band(0), reportFooter: band(0), detail: band(20, tb('Title')), ...over })

async function build(ws: Workspace, def: ReportDef, answers: Record<string, string> = {}, now?: Date): Promise<RenderedReport> {
  const r = await buildReport(ws, def, answers, now ? { now } : undefined)
  if (!r.ok) throw new Error(r.message)
  return r.report
}

const flowBands = (r: RenderedReport): PlacedBand[] => r.pages.flatMap((p) => p.bands.filter((b) => b.kind !== 'pageHeader' && b.kind !== 'pageFooter'))
const texts = (b: PlacedBand) => b.controls.map((c) => c.text)
const detailTexts = (r: RenderedReport, i = 0) => flowBands(r).filter((b) => b.kind === 'detail').map((b) => b.controls[i].text)
const outline = (r: RenderedReport) =>
  flowBands(r).map((b) => {
    const tag = { reportHeader: 'RH', groupHeader: 'GH', detail: 'D', groupFooter: 'GF', reportFooter: 'RF', pageHeader: 'PH', pageFooter: 'PF' }[b.kind]
    return `${tag}${b.level ?? ''}:${texts(b).join('|')}`
  })

async function queryRows(ws: Workspace, q: QueryDef, answers: Record<string, string> = {}): Promise<CellValue[][]> {
  const p = prepareQuery(ws, q)
  if (!p.ok) throw new Error(p.message)
  const r = await executeQuery(ws, p.cq, answers)
  if (!r.ok) throw new Error(r.message)
  return r.result.rows
}
const money = (v: CellValue) => formatValue({ name: 'x', type: 'Currency' }, v)

const book = (BookID: number, Genre: string | null, Price: number | null, Title = `Book ${BookID}`, Author = 'A', InStock = true) => ({
  BookID,
  Title,
  Author,
  Genre,
  Price,
  Published: '2020-01-01',
  InStock,
})
const booksWs = (books: ReturnType<typeof book>[], queries: QueryDef[] = []) => ws0({ tblBooks: books, tblMembers: [], tblLoans: [] }, queries)

/** n books in genres G0..G(k-1), titles zero-padded so they sort in BookID order. */
const manyBooks = (n: number, genreOf: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => book(i + 1, genreOf(i), 1 + (i % 7) * 0.5, `T${String(i + 1).padStart(3, '0')}`))

// ---- ordering ----

describe('ordering', () => {
  it('rows ordered by group then sort fields; descending honoured; nulls first', async () => {
    const books = [
      book(1, 'Mystery', 5, 'm5'),
      book(2, null, 3, 'n3'),
      book(3, 'Cookery', 9, 'c9'),
      book(4, 'mystery', 8, 'm8'),
      book(5, 'Cookery', 1, 'c1'),
      book(6, null, 4, 'n4'),
      book(7, 'Mystery', null, 'mNull'),
    ]
    const ws = booksWs(books)
    const asc = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }],
      groupHeaders: [band(20, tb('Genre'))],
      groupFooters: [null],
      sort: [{ field: 'Price', dir: 'desc' }],
    }))
    // Null genre first; within a genre the dearest first, a Null price last when descending.
    expect(detailTexts(asc)).toEqual(['n4', 'n3', 'c9', 'c1', 'm8', 'm5', 'mNull'])
    // Group values are compared ignoring case: Mystery and mystery are one group.
    expect(flowBands(asc).filter((b) => b.kind === 'groupHeader')).toHaveLength(3)

    const desc = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'desc', header: false, footer: false }],
      groupHeaders: [null],
      groupFooters: [null],
      sort: [{ field: 'Price', dir: 'asc' }],
    }))
    // Descending genre puts Null last; ascending price puts Null first.
    expect(detailTexts(desc)).toEqual(['mNull', 'm5', 'm8', 'c1', 'c9', 'n3', 'n4'])
  })

  it('a second sort field breaks ties of the first', async () => {
    const books = [book(1, 'X', 5, 'b'), book(2, 'X', 5, 'a'), book(3, 'X', 2, 'c')]
    const r = await build(booksWs(books), plain({ sort: [{ field: 'Price', dir: 'asc' }, { field: 'Title', dir: 'desc' }] }))
    expect(detailTexts(r)).toEqual(['c', 'b', 'a'])
  })
})

// ---- bands ----

describe('bands', () => {
  it('group headers and footers appear once per group in the right order (two levels)', async () => {
    const books = [
      book(1, 'Mystery', 5, 't1', 'Grant'),
      book(2, 'Cookery', 9, 't2', 'Hughes'),
      book(3, 'Mystery', 7, 't3', 'Bright'),
      book(4, 'Mystery', 6, 't4', 'Grant'),
    ]
    const r = await build(booksWs(books), plain({
      groups: [
        { field: 'Genre', dir: 'asc', header: true, footer: true },
        { field: 'Author', dir: 'asc', header: true, footer: true },
      ],
      sort: [{ field: 'Title', dir: 'asc' }],
      reportHeader: band(30, label('Books')),
      groupHeaders: [band(20, tb('Genre')), band(20, tb('Author'))],
      groupFooters: [band(20, tb('=Count(*)')), band(20, tb('=Sum([Price])'))],
      reportFooter: band(20, tb('=Count(*)')),
    }))
    expect(outline(r)).toEqual([
      'RH:Books',
      'GH0:Cookery', 'GH1:Hughes', 'D:t2', 'GF1:£9.00', 'GF0:1',
      'GH0:Mystery', 'GH1:Bright', 'D:t3', 'GF1:£7.00', 'GH1:Grant', 'D:t1', 'D:t4', 'GF1:£11.00', 'GF0:3',
      'RF:4',
    ])
    expect(r.rowCount).toBe(4)
  })

  it('zero-height and switched-off sections are not shown', async () => {
    const r = await build(ws0(), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [band(20, tb('Genre'))],
      groupFooters: [band(0, tb('Genre'))],
      pageHeader: band(0),
      reportFooter: band(0),
    }))
    const all = r.pages.flatMap((p) => p.bands.map((b) => b.kind))
    expect(new Set(all)).toEqual(new Set(['detail', 'pageFooter']))
  })

  it('zero rows: report header, page header/footer and report footer only; Sum empty, Count 0', async () => {
    const ws = booksWs([])
    const r = await build(ws, reportDef({
      reportHeader: band(30, label('Books')),
      pageHeader: band(20, label('Title')),
      reportFooter: band(20, tb('=Sum([Price])'), tb('=Count(*)'), tb('=Avg([Price])')),
      pageFooter: band(20, tb('="Page " & [Page] & " of " & [Pages]')),
    }))
    expect(r.rowCount).toBe(0)
    expect(r.pages).toHaveLength(1)
    expect(r.pages[0].bands.map((b) => b.kind)).toEqual(['reportHeader', 'pageHeader', 'reportFooter', 'pageFooter'])
    expect(texts(r.pages[0].bands[2])).toEqual(['', '0', ''])
    expect(texts(r.pages[0].bands[3])).toEqual(['Page 1 of 1'])
    expect(r.warnings).toEqual([])
  })

  it('placed controls keep their position, size and style; labels show the caption; lines are blank', async () => {
    const line: ReportControl = { id: 'ln', kind: 'line', name: 'Line1', rect: { x: 5, y: 18, w: 300, h: 0 } }
    const r = await build(ws0(), plain({
      reportHeader: band(40, label('Library books', { rect: { x: 10, y: 4, w: 200, h: 30 }, style: { bold: true, fontSize: 18 } }), line),
    }))
    const rh = r.pages[0].bands[0]
    expect(rh.kind).toBe('reportHeader')
    expect(rh.height).toBe(40)
    expect(rh.controls[0]).toMatchObject({ kind: 'label', x: 10, y: 4, w: 200, h: 30, text: 'Library books', style: { bold: true, fontSize: 18 } })
    expect(rh.controls[1]).toMatchObject({ id: 'ln', kind: 'line', x: 5, y: 18, w: 300, h: 0, text: '', style: {} })
  })
})

// ---- totals ----

describe('totals', () => {
  it('group footer Sum equals the query total for that group', async () => {
    const ws = ws0()
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [null],
      groupFooters: [band(20, tb('Genre'), tb('=Sum([Price])'), tb('=Count(*)'), tb('=Avg([Price])'))],
    }))
    const totals = await queryRows(ws, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Sum' }),
      col('tblBooks', 'BookID', { total: 'Count' }),
      col('tblBooks', 'Price', { total: 'Avg' }),
    ], { totals: true }))
    const footers = flowBands(r).filter((b) => b.kind === 'groupFooter').map(texts)
    expect(footers).toHaveLength(totals.length)
    for (const [genre, sum, count, avg] of totals) {
      expect(footers).toContainEqual([genre, money(sum), String(count), money(avg)])
    }
    expect(footers.find((f) => f[0] === 'Mystery')).toEqual(['Mystery', '£22.48', '3', '£7.49'])
  })

  it('report footer Sum and Count(*) over all rows', async () => {
    const ws = ws0()
    const r = await build(ws, plain({ reportFooter: band(20, tb('=Sum([Price])'), tb('=Count(*)'), label('Total')) }))
    const [sum] = (await queryRows(ws, query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Sum' })], { totals: true })))[0]
    const rf = flowBands(r).find((b) => b.kind === 'reportFooter')!
    expect(texts(rf)).toEqual([money(sum), '10', 'Total'])
    expect(texts(rf)[0]).toBe('£98.46')
    // The Report Footer comes after the last row.
    expect(flowBands(r).at(-1)!.kind).toBe('reportFooter')
  })

  it('Avg ignores nulls; a group of all-null Price gives an empty Sum', async () => {
    const books = [book(1, 'Poetry', null), book(2, 'Poetry', null), book(3, 'Sci-Fi', 7.99), book(4, 'Sci-Fi', 8.5), book(5, 'Sci-Fi', null)]
    const ws = booksWs(books)
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [null],
      groupFooters: [band(20, tb('=Sum([Price])'), tb('=Avg([Price])'), tb('=Count([Price])'), tb('=Count(*)'))],
    }))
    const totals = await queryRows(ws, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Avg' }),
    ], { totals: true }))
    const sciFiAvg = totals.find((t) => t[0] === 'Sci-Fi')![1]
    const [poetry, sciFi] = flowBands(r).filter((b) => b.kind === 'groupFooter').map(texts)
    expect(poetry).toEqual(['', '', '0', '2'])
    expect(sciFi).toEqual(['£16.49', money(sciFiAvg), '2', '3'])
    expect(sciFi[1]).toBe('£8.25')
  })

  it('a group whose key is Null and a Yes/No group key total like the Totals query', async () => {
    const books = [book(1, null, 2, 'a', 'A', true), book(2, null, 3, 'b', 'A', false), book(3, 'X', 4, 'c', 'A', true)]
    const ws = booksWs(books)
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }, { field: 'InStock', dir: 'asc', header: true, footer: true }],
      groupHeaders: [band(20, tb('Genre')), band(20, tb('InStock'))],
      groupFooters: [band(20, tb('=Sum([Price])')), band(20, tb('=Sum([Price])'))],
    }))
    expect(outline(r)).toEqual([
      'GH0:', 'GH1:Yes', 'D:a', 'GF1:£2.00', 'GH1:No', 'D:b', 'GF1:£3.00', 'GF0:£5.00',
      'GH0:X', 'GH1:Yes', 'D:c', 'GF1:£4.00', 'GF0:£4.00',
    ])
  })

  it('an aggregate in a Group Header counts that group; a total next to a grouped field is allowed', async () => {
    const r = await build(ws0(), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
      groupHeaders: [band(20, tb('=[Genre] & ": " & Count(*) & " books"'))],
      groupFooters: [band(20, tb('="Total for " & [Genre]'))],
      reportHeader: band(20, tb('=Count(*)')),
    }))
    const bands = flowBands(r)
    expect(texts(bands[0])).toEqual(['10'])
    expect(bands.filter((b) => b.kind === 'groupHeader').map((b) => b.controls[0].text)).toContain('Mystery: 3 books')
    expect(bands.filter((b) => b.kind === 'groupFooter').map((b) => b.controls[0].text)).toContain('Total for Mystery')
  })

  it('a total combined with a field that is not grouped on shows #Error and says why', async () => {
    const r = await build(ws0(), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [null],
      groupFooters: [band(20, tb('=[Title] & Count(*)'))],
    }))
    expect(flowBands(r).find((b) => b.kind === 'groupFooter')!.controls[0].text).toBe('#Error')
    expect(r.warnings).toEqual([MIXED_TOTAL('Title')])
  })

  it('an expression that cannot be worked out shows #Error and its message once', async () => {
    const r = await build(ws0(), plain({ detail: band(20, tb('=[Cost]*2')) }))
    expect(detailTexts(r)).toEqual(Array(10).fill('#Error'))
    expect(r.warnings).toEqual(["Can't find the field 'Cost' referred to in your expression."])
  })

  it('the same report built on the hidden dataset gives different totals (a typed number cannot match)', async () => {
    const def = plain({ reportFooter: band(20, tb('=Sum([Price])'), label('£417.60'), tb('=Count(*)')) })
    const visible = newWorkspace(taskLibraryModel, taskVisibleData)
    const hidden = newWorkspace(taskLibraryModel, taskHiddenData)
    const sumQuery = query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Sum' })], { totals: true })
    const rv = flowBands(await build(visible, def)).at(-1)!
    const rh = flowBands(await build(hidden, def)).at(-1)!
    expect(rv.controls[0].text).toBe(money((await queryRows(visible, sumQuery))[0][0]))
    expect(rh.controls[0].text).toBe(money((await queryRows(hidden, sumQuery))[0][0]))
    expect(rh.controls[0].text).not.toBe(rv.controls[0].text)
    // A typed total is the same text whatever the data.
    expect(rh.controls[1].text).toBe(rv.controls[1].text)
  })
})

// ---- values and formats ----

describe('totals against Totals queries (Review Focus 1)', () => {
  it('group footer Min, Max and Count([field]) equal the Totals query', async () => {
    const books = [book(1, 'A', 3.5), book(2, 'A', null), book(3, 'A', 1.25), book(4, 'B', 9), book(5, 'C', null)]
    const ws = booksWs(books)
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [null],
      groupFooters: [band(20, tb('Genre'), tb('=Min([Price])'), tb('=Max([Price])'), tb('=Count([Price])'), tb('=Min([Title])'), tb('=Max([Published])'))],
    }))
    const totals = await queryRows(ws, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Min' }),
      col('tblBooks', 'Price', { total: 'Max' }),
      col('tblBooks', 'Price', { total: 'Count' }),
      col('tblBooks', 'Title', { total: 'Min' }),
      col('tblBooks', 'Published', { total: 'Max' }),
    ], { totals: true }))
    const footers = flowBands(r).filter((b) => b.kind === 'groupFooter').map(texts)
    const date = (v: CellValue) => formatValue({ name: 'x', type: 'DateTime' }, v)
    expect(footers).toEqual(totals.map(([g, min, max, n, t, p]) => [g, money(min), money(max), String(n), t, date(p)]))
    expect(footers[0]).toEqual(['A', '£1.25', '£3.50', '2', 'Book 1', '01/01/2020'])
    expect(footers[2]).toEqual(['C', '', '', '0', 'Book 5', '01/01/2020'])
  })

  it('a case-variant group (Mystery / mystery) totals the merged group, like the Totals query', async () => {
    const books = [book(1, 'Mystery', 5), book(2, 'mystery', 7.25), book(3, 'MYSTERY', 1.1), book(4, 'Cookery', 2)]
    const ws = booksWs(books)
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
      groupHeaders: [band(20, tb('Genre'))],
      groupFooters: [band(20, tb('=Sum([Price])'), tb('=Count(*)'), tb('=Avg([Price])'))],
    }))
    const totals = await queryRows(ws, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Sum' }),
      col('tblBooks', 'BookID', { total: 'Count' }),
      col('tblBooks', 'Price', { total: 'Avg' }),
    ], { totals: true }))
    expect(totals).toHaveLength(2)
    const footers = flowBands(r).filter((b) => b.kind === 'groupFooter').map(texts)
    expect(footers).toEqual(totals.map(([, s, n, a]) => [money(s), String(n), money(a)]))
    expect(footers[1]).toEqual(['£13.35', '3', '£4.45'])
    expect(flowBands(r).filter((b) => b.kind === 'groupHeader')).toHaveLength(2)
  })

  it('a group spanning a page break totals all its rows', async () => {
    const books = manyBooks(130, (i) => (i < 5 ? 'A' : i < 125 ? 'B' : 'C'))
    const ws = booksWs(books)
    const r = await build(ws, plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
      groupHeaders: [band(20, tb('Genre'))],
      groupFooters: [band(20, tb('Genre'), tb('=Sum([Price])'), tb('=Count(*)'))],
    }))
    expect(r.pages.length).toBeGreaterThan(2)
    const totals = await queryRows(ws, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Sum' }),
      col('tblBooks', 'BookID', { total: 'Count' }),
    ], { totals: true }))
    const footers = flowBands(r).filter((b) => b.kind === 'groupFooter').map(texts)
    expect(footers).toEqual(totals.map(([g, s, n]) => [g, money(s), String(n)]))
    // Group B starts on page 1 and ends on a later page.
    const pageOf = (kind: string, text: string) => r.pages.findIndex((p) => p.bands.some((b) => b.kind === kind && b.controls[0].text === text))
    expect(pageOf('groupFooter', 'B')).toBeGreaterThan(pageOf('groupHeader', 'B'))
    expect(footers[1][2]).toBe('120')
  })

  it('Currency Sum and Avg show no floating-point noise', async () => {
    // 0.1 + 0.2 = 0.30000000000000004 and 1.1 + 2.2 = 3.3000000000000003 in floating point.
    const books = [book(1, 'A', 0.1), book(2, 'A', 0.2), book(3, 'B', 1.1), book(4, 'B', 2.2), book(5, 'B', 3.35)]
    const r = await build(booksWs(books), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: false, footer: true }],
      groupHeaders: [null],
      groupFooters: [band(20, tb('=Sum([Price])'), tb('=Avg([Price])'), tb('=Sum([Price])', { style: { format: 'General Number' } }))],
      reportFooter: band(20, tb('=Sum([Price])'), tb('=Avg([Price])')),
    }))
    const all = flowBands(r).filter((b) => b.kind === 'groupFooter' || b.kind === 'reportFooter').map(texts)
    expect(all).toEqual([['£0.30', '£0.15', '0.3'], ['£6.65', '£2.22', '6.65'], ['£6.95', '£1.39']])
  })
})

describe('summary reports (no Detail)', () => {
  it('200 Group Headers and no Detail paginate over several pages', async () => {
    const books = Array.from({ length: 200 }, (_, i) => book(i + 1, `G${String(i).padStart(3, '0')}`, 1))
    const r = await build(booksWs(books), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }],
      groupHeaders: [band(20, tb('Genre'), tb('=Count(*)'))],
      groupFooters: [null],
      detail: band(0, tb('Title')),
    }))
    const usable = 1123 - 96 - 24 - 24
    expect(r.pages.length).toBeGreaterThan(1)
    expect(r.warnings).toEqual([])
    const headers = flowBands(r).filter((b) => b.kind === 'groupHeader').map((b) => b.controls[0].text)
    expect(headers).toEqual(books.map((b) => b.Genre))
    for (const p of r.pages) {
      const used = p.bands.filter((b) => b.kind !== 'pageHeader' && b.kind !== 'pageFooter').reduce((s, b) => s + b.height, 0)
      expect(used).toBeLessThanOrEqual(usable)
    }
  })

  it('two-level headers with no Detail: an outer header keeps its first inner header; the next outer header breaks normally', async () => {
    // 60 genres x 2 authors: 180 headers of 20px.
    const books = Array.from({ length: 120 }, (_, i) => book(i + 1, `G${String(Math.floor(i / 2)).padStart(2, '0')}`, 1, `t${i}`, i % 2 ? 'Bo' : 'Al'))
    const r = await build(booksWs(books), plain({
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }, { field: 'Author', dir: 'asc', header: true, footer: false }],
      groupHeaders: [band(20, tb('Genre')), band(20, tb('Author'))],
      groupFooters: [null, null],
      detail: band(0),
    }))
    expect(r.pages.length).toBeGreaterThan(1)
    expect(r.warnings).toEqual([])
    expect(flowBands(r)).toHaveLength(180)
    for (const p of r.pages) {
      const flow = p.bands.filter((b) => b.kind === 'groupHeader')
      // An outer header never ends a page.
      expect(flow.at(-1)!.level).toBe(1)
    }
  })
})

describe('values and formats', () => {
  it('calculated detail control [Price]*2', async () => {
    const r = await build(ws0(), plain({
      sort: [{ field: 'BookID', dir: 'asc' }],
      detail: band(20, tb('=[Price]*2'), tb('=[Price]*2', { style: { format: 'Fixed' } }), tb('=[Title] & " (" & [Genre] & ")"')),
    }))
    const first = flowBands(r).find((b) => b.kind === 'detail')!
    expect(texts(first)).toEqual(['£15.98', '15.98', 'The Silent Harbour (Mystery)'])
  })

  it('formats: currency control shows £; date control dd/mm/yyyy', async () => {
    const r = await build(ws0(), plain({
      sort: [{ field: 'BookID', dir: 'asc' }],
      detail: band(20, tb('Price'), tb('Published'), tb('Published', { style: { format: 'Long Date' } }), tb('InStock'), tb('Price', { style: { format: 'Fixed' } }), tb('=[Published]+1')),
    }))
    const first = flowBands(r).find((b) => b.kind === 'detail')!
    expect(texts(first)).toEqual(['£7.99', '12/03/2015', '12 March 2015', 'Yes', '7.99', '13/03/2015'])
  })

  it('a Sum of decimals has no floating-point noise', async () => {
    const model: DatabaseModel = {
      tables: [{ name: 'tblScores', fields: [{ name: 'ID', type: 'AutoNumber' }, { name: 'Score', type: 'Number', fieldSize: 'Double' }], primaryKey: ['ID'] }],
      relationships: [],
      queries: [],
    }
    const ws = newWorkspace(model, { tblScores: [{ ID: 1, Score: 0.1 }, { ID: 2, Score: 0.2 }] })
    const r = await build(ws, reportDef({
      source: 'tblScores',
      groups: [],
      sort: [],
      groupHeaders: [],
      groupFooters: [],
      detail: band(20, tb('Score')),
      reportFooter: band(20, tb('=Sum([Score])'), tb('=Avg([Score])'), tb('=Sum([Score])', { style: { format: 'Standard' } })),
    }))
    expect(texts(flowBands(r).at(-1)!)).toEqual(['0.3', '0.15', '0.30'])
  })

  it('a saved query with a parameter as the record source uses the answers', async () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const ws = ws0(starterLibrary.data, [q])
    const def = plain({
      source: 'qByGenre',
      sort: [{ field: 'Title', dir: 'asc' }],
      detail: band(20, tb('Title'), tb('Price')),
      reportHeader: band(20, tb('="Genre: " & [Which genre?]')),
      reportFooter: band(20, tb('=Sum([Price])')),
    })
    const r = await build(ws, def, { 'Which genre?': 'Mystery' })
    expect(detailTexts(r)).toEqual(['River of Glass', 'The Quiet Detective', 'The Silent Harbour'])
    expect(detailTexts(r, 1)).toEqual(['£6.99', '£7.50', '£7.99'])
    expect(texts(flowBands(r)[0])).toEqual(['Genre: Mystery'])
    expect(texts(flowBands(r).at(-1)!)).toEqual(['£22.48'])
    // No answer: Null, no rows.
    expect((await build(ws, def, {})).rowCount).toBe(0)
  })

  it('a parameter answer of the wrong type returns the query message', async () => {
    const q = query('qDear', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>[Min price?]'] })])
    const ws = ws0(starterLibrary.data, [q])
    expect(await buildReport(ws, plain({ source: 'qDear' }), { 'Min price?': 'cheap' })).toEqual({
      ok: false,
      message: 'Data type mismatch in criteria expression.',
    })
  })

  it('=Now() and =Date() are worked out once per build', async () => {
    const now = new Date(2026, 11, 2, 9, 5, 7)
    const r = await build(ws0(), plain({
      reportHeader: band(20, tb('=Date()'), tb('=Now()'), tb('=Date()', { style: { format: 'Long Date' } })),
      pageFooter: band(20, tb('=Now()')),
    }), {}, now)
    const rh = texts(flowBands(r)[0])
    expect(rh.slice(0, 3)).toEqual(['02/12/2026', '02/12/2026 09:05:07', '2 December 2026'])
    expect(r.pages.every((p) => p.bands.at(-1)!.controls[0].text === '02/12/2026 09:05:07')).toBe(true)
  })
})

// ---- pagination ----

describe('pagination', () => {
  const pageFooter = band(24, tb('="Page " & [Page] & " of " & [Pages]', { rect: { x: 300, y: 2, w: 200, h: 20 } }))

  it('[Page] and [Pages] substituted', async () => {
    const r = await build(booksWs(manyBooks(120, () => 'G')), plain({ pageFooter, pageHeader: band(24, tb('=[Page]')) }))
    const n = r.pages.length
    expect(n).toBeGreaterThan(1)
    r.pages.forEach((p, i) => {
      expect(p.number).toBe(i + 1)
      expect(p.bands.at(-1)!.controls[0].text).toBe(`Page ${i + 1} of ${n}`)
      expect(p.bands.find((b) => b.kind === 'pageHeader')!.controls[0].text).toBe(String(i + 1))
    })
  })

  it('100 rows paginate to several pages with page header on each and report header only on the first', async () => {
    const r = await build(booksWs(manyBooks(100, () => 'G')), plain({
      sort: [{ field: 'Title', dir: 'asc' }],
      reportHeader: band(60, label('All books')),
      pageHeader: band(30, label('Title')),
      detail: band(20, tb('Title')),
      pageFooter,
      reportFooter: band(30, tb('=Count(*)')),
    }))
    // Usable height 1123 - 96 - 30 - 24 = 973: page 1 has the 60px Report Header and 45 rows, then 48 a page.
    expect(r.pages.map((p) => p.bands.filter((b) => b.kind === 'detail').length)).toEqual([45, 48, 7])
    expect(r.pages[0].bands.slice(0, 2).map((b) => b.kind)).toEqual(['reportHeader', 'pageHeader'])
    for (const [i, p] of r.pages.entries()) {
      expect(p.width).toBe(794)
      expect(p.height).toBe(1123)
      expect(p.bands.filter((b) => b.kind === 'pageHeader')).toHaveLength(1)
      expect(p.bands.at(-1)!.kind).toBe('pageFooter')
      expect(p.bands.some((b) => b.kind === 'reportHeader')).toBe(i === 0)
      expect(p.bands.some((b) => b.kind === 'reportFooter')).toBe(i === r.pages.length - 1)
      const used = p.bands.filter((b) => b.kind !== 'pageHeader' && b.kind !== 'pageFooter').reduce((s, b) => s + b.height, 0)
      expect(used).toBeLessThanOrEqual(1123 - 96 - 30 - 24)
    }
    expect(detailTexts(r)).toEqual(manyBooks(100, () => 'G').map((b) => b.Title))
    expect(texts(flowBands(r).at(-1)!)).toEqual(['100'])
    expect(r.rowCount).toBe(100)
  })

  it('Page Header and Page Footer show the first and last row on their page', async () => {
    const r = await build(booksWs(manyBooks(100, () => 'G')), plain({
      sort: [{ field: 'Title', dir: 'asc' }],
      pageHeader: band(30, tb('Title')),
      pageFooter: band(30, tb('Title')),
    }))
    for (const p of r.pages) {
      const rows = p.bands.filter((b) => b.kind === 'detail').map((b) => b.controls[0].text)
      expect(p.bands[0].controls[0].text).toBe(rows[0])
      expect(p.bands.at(-1)!.controls[0].text).toBe(rows.at(-1))
    }
  })

  it('group header never last on a page', async () => {
    // Groups of 1..6 rows with tall headers: many page breaks fall near a header.
    const sizes = [3, 1, 6, 2, 5, 4, 1, 6, 2, 3, 5, 1, 4, 6, 2]
    const genreOf = (i: number) => {
      let n = i
      for (const [g, s] of sizes.entries()) {
        if (n < s) return `G${String(g).padStart(2, '0')}`
        n -= s
      }
      return 'Gz'
    }
    const total = sizes.reduce((a, b) => a + b, 0)
    for (const headerHeight of [40, 70, 95]) {
      const r = await build(booksWs(manyBooks(total, genreOf)), plain({
        groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
        groupHeaders: [band(headerHeight, tb('Genre'))],
        groupFooters: [band(30, tb('=Sum([Price])'))],
        detail: band(55, tb('Title')),
        pageFooter,
      }))
      expect(r.pages.length).toBeGreaterThan(1)
      for (const p of r.pages) {
        const flow = p.bands.filter((b) => b.kind !== 'pageHeader' && b.kind !== 'pageFooter')
        expect(flow.at(-1)!.kind).not.toBe('groupHeader')
      }
      expect(flowBands(r).filter((b) => b.kind === 'groupHeader')).toHaveLength(sizes.length)
    }
  })

  it('landscape page size', async () => {
    const r = await build(booksWs(manyBooks(100, () => 'G')), plain({ page: { orientation: 'landscape' }, pageFooter }))
    expect(r.pages[0].width).toBe(1123)
    expect(r.pages[0].height).toBe(794)
    // Usable 794 - 96 - 24 (Page Header) - 24 = 650: 32 rows of 20px a page.
    expect(r.pages.map((p) => p.bands.filter((b) => b.kind === 'detail').length)).toEqual([32, 32, 32, 4])
  })

  it('a control wider than the page produces the warning', async () => {
    const wide = plain({ detail: band(20, tb('Title', { rect: { x: 500, y: 0, w: 250, h: 20 } }), tb('Author', { rect: { x: 600, y: 0, w: 300, h: 20 } })) })
    const r = await build(ws0(), wide)
    expect(r.warnings).toEqual([WIDER_THAN_PAGE])
    expect(WIDER_THAN_PAGE).toBe('This report is wider than the page.')
    // Fits across a landscape page.
    expect((await build(ws0(), { ...wide, page: { orientation: 'landscape' } })).warnings).toEqual([])
    // A wide control in a section with no rows to show still counts.
    const empty = await build(booksWs([]), plain({ detail: band(20, tb('Title', { rect: { x: 0, y: 0, w: 900, h: 20 } })) }))
    expect(empty.warnings).toEqual([WIDER_THAN_PAGE])
  })

  it('a band taller than the page does not loop forever', async () => {
    const r = await build(ws0(), plain({ detail: band(1200, tb('Title')) }))
    expect(r.pages).toHaveLength(10)
    expect(r.warnings).toEqual([TALL_SECTION])
  })
})

// ---- errors and purity ----

describe('errors and purity', () => {
  it('missing field returns ok:false with the message', async () => {
    const ws = ws0()
    const byColour = plain({ groups: [{ field: 'Colour', dir: 'asc', header: true, footer: false }], groupHeaders: [band(20)], groupFooters: [null] })
    const problem = reportSourceProblem(ws, byColour)
    expect(problem).toBe("The field 'Colour' used for grouping is not in 'tblBooks'.")
    expect(await buildReport(ws, byColour, {})).toEqual({ ok: false, message: problem })
    const bound = plain({ detail: band(20, tb('Colour')) })
    expect(await buildReport(ws, bound, {})).toEqual({ ok: false, message: reportSourceProblem(ws, bound) })
    const noSource = plain({ source: 'tblNope' })
    expect(await buildReport(ws, noSource, {})).toEqual({ ok: false, message: reportSourceProblem(ws, noSource) })
  })

  it('inputs are never mutated', async () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const ws = ws0(starterLibrary.data, [q])
    const def = plain({
      source: 'qByGenre',
      groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
      sort: [{ field: 'Price', dir: 'desc' }],
      groupHeaders: [band(20, tb('Genre', { style: { bold: true } }))],
      groupFooters: [band(20, tb('=Sum([Price])'))],
      pageFooter: band(20, tb('=[Page]')),
    })
    const answers = { 'Which genre?': 'Mystery' }
    const before = JSON.stringify([ws, def, answers])
    const r = await build(ws, def, answers)
    expect(JSON.stringify([ws, def, answers])).toBe(before)
    // The rendered report does not share style objects with the definition.
    const placed = flowBands(r).find((b) => b.kind === 'groupHeader')!.controls[0]
    expect(placed.style).toEqual({ bold: true })
    expect(placed.style).not.toBe(def.groupHeaders[0]!.controls[0].style)
  })
})
