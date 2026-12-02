import { describe, expect, it } from 'vitest'
import { libraryModel, visibleData } from '../fixtures/library'
import { reportDef } from '../fixtures/formsReports'
import { newWorkspace } from '../../src/workspace/workspace'
import { deleteReport, emptyReport, isEmptyReport, renameReport, reportSourceProblem, saveReport } from '../../src/workspace/reports'
import { saveForm } from '../../src/workspace/forms'
import { formDef } from '../fixtures/formsReports'
import { reportsOf } from '../../src/model/types'
import type { DatabaseModel, ReportDef } from '../../src/model/types'
import type { Workspace } from '../../src/workspace/types'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
const model: DatabaseModel = { ...libraryModel, relationships: [] }
const ws = (): Workspace => newWorkspace(model, visibleData)
const val = (r: { ok: true; value: Workspace } | { ok: false; message: string }): Workspace => {
  if (!r.ok) throw new Error(r.message)
  return r.value
}

describe('saveReport', () => {
  it('adds then replaces by name', () => {
    const a = val(saveReport(ws(), reportDef()))
    expect(reportsOf(a.model).map((r) => r.name)).toEqual(['rptBooks'])
    const b = val(saveReport(a, reportDef({ page: { orientation: 'landscape' } }), 'rptBooks'))
    expect(reportsOf(b.model)).toHaveLength(1)
    expect(reportsOf(b.model)[0].page.orientation).toBe('landscape')
    expect(saveReport(a, reportDef())).toEqual({ ok: false, message: "The object 'rptBooks' already exists. Use a different name." })
    expect(saveReport(ws(), reportDef(), 'rptNope')).toEqual({ ok: false, message: "The report 'rptNope' does not exist." })
  })
  it('refuses a missing source', () => {
    expect(saveReport(ws(), reportDef({ source: 'tblGone' }))).toEqual({ ok: false, message: "Cannot find the input table or query 'tblGone'." })
  })
  it('never stores a duplicate control id, including across bands', () => {
    const d = reportDef()
    d.pageFooter.controls.push({ id: 'd1', kind: 'line', name: 'ln', rect: { x: 0, y: 0, w: 10, h: 1 } })
    const r = saveReport(ws(), d)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toBe("Two controls on this report have the same id 'd1'.")
  })
  it('does not mutate inputs', () => {
    const a = deepFreeze(val(saveReport(deepFreeze(ws()), deepFreeze(reportDef()))))
    expect(saveReport(a, deepFreeze(reportDef({ source: 'tblMembers', groups: [], sort: [], groupHeaders: [], groupFooters: [] })), 'rptBooks').ok).toBe(true)
    expect(renameReport(a, 'rptBooks', 'rptNew').ok).toBe(true)
    expect(deleteReport(a, 'rptBooks').ok).toBe(true)
  })
})

describe('renameReport / deleteReport', () => {
  it('renames and deletes', () => {
    const a = val(saveReport(ws(), reportDef()))
    const b = val(renameReport(a, 'rptBooks', 'rptStock'))
    expect(reportsOf(b.model).map((r) => r.name)).toEqual(['rptStock'])
    expect(renameReport(b, 'rptNope', 'x')).toEqual({ ok: false, message: "The report 'rptNope' does not exist." })
    const c = val(deleteReport(b, 'rptStock'))
    expect(reportsOf(c.model)).toEqual([])
    expect(deleteReport(c, 'rptStock')).toEqual({ ok: false, message: "The report 'rptStock' does not exist." })
  })
  it('names are unique across forms and reports', () => {
    const a = val(saveForm(ws(), formDef({ name: 'shared' })))
    expect(saveReport(a, reportDef({ name: 'Shared' })).ok).toBe(false)
  })
})

describe('canonical source and damaged data', () => {
  it('stores the canonical source name', () => {
    expect(reportsOf(val(saveReport(ws(), reportDef({ source: 'TBLBOOKS' }))).model)[0].source).toBe('tblBooks')
  })
  it('reportSourceProblem never throws on malformed stored reports', () => {
    const bad = { name: 'x', source: 'tblBooks', groups: [] } as unknown as ReportDef
    expect(reportSourceProblem(ws(), bad)).toBe("The report 'x' is damaged and can't be opened.")
  })
})

describe('reportSourceProblem', () => {
  it('checks source, bound fields, group and sort fields', () => {
    const w = ws()
    expect(reportSourceProblem(w, reportDef())).toBeNull()
    expect(reportSourceProblem(w, reportDef({ source: 'tblGone' }))).toBe("Cannot find the input table or query 'tblGone'.")
    expect(reportSourceProblem(w, reportDef({ groups: [{ field: 'Nope', dir: 'asc', header: false, footer: false }], groupHeaders: [null], groupFooters: [null] })))
      .toBe("The field 'Nope' used for grouping is not in 'tblBooks'.")
    expect(reportSourceProblem(w, reportDef({ sort: [{ field: 'Nope', dir: 'asc' }] })))
      .toBe("The field 'Nope' used for sorting is not in 'tblBooks'.")
    const d = reportDef()
    d.pageFooter.controls.push({ id: 'z', kind: 'textbox', name: 'tx', source: 'Gone', rect: { x: 0, y: 0, w: 1, h: 1 } })
    expect(reportSourceProblem(w, d)).toBe("The field 'Gone' used by the control 'tx' is not in 'tblBooks'.")
    d.pageFooter.controls[0].source = '=Sum([Price])'
    expect(reportSourceProblem(w, d)).toBeNull()
  })
})

describe('emptyReport', () => {
  it('is a blank design with Page Header, Detail and Page Footer showing, and isEmptyReport recognises it', () => {
    const r = emptyReport()
    expect(r).toMatchObject({
      name: '', source: '', groups: [], sort: [], page: { orientation: 'portrait' },
      reportHeader: { height: 0, controls: [] }, reportFooter: { height: 0, controls: [] }, groupHeaders: [], groupFooters: [],
    })
    for (const b of [r.pageHeader, r.detail, r.pageFooter]) {
      expect(b.controls).toEqual([])
      expect(b.height).toBeGreaterThan(0)
    }
    expect(emptyReport('tblBooks', 'Report1')).toMatchObject({ name: 'Report1', source: 'tblBooks' })
    expect(isEmptyReport(emptyReport('', 'Report4'))).toBe(true)
    expect(isEmptyReport(emptyReport('tblBooks'))).toBe(false)
    expect(isEmptyReport(reportDef())).toBe(false)
    expect(isEmptyReport({ ...emptyReport(), groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }], groupHeaders: [{ height: 24, controls: [] }], groupFooters: [null] })).toBe(false)
    expect(isEmptyReport({ ...emptyReport(), reportHeader: { height: 10, controls: [] } })).toBe(false)
  })
})
