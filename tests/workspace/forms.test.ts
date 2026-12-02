import { describe, expect, it } from 'vitest'
import { libraryModel, visibleData } from '../fixtures/library'
import { formDef } from '../fixtures/formsReports'
import { newWorkspace } from '../../src/workspace/workspace'
import { deleteForm, emptyForm, formSourceProblem, isEmptyForm, renameForm, saveForm } from '../../src/workspace/forms'
import { saveQuery } from '../../src/workspace/queries'
import { formsOf } from '../../src/model/types'
import type { DatabaseModel, FormDef, QueryDef } from '../../src/model/types'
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
const ok = (r: { ok: boolean }) => expect(r.ok).toBe(true)
const val = (r: { ok: true; value: Workspace } | { ok: false; message: string }): Workspace => {
  if (!r.ok) throw new Error(r.message)
  return r.value
}
const q: QueryDef = {
  name: 'qryAll', sources: ['tblBooks'], joins: [],
  columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [''] }], totals: false,
}

describe('saveForm', () => {
  it('adds then replaces by name', () => {
    const a = val(saveForm(ws(), formDef()))
    expect(formsOf(a.model).map((f) => f.name)).toEqual(['frmBooks'])
    const b = val(saveForm(a, formDef({ defaultView: 'continuous' }), 'frmBooks'))
    expect(formsOf(b.model)).toHaveLength(1)
    expect(formsOf(b.model)[0].defaultView).toBe('continuous')
    // renaming through replace
    const c = val(saveForm(b, formDef({ name: 'frmStock' }), 'frmBooks'))
    expect(formsOf(c.model).map((f) => f.name)).toEqual(['frmStock'])
  })
  it('refuses a new form whose name is taken, and a replace of a missing form', () => {
    const a = val(saveForm(ws(), formDef()))
    expect(saveForm(a, formDef())).toEqual({ ok: false, message: "The object 'frmBooks' already exists. Use a different name." })
    expect(saveForm(ws(), formDef(), 'frmNope')).toEqual({ ok: false, message: "The form 'frmNope' does not exist." })
  })
  it('refuses a missing source', () => {
    expect(saveForm(ws(), formDef({ source: 'tblGone' }))).toEqual({ ok: false, message: "Cannot find the input table or query 'tblGone'." })
  })
  it('accepts a saved query as the source', () => {
    const w = val(saveQuery(ws(), q))
    ok(saveForm(w, formDef({ source: 'qryAll' })))
  })
  it('never stores a duplicate control id', () => {
    const d = formDef()
    d.footer.controls.push({ id: 'c1', kind: 'label', name: 'lblX', caption: 'x', rect: { x: 0, y: 0, w: 10, h: 10 } })
    const r = saveForm(ws(), d)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toBe("Two controls on this form have the same id 'c1'.")
  })
  it('does not mutate inputs', () => {
    const w = deepFreeze(ws())
    const d = deepFreeze(formDef())
    const a = val(saveForm(w, d))
    deepFreeze(a)
    ok(saveForm(a, deepFreeze(formDef({ width: 500 })), 'frmBooks'))
    ok(renameForm(a, 'frmBooks', 'frmNew'))
    ok(deleteForm(a, 'frmBooks'))
    expect(formSourceProblem(a, d)).toBeNull()
  })
})

describe('renameForm / deleteForm', () => {
  it('renames and deletes', () => {
    const a = val(saveForm(ws(), formDef()))
    const b = val(renameForm(a, 'frmBooks', 'frmStock'))
    expect(formsOf(b.model).map((f) => f.name)).toEqual(['frmStock'])
    expect(renameForm(b, 'frmNope', 'x')).toEqual({ ok: false, message: "The form 'frmNope' does not exist." })
    expect(renameForm(b, 'frmStock', 'tblBooks').ok).toBe(false)
    expect(renameForm(b, 'frmStock', 'FRMSTOCK').ok).toBe(true)
    const c = val(deleteForm(b, 'frmStock'))
    expect(formsOf(c.model)).toEqual([])
    expect(deleteForm(c, 'frmStock')).toEqual({ ok: false, message: "The form 'frmStock' does not exist." })
  })
})

describe('formSourceProblem', () => {
  it('reports a deleted field', () => {
    const w = ws()
    expect(formSourceProblem(w, formDef())).toBeNull()
    expect(formSourceProblem(w, formDef({ source: 'tblGone' }))).toBe("Cannot find the input table or query 'tblGone'.")
    const d = formDef()
    d.detail.controls.push({ id: 'c3', kind: 'textbox', name: 'Gone', source: 'Gone', rect: { x: 0, y: 0, w: 10, h: 10 } })
    expect(formSourceProblem(w, d)).toBe("The field 'Gone' used by the control 'Gone' is not in 'tblBooks'.")
  })
  it('ignores expressions and labels, and checks saved-query columns', () => {
    const w = val(saveQuery(ws(), q))
    const d = formDef({ source: 'qryAll' })
    d.detail.controls = [
      { id: 'a', kind: 'textbox', name: 'Title', source: 'Title', rect: { x: 0, y: 0, w: 1, h: 1 } },
      { id: 'b', kind: 'textbox', name: 'Calc', source: '=1+1', rect: { x: 0, y: 0, w: 1, h: 1 } },
      { id: 'c', kind: 'label', name: 'lbl', caption: 'Price', rect: { x: 0, y: 0, w: 1, h: 1 } },
    ]
    expect(formSourceProblem(w, d)).toBeNull()
    d.detail.controls.push({ id: 'd', kind: 'textbox', name: 'Price', source: 'Price', rect: { x: 0, y: 0, w: 1, h: 1 } })
    expect(formSourceProblem(w, d)).toBe("The field 'Price' used by the control 'Price' is not in 'qryAll'.")
  })
})

describe('canonical source and damaged data', () => {
  it('stores the canonical source name when saved with a different case', () => {
    const a = val(saveForm(ws(), formDef({ source: 'TBLBOOKS' })))
    expect(formsOf(a.model)[0].source).toBe('tblBooks')
    const w = val(saveQuery(ws(), q))
    expect(formsOf(val(saveForm(w, formDef({ source: 'QRYALL' }))).model)[0].source).toBe('qryAll')
  })
  it('formSourceProblem never throws on malformed stored forms', () => {
    const bad = { name: 'x', source: 'tblBooks' } as unknown as FormDef
    expect(formSourceProblem(ws(), bad)).toBe("The form 'x' is damaged and can't be opened.")
    expect(formSourceProblem(ws(), null as unknown as FormDef)).toBe("The form 'undefined' is damaged and can't be opened.")
  })
})

describe('emptyForm', () => {
  it('is a blank design with only a Detail section showing, and isEmptyForm recognises it', () => {
    const f = emptyForm()
    expect(f).toMatchObject({ name: '', source: '', defaultView: 'single', header: { height: 0, controls: [] }, footer: { height: 0, controls: [] } })
    expect(f.detail.controls).toEqual([])
    expect(f.detail.height).toBeGreaterThan(0)
    expect(f.width).toBeGreaterThan(0)
    expect(emptyForm('tblBooks', 'Form1')).toMatchObject({ name: 'Form1', source: 'tblBooks' })
    expect(emptyForm()).not.toBe(emptyForm()) // a fresh object each time
    expect(isEmptyForm(emptyForm('', 'Form7'))).toBe(true)
    expect(isEmptyForm(emptyForm('tblBooks'))).toBe(false)
    expect(isEmptyForm(formDef())).toBe(false)
    expect(isEmptyForm({ ...emptyForm(), defaultView: 'continuous' })).toBe(false)
    expect(isEmptyForm({ ...emptyForm(), width: 1 })).toBe(false)
  })
})
