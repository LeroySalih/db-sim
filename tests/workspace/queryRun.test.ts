// Task 14: preparing (clean + compile) and executing a query against the workspace, headless.
import { describe, expect, it } from 'vitest'
import type { GridColumn, QueryDef } from '../../src/model/types'
import { starterLibrary } from '../../src/starter/library'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import { newWorkspace } from '../../src/workspace/workspace'
import type { CompiledQuery } from '../../src/query/compile'

const ws0 = () => newWorkspace(starterLibrary.model, starterLibrary.data)

const col = (field: string, extra: Partial<GridColumn> = {}): GridColumn => ({ table: 'tblBooks', field, show: true, criteria: [], ...extra })
const blank = (extra: Partial<GridColumn> = {}): GridColumn => ({ field: '', show: true, criteria: [], ...extra })
const books = (columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name: 'q',
  sources: ['tblBooks'],
  joins: [],
  columns,
  totals: false,
  ...extra,
})

function prepared(q: QueryDef): CompiledQuery {
  const p = prepareQuery(ws0(), q)
  if (!p.ok) throw new Error(p.message)
  return p.cq
}

describe('prepareQuery', () => {
  it('gives the no-destination-field message for an empty grid', () => {
    expect(prepareQuery(ws0(), books([]))).toEqual({ ok: false, message: 'Query must have at least one destination field.' })
    expect(prepareQuery(ws0(), books([blank(), blank()]))).toEqual({
      ok: false,
      message: 'Query must have at least one destination field.',
    })
  })

  it('drops blank-field columns anywhere in the grid (Access ignores empty columns)', () => {
    const cq = prepared(books([col('Title'), blank(), blank(), col('Price'), blank()]))
    expect(cq.columnNames).toEqual(['Title', 'Price'])
  })

  it('keeps a blank-field column that carries criteria or a sort, and reports the compile message', () => {
    const withCriteria = prepareQuery(ws0(), books([col('Title'), blank({ criteria: ['>5'] }), col('Price')]))
    expect(withCriteria).toEqual({ ok: false, message: "Syntax error in query expression ''." })
    const withSort = prepareQuery(ws0(), books([col('Title'), blank({ sort: 'asc' })]))
    expect(withSort.ok).toBe(false)
  })

  it('an unknown field in criteria becomes a parameter prompt (Access behaviour)', () => {
    const cq = prepared(books([col('Title'), col('Genre', { criteria: ['[Colour]'] })]))
    expect(cq.params).toContain('Colour')
  })

  it('a Where column is not shown', () => {
    const cq = prepared(books([col('Genre'), col('Price', { total: 'Sum' }), col('InStock', { total: 'Where', show: false, criteria: ['Yes'] })], { totals: true }))
    expect(cq.columnNames).toEqual(['Genre', 'SumOfPrice'])
  })

  it('never throws on a missing source', () => {
    const p = prepareQuery(ws0(), { ...books([col('Title')]), sources: ['tblNope'] })
    expect(p).toEqual({ ok: false, message: "Cannot find the input table or query 'tblNope'." })
  })
})

describe('executeQuery', () => {
  it('returns typed rows (dates as ISO) for a simple query', async () => {
    const cq = prepared(books([col('BookID', { sort: 'asc' }), col('Title'), col('Price'), col('Published'), col('InStock')]))
    const r = await executeQuery(ws0(), cq, {})
    if (!r.ok) throw new Error(r.message)
    expect(r.result.columns).toEqual(['BookID', 'Title', 'Price', 'Published', 'InStock'])
    expect(r.result.rows).toHaveLength(10)
    expect(r.result.rows[0]).toEqual([1, 'The Silent Harbour', 7.99, '2015-03-12', true])
  })

  it('a parameter prompt answered by name filters rows', async () => {
    const cq = prepared(books([col('BookID', { sort: 'asc' }), col('Genre', { criteria: ['[Which genre?]'] })]))
    expect(cq.params).toEqual(['Which genre?'])
    const r = await executeQuery(ws0(), cq, { 'Which genre?': 'Mystery' })
    if (!r.ok) throw new Error(r.message)
    expect(r.result.rows.map((x) => x[0])).toEqual([1, 4, 10])
  })

  it('blank parameter answer yields Null comparison (no rows)', async () => {
    const cq = prepared(books([col('BookID'), col('Genre', { criteria: ['[Which genre?]'] })]))
    const r = await executeQuery(ws0(), cq, { 'Which genre?': '' })
    if (!r.ok) throw new Error(r.message)
    expect(r.result.columns).toEqual(['BookID', 'Genre'])
    expect(r.result.rows).toEqual([])
  })

  it('a type-mismatch answer gives the exact message', async () => {
    const cq = prepared(books([col('Title'), col('Price', { criteria: ['>[Minimum price]'] })]))
    const r = await executeQuery(ws0(), cq, { 'Minimum price': 'cheap' })
    expect(r).toEqual({ ok: false, message: 'Data type mismatch in criteria expression.' })
  })

  it('never throws on bad SQL', async () => {
    const cq = prepared(books([col('Title')]))
    const r = await executeQuery(ws0(), { ...cq, sqlite: 'SELEC nonsense FROM' }, {})
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message.length).toBeGreaterThan(0)
  })

  it('a totals query names its columns as the compile layer does (SumOfPrice)', async () => {
    const cq = prepared(books([col('Genre', { sort: 'asc' }), col('Price', { total: 'Sum' })], { totals: true }))
    const r = await executeQuery(ws0(), cq, {})
    if (!r.ok) throw new Error(r.message)
    expect(r.result.columns).toEqual(['Genre', 'SumOfPrice'])
    expect(r.result.rows[0][0]).toBe('Children')
  })
})
