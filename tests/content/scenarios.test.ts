// Scenario registry and start resolution (Plan 5 Task 2).
import { describe, expect, it } from 'vitest'
import { resolveStart, scenarioData, scenarios } from '../../src/content/scenarios'
import type { ContentError, Result } from '../../src/content/types'
import type { FormDef, QueryDef, ReportDef } from '../../src/model/types'
import { taskHiddenData, taskLibraryModel, taskVisibleData } from '../../src/tasks/library'
import { baseSnapshot, withoutPrimaryKeys } from '../../src/tasks/snapshot'

const errorsOf = <T,>(r: Result<T>): ContentError[] => (r.ok ? [] : r.errors)
function deepFreeze<X>(o: X): X {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
const value = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r.value
}

const qry: QueryDef = { name: 'qryCheap', sources: ['tblBooks'], joins: [], totals: false,
  columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [] }, { field: 'Price', table: 'tblBooks', show: true, criteria: ['<5'] }] }
const band = { height: 20, controls: [] }
const form = (source: string, field = 'Title'): FormDef => ({ name: 'frmBooks', source, defaultView: 'single', width: 400,
  header: { height: 0, controls: [] }, footer: { height: 0, controls: [] },
  detail: { height: 40, controls: [{ id: 'c1', kind: 'textbox', name: field, source: field, rect: { x: 0, y: 0, w: 100, h: 20 } }] } })
const report = (source: string, group = 'Title'): ReportDef => ({ name: 'rptBooks', source, groups: [{ field: group, dir: 'asc', header: true, footer: false }],
  sort: [], page: { orientation: 'portrait' }, reportHeader: band, pageHeader: band, groupHeaders: [band], detail: band, groupFooters: [null], pageFooter: band, reportFooter: band })

describe('scenarios', () => {
  it('lists the library scenarios with their tables, a description and hidden data', () => {
    expect(scenarios.map((s) => s.id)).toEqual(['library', 'library-no-keys'])
    for (const s of scenarios) {
      expect(s.tables).toEqual(['tblBooks', 'tblMembers', 'tblLoans'])
      expect(s.hasHiddenData).toBe(true)
      expect(s.title.length).toBeGreaterThan(3)
      expect(s.description.length).toBeGreaterThan(40)
    }
    expect(JSON.stringify(scenarios)).not.toMatch(/microsoft/i)
  })
  it('scenarioData gives fresh copies of the reference model and both datasets', () => {
    const d = scenarioData('library')!
    expect(d.referenceModel).toEqual(taskLibraryModel)
    expect(d.visible).toEqual(taskVisibleData)
    expect(d.hidden).toEqual(taskHiddenData)
    d.visible.tblBooks.length = 0
    expect(scenarioData('library')!.visible.tblBooks.length).toBe(taskVisibleData.tblBooks.length)
    expect(scenarioData('nope')).toBeUndefined()
  })
  it('library-no-keys has no primary keys and no relationships, and the same data', () => {
    const d = scenarioData('library-no-keys')!
    expect(d.referenceModel.tables.every((t) => t.primaryKey.length === 0)).toBe(true)
    expect(d.referenceModel.relationships).toEqual([])
    expect(d.visible).toEqual(taskVisibleData)
  })
})

describe('resolveStart', () => {
  it('library with relationships is the full library', () => {
    expect(value(resolveStart(deepFreeze({ scenario: 'library', relationships: true })))).toEqual(baseSnapshot())
  })
  it('relationships: false removes the relationships only', () => {
    const s = value(resolveStart({ scenario: 'library', relationships: false }))
    expect(s.model.relationships).toEqual([])
    expect(s.model.tables).toEqual(taskLibraryModel.tables)
    expect(s.data).toEqual(taskVisibleData)
  })
  it('tables keeps only those tables and their data', () => {
    const s = value(resolveStart({ scenario: 'library', relationships: true, tables: ['tblBooks', 'tblLoans'] }))
    expect(s.model.tables.map((t) => t.name)).toEqual(['tblBooks', 'tblLoans'])
    expect(Object.keys(s.data).sort()).toEqual(['tblBooks', 'tblLoans'])
    expect(s.model.relationships.map((r) => r.id)).toEqual(['books-loans'])
  })
  it('an unknown table or scenario is an error naming it', () => {
    const r = resolveStart({ scenario: 'library', relationships: true, tables: ['tblBooks', 'tblAuthors'] })
    expect(errorsOf(r)).toEqual([{ path: 'tables[1]', message: expect.stringMatching(/"tblAuthors".*tblBooks, tblMembers, tblLoans/) }])
    const s = resolveStart({ scenario: 'school', relationships: true })
    expect(errorsOf(s)).toEqual([{ path: 'scenario', message: expect.stringMatching(/"school".*library, library-no-keys/) }])
  })
  it('saved queries are added after compiling; one that does not compile is named', () => {
    const s = value(resolveStart({ scenario: 'library', relationships: true, savedQueries: [qry] }))
    expect(s.model.queries).toEqual([qry])
    // (an unknown field name is a parameter prompt, as in Access; an unknown source does not compile)
    const bad = { ...qry, name: 'qryBroken', sources: ['tblNope'], columns: [{ field: 'Title', table: 'tblNope', show: true, criteria: [] }] }
    const r = resolveStart({ scenario: 'library', relationships: true, savedQueries: [qry, bad] })
    expect(errorsOf(r)).toHaveLength(1)
    expect(errorsOf(r)[0].path).toBe('savedQueries[1]')
    expect(errorsOf(r)[0].message).toMatch(/qryBroken/)
  })
  it('a saved query on a table that was left out does not compile', () => {
    const r = resolveStart({ scenario: 'library', relationships: true, tables: ['tblMembers'], savedQueries: [qry] })
    expect(errorsOf(r)[0]).toMatchObject({ path: 'savedQueries[0]', message: expect.stringMatching(/qryCheap/) })
  })
  it('a badly shaped saved query, form or report is reported with its path', () => {
    const r = resolveStart({ scenario: 'library', relationships: true, savedQueries: [{ name: 'q' } as unknown as QueryDef] })
    expect(errorsOf(r).map((e) => e.path)).toContain('savedQueries[0].sources')
  })
  it('a duplicate saved query name is an error', () => {
    const r = resolveStart({ scenario: 'library', relationships: true, savedQueries: [qry, qry] })
    expect(errorsOf(r)[0]).toMatchObject({ path: 'savedQueries[1].name', message: expect.stringMatching(/qryCheap/) })
  })
  it('forms and reports must fit their record source', () => {
    const s = value(resolveStart({ scenario: 'library', relationships: true, savedQueries: [qry], forms: [form('qryCheap')], reports: [report('tblBooks')] }))
    expect(s.model.forms).toEqual([form('qryCheap')])
    expect(s.model.reports).toEqual([report('tblBooks')])
    const f = resolveStart({ scenario: 'library', relationships: true, forms: [form('tblBooks', 'Colour')] })
    expect(errorsOf(f)[0]).toMatchObject({ path: 'forms[0]', message: expect.stringMatching(/Colour/) })
    const rp = resolveStart({ scenario: 'library', relationships: true, reports: [report('tblNope')] })
    expect(errorsOf(rp)[0]).toMatchObject({ path: 'reports[0]', message: expect.stringMatching(/tblNope/) })
  })
  it('withoutKeys removes those primary keys and only the relationships that need them', () => {
    const s = value(resolveStart({ scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] }))
    expect(s).toEqual(withoutPrimaryKeys(baseSnapshot(), ['tblLoans']))
    expect(s.model.relationships.map((r) => r.id)).toEqual(['books-loans', 'members-loans'])
    const b = value(resolveStart({ scenario: 'library', relationships: true, withoutKeys: ['tblBooks'] }))
    expect(b.model.tables.find((t) => t.name === 'tblBooks')!.primaryKey).toEqual([])
    expect(b.model.relationships.map((r) => r.id)).toEqual(['members-loans'])
    expect(errorsOf(resolveStart({ scenario: 'library', relationships: true, withoutKeys: ['tblFines'] }))).toEqual([
      { path: 'withoutKeys[0]', message: 'The scenario has no table called "tblFines". Its tables are: tblBooks, tblMembers, tblLoans.' },
    ])
  })
  it('never throws, and never mutates its input', () => {
    const start = deepFreeze({ scenario: 'library', relationships: false, tables: ['tblBooks'], savedQueries: [qry] })
    expect(value(resolveStart(start)).model.queries).toEqual([qry])
    for (const x of [null, {}, { scenario: 3 }, { scenario: 'library', relationships: true, tables: 'tblBooks' }, { scenario: 'library', relationships: true, savedQueries: [null] }]) {
      expect(() => resolveStart(x as never)).not.toThrow()
      expect(resolveStart(x as never).ok).toBe(false)
    }
  })
})
