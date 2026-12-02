// Pure Form Design editing (Plan 4 Task 6): add/move/resize/delete clamp into the section and snap
// to the 4px grid, names and ids stay unique, an unknown id is a no-op, inputs are never mutated.
import { describe, expect, it } from 'vitest'
import {
  addControl,
  deleteControl,
  findControl,
  moveControl,
  nextControlId,
  resizeControl,
  setControl,
  setDefaultView,
  setControlStyle,
  setRecordSource,
  setSectionHeight,
  snap,
  uniqueControlName,
} from '../../src/forms/edit'
import type { FormControl, FormDef } from '../../src/model/types'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

const box = (id: string, name: string, x: number, y: number, w = 100, h = 24, source?: string): FormControl => ({
  id,
  kind: 'textbox',
  name,
  rect: { x, y, w, h },
  ...(source ? { source } : {}),
})

function form(): FormDef {
  return deepFreeze({
    name: 'frmBooks',
    source: 'tblBooks',
    defaultView: 'single',
    width: 400,
    header: { height: 0, controls: [] },
    detail: { height: 200, controls: [box('ctl1', 'txtTitle', 100, 40, 100, 24, 'Title'), box('ctl2', 'Text0', 100, 80)] },
    footer: { height: 40, controls: [box('ctl7', 'txtTotal', 8, 8, 100, 24, '=Sum([Price])')] },
  } satisfies FormDef)
}
const json = (f: FormDef) => JSON.stringify(f)
const ctl = (f: FormDef, id: string) => findControl(f, id)!.control
const ids = (f: FormDef) => [...f.header.controls, ...f.detail.controls, ...f.footer.controls].map((c) => c.id)

describe('form design edits', () => {
  it('snap rounds to the 4px grid', () => {
    expect([snap(0), snap(1), snap(2), snap(5), snap(7), snap(-3)]).toEqual([0, 0, 4, 4, 8, -4])
  })

  it('addControl adds an unbound control at a snapped point with a new id and a numbered name', () => {
    const f = form()
    const before = json(f)
    const g = addControl(f, 'detail', 'textbox', { x: 21, y: 130 })
    expect(json(f)).toBe(before)
    const added = g.detail.controls[g.detail.controls.length - 1]
    expect(added).toMatchObject({ kind: 'textbox', name: 'Text1', rect: { x: 20, y: 132 } })
    expect(added.source).toBeUndefined()
    expect(new Set(ids(g)).size).toBe(ids(g).length)
    expect(added.id).toBe('ctl8')
    const lbl = addControl(g, 'detail', 'label', { x: 0, y: 0 })
    const l = lbl.detail.controls[lbl.detail.controls.length - 1]
    expect(l).toMatchObject({ kind: 'label', name: 'Label0', caption: 'Label0' })
    const chk = addControl(g, 'detail', 'checkbox', { x: 0, y: 0 })
    expect(chk.detail.controls.at(-1)).toMatchObject({ kind: 'checkbox', name: 'Check0' })
    const cbo = addControl(g, 'detail', 'combobox', { x: 0, y: 0 }, { rowSource: ['a', 'b'] })
    expect(cbo.detail.controls.at(-1)).toMatchObject({ kind: 'combobox', name: 'Combo0', rowSource: ['a', 'b'] })
  })

  it('addControl with a field adds a label and a bound control side by side, named after the field', () => {
    const f = form()
    const g = addControl(f, 'detail', 'textbox', { x: 16, y: 120 }, { field: 'Author' })
    const [label, control] = g.detail.controls.slice(-2)
    expect(label).toMatchObject({ kind: 'label', name: 'lblAuthor', caption: 'Author', rect: { x: 16, y: 120, w: 120, h: 24 } })
    expect(control).toMatchObject({ kind: 'textbox', name: 'txtAuthor', source: 'Author', rect: { x: 144, y: 120, w: 220, h: 24 } })
    const chk = addControl(f, 'detail', 'checkbox', { x: 16, y: 120 }, { field: 'InStock' })
    expect(chk.detail.controls.at(-1)).toMatchObject({ kind: 'checkbox', name: 'chkInStock', source: 'InStock', rect: { w: 24 } })
    const cbo = addControl(f, 'detail', 'combobox', { x: 16, y: 120 }, { field: 'Genre', rowSource: ['Crime'] })
    expect(cbo.detail.controls.at(-1)).toMatchObject({ kind: 'combobox', name: 'cboGenre', source: 'Genre', rowSource: ['Crime'] })
    // the same field twice gets unique names
    const twice = addControl(addControl(f, 'detail', 'textbox', { x: 0, y: 0 }, { field: 'Title' }), 'detail', 'textbox', { x: 0, y: 40 }, { field: 'Title' })
    const names = twice.detail.controls.map((c) => c.name.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
    expect(twice.detail.controls.map((c) => c.name)).toContain('txtTitle1')
  })

  it('addControl clamps into the section, and grows a section too small for the control', () => {
    const f = form()
    const far = addControl(f, 'detail', 'textbox', { x: 1000, y: 1000 })
    expect(far.detail.controls.at(-1)!.rect).toMatchObject({ x: 400 - 120, y: 200 - 24 })
    const neg = addControl(f, 'detail', 'textbox', { x: -30, y: -9 })
    expect(neg.detail.controls.at(-1)!.rect).toMatchObject({ x: 0, y: 0 })
    // the pair is kept inside the form's width
    const pair = addControl(f, 'detail', 'textbox', { x: 390, y: 0 }, { field: 'Title' })
    const [l, c] = pair.detail.controls.slice(-2)
    expect(c.rect.x + c.rect.w).toBeLessThanOrEqual(400)
    expect(c.rect.x - l.rect.x).toBe(128)
    // a hidden Form Header (height 0) grows to fit the control
    const head = addControl(f, 'header', 'label', { x: 8, y: 8 })
    expect(head.header.height).toBeGreaterThanOrEqual(24)
    const h = head.header.controls[0].rect
    expect(h.y + h.h).toBeLessThanOrEqual(head.header.height)
  })

  it('moveControl snaps and clamps inside its section', () => {
    const f = form()
    const before = json(f)
    expect(ctl(moveControl(f, 'ctl1', 4, -4), 'ctl1').rect).toMatchObject({ x: 104, y: 36 })
    expect(ctl(moveControl(f, 'ctl1', 7, 0), 'ctl1').rect.x).toBe(108)
    expect(ctl(moveControl(f, 'ctl1', -500, -500), 'ctl1').rect).toMatchObject({ x: 0, y: 0 })
    expect(ctl(moveControl(f, 'ctl1', 500, 500), 'ctl1').rect).toMatchObject({ x: 300, y: 176 })
    // a footer control stays in the footer
    expect(ctl(moveControl(f, 'ctl7', 0, 100), 'ctl7').rect.y).toBe(16)
    expect(json(f)).toBe(before)
  })

  it('resizeControl snaps, keeps at least 8×8 and stays inside the section', () => {
    const f = form()
    expect(ctl(resizeControl(f, 'ctl1', 6, 4), 'ctl1').rect).toMatchObject({ w: 108, h: 28 })
    expect(ctl(resizeControl(f, 'ctl1', -500, -500), 'ctl1').rect).toMatchObject({ w: 8, h: 8 })
    expect(ctl(resizeControl(f, 'ctl1', 1000, 1000), 'ctl1').rect).toMatchObject({ x: 100, y: 40, w: 300, h: 160 })
  })

  it('deleteControl removes the control only', () => {
    const f = form()
    const g = deleteControl(f, 'ctl1')
    expect(ids(g)).toEqual(['ctl2', 'ctl7'])
    expect(ids(f)).toEqual(['ctl1', 'ctl2', 'ctl7'])
  })

  it('setControl applies a patch; a name already used (any case) is refused', () => {
    const f = form()
    const g = setControl(f, 'ctl2', { name: 'txtAuthor', source: 'Author', style: { bold: true } })
    expect(ctl(g, 'ctl2')).toMatchObject({ id: 'ctl2', name: 'txtAuthor', source: 'Author', style: { bold: true } })
    expect(setControl(f, 'ctl2', { name: 'TXTTITLE' })).toBe(f)
    expect(setControl(f, 'ctl2', { name: '' })).toBe(f)
    // renaming a control to its own name in another case is fine
    expect(ctl(setControl(f, 'ctl1', { name: 'TxtTitle' }), 'ctl1').name).toBe('TxtTitle')
  })

  it('setControlStyle merges a style patch into several controls and drops cleared keys', () => {
    const f = form()
    const g = setControlStyle(f, ['ctl1', 'ctl2'], { bold: true, align: 'center' })
    expect(ctl(g, 'ctl1').style).toEqual({ bold: true, align: 'center' })
    expect(ctl(g, 'ctl2').style).toEqual({ bold: true, align: 'center' })
    const h = setControlStyle(g, ['ctl1'], { bold: false, align: undefined })
    expect(ctl(h, 'ctl1').style).toBeUndefined()
    expect(ctl(h, 'ctl2').style).toEqual({ bold: true, align: 'center' })
    expect(setControlStyle(f, ['nope'], { bold: true })).toBe(f)
    expect(setControlStyle(g, ['ctl1'], { bold: true })).toBe(g)
  })

  it('an unknown id returns the same object', () => {
    const f = form()
    expect(moveControl(f, 'nope', 4, 4)).toBe(f)
    expect(resizeControl(f, 'nope', 4, 4)).toBe(f)
    expect(deleteControl(f, 'nope')).toBe(f)
    expect(setControl(f, 'nope', { caption: 'x' })).toBe(f)
  })

  it('section height never hides a control and snaps; default view and record source', () => {
    const f = form()
    expect(setSectionHeight(f, 'detail', 301).detail.height).toBe(300)
    expect(setSectionHeight(f, 'detail', 10).detail.height).toBe(104) // ctl2 ends at 104
    expect(setSectionHeight(f, 'header', -5).header.height).toBe(0)
    expect(setSectionHeight(f, 'detail', 200)).toBe(f)
    expect(setDefaultView(f, 'continuous').defaultView).toBe('continuous')
    expect(setDefaultView(f, 'single')).toBe(f)
    expect(setRecordSource(f, 'qryCheap')).toMatchObject({ source: 'qryCheap', detail: f.detail })
    expect(setRecordSource(f, 'tblBooks')).toBe(f)
  })

  it('uniqueControlName and nextControlId never repeat (names ignore case)', () => {
    const f = form()
    expect(uniqueControlName(f, 'txtAuthor')).toBe('txtAuthor')
    expect(uniqueControlName(f, 'TXTtitle')).toBe('TXTtitle1')
    expect(nextControlId(f)).toBe('ctl8')
    const odd: FormDef = { ...f, detail: { ...f.detail, controls: [box('x', 'a', 0, 0), box('ctl3', 'b', 0, 0)] } }
    expect(['x', 'ctl3', 'ctl7']).not.toContain(nextControlId(odd))
  })
  it('non-finite deltas and sizes count as 0: the same object comes back, never a NaN rect', () => {
    const f = form()
    expect(moveControl(f, 'ctl1', Number.NaN, Number.NaN)).toBe(f)
    expect(moveControl(f, 'ctl1', Infinity, -Infinity)).toBe(f)
    expect(resizeControl(f, 'ctl1', Number.NaN, Infinity)).toBe(f)
    expect(setSectionHeight(f, 'detail', Number.NaN)).toBe(f)
    // a finite delta still applies when the other one is not
    expect(ctl(moveControl(f, 'ctl1', Number.NaN, 8), 'ctl1').rect).toMatchObject({ x: 100, y: 48 })
    const added = addControl(f, 'detail', 'textbox', { x: Number.NaN, y: Infinity })
    expect(added.detail.controls.at(-1)!.rect).toMatchObject({ x: 0, y: 0 })
  })

  it('setControl only sets what the kind of control has (a label gets no Control Source)', () => {
    const f = addControl(form(), 'detail', 'label', { x: 0, y: 0 })
    const label = f.detail.controls.at(-1)!
    expect(setControl(f, label.id, { source: 'Title' })).toBe(f)
    expect(setControl(f, label.id, { rowSource: ['a'] })).toBe(f)
    const g = setControl(f, label.id, { source: 'Title', caption: 'Book' })
    expect(ctl(g, label.id).caption).toBe('Book')
    expect(ctl(g, label.id).source).toBeUndefined()
    // a text box gets no caption or row source; a combo box gets a row source
    expect(setControl(f, 'ctl1', { caption: 'x', rowSource: ['a'] })).toBe(f)
    const cbo = addControl(f, 'detail', 'combobox', { x: 0, y: 0 })
    const id = cbo.detail.controls.at(-1)!.id
    expect(ctl(setControl(cbo, id, { rowSource: ['a'] }), id).rowSource).toEqual(['a'])
  })
})
