import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import { compileQuery } from '../../src/query/compile'
import { runQuery } from '../../src/query/run'
import { starterLibrary } from '../../src/starter/library'
import type { DatabaseModel, QueryDef } from '../../src/model/types'
import {
  addFieldFromList, addJoin, addSource, addStarFromList, cleanQuery, deleteColumn, emptyQuery, fieldChoices,
  insertColumn, moveColumn, removeJoin, removeSource, setColumnField, setCriteria, setShow, setSort, setTotal, setTotalsRow,
} from '../../src/workspace/queryEdit'

const model: DatabaseModel = starterLibrary.model
const withSaved = (q: QueryDef): DatabaseModel => ({ ...model, queries: [q] })
const fields = (q: QueryDef, ...cols: string[]) => cols.reduce((acc, f, i) => setColumnField(acc, model, i, f), q)
const books = () => addSource(emptyQuery('q'), model, 'tblBooks')

describe('sources and joins', () => {
  it('emptyQuery has nothing and totals off', () => {
    expect(emptyQuery('Q1')).toEqual({ name: 'Q1', sources: [], joins: [], columns: [], totals: false })
  })
  it('addSource adds the auto-join from the relationship', () => {
    const q = addSource(books(), model, 'tblLoans')
    expect(q.sources).toEqual(['tblBooks', 'tblLoans'])
    expect(q.joins).toEqual([{ leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' }])
    expect(addSource(q, model, 'tblLoans')).toBe(q)
  })
  it('a saved query as a source gets no auto-join', () => {
    const saved = fields(books(), 'Title')
    const m = withSaved({ ...saved, name: 'qBooks' })
    const q = addSource(addSource(emptyQuery('q'), m, 'tblLoans'), m, 'qBooks')
    expect(q.sources).toEqual(['tblLoans', 'qBooks'])
    expect(q.joins).toEqual([])
  })
  it('removeSource removes its columns and joins', () => {
    let q = addSource(books(), model, 'tblLoans')
    q = fields(q, 'Title', 'tblLoans.LoanID', 'Genre')
    const r = removeSource(q, 'tblLoans')
    expect(r.sources).toEqual(['tblBooks'])
    expect(r.joins).toEqual([])
    expect(r.columns.map((c) => c.field)).toEqual(['Title', 'Genre'])
  })
  it('addJoin / removeJoin', () => {
    const j = { leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' }
    const q = addJoin(books(), j)
    expect(q.joins).toEqual([j])
    expect(addJoin(q, { leftTable: 'tblLoans', leftField: 'BookID', rightTable: 'tblBooks', rightField: 'BookID' })).toBe(q)
    expect(removeJoin(q, 5)).toBe(q)
    expect(removeJoin(q, 0).joins).toEqual([])
  })
})

describe('setColumnField', () => {
  it('fills table when unambiguous', () => {
    const q = setColumnField(addSource(books(), model, 'tblLoans'), model, 0, 'title')
    expect(q.columns[0]).toMatchObject({ field: 'Title', table: 'tblBooks', show: true, criteria: [''] })
  })
  it('an ambiguous field (BookID in two sources) keeps the table undefined until chosen', () => {
    let q = setColumnField(addSource(books(), model, 'tblLoans'), model, 0, 'BookID')
    expect(q.columns[0].field).toBe('BookID')
    expect(q.columns[0].table).toBeUndefined()
    q = setColumnField(q, model, 0, 'tblLoans.BookID')
    expect(q.columns[0]).toMatchObject({ field: 'BookID', table: 'tblLoans' })
  })
  it('Table.Field text sets table and field', () => {
    expect(setColumnField(books(), model, 0, '[tblBooks].[Title]').columns[0]).toMatchObject({ field: 'Title', table: 'tblBooks' })
    expect(setColumnField(books(), model, 0, 'tblBooks.*').columns[0]).toMatchObject({ field: 'tblBooks.*', table: 'tblBooks' })
    expect(setColumnField(books(), model, 0, '*').columns[0]).toMatchObject({ field: '*', table: 'tblBooks' })
  })
  it('calculated field is stored whole and has no table', () => {
    const q = setColumnField(books(), model, 0, 'Dear: [Price]*2')
    expect(q.columns[0].field).toBe('Dear: [Price]*2')
    expect(q.columns[0].table).toBeUndefined()
  })
  it('unknown name is kept as typed with no table', () => {
    const q = setColumnField(books(), model, 0, 'Nope')
    expect(q.columns[0]).toMatchObject({ field: 'Nope' })
    expect(q.columns[0].table).toBeUndefined()
  })
  it('preserves criteria/sort/show and creates the column beyond the end', () => {
    let q = fields(books(), 'Title')
    q = setSort(setShow(setCriteria(q, 0, 1, 'x'), 0, false), 0, 'desc')
    q = setColumnField(q, model, 0, 'Genre')
    expect(q.columns[0]).toMatchObject({ field: 'Genre', sort: 'desc', show: false, criteria: ['', 'x'] })
    const r = setColumnField(books(), model, 2, 'Genre')
    expect(r.columns.map((c) => c.field)).toEqual(['', '', 'Genre'])
    expect(cleanQuery(setColumnField(books(), model, 2, '')).columns).toEqual([])
  })
  it('resolves saved-query result columns', () => {
    const saved = { ...fields(books(), 'Title', 'Dear: [Price]*2'), name: 'qSaved' }
    const m = withSaved(saved)
    const q = setColumnField(addSource(emptyQuery('q'), m, 'qSaved'), m, 0, 'dear')
    expect(q.columns[0]).toMatchObject({ field: 'Dear', table: 'qSaved' })
  })
})

describe('grid operations', () => {
  it('setCriteria grows the or rows and keeps earlier rows', () => {
    let q = fields(books(), 'Genre')
    q = setCriteria(q, 0, 0, '"Mystery"')
    q = setCriteria(q, 0, 2, '"Sci-Fi"')
    expect(q.columns[0].criteria).toEqual(['"Mystery"', '', '"Sci-Fi"'])
    expect(setCriteria(q, 9, 0, 'x')).toBe(q)
  })
  it('setTotalsRow(true) groups every named column', () => {
    let q = insertColumn(fields(books(), 'Genre', 'Price'), 2)
    q = setTotal(setTotalsRow(q, true), 1, 'Sum')
    expect(q.totals).toBe(true)
    expect(q.columns.map((c) => c.total)).toEqual(['GroupBy', 'Sum', undefined])
    expect(setTotalsRow(q, true).columns[1].total).toBe('Sum')
  })
  it('turning totals off clears kinds', () => {
    const q = setTotalsRow(setTotal(setTotalsRow(fields(books(), 'Genre', 'Price'), true), 1, 'Where'), false)
    expect(q.totals).toBe(false)
    expect(q.columns.every((c) => !('total' in c))).toBe(true)
  })
  it('moveColumn keeps criteria with its column', () => {
    let q = setCriteria(fields(books(), 'Title', 'Genre', 'Price'), 0, 0, 'A*')
    q = moveColumn(q, 0, 2)
    expect(q.columns.map((c) => c.field)).toEqual(['Genre', 'Price', 'Title'])
    expect(q.columns[2].criteria).toEqual(['A*'])
    expect(moveColumn(q, 0, 7)).toBe(q)
  })
  it('deleteColumn and insertColumn', () => {
    let q = fields(books(), 'Title', 'Genre')
    q = insertColumn(q, 1)
    expect(q.columns.map((c) => c.field)).toEqual(['Title', '', 'Genre'])
    expect(q.columns[1]).toEqual({ field: '', show: true, criteria: [''] })
    q = deleteColumn(q, 0)
    expect(q.columns.map((c) => c.field)).toEqual(['', 'Genre'])
    expect(deleteColumn(q, 5)).toBe(q)
    expect(insertColumn(q, 9)).toBe(q)
  })
  it('setSort undefined and setTotal undefined clear', () => {
    let q = setTotal(setSort(fields(books(), 'Title'), 0, 'asc'), 0, 'Count')
    q = setTotal(setSort(q, 0, undefined), 0, undefined)
    expect('sort' in q.columns[0]).toBe(false)
    expect('total' in q.columns[0]).toBe(false)
  })
  it('addFieldFromList appends a shown column; addStarFromList adds Table.*', () => {
    let q = addFieldFromList(books(), model, 'tblBooks', 'Title')
    q = addFieldFromList(q, model, 'tblBooks', 'Genre')
    expect(q.columns).toEqual([
      { field: 'Title', table: 'tblBooks', show: true, criteria: [''] },
      { field: 'Genre', table: 'tblBooks', show: true, criteria: [''] },
    ])
    q = addStarFromList(q, model, 'tblBooks')
    expect(q.columns[2]).toMatchObject({ field: 'tblBooks.*', table: 'tblBooks', show: true })
  })
  it('addFieldFromList fills the first blank column', () => {
    const q = addFieldFromList(insertColumn(books(), 0), model, 'tblBooks', 'Title')
    expect(q.columns.map((c) => c.field)).toEqual(['Title'])
  })
  it('cleanQuery drops only trailing empty columns', () => {
    const q = insertColumn(insertColumn(fields(books(), 'Title', '', 'Genre'), 3), 4)
    expect(q.columns.map((c) => c.field)).toEqual(['Title', '', 'Genre', '', ''])
    expect(cleanQuery(q).columns.map((c) => c.field)).toEqual(['Title', '', 'Genre'])
  })
  it('fieldChoices lists Table.* then fields of every source', () => {
    const c = fieldChoices(addSource(books(), model, 'tblLoans'), model)
    expect(c[0]).toEqual({ table: 'tblBooks', field: 'tblBooks.*' })
    expect(c).toContainEqual({ table: 'tblBooks', field: 'Title' })
    expect(c).toContainEqual({ table: 'tblLoans', field: 'tblLoans.*' })
    expect(c.filter((x) => x.field === 'BookID').map((x) => x.table)).toEqual(['tblBooks', 'tblLoans'])
  })
  it('inputs are never mutated', () => {
    let q = addSource(books(), model, 'tblLoans')
    q = fields(q, 'Title', 'tblLoans.LoanID')
    const frozen = JSON.stringify(q)
    const deepFreeze = <T,>(o: T): T => {
      if (o && typeof o === 'object') Object.values(o).forEach(deepFreeze)
      return Object.freeze(o)
    }
    deepFreeze(q)
    const m = JSON.stringify(model)
    setColumnField(q, model, 5, 'Genre'); setCriteria(q, 0, 3, 'x'); setSort(q, 0, 'asc'); setShow(q, 0, false)
    setTotal(q, 0, 'Sum'); setTotalsRow(q, true); moveColumn(q, 0, 1); deleteColumn(q, 0); insertColumn(q, 0)
    addFieldFromList(q, model, 'tblBooks', 'Genre'); addStarFromList(q, model, 'tblBooks'); cleanQuery(q)
    removeSource(q, 'tblLoans'); addJoin(q, { leftTable: 'a', leftField: 'b', rightTable: 'c', rightField: 'd' }); removeJoin(q, 0)
    addSource(q, model, 'tblMembers')
    expect(JSON.stringify(q)).toBe(frozen)
    expect(JSON.stringify(model)).toBe(m)
  })
})

describe('round-trips through compile and run', () => {
  let db: AccessDb
  beforeEach(async () => { db = await AccessDb.create(starterLibrary.model, starterLibrary.data) })
  afterEach(() => db.close())
  const run = (q: QueryDef, m: DatabaseModel = model) => runQuery(db, compileQuery(cleanQuery(q), m), {})

  it('simple criteria', () => {
    let q = addSource(emptyQuery('q'), model, 'tblBooks')
    q = addFieldFromList(q, model, 'tblBooks', 'Title')
    q = addFieldFromList(q, model, 'tblBooks', 'Genre')
    q = insertColumn(q, 2) // trailing blank column is cleaned
    q = setCriteria(setCriteria(q, 1, 0, 'mystery'), 1, 1, '"Sci-Fi"')
    q = setSort(q, 0, 'asc')
    const r = run(q)
    expect(r.columns).toEqual(['Title', 'Genre'])
    expect(r.rows.map((x) => x[0])).toEqual(['River of Glass', 'Stars Over Leeds', 'The Last Orbit', 'The Quiet Detective', 'The Silent Harbour'])
  })

  it('a join via auto-join', () => {
    let q = addSource(addSource(emptyQuery('q'), model, 'tblMembers'), model, 'tblLoans')
    q = addSource(q, model, 'tblBooks')
    q = fields(q, 'Surname', 'Title')
    q = setCriteria(q, 0, 0, 'Jones')
    const r = run(q)
    expect(r.rows).toEqual([['Jones', 'River of Glass']]) // member 1 borrowed book 4
  })

  it('a Totals query', () => {
    let q = addSource(emptyQuery('q'), model, 'tblBooks')
    q = fields(q, 'Genre', 'Price')
    q = setSort(setTotal(setTotalsRow(q, true), 1, 'Count'), 0, 'asc')
    const r = run(q)
    expect(r.columns).toEqual(['Genre', 'CountOfPrice'])
    expect(r.rows).toContainEqual(['Mystery', 3])
    expect(r.rows).toContainEqual(['Sci-Fi', 2])
    expect(r.rows.length).toBe(7)
  })

  it('calculated field and saved-query source', () => {
    const saved = { ...setColumnField(fields(books(), 'Title'), model, 1, 'Dear: [Price]*2'), name: 'qDear' }
    const m = withSaved(saved)
    let q = addSource(emptyQuery('q2'), m, 'qDear')
    q = setCriteria(setColumnField(setColumnField(q, m, 0, 'Title'), m, 1, 'dear'), 1, 0, '>25')
    const r = run(q, m)
    expect(r.rows).toEqual([['A Year of Baking', 29.98], ['Fossils and Bones', 27.5]])
  })
})
