// Task 2 (Plan 4): record sources and per-record / aggregate expression evaluation for forms and
// reports. Totals must equal what the SQL engine's Totals queries give for the same rows.
import { afterEach, describe, expect, it } from 'vitest'
import type { AccessDb } from '../../src/engine/database'
import { evaluateRecordExpr, evaluateRowExpr, type EvalContext } from '../../src/exprs/evaluate'
import { resolveRecordSource, type RecordSource } from '../../src/exprs/recordSource'
import type { CellValue, Dataset, GridColumn, QueryDef } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { openDb } from '../../src/workspace/records'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({ table, field, show: true, criteria: [], ...extra })
const query = (name: string, sources: string[], columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name,
  sources,
  joins: [],
  columns,
  totals: false,
  ...extra,
})

const ws0 = (data: Dataset = starterLibrary.data, queries: QueryDef[] = []): Workspace =>
  newWorkspace({ ...starterLibrary.model, queries }, data)

let opened: AccessDb[] = []
afterEach(() => {
  for (const db of opened) db.close()
  opened = []
})

// Parameter answers are bound once, when the record source is resolved (rs.params); evaluation
// uses those values (Plan 4 Task 2 review ruling (d)).
async function ctxFor(ws: Workspace, source: string, answers: Record<string, string> = {}): Promise<EvalContext> {
  const r = resolveRecordSource(ws, source, answers)
  if (!r.ok) throw new Error(r.message)
  const db = await openDb(ws)
  opened.push(db)
  return { db, rs: r.rs }
}

/** Every row of a Totals (or any) query, run through the ordinary query path. */
async function queryRows(ws: Workspace, q: QueryDef, answers: Record<string, string> = {}): Promise<CellValue[][]> {
  const p = prepareQuery(ws, q)
  if (!p.ok) throw new Error(p.message)
  const r = await executeQuery(ws, p.cq, answers)
  if (!r.ok) throw new Error(r.message)
  return r.result.rows
}

async function value(p: Promise<{ ok: true; value: CellValue } | { ok: false; message: string }>): Promise<CellValue> {
  const r = await p
  if (!r.ok) throw new Error(r.message)
  return r.value
}

/** The single value of a Totals query, run through the ordinary query path. */
async function totalsQuery(ws: Workspace, q: QueryDef, answers: Record<string, string> = {}): Promise<CellValue> {
  const p = prepareQuery(ws, q)
  if (!p.ok) throw new Error(p.message)
  const r = await executeQuery(ws, p.cq, answers)
  if (!r.ok) throw new Error(r.message)
  return r.result.rows[0][0]
}

describe('resolveRecordSource', () => {
  it('a table selects all its fields with their types', () => {
    const r = resolveRecordSource(ws0(), 'tblbooks')
    expect(r.ok).toBe(true)
    const rs = (r as { ok: true; rs: RecordSource }).rs
    expect(rs.sql).toBe('SELECT * FROM "tblBooks"')
    expect(rs.columns).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    expect(rs.types).toEqual(['AutoNumber', 'ShortText', 'ShortText', 'ShortText', 'Currency', 'DateTime', 'YesNo'])
    expect(rs.prompts).toEqual([])
    expect(rs.params).toEqual([])
  })

  it('a saved query gives its compiled SQL, columns and parameter prompts', () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const r = resolveRecordSource(ws0(starterLibrary.data, [q]), 'qByGenre')
    if (!r.ok) throw new Error(r.message)
    expect(r.rs.columns).toEqual(['Title', 'Price', 'Genre'])
    expect(r.rs.types).toEqual(['ShortText', 'Currency', 'ShortText'])
    expect(r.rs.prompts).toEqual(['Which genre?'])
    expect(r.rs.sql).toContain('?1')
  })

  it('an unknown source uses the query wording', () => {
    expect(resolveRecordSource(ws0(), 'tblNope')).toEqual({ ok: false, message: "Cannot find the input table or query 'tblNope'." })
  })

  it('a broken saved query gives its compile message', () => {
    const q = query('qBad', ['tblBooks'], [col('tblBooks', 'X: Foo([Price])')])
    expect(resolveRecordSource(ws0(starterLibrary.data, [q]), 'qBad')).toEqual({ ok: false, message: "Undefined function 'Foo' in expression." })
  })
})

describe('evaluateRecordExpr: aggregates', () => {
  it('Sum([Price]) over the whole tblBooks equals the query total', async () => {
    const ws = ws0()
    const ctx = await ctxFor(ws, 'tblBooks')
    const expected = await totalsQuery(ws, query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Sum' })], { totals: true }))
    expect(await value(evaluateRecordExpr(ctx, '=Sum([Price])', undefined, 'aggregate'))).toBe(expected)
    expect(expected).toBeCloseTo(98.46, 10)
  })

  it('Sum over a group (Genre = "Sci-Fi")', async () => {
    const ws = ws0()
    const ctx = await ctxFor(ws, 'tblBooks')
    const expected = await totalsQuery(
      ws,
      query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Sum' }), col('tblBooks', 'Genre', { total: 'Where', show: false, criteria: ['"Sci-Fi"'] })], {
        totals: true,
      }),
    )
    const got = await value(evaluateRecordExpr(ctx, 'Sum([Price])', [{ column: 'Genre', value: 'Sci-Fi' }], 'aggregate'))
    expect(got).toBe(expected)
    expect(got).toBeCloseTo(17.75, 10)
    // Group values match as Access groups them: without regard to case.
    expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', [{ column: 'genre', value: 'sci-fi' }], 'aggregate'))).toBe(expected)
  })

  it('Avg ignores nulls', async () => {
    const books = starterLibrary.data.tblBooks.slice(0, 3).map((b, i) => (i === 2 ? { ...b, Price: null } : b))
    const ws = ws0({ tblBooks: books, tblMembers: [], tblLoans: [] })
    const ctx = await ctxFor(ws, 'tblBooks')
    const expected = await totalsQuery(ws, query('t', ['tblBooks'], [col('tblBooks', 'Price', { total: 'Avg' })], { totals: true }))
    expect(await value(evaluateRecordExpr(ctx, 'Avg([Price])', undefined, 'aggregate'))).toBe(expected)
    expect(expected).toBeCloseTo((7.99 + 8.5) / 2, 10)
    expect(await value(evaluateRecordExpr(ctx, 'Count([Price])', undefined, 'aggregate'))).toBe(2)
  })

  it('Count(*) counts rows and Count([Email]) counts non-null', async () => {
    const ctx = await ctxFor(ws0(), 'tblMembers')
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(10)
    expect(await value(evaluateRecordExpr(ctx, 'Count([Email])', undefined, 'aggregate'))).toBe(9)
  })

  it('Min and Max of a date return dates', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await value(evaluateRecordExpr(ctx, 'Min([Published])', undefined, 'aggregate'))).toBe('2012-05-05')
    expect(await value(evaluateRecordExpr(ctx, 'Max([Published])', undefined, 'aggregate'))).toBe('2024-04-18')
  })

  it('empty source: Sum is Null, Count(*) is 0', async () => {
    const ws = ws0({ tblBooks: [], tblMembers: [], tblLoans: [] })
    const ctx = await ctxFor(ws, 'tblBooks')
    expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', undefined, 'aggregate'))).toBeNull()
    expect(await value(evaluateRecordExpr(ctx, 'Avg([Price])', undefined, 'aggregate'))).toBeNull()
    expect(await value(evaluateRecordExpr(ctx, 'Max([Published])', undefined, 'aggregate'))).toBeNull()
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(0)
    // An empty group of a non-empty source behaves the same.
    const full = await ctxFor(ws0(), 'tblBooks')
    expect(await value(evaluateRecordExpr(full, 'Sum([Price])', [{ column: 'Genre', value: 'Poetry' }], 'aggregate'))).toBeNull()
    expect(await value(evaluateRecordExpr(full, 'Count(*)', [{ column: 'Genre', value: 'Poetry' }], 'aggregate'))).toBe(0)
  })

  it('saved query as source with a parameter uses the supplied answer', async () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const ws = ws0(starterLibrary.data, [q])
    const ctx = await ctxFor(ws, 'qByGenre', { 'which genre?': 'Mystery' })
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(3)
    expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', undefined, 'aggregate'))).toBeCloseTo(7.99 + 6.99 + 7.5, 10)
    // A control may show the prompt's answer.
    expect(await value(evaluateRecordExpr(ctx, '[Which genre?] & " books"', undefined, 'record'))).toBe('Mystery books')
  })

  it('a saved query built on another saved query (nested WITH) works as a source', async () => {
    const inner = query('qCheap', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['<9'] })])
    const outer = query('qCheapTitles', ['qCheap'], [col('qCheap', 'Title'), col('qCheap', 'Price')])
    const ctx = await ctxFor(ws0(starterLibrary.data, [inner, outer]), 'qCheapTitles')
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(5)
  })

  it('a nested aggregate is refused with a message', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await evaluateRecordExpr(ctx, 'Sum(Sum([Price]))', undefined, 'aggregate')).toEqual({
      ok: false,
      message: 'Cannot have aggregate function in expression (Sum(Sum(Price))).',
    })
  })
})

describe('evaluateRecordExpr: per-record', () => {
  it('a per-record expression [Price]*2 for a given row', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await value(evaluateRecordExpr(ctx, '[Price]*2', [{ column: 'BookID', value: 3 }], 'record'))).toBeCloseTo(29.98, 10)
    expect(await value(evaluateRecordExpr(ctx, '[Title]', [{ column: 'BookID', value: 3 }], 'record'))).toBe('A Year of Baking')
    expect(await value(evaluateRecordExpr(ctx, '[InStock]', [{ column: 'BookID', value: 3 }], 'record'))).toBe(false)
    expect(await value(evaluateRecordExpr(ctx, '[Published]', [{ column: 'BookID', value: 3 }], 'record'))).toBe('2021-10-20')
  })

  it('no matching row gives Null', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await value(evaluateRecordExpr(ctx, '[Price]*2', [{ column: 'BookID', value: 99 }], 'record'))).toBeNull()
  })

  it('aggregates are not allowed per record', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await evaluateRecordExpr(ctx, 'Sum([Price])', undefined, 'record')).toEqual({ ok: false, message: "Undefined function 'Sum' in expression." })
  })

  it('Date() and Now() work', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    expect(await value(evaluateRecordExpr(ctx, '=Date()', undefined, 'record'))).toBe(today)
    expect(String(await value(evaluateRecordExpr(ctx, 'Now()', undefined, 'record')))).toMatch(new RegExp(`^${today}`))
  })

  it('text concatenation & with Null', async () => {
    const ctx = await ctxFor(ws0(), 'tblMembers')
    const priya = [{ column: 'MemberID', value: 4 }]
    expect(await value(evaluateRecordExpr(ctx, '[FirstName] & " " & [Email]', priya, 'record'))).toBe('Priya ')
    expect(await value(evaluateRecordExpr(ctx, '[Email] & [Email]', priya, 'record'))).toBeNull()
  })

  it('unknown field gives a clear message', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await evaluateRecordExpr(ctx, '[Cost]*2', undefined, 'record')).toEqual({
      ok: false,
      message: "Can't find the field 'Cost' referred to in your expression.",
    })
    expect(await evaluateRecordExpr(ctx, 'Sum([Cost])', undefined, 'aggregate')).toEqual({
      ok: false,
      message: "Can't find the field 'Cost' referred to in your expression.",
    })
  })

  it('unknown function and bad syntax give messages', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await evaluateRecordExpr(ctx, 'Foo([Price])', undefined, 'record')).toEqual({ ok: false, message: "Undefined function 'Foo' in expression." })
    expect(await evaluateRecordExpr(ctx, '[Price] *', undefined, 'record')).toEqual({
      ok: false,
      message: 'The expression you entered contains invalid syntax.',
    })
  })

  it('does not change the workspace', async () => {
    const ws = ws0()
    const before = JSON.stringify(ws)
    const ctx = await ctxFor(ws, 'tblBooks')
    await evaluateRecordExpr(ctx, 'Sum([Price])', [{ column: 'Genre', value: 'Mystery' }], 'aggregate')
    expect(JSON.stringify(ws)).toBe(before)
  })
})

describe('evaluateRowExpr', () => {
  it('uses the displayed row values', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    const row = { BookID: 1, Title: 'X', Author: 'A', Genre: 'Mystery', Price: 5, Published: '2020-01-31', InStock: true }
    expect(await value(evaluateRowExpr(ctx, '=[Price]*2', row))).toBe(10)
    expect(await value(evaluateRowExpr(ctx, 'IIf([InStock],"In","Out")', row))).toBe('In')
    expect(await value(evaluateRowExpr(ctx, '[Published]+1', row))).toBe('2020-02-01')
    expect(await value(evaluateRowExpr(ctx, '[Genre]="mystery"', row))).toBe(true)
    expect(await value(evaluateRowExpr(ctx, '[Title] & [Author]', { ...row, Title: null, Author: null }))).toBeNull()
  })

  it('a field missing from the row is Null; an unknown field is an error', async () => {
    const ctx = await ctxFor(ws0(), 'tblBooks')
    expect(await value(evaluateRowExpr(ctx, '[Price]', { Title: 'X' }))).toBeNull()
    expect(await evaluateRowExpr(ctx, '[Cost]', { Title: 'X' })).toEqual({ ok: false, message: "Can't find the field 'Cost' referred to in your expression." })
  })
})

describe('aggregates stay out of query grids (existing messages unchanged)', () => {
  it('aggregates are rejected in a query criteria cell', () => {
    const q = query('q', ['tblBooks'], [col('tblBooks', 'Price', { criteria: ['>Sum([Price])'] })])
    expect(prepareQuery(ws0(), q)).toEqual({ ok: false, message: "Undefined function 'Sum' in expression." })
    const star = query('q', ['tblBooks'], [col('tblBooks', 'Price', { criteria: ['>Count(*)'] })])
    expect(prepareQuery(ws0(), star)).toEqual({ ok: false, message: "Syntax error in query expression '>Count(*)'." })
  })

  it('aggregates are rejected in a calculated field', () => {
    const q = query('q', ['tblBooks'], [col('tblBooks', 'Total: Sum([Price])')])
    expect(prepareQuery(ws0(), q)).toEqual({ ok: false, message: "Undefined function 'Sum' in expression." })
  })
})

// Plan 4 Task 2 review rulings (a), (b), (d): group predicates cross-checked against real Totals queries.
describe('group predicates match Totals queries', () => {
  const B = (BookID: number, Genre: string | null, Price: number | null, InStock: boolean) => ({
    BookID,
    Title: `Book ${BookID}`,
    Author: 'A',
    Genre,
    Price,
    Published: '2020-01-01',
    InStock,
  })
  const books = [
    B(1, 'Sci-Fi', 5, true),
    B(2, 'sci-fi', 7.25, false),
    B(3, 'SCI-FI', 1.1, true),
    B(4, null, 2.2, true),
    B(5, null, 3.3, false),
    B(6, 'Mystery', 0.1, false),
    B(7, 'Mystery', 0.2, true),
  ]
  const wsB = (queries: QueryDef[] = []) => ws0({ tblBooks: books, tblMembers: [], tblLoans: [] }, queries)
  const byGenre = query('t', ['tblBooks'], [col('tblBooks', 'Genre', { total: 'GroupBy' }), col('tblBooks', 'Price', { total: 'Sum' }), col('tblBooks', 'BookID', { total: 'Count' })], { totals: true })

  it('a group whose key is Null', async () => {
    const ws = wsB()
    const rows = await queryRows(ws, byGenre)
    const nullRow = rows.find((r) => r[0] === null)!
    const ctx = await ctxFor(ws, 'tblBooks')
    const where = [{ column: 'Genre', value: null }]
    expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', where, 'aggregate'))).toBe(nullRow[1])
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', where, 'aggregate'))).toBe(nullRow[2])
    expect(nullRow[2]).toBe(2)
  })

  it('a Yes/No group key', async () => {
    const ws = wsB()
    const q = query('t', ['tblBooks'], [col('tblBooks', 'InStock', { total: 'GroupBy' }), col('tblBooks', 'Price', { total: 'Sum' })], { totals: true })
    const rows = await queryRows(ws, q)
    const ctx = await ctxFor(ws, 'tblBooks')
    for (const key of [true, false]) {
      const expected = rows.find((r) => r[0] === key)![1]
      expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', [{ column: 'InStock', value: key }], 'aggregate'))).toBe(expected)
    }
  })

  it('column names containing a quote or a space', async () => {
    const odd = {
      name: 'tblOdd',
      fields: [
        { name: 'Item ID', type: 'AutoNumber' as const },
        { name: `Shelf "A"`, type: 'ShortText' as const },
        { name: "Bob's Price", type: 'Currency' as const },
      ],
      primaryKey: ['Item ID'],
    }
    const data = { tblOdd: [
      { 'Item ID': 1, 'Shelf "A"': 'Top', "Bob's Price": 1.5 },
      { 'Item ID': 2, 'Shelf "A"': 'top', "Bob's Price": 2.25 },
      { 'Item ID': 3, 'Shelf "A"': 'Low', "Bob's Price": 4 },
    ] }
    const ws = newWorkspace({ tables: [odd], relationships: [], queries: [] }, data)
    const q = query('t', ['tblOdd'], [col('tblOdd', 'Shelf "A"', { total: 'GroupBy' }), col('tblOdd', "Bob's Price", { total: 'Sum' })], { totals: true })
    const rows = await queryRows(ws, q)
    const ctx = await ctxFor(ws, 'tblOdd')
    const top = rows.find((r) => String(r[0]).toLowerCase() === 'top')!
    expect(await value(evaluateRecordExpr(ctx, "Sum([Bob's Price])", [{ column: 'Shelf "A"', value: 'TOP' }], 'aggregate'))).toBe(top[1])
    expect(top[1]).toBeCloseTo(3.75, 10)
    expect(await value(evaluateRowExpr(ctx, "[Bob's Price]*2", { "Bob's Price": 4 }))).toBe(8)
  })

  it('a calculated text column of a saved query groups ignoring case, like Access', async () => {
    const calc = query('qCalc', ['tblBooks'], [col('tblBooks', 'G: [Genre] & ""'), col('tblBooks', 'Price')])
    const ws = wsB([calc])
    const rows = await queryRows(ws, byGenre)
    const sciFi = rows.find((r) => String(r[0]).toLowerCase() === 'sci-fi')!
    const ctx = await ctxFor(ws, 'qCalc')
    expect(await value(evaluateRecordExpr(ctx, 'Sum([Price])', [{ column: 'G', value: 'sci-fi' }], 'aggregate'))).toBe(sciFi[1])
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', [{ column: 'G', value: 'Sci-Fi' }], 'aggregate'))).toBe(3)
  })

  it('a missing parameter answer is Null', async () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const ws = wsB([q])
    const counted = query('t', ['qByGenre'], [col('qByGenre', 'Title', { total: 'Count' })], { totals: true })
    const expected = (await queryRows(wsB([q, counted]), counted, {}))[0][0]
    const ctx = await ctxFor(ws, 'qByGenre', {})
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(expected)
    expect(expected).toBe(0)
    expect(await value(evaluateRecordExpr(ctx, '[Which genre?]', undefined, 'aggregate'))).toBeNull()
  })

  it('a parameter answer of the wrong type gives the query message', async () => {
    const q = query('qDear', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>[Min price?]'] })])
    const ws = wsB([q])
    const p = prepareQuery(ws, q)
    if (!p.ok) throw new Error(p.message)
    expect(await executeQuery(ws, p.cq, { 'Min price?': 'abc' })).toEqual({ ok: false, message: 'Data type mismatch in criteria expression.' })
    expect(resolveRecordSource(ws, 'qDear', { 'Min price?': 'abc' })).toEqual({ ok: false, message: 'Data type mismatch in criteria expression.' })
  })

  it('evaluation binds the answers the record source was resolved with', async () => {
    const q = query('qByGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { criteria: ['[Which genre?]'] })])
    const ws = wsB([q])
    const r = resolveRecordSource(ws, 'qByGenre', { 'which genre?': 'mystery' })
    if (!r.ok) throw new Error(r.message)
    const db = await openDb(ws)
    opened.push(db)
    const ctx: EvalContext = { db, rs: r.rs }
    expect(await value(evaluateRecordExpr(ctx, 'Count(*)', undefined, 'aggregate'))).toBe(2)
    expect(await value(evaluateRecordExpr(ctx, '[Which genre?]', undefined, 'aggregate'))).toBe('mystery')
  })
})
