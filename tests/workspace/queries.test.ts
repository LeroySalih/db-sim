import { describe, expect, it } from 'vitest'
import { starterLibrary } from '../../src/starter/library'
import type { QueryDef } from '../../src/model/types'
import { addSource, emptyQuery, setColumnField } from '../../src/workspace/queryEdit'
import { joinFieldsCompatible, querySourceChoices, saveQuery } from '../../src/workspace/queries'
import { newWorkspace } from '../../src/workspace/workspace'

const ws0 = () => newWorkspace(starterLibrary.model, starterLibrary.data)
const model = starterLibrary.model
const titles = (name: string): QueryDef => setColumnField(addSource(emptyQuery(name), model, 'tblBooks'), model, 0, 'Title')
const fromQuery = (name: string, source: string): QueryDef => ({ ...emptyQuery(name), sources: [source] })

describe('saveQuery', () => {
  it('refuses a source that does not exist (compile message)', () => {
    const r = saveQuery(ws0(), { ...titles('qGone'), sources: ['tblGone'] })
    expect(r).toEqual({ ok: false, message: "Cannot find the input table or query 'tblGone'." })
  })

  it('adds a new query, dropping trailing blank columns', () => {
    const q = setColumnField(titles('qTitles'), model, 3, '')
    expect(q.columns).toHaveLength(4)
    const r = saveQuery(ws0(), q)
    if (!r.ok) throw new Error(r.message)
    expect(r.value.model.queries).toEqual([{ ...q, columns: q.columns.slice(0, 1) }])
  })

  it('refuses a name already used by a table or query (checkObjectName)', () => {
    const r = saveQuery(ws0(), titles('tblBooks'))
    expect(r).toEqual({ ok: false, message: "The object 'tblBooks' already exists. Use a different name." })
    const r2 = saveQuery(ws0(), titles(''))
    expect(r2).toEqual({ ok: false, message: 'Enter a name for the object.' })
  })

  it('replaces an existing query by name, in place', () => {
    const first = saveQuery(ws0(), titles('qA'))
    if (!first.ok) throw new Error(first.message)
    const second = saveQuery(first.value, titles('qB'))
    if (!second.ok) throw new Error(second.message)
    const edited = setColumnField(titles('qA'), model, 1, 'Author')
    const r = saveQuery(second.value, edited, 'qA')
    if (!r.ok) throw new Error(r.message)
    expect(r.value.model.queries.map((q) => q.name)).toEqual(['qA', 'qB'])
    expect(r.value.model.queries[0].columns.map((c) => c.field)).toEqual(['Title', 'Author'])
  })

  it('replacing a query that does not exist is refused', () => {
    expect(saveQuery(ws0(), titles('qX'), 'qX')).toEqual({ ok: false, message: "The query 'qX' does not exist." })
  })

  it('refuses a query that uses itself, directly or through another query', () => {
    expect(saveQuery(ws0(), fromQuery('q1', 'q1'))).toEqual({ ok: false, message: "Circular reference caused by 'q1'." })
    const a = saveQuery(ws0(), titles('qA'))
    if (!a.ok) throw new Error(a.message)
    const b = saveQuery(a.value, fromQuery('qB', 'qA'))
    if (!b.ok) throw new Error(b.message)
    // qA now edited to read from qB, which reads from qA.
    expect(saveQuery(b.value, fromQuery('qA', 'qB'), 'qA')).toEqual({ ok: false, message: "Circular reference caused by 'qA'." })
  })
})

describe('querySourceChoices', () => {
  it('omits the query itself and every query that depends on it', () => {
    const queries = [titles('qA'), fromQuery('qB', 'qA'), fromQuery('qC', 'qB'), titles('qD')]
    const m = { ...model, queries }
    expect(querySourceChoices(m, 'qA')).toEqual(['qD'])
    expect(querySourceChoices(m, 'qB')).toEqual(['qA', 'qD'])
    expect(querySourceChoices(m, 'Query1')).toEqual(['qA', 'qB', 'qC', 'qD'])
  })
})

describe('joinFieldsCompatible', () => {
  it('AutoNumber joins a Number, text does not join a number', () => {
    expect(joinFieldsCompatible(model, 'tblBooks', 'BookID', 'tblLoans', 'BookID')).toBe(true)
    expect(joinFieldsCompatible(model, 'tblBooks', 'Title', 'tblLoans', 'BookID')).toBe(false)
    expect(joinFieldsCompatible(model, 'tblBooks', 'Title', 'tblMembers', 'Surname')).toBe(true)
    expect(joinFieldsCompatible(model, 'tblBooks', 'Published', 'tblLoans', 'Returned')).toBe(false)
  })

  it('a saved query column takes the type of the field it shows; unknown types are allowed', () => {
    const q = setColumnField(setColumnField(titles('qA'), model, 1, 'BookID'), model, 2, 'Double: [Price]*2')
    const m = { ...model, queries: [q] }
    expect(joinFieldsCompatible(m, 'qA', 'BookID', 'tblLoans', 'BookID')).toBe(true)
    expect(joinFieldsCompatible(m, 'qA', 'Title', 'tblLoans', 'BookID')).toBe(false)
    expect(joinFieldsCompatible(m, 'qA', 'Double', 'tblLoans', 'BookID')).toBe(true)
  })
})
