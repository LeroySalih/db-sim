// Plan 4 Task 8: Report Wizard / quick report generator. The generated definitions are checked for
// their shape, and built with the Task 7 engine; group totals are cross-checked against Totals queries.
import { describe, expect, it } from 'vitest'
import { formatValue } from '../../src/format/display'
import type { Band, CellValue, GridColumn, QueryDef, ReportControl, ReportDef, Table } from '../../src/model/types'
import { buildReport } from '../../src/reports/build'
import {
  generateReport,
  generateReportWithNotes,
  LANDSCAPE_NOTE,
  TOO_MANY_GROUPS,
  TOO_MANY_SORTS,
  type GenerateReportOptions,
} from '../../src/reports/generate'
import { WIDER_THAN_PAGE } from '../../src/reports/paginate'
import type { PlacedBand, RenderedReport } from '../../src/reports/types'
import { starterLibrary } from '../../src/starter/library'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import { reportSourceProblem, saveReport } from '../../src/workspace/reports'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

// ---- fixtures ----

const numbers = (name: string, n: number): Table => ({
  name,
  fields: Array.from({ length: n }, (_, i) => ({ name: `N${i + 1}`, type: 'Number' as const })),
  primaryKey: [],
})

const tblWide: Table = {
  name: 'tblWide',
  fields: Array.from({ length: 20 }, (_, i) => ({ name: `Text${i + 1}`, type: 'ShortText' as const })),
  primaryKey: [],
}

/** Field names that clash with the generator's own control names. */
const tblClash: Table = {
  name: 'tblClash',
  fields: [
    { name: 'ReportTitle', type: 'ShortText', fieldSize: 20 },
    { name: 'ReportDate', type: 'ShortText', fieldSize: 20 },
    { name: 'Now', type: 'ShortText', fieldSize: 20 },
    { name: 'Page', type: 'ShortText', fieldSize: 20 },
    { name: 'Group1SumAmount', type: 'Currency' },
    { name: 'Amount', type: 'Currency' },
  ],
  primaryKey: [],
}

/** Eight Short Text and Yes/No fields. */
const tblText8: Table = {
  name: 'tblText8',
  fields: Array.from({ length: 8 }, (_, i) => ({ name: `F${i + 1}`, type: i % 2 === 0 ? ('ShortText' as const) : ('YesNo' as const) })),
  primaryKey: [],
}

const tblMoney8: Table = {
  name: 'tblMoney8',
  fields: Array.from({ length: 8 }, (_, i) => ({ name: `M${i + 1}`, type: 'Currency' as const })),
  primaryKey: [],
}

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({ table, field, show: true, criteria: [], ...extra })
const query = (name: string, sources: string[], columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name,
  sources,
  joins: [],
  columns,
  totals: false,
  ...extra,
})

const qryCheap = query('qryCheap', ['tblBooks'], [
  col('tblBooks', 'Title'),
  col('tblBooks', 'Genre'),
  col('tblBooks', 'Price', { criteria: ['<8'] }),
])

function ws(): Workspace {
  const base = newWorkspace(starterLibrary.model, starterLibrary.data)
  const extra = [numbers('tblNums8', 8), numbers('tblNums9', 9), numbers('tblNums10', 10), numbers('tblNums12', 12), numbers('tblNums16', 16), tblWide, tblClash, tblText8, tblMoney8]
  return {
    ...base,
    model: { ...base.model, tables: [...base.model.tables, ...extra], queries: [qryCheap] },
    data: {
      ...base.data,
      tblNums8: [],
      tblNums9: [],
      tblNums10: [],
      tblNums12: [],
      tblNums16: [],
      tblWide: [],
      tblClash: [],
      tblText8: [],
      tblMoney8: [],
    },
  }
}

const opts = (over: Partial<GenerateReportOptions> = {}): GenerateReportOptions => ({
  name: 'rptBooks',
  source: 'tblBooks',
  fields: ['Title', 'Author', 'Price'],
  groups: [],
  sort: [],
  summaries: [],
  layout: 'stepped',
  orientation: 'portrait',
  ...over,
})

const bandsOf = (def: ReportDef): Band[] =>
  [def.reportHeader, def.pageHeader, ...def.groupHeaders, def.detail, ...def.groupFooters, def.pageFooter, def.reportFooter].filter(
    (b): b is Band => b !== null,
  )
const all = (def: ReportDef): ReportControl[] => bandsOf(def).flatMap((b) => b.controls)
const boxes = (b: Band) => b.controls.filter((c) => c.kind === 'textbox')
const labels = (b: Band) => b.controls.filter((c) => c.kind === 'label')
const right = (c: ReportControl) => c.rect.x + c.rect.w
const overlaps = (a: ReportControl, b: ReportControl) =>
  a.rect.x < right(b) && b.rect.x < right(a) && a.rect.y < b.rect.y + b.rect.h && b.rect.y < a.rect.y + a.rect.h

// ---- shape ----

describe('generateReport: stepped', () => {
  const def = generateReport(opts(), ws())

  it('is a portrait report on the source with no grouping or sorting', () => {
    expect(def.name).toBe('rptBooks')
    expect(def.source).toBe('tblBooks')
    expect(def.page.orientation).toBe('portrait')
    expect(def.groups).toEqual([])
    expect(def.sort).toEqual([])
    expect(def.groupHeaders).toEqual([])
    expect(def.groupFooters).toEqual([])
  })

  it('Report Header: a bold 18px title (default the report name) and =Date() right-aligned at the right margin', () => {
    const [title, date] = def.reportHeader.controls
    expect(title).toMatchObject({ kind: 'label', caption: 'rptBooks', style: { bold: true, fontSize: 18 } })
    expect(date).toMatchObject({ kind: 'textbox', source: '=Date()', style: { align: 'right' } })
    expect(right(date)).toBe(698)
    expect(overlaps(title, date)).toBe(false)
    expect(def.reportHeader.height).toBeGreaterThanOrEqual(title.rect.y + title.rect.h)
  })

  it('Page Header: a bold label per field above a line; Detail: a text box per field in the same columns', () => {
    const heads = labels(def.pageHeader)
    expect(heads.map((l) => l.caption)).toEqual(['Title', 'Author', 'Price'])
    expect(heads.every((l) => l.style?.bold === true)).toBe(true)
    const line = def.pageHeader.controls.find((c) => c.kind === 'line')!
    expect(line).toBeDefined()
    expect(line.rect.y).toBeGreaterThanOrEqual(heads[0].rect.y + heads[0].rect.h)
    expect(line.rect.x).toBe(0)
    expect(right(line)).toBe(right(heads[2]))

    const cells = boxes(def.detail)
    expect(cells.map((c) => c.source)).toEqual(['Title', 'Author', 'Price'])
    expect(cells.map((c) => c.name)).toEqual(['txtTitle', 'txtAuthor', 'txtPrice'])
    expect(heads.map((c) => c.name)).toEqual(['lblTitle', 'lblAuthor', 'lblPrice'])
    // Title (size 100) 180, Author (size 60) 160, Currency 80; 8px gaps from x 0
    expect(cells.map((c) => [c.rect.x, c.rect.w])).toEqual([[0, 180], [188, 160], [356, 80]])
    expect(heads.map((c) => [c.rect.x, c.rect.w])).toEqual([[0, 180], [188, 160], [356, 80]])
    expect(cells.every((c) => c.rect.h === 20 && c.rect.y === 0)).toBe(true)
    expect(def.detail.height).toBe(20)
  })

  it('Page Footer: =Now() on the left and Page N of M on the right', () => {
    const [now, page] = def.pageFooter.controls
    expect(now).toMatchObject({ kind: 'textbox', source: '=Now()', rect: { x: 0 } })
    expect(page).toMatchObject({ kind: 'textbox', source: '="Page " & [Page] & " of " & [Pages]', style: { align: 'right' } })
    expect(right(page)).toBe(698)
  })

  it('no summaries: the Report Footer is hidden', () => {
    expect(def.reportFooter).toEqual({ height: 0, controls: [] })
  })

  it('widths come from the field type', () => {
    const d = generateReport(opts({ fields: ['BookID', 'Genre', 'Published', 'InStock'] }), ws())
    expect(boxes(d.detail).map((c) => c.rect.w)).toEqual([70, 140, 90, 40])
    const m = generateReport(opts({ source: 'tblMembers', fields: ['FirstName', 'Year', 'Email'] }), ws())
    expect(boxes(m.detail).map((c) => c.rect.w)).toEqual([140, 70, 180])
  })

  it('a given title is used; an empty title falls back to the report name', () => {
    expect(generateReport(opts({ title: 'Library books' }), ws()).reportHeader.controls[0].caption).toBe('Library books')
    expect(generateReport(opts({ title: '' }), ws()).reportHeader.controls[0].caption).toBe('rptBooks')
  })
})

describe('generateReport: block', () => {
  const def = generateReport(opts({ layout: 'block', groups: ['Genre'], fields: ['Genre', 'Title', 'Price'] }), ws())

  it('has an empty Page Header and labels beside the values', () => {
    expect(def.pageHeader).toEqual({ height: 0, controls: [] })
    const cells = boxes(def.detail)
    const heads = labels(def.detail)
    expect(cells.map((c) => c.source)).toEqual(['Title', 'Price'])
    expect(heads.map((l) => l.caption)).toEqual(['Title', 'Price'])
    for (const [i, l] of heads.entries()) {
      expect(l.rect.y).toBe(cells[i].rect.y)
      expect(right(l)).toBeLessThan(cells[i].rect.x)
      expect(cells[i].rect.x - right(l)).toBeLessThanOrEqual(8)
    }
    const gh = def.groupHeaders[0]!
    expect(labels(gh).map((l) => l.caption)).toEqual(['Genre'])
    expect(boxes(gh)).toHaveLength(1)
    expect(boxes(gh)[0]).toMatchObject({ source: 'Genre', style: { bold: true } })
    expect(right(labels(gh)[0])).toBeLessThan(boxes(gh)[0].rect.x)
  })
})

describe('generateReport: grouping and summaries', () => {
  const grouped = generateReport(
    opts({ fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], summaries: [{ field: 'Price', kinds: ['Sum'] }] }),
    ws(),
  )

  it('a group has a header band with a bold text box bound to the group field, not repeated in the Detail', () => {
    expect(grouped.groups).toEqual([{ field: 'Genre', dir: 'asc', header: true, footer: true }])
    expect(grouped.groupHeaders).toHaveLength(1)
    const gh = grouped.groupHeaders[0]!
    expect(boxes(gh)).toHaveLength(1)
    expect(boxes(gh)[0]).toMatchObject({ source: 'Genre', style: { bold: true } })
    expect(boxes(grouped.detail).map((c) => c.source)).toEqual(['Title', 'Price'])
    expect(labels(grouped.pageHeader).map((l) => l.caption)).toEqual(['Title', 'Price'])
  })

  it('Sum of Price goes in the group footer and the report footer, under the Price column, with a Sum label', () => {
    const price = boxes(grouped.detail).find((c) => c.source === 'Price')!
    for (const b of [grouped.groupFooters[0]!, grouped.reportFooter]) {
      const sum = boxes(b).find((c) => c.source === '=Sum([Price])')!
      expect(sum).toBeDefined()
      expect([sum.rect.x, sum.rect.w]).toEqual([price.rect.x, price.rect.w])
      const lbl = labels(b).find((l) => l.caption === 'Sum')!
      expect(lbl).toBeDefined()
      expect(lbl.rect.y).toBe(sum.rect.y)
      expect(overlaps(lbl, sum)).toBe(false)
      expect(b.height).toBeGreaterThanOrEqual(sum.rect.y + sum.rect.h)
    }
  })

  it('several kinds stack one row each; Count is =Count(*) labelled Count', () => {
    const d = generateReport(
      opts({ fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], summaries: [{ field: 'Price', kinds: ['Max', 'Sum', 'Avg', 'Min'] }, { field: '*', kinds: ['Count'] }] }),
      ws(),
    )
    const gf = d.groupFooters[0]!
    expect(boxes(gf).map((c) => c.source)).toEqual(['=Sum([Price])', '=Avg([Price])', '=Min([Price])', '=Max([Price])', '=Count(*)'])
    expect(labels(gf).map((l) => l.caption)).toEqual(['Sum', 'Avg', 'Min', 'Max', 'Count'])
    const ys = boxes(gf).map((c) => c.rect.y)
    expect(new Set(ys).size).toBe(5)
    for (const a of gf.controls) for (const b of gf.controls) if (a !== b) expect(overlaps(a, b)).toBe(false)
    expect(boxes(d.reportFooter).map((c) => c.source)).toEqual(boxes(gf).map((c) => c.source))
  })

  it('summaries of non-numeric, AutoNumber, grouped or unselected fields are ignored', () => {
    const d = generateReport(
      opts({
        fields: ['BookID', 'Genre', 'Title'],
        groups: ['Genre'],
        summaries: [
          { field: 'Title', kinds: ['Sum'] },
          { field: 'BookID', kinds: ['Sum'] },
          { field: 'Genre', kinds: ['Max'] },
          { field: 'Price', kinds: ['Sum'] },
        ],
      }),
      ws(),
    )
    expect(d.groups[0].footer).toBe(false)
    expect(d.groupFooters).toEqual([null])
    expect(d.reportFooter).toEqual({ height: 0, controls: [] })
  })

  it('no summaries: group header only, no group footer band', () => {
    const d = generateReport(opts({ fields: ['Genre', 'Title'], groups: ['Genre'] }), ws())
    expect(d.groups).toEqual([{ field: 'Genre', dir: 'asc', header: true, footer: false }])
    expect(d.groupHeaders[0]).not.toBeNull()
    expect(d.groupFooters).toEqual([null])
  })

  it('two group levels at most; extras are left out with a note', () => {
    const r = generateReportWithNotes(opts({ fields: ['Genre', 'Author', 'InStock', 'Title'], groups: ['Genre', 'Author', 'InStock'] }), ws())
    expect(r.def.groups.map((g) => g.field)).toEqual(['Genre', 'Author'])
    expect(r.def.groupHeaders).toHaveLength(2)
    expect(r.def.groupFooters).toHaveLength(2)
    expect(r.notes).toEqual([TOO_MANY_GROUPS])
    // the left-out group field stays in the Detail
    expect(boxes(r.def.detail).map((c) => c.source)).toEqual(['InStock', 'Title'])
    const [g0, g1] = r.def.groupHeaders
    expect(boxes(g0!)[0].source).toBe('Genre')
    expect(boxes(g1!)[0].source).toBe('Author')
  })

  it('unknown and duplicate group fields are skipped; any case gives the field its own spelling', () => {
    const d = generateReport(opts({ fields: ['Genre', 'Title'], groups: ['nope', 'genre', 'Genre'] }), ws())
    expect(d.groups.map((g) => g.field)).toEqual(['Genre'])
  })
})

describe('generateReport: sorting', () => {
  it('keeps two sort fields with their direction; extras are left out with a note', () => {
    const r = generateReportWithNotes(
      opts({ sort: [{ field: 'title', dir: 'desc' }, { field: 'nope', dir: 'asc' }, { field: 'Author', dir: 'asc' }, { field: 'Price', dir: 'asc' }] }),
      ws(),
    )
    expect(r.def.sort).toEqual([{ field: 'Title', dir: 'desc' }, { field: 'Author', dir: 'asc' }])
    expect(r.notes).toEqual([TOO_MANY_SORTS])
  })

  it('a sort on a grouped field is left out (the group already sorts it)', () => {
    const d = generateReport(opts({ fields: ['Genre', 'Title'], groups: ['Genre'], sort: [{ field: 'Genre', dir: 'desc' }, { field: 'Title', dir: 'asc' }] }), ws())
    expect(d.sort).toEqual([{ field: 'Title', dir: 'asc' }])
  })
})

describe('generateReport: page width', () => {
  it('eight narrow fields fit portrait as they are', () => {
    const r = generateReportWithNotes(opts({ source: 'tblNums8', fields: numbers('x', 8).fields.map((f) => f.name) }), ws())
    expect(r.def.page.orientation).toBe('portrait')
    expect(r.notes).toEqual([])
    expect(boxes(r.def.detail).every((c) => c.rect.w === 70)).toBe(true)
    expect(Math.max(...all(r.def).map(right))).toBeLessThanOrEqual(698)
  })

  it('ten fields too wide for portrait: the report is made landscape, with a note', () => {
    const r = generateReportWithNotes(opts({ source: 'tblNums10', fields: numbers('x', 10).fields.map((f) => f.name) }), ws())
    expect(r.def.page.orientation).toBe('landscape')
    expect(r.notes).toEqual([LANDSCAPE_NOTE])
    expect(LANDSCAPE_NOTE).toBe('The report was made landscape so every column fits.')
    expect(boxes(r.def.detail).every((c) => c.rect.w === 70)).toBe(true)
    // header and footer follow the landscape page
    expect(right(r.def.reportHeader.controls[1])).toBe(1027)
    expect(right(r.def.pageFooter.controls[1])).toBe(1027)
  })

  it('too wide even for landscape: columns are scaled down (never below 40) to fit', () => {
    const r = generateReportWithNotes(opts({ source: 'tblWide', fields: tblWide.fields.map((f) => f.name) }), ws())
    expect(r.def.page.orientation).toBe('landscape')
    expect(r.notes).toEqual([LANDSCAPE_NOTE])
    const cells = boxes(r.def.detail)
    expect(cells.every((c) => c.rect.w >= 40 && c.rect.w < 180)).toBe(true)
    expect(Math.max(...all(r.def).map(right))).toBeLessThanOrEqual(1027)
    for (let i = 1; i < cells.length; i++) expect(cells[i].rect.x).toBeGreaterThanOrEqual(right(cells[i - 1]))
    // page header labels follow the scaled columns
    expect(labels(r.def.pageHeader).map((l) => [l.rect.x, l.rect.w])).toEqual(cells.map((c) => [c.rect.x, c.rect.w]))
  })

  it('landscape chosen: no note', () => {
    const r = generateReportWithNotes(opts({ orientation: 'landscape' }), ws())
    expect(r.def.page.orientation).toBe('landscape')
    expect(r.notes).toEqual([])
  })
})

describe('generateReport: names, ids, inputs', () => {
  it('control ids are unique and names are unique ignoring case', () => {
    for (const d of [
      generateReport(
        opts({
          source: 'tblClash',
          fields: ['ReportTitle', 'ReportDate', 'Now', 'Page', 'Group1SumAmount', 'Amount'],
          groups: ['ReportTitle', 'ReportDate'],
          summaries: [{ field: 'Amount', kinds: ['Sum', 'Avg'] }, { field: 'Group1SumAmount', kinds: ['Sum'] }, { field: '*', kinds: ['Count'] }],
        }),
        ws(),
      ),
      generateReport(opts({ layout: 'block', fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], summaries: [{ field: 'Price', kinds: ['Sum'] }] }), ws()),
    ]) {
      const cs = all(d)
      expect(new Set(cs.map((c) => c.id)).size).toBe(cs.length)
      expect(new Set(cs.map((c) => c.name.toLowerCase())).size).toBe(cs.length)
      expect(cs.every((c) => /^(lbl|txt|ln)/.test(c.name))).toBe(true)
      expect(saveReport(ws(), d).ok).toBe(true)
    }
  })

  it('an empty field list gives a valid report with an empty Detail', () => {
    const d = generateReport(opts({ fields: [] }), ws())
    expect(d.detail.controls).toEqual([])
    expect(d.pageHeader.controls).toEqual([])
    expect(d.reportHeader.controls).toHaveLength(2)
    expect(reportSourceProblem(ws(), d)).toBeNull()
  })

  it('unknown fields are skipped; any-case names get the source spelling', () => {
    const d = generateReport(opts({ source: 'TBLBOOKS', fields: ['nope', 'title', 'Price'] }), ws())
    expect(d.source).toBe('tblBooks')
    expect(boxes(d.detail).map((c) => c.source)).toEqual(['Title', 'Price'])
  })

  it('a missing source gives a report with no fields (never throws)', () => {
    const d = generateReport(opts({ source: 'tblGone' }), ws())
    expect(d.source).toBe('tblGone')
    expect(d.detail.controls).toEqual([])
  })

  it('never changes its inputs', () => {
    const w = ws()
    const before = JSON.stringify(w.model)
    const o = opts({ fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], sort: [{ field: 'Title', dir: 'desc' }], summaries: [{ field: 'Price', kinds: ['Sum'] }] })
    const oBefore = JSON.stringify(o)
    generateReport(o, w)
    expect(JSON.stringify(w.model)).toBe(before)
    expect(JSON.stringify(o)).toBe(oBefore)
  })

  it('a query source offers its columns', () => {
    const d = generateReport(opts({ source: 'qryCheap', fields: ['Title', 'Genre', 'Price'], summaries: [{ field: 'Price', kinds: ['Sum'] }] }), ws())
    expect(d.source).toBe('qryCheap')
    expect(boxes(d.detail).map((c) => c.source)).toEqual(['Title', 'Genre', 'Price'])
    expect(boxes(d.reportFooter).map((c) => c.source)).toEqual(['=Sum([Price])'])
  })
})

// ---- built with the report engine ----

async function build(w: Workspace, def: ReportDef): Promise<RenderedReport> {
  const r = await buildReport(w, def, {}, { now: new Date(2026, 11, 2, 9, 30) })
  if (!r.ok) throw new Error(r.message)
  return r.report
}
const flow = (r: RenderedReport): PlacedBand[] => r.pages.flatMap((p) => p.bands.filter((b) => b.kind !== 'pageHeader' && b.kind !== 'pageFooter'))
const textsOf = (b: PlacedBand) => b.controls.map((c) => c.text)
async function queryRows(w: Workspace, q: QueryDef): Promise<CellValue[][]> {
  const p = prepareQuery(w, q)
  if (!p.ok) throw new Error(p.message)
  const r = await executeQuery(w, p.cq, {})
  if (!r.ok) throw new Error(r.message)
  return r.result.rows
}
const money = (v: CellValue) => formatValue({ name: 'x', type: 'Currency' }, v)

describe('generated reports build', () => {
  it('grouped by Genre with Sum of Price: group totals equal a Totals query', async () => {
    const w = ws()
    const def = generateReport(
      opts({ fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], summaries: [{ field: 'Price', kinds: ['Sum'] }, { field: '*', kinds: ['Count'] }] }),
      w,
    )
    const r = await build(w, def)
    expect(r.warnings).toEqual([])
    const totals = await queryRows(w, query('t', ['tblBooks'], [
      col('tblBooks', 'Genre', { total: 'GroupBy' }),
      col('tblBooks', 'Price', { total: 'Sum' }),
      col('tblBooks', 'BookID', { total: 'Count' }),
    ], { totals: true }))
    const headers = flow(r).filter((b) => b.kind === 'groupHeader').map((b) => textsOf(b)[0])
    expect(headers).toEqual(totals.map((t) => String(t[0])))
    const footers = flow(r).filter((b) => b.kind === 'groupFooter').map(textsOf)
    expect(footers).toHaveLength(totals.length)
    for (const [i, [, sum, count]] of totals.entries()) {
      expect(footers[i]).toEqual(['Sum', money(sum), 'Count', String(count)])
    }
    const [sum] = (await queryRows(w, query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Sum' })], { totals: true })))[0]
    const rf = flow(r).find((b) => b.kind === 'reportFooter')!
    expect(textsOf(rf)).toEqual(['Sum', money(sum), 'Count', '10'])
    const rh = flow(r).find((b) => b.kind === 'reportHeader')!
    expect(textsOf(rh)).toEqual(['rptBooks', '02/12/2026'])
    const pf = r.pages[0].bands.find((b) => b.kind === 'pageFooter')!
    expect(textsOf(pf)[1]).toBe('Page 1 of 1')
  })

  it('two group levels on loans (member, then returned) with Count rows', async () => {
    const w = ws()
    const def = generateReport(
      opts({ source: 'tblLoans', fields: ['MemberID', 'Returned', 'LoanID', 'LoanDate'], groups: ['MemberID', 'Returned'], summaries: [{ field: '*', kinds: ['Count'] }] }),
      w,
    )
    const r = await build(w, def)
    const counts = await queryRows(w, query('t', ['tblLoans'], [
      col('tblLoans', 'MemberID', { total: 'GroupBy' }),
      col('tblLoans', 'Returned', { total: 'GroupBy' }),
      col('tblLoans', 'LoanID', { total: 'Count' }),
    ], { totals: true }))
    const inner = flow(r).filter((b) => b.kind === 'groupFooter' && b.level === 1).map((b) => textsOf(b)[1])
    expect(inner).toEqual(counts.map((c) => String(c[2])))
    const outer = flow(r).filter((b) => b.kind === 'groupHeader' && b.level === 0).map((b) => textsOf(b)[0])
    expect(outer).toEqual([...new Set(counts.map((c) => String(c[0])))])
  })

  it('sorted by Title descending', async () => {
    const w = ws()
    const r = await build(w, generateReport(opts({ sort: [{ field: 'Title', dir: 'desc' }] }), w))
    const titles = flow(r).filter((b) => b.kind === 'detail').map((b) => textsOf(b)[0])
    const sorted = (await queryRows(w, query('t', ['tblBooks'], [col('tblBooks', 'Title', { sort: 'desc' })]))).map((x) => String(x[0]))
    expect(titles).toEqual(sorted)
    expect(titles).toHaveLength(10)
  })

  it('a query source and an empty field list build', async () => {
    const w = ws()
    const q = await build(w, generateReport(opts({ source: 'qryCheap', fields: ['Title', 'Price'], summaries: [{ field: 'Price', kinds: ['Avg'] }] }), w))
    const rows = await queryRows(w, qryCheap)
    expect(flow(q).filter((b) => b.kind === 'detail')).toHaveLength(rows.length)
    const empty = await build(w, generateReport(opts({ fields: [] }), w))
    expect(empty.rowCount).toBe(10)
  })

  it('no wider-than-page warning for the default results', async () => {
    const w = ws()
    const nums = await build(w, generateReport(opts({ source: 'tblNums8', fields: numbers('x', 8).fields.map((f) => f.name) }), w))
    expect(nums.warnings).not.toContain(WIDER_THAN_PAGE)
    const books = generateReportWithNotes(opts({ fields: starterLibrary.model.tables[0].fields.map((f) => f.name) }), w)
    const all7 = await build(w, books.def)
    expect(all7.warnings).not.toContain(WIDER_THAN_PAGE)
    const wide = await build(w, generateReport(opts({ source: 'tblWide', fields: tblWide.fields.map((f) => f.name) }), w))
    expect(wide.warnings).not.toContain(WIDER_THAN_PAGE)
  })

  it('Block layouts fit the page (portrait and landscape asked for), and build with no warning', async () => {
    const w = ws()
    const cases: [string, string[]][] = [
      ['tblBooks', starterLibrary.model.tables[0].fields.map((f) => f.name)],
      ['tblText8', tblText8.fields.map((f) => f.name)],
      ['tblNums12', numbers('x', 12).fields.map((f) => f.name)],
    ]
    for (const [source, fields] of cases) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        const def = generateReport(opts({ source, fields, layout: 'block', orientation }), w)
        const limit = def.page.orientation === 'portrait' ? 698 : 1027
        expect(Math.max(...all(def).map(right)), `${source} ${orientation}`).toBeLessThanOrEqual(limit)
        const cells = def.detail.controls
        for (const a of cells) for (const b of cells) if (a !== b) expect(overlaps(a, b), `${source} ${a.name} ${b.name}`).toBe(false)
        const r = await build(w, def)
        expect(r.warnings, `${source} ${orientation}`).not.toContain(WIDER_THAN_PAGE)
      }
    }
    // 20 Block columns cannot fit even at the smallest widths (label 24 + value 40 each): the
    // engine's warning stays, as the pupil must choose fewer fields.
    const tooMany = generateReport(opts({ source: 'tblWide', fields: tblWide.fields.map((f) => f.name), layout: 'block' }), w)
    expect(tooMany.detail.controls.filter((c) => c.kind === 'textbox').every((c) => c.rect.w === 40)).toBe(true)
    expect((await build(w, tooMany)).warnings).toContain(WIDER_THAN_PAGE)
  })
})

describe('summary labels stay on the page', () => {
  const sumFirstLast = (n: number, kinds: ('Sum' | 'Avg')[], layout: 'stepped' | 'block' = 'stepped', source = `tblNums${n}`, prefix = 'N') =>
    opts({
      source,
      fields: Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`),
      summaries: [
        { field: `${prefix}1`, kinds },
        { field: `${prefix}${n}`, kinds },
      ],
      layout,
    })
  const everyColumn = (n: number) =>
    opts({ source: `tblNums${n}`, fields: Array.from({ length: n }, (_, i) => `N${i + 1}`), summaries: Array.from({ length: n }, (_, i) => ({ field: `N${i + 1}`, kinds: ['Sum' as const] })) })

  it('totals in the first and last columns (and every column): labels inside the page, nothing overlaps, no warning', async () => {
    const w = ws()
    const all9 = [
      sumFirstLast(8, ['Sum']),
      sumFirstLast(9, ['Sum']),
      sumFirstLast(10, ['Sum']),
      sumFirstLast(12, ['Sum']),
      sumFirstLast(16, ['Sum']),
      sumFirstLast(9, ['Sum', 'Avg']),
      sumFirstLast(16, ['Sum', 'Avg']),
      sumFirstLast(8, ['Sum', 'Avg'], 'stepped', 'tblMoney8', 'M'),
      sumFirstLast(8, ['Sum', 'Avg'], 'block', 'tblMoney8', 'M'),
      everyColumn(9),
      everyColumn(16),
    ]
    for (const o of all9) {
      const def = generateReport(o, w)
      const limit = def.page.orientation === 'portrait' ? 698 : 1027
      const rf = def.reportFooter
      expect(rf.controls.length).toBeGreaterThan(0)
      for (const c of rf.controls) {
        expect(c.rect.x, `${o.source} ${c.name}`).toBeGreaterThanOrEqual(0)
        expect(right(c), `${o.source} ${c.name}`).toBeLessThanOrEqual(limit)
        expect(rf.height).toBeGreaterThanOrEqual(c.rect.y + c.rect.h)
      }
      for (const a of rf.controls) for (const b of rf.controls) if (a !== b) expect(overlaps(a, b), `${o.source} ${a.name} ${b.name}`).toBe(false)
      // every total still sits under its column
      for (const t of rf.controls.filter((c) => c.kind === 'textbox')) {
        const field = /\[(.*)\]/.exec(t.source!)![1]
        const cell = def.detail.controls.find((c) => c.source === field)!
        expect([t.rect.x, t.rect.w]).toEqual([cell.rect.x, cell.rect.w])
      }
      const r = await build(w, def)
      expect(r.warnings, o.source).not.toContain(WIDER_THAN_PAGE)
    }
  })
})
