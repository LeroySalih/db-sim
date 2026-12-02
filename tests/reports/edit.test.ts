// Pure Report Design editing (Plan 4 Task 10): controls in any band (clamped, snapped to 4px, unique
// ids and names ignoring case), band heights, grouping (add/remove/move/toggle creates and removes
// Group Header and Footer bands and their controls), sorting (at most two of each), orientation,
// the Report/Page Header and Footer, Control Source checks. Unknown ids and bands give back the
// SAME object; inputs (deep-frozen) are never mutated.
import { describe, expect, it } from 'vitest'
import type { ReportControl, ReportDef } from '../../src/model/types'
import {
  addControl,
  addGroup,
  addSort,
  allControls,
  bandKey,
  bandsOf,
  checkControlSource,
  deleteControl,
  findControl,
  getBand,
  MAX_WIDTH,
  moveControl,
  moveGroup,
  moveSort,
  parseBandKey,
  removeGroup,
  removeSort,
  resizeControl,
  setBandHeight,
  setControl,
  setControlStyle,
  setGroup,
  setOrientation,
  setRecordSource,
  setSort,
  showSections,
  uniqueControlName,
  nextControlId,
} from '../../src/reports/edit'
import { generateReport } from '../../src/reports/generate'
import { starterLibrary } from '../../src/starter/library'
import { emptyReport } from '../../src/workspace/reports'
import { newWorkspace } from '../../src/workspace/workspace'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

const box = (id: string, name: string, x: number, y: number, source?: string, w = 100, h = 20): ReportControl => ({
  id,
  kind: 'textbox',
  name,
  rect: { x, y, w, h },
  ...(source ? { source } : {}),
})

/** Grouped on Genre (header with a text box, footer with a total), sorted by Title. */
function report(): ReportDef {
  return deepFreeze({
    ...emptyReport('tblBooks', 'rptBooks'),
    groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
    sort: [{ field: 'Title', dir: 'asc' }],
    pageHeader: { height: 40, controls: [{ id: 'ctl1', kind: 'label', name: 'lblTitle', caption: 'Title', rect: { x: 0, y: 4, w: 100, h: 20 } }] },
    groupHeaders: [{ height: 32, controls: [box('ctl2', 'txtGenre', 0, 4, 'Genre')] }],
    detail: { height: 20, controls: [box('ctl3', 'txtTitle', 0, 0, 'Title')] },
    groupFooters: [{ height: 32, controls: [box('ctl4', 'txtSum', 200, 4, '=Sum([Price])')] }],
  } satisfies ReportDef)
}
const json = (r: ReportDef) => JSON.stringify(r)
const ctl = (r: ReportDef, id: string) => findControl(r, id)!.control
const ids = (r: ReportDef) => allControls(r).map(({ control }) => control.id)

describe('report design edits: controls', () => {
  it('bands are found by BandRef and by key; a missing band is undefined', () => {
    const r = report()
    expect(getBand(r, 'detail')).toBe(r.detail)
    expect(getBand(r, { groupHeader: 0 })).toBe(r.groupHeaders[0])
    expect(getBand(r, { groupFooter: 1 })).toBeUndefined()
    expect(bandKey({ groupFooter: 0 })).toBe('groupFooter0')
    expect(parseBandKey('groupHeader1')).toEqual({ groupHeader: 1 })
    expect(parseBandKey('pageFooter')).toBe('pageFooter')
    expect(parseBandKey('nonsense')).toBeUndefined()
    expect(bandsOf(r).map((b) => b.key)).toEqual(['reportHeader', 'pageHeader', 'groupHeader0', 'detail', 'groupFooter0', 'pageFooter', 'reportFooter'])
    expect(findControl(r, 'ctl4')!.band).toEqual({ groupFooter: 0 })
  })

  it('addControl adds an unbound label, text box or line at a snapped point with a new id and numbered name', () => {
    const r = report()
    const before = json(r)
    const g = addControl(r, 'detail', 'textbox', { x: 21, y: 2 })
    expect(json(r)).toBe(before)
    const added = g.detail.controls.at(-1)!
    expect(added).toMatchObject({ id: 'ctl5', kind: 'textbox', name: 'Text0', rect: { x: 20, y: 0 } })
    expect(addControl(r, { groupFooter: 0 }, 'label', { x: 0, y: 0 }).groupFooters[0]!.controls.at(-1)).toMatchObject({
      kind: 'label',
      name: 'Label0',
      caption: 'Label0',
    })
    const line = addControl(r, 'pageHeader', 'line', { x: 0, y: 30 }).pageHeader.controls.at(-1)!
    expect(line).toMatchObject({ kind: 'line', name: 'Line0', rect: { h: 0 } })
    // a hidden Report Header (height 0) grows to fit; a band that does not exist is a no-op
    const rh = addControl(r, 'reportHeader', 'label', { x: 8, y: 8 })
    expect(rh.reportHeader.height).toBeGreaterThanOrEqual(20)
    expect(addControl(r, { groupHeader: 3 }, 'label', { x: 0, y: 0 })).toBe(r)
  })

  it('addControl with a field adds a bound text box with its label beside it, or in the Page Header', () => {
    const r = report()
    const beside = addControl(r, { groupHeader: 0 }, 'textbox', { x: 0, y: 4 }, { field: 'Author' })
    const [l, t] = beside.groupHeaders[0]!.controls.slice(-2)
    expect(l).toMatchObject({ kind: 'label', name: 'lblAuthor', caption: 'Author', rect: { x: 0, y: 4 } })
    expect(t).toMatchObject({ kind: 'textbox', name: 'txtAuthor', source: 'Author', rect: { x: l.rect.x + l.rect.w + 8, y: 4 } })
    const stepped = addControl(r, 'detail', 'textbox', { x: 120, y: 0 }, { field: 'Price', label: 'pageHeader' })
    const txt = stepped.detail.controls.at(-1)!
    const lbl = stepped.pageHeader.controls.at(-1)!
    expect(txt).toMatchObject({ name: 'txtPrice', source: 'Price', rect: { x: 120, y: 0 } })
    expect(lbl).toMatchObject({ kind: 'label', name: 'lblPrice', caption: 'Price', rect: { x: 120, w: txt.rect.w }, style: { bold: true } })
    expect(lbl.rect.y + lbl.rect.h).toBeLessThanOrEqual(stepped.pageHeader.height)
    // the same field twice gets unique names (any case)
    const twice = addControl(addControl(r, 'detail', 'textbox', { x: 0, y: 0 }, { field: 'title' }), 'detail', 'textbox', { x: 0, y: 0 }, { field: 'Title' })
    const names = allControls(twice).map(({ control }) => control.name.toLowerCase())
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(ids(twice)).size).toBe(ids(twice).length)
  })

  it('addControl, moveControl and resizeControl clamp into the band and the design width, and snap', () => {
    const r = report()
    expect(addControl(r, 'detail', 'textbox', { x: 5000, y: 5000 }).detail.controls.at(-1)!.rect).toMatchObject({ x: MAX_WIDTH - 120, y: 0 })
    expect(ctl(moveControl(r, 'ctl2', 7, 3), 'ctl2').rect).toMatchObject({ x: 8, y: 8 })
    expect(ctl(moveControl(r, 'ctl2', -500, -500), 'ctl2').rect).toMatchObject({ x: 0, y: 0 })
    expect(ctl(moveControl(r, 'ctl2', 5000, 5000), 'ctl2').rect).toMatchObject({ x: MAX_WIDTH - 100, y: 12 })
    expect(ctl(resizeControl(r, 'ctl2', 6, 4), 'ctl2').rect).toMatchObject({ w: 108, h: 24 })
    expect(ctl(resizeControl(r, 'ctl2', -500, -500), 'ctl2').rect).toMatchObject({ w: 8, h: 8 })
    expect(ctl(resizeControl(r, 'ctl2', 9000, 9000), 'ctl2').rect).toMatchObject({ w: MAX_WIDTH, h: 28 })
  })

  it('non-finite deltas count as 0: the same object comes back', () => {
    const r = report()
    expect(moveControl(r, 'ctl2', Number.NaN, Infinity)).toBe(r)
    expect(resizeControl(r, 'ctl2', Number.NaN, Number.NaN)).toBe(r)
    expect(setBandHeight(r, 'detail', Number.NaN)).toBe(r)
    expect(ctl(moveControl(r, 'ctl2', Number.NaN, 4), 'ctl2').rect).toMatchObject({ x: 0, y: 8 })
  })

  it('deleteControl, setControl (kind-restricted, unique names) and setControlStyle', () => {
    const r = report()
    expect(ids(deleteControl(r, 'ctl3'))).toEqual(['ctl1', 'ctl2', 'ctl4'])
    expect(ctl(setControl(r, 'ctl3', { name: 'txtBook', source: '=[Title] & "!"' }), 'ctl3')).toMatchObject({ name: 'txtBook', source: '=[Title] & "!"' })
    expect(setControl(r, 'ctl3', { name: 'LBLTITLE' })).toBe(r)
    expect(setControl(r, 'ctl3', { name: ' ' })).toBe(r)
    expect(setControl(r, 'ctl1', { source: 'Title' })).toBe(r) // a label has no Control Source
    expect(setControl(r, 'ctl3', { caption: 'x' })).toBe(r) // a text box has no Caption
    expect(ctl(setControl(r, 'ctl1', { caption: 'Book' }), 'ctl1').caption).toBe('Book')
    const s = setControlStyle(r, ['ctl1', 'ctl3'], { bold: true, format: 'Currency' })
    expect(ctl(s, 'ctl3').style).toEqual({ bold: true, format: 'Currency' })
    expect(ctl(setControlStyle(s, ['ctl3'], { bold: false, format: undefined }), 'ctl3').style).toBeUndefined()
    expect(setControlStyle(s, ['ctl1'], { bold: true, format: 'Currency' })).toBe(s)
  })

  it('unknown ids return the same object', () => {
    const r = report()
    expect(moveControl(r, 'nope', 4, 4)).toBe(r)
    expect(resizeControl(r, 'nope', 4, 4)).toBe(r)
    expect(deleteControl(r, 'nope')).toBe(r)
    expect(setControl(r, 'nope', { name: 'x' })).toBe(r)
    expect(setControlStyle(r, ['nope'], { bold: true })).toBe(r)
  })

  it('band height snaps and never hides a control; a missing band is a no-op', () => {
    const r = report()
    expect(setBandHeight(r, 'detail', 41).detail.height).toBe(40)
    expect(setBandHeight(r, { groupHeader: 0 }, 2).groupHeaders[0]!.height).toBe(24)
    expect(setBandHeight(r, 'detail', 20)).toBe(r)
    expect(setBandHeight(r, { groupFooter: 4 }, 40)).toBe(r)
  })

  it('uniqueControlName and nextControlId look at every band', () => {
    const r = report()
    expect(uniqueControlName(r, 'TXTSUM')).toBe('TXTSUM1')
    expect(uniqueControlName(r, 'txtAuthor')).toBe('txtAuthor')
    expect(nextControlId(r)).toBe('ctl5')
  })
})

describe('report design edits: grouping, sorting, page', () => {
  it('addGroup adds an innermost group with an empty Group Header; at most two groups', () => {
    const r = report()
    const g = addGroup(r, 'Author', 'desc')
    expect(g.groups[1]).toEqual({ field: 'Author', dir: 'desc', header: true, footer: false })
    expect(g.groupHeaders).toHaveLength(2)
    expect(g.groupHeaders[1]).toMatchObject({ controls: [] })
    expect(g.groupHeaders[1]!.height).toBeGreaterThan(0)
    expect(g.groupFooters[1]).toBeNull()
    expect(addGroup(g, 'Price')).toBe(g) // a third group is refused
    expect(addGroup(r, 'genre')).toBe(r) // already grouped (any case)
    expect(addGroup(r, '')).toBe(r)
  })

  it('removeGroup removes its bands and their controls; moveGroup moves the bands with it', () => {
    const r = addGroup(report(), 'Author')
    const g = addControl(r, { groupHeader: 1 }, 'label', { x: 0, y: 0 })
    const removed = removeGroup(g, 0)
    expect(removed.groups.map((x) => x.field)).toEqual(['Author'])
    expect(removed.groupHeaders).toHaveLength(1)
    expect(removed.groupFooters).toEqual([null])
    expect(ids(removed)).not.toContain('ctl2')
    expect(ids(removed)).not.toContain('ctl4')
    expect(removeGroup(g, 5)).toBe(g)
    const moved = moveGroup(g, 0, 1)
    expect(moved.groups.map((x) => x.field)).toEqual(['Author', 'Genre'])
    expect(moved.groupHeaders[1]).toBe(g.groupHeaders[0])
    expect(moved.groupFooters[1]).toBe(g.groupFooters[0])
    expect(moved.groupFooters[0]).toBeNull()
    expect(moveGroup(g, 0, 0)).toBe(g)
    expect(moveGroup(g, 0, 2)).toBe(g)
  })

  it('setGroup: turning a header or footer off removes its band, on creates an empty one', () => {
    const r = report()
    const noFooter = setGroup(r, 0, { footer: false })
    expect(noFooter.groups[0].footer).toBe(false)
    expect(noFooter.groupFooters[0]).toBeNull()
    expect(ids(noFooter)).not.toContain('ctl4')
    const back = setGroup(noFooter, 0, { footer: true })
    expect(back.groupFooters[0]).toMatchObject({ controls: [] })
    expect(back.groupFooters[0]!.height).toBeGreaterThan(0)
    const noHeader = setGroup(r, 0, { header: false })
    expect(noHeader.groupHeaders[0]).toBeNull()
    expect(setGroup(r, 0, { dir: 'desc' }).groups[0]).toEqual({ field: 'Genre', dir: 'desc', header: true, footer: true })
    expect(setGroup(r, 0, { field: 'Author' }).groups[0].field).toBe('Author')
    expect(setGroup(r, 0, { dir: 'asc' })).toBe(r)
    expect(setGroup(r, 3, { dir: 'desc' })).toBe(r)
  })

  it('sorting: at most two sort fields; remove, move and change them', () => {
    const r = report()
    const two = addSort(r, 'Price', 'desc')
    expect(two.sort).toEqual([
      { field: 'Title', dir: 'asc' },
      { field: 'Price', dir: 'desc' },
    ])
    expect(addSort(two, 'Author')).toBe(two)
    expect(addSort(r, 'TITLE')).toBe(r)
    expect(removeSort(two, 0).sort).toEqual([{ field: 'Price', dir: 'desc' }])
    expect(removeSort(two, 2)).toBe(two)
    expect(moveSort(two, 1, 0).sort.map((s) => s.field)).toEqual(['Price', 'Title'])
    expect(setSort(two, 0, { dir: 'desc' }).sort[0]).toEqual({ field: 'Title', dir: 'desc' })
    expect(setSort(two, 0, { dir: 'asc' })).toBe(two)
  })

  it('orientation, record source, and showing or hiding the Report and Page Header/Footer', () => {
    const r = report()
    expect(setOrientation(r, 'landscape').page.orientation).toBe('landscape')
    expect(setOrientation(r, 'portrait')).toBe(r)
    expect(setRecordSource(r, 'qryCheap').source).toBe('qryCheap')
    expect(setRecordSource(r, 'tblBooks')).toBe(r)
    const shown = showSections(r, 'report', true)
    expect(shown.reportHeader.height).toBeGreaterThan(0)
    expect(shown.reportFooter.height).toBeGreaterThan(0)
    expect(showSections(shown, 'report', true)).toBe(shown)
    const hidden = showSections(r, 'page', false)
    expect(hidden.pageHeader).toEqual({ height: 0, controls: [] })
    expect(hidden.pageFooter).toEqual({ height: 0, controls: [] })
    expect(ids(hidden)).not.toContain('ctl1')
  })

  it('a generated report is valid input: every edit keeps ids and names unique', () => {
    const ws = newWorkspace(starterLibrary.model, starterLibrary.data)
    const gen = deepFreeze(
      generateReport(
        { name: 'rpt', source: 'tblBooks', fields: ['Genre', 'Title', 'Price'], groups: ['Genre'], sort: [], summaries: [{ field: 'Price', kinds: ['Sum'] }], layout: 'stepped', orientation: 'portrait' },
        ws,
      ),
    )
    let r = addControl(gen, 'detail', 'textbox', { x: 0, y: 0 }, { field: 'Title', label: 'pageHeader' })
    r = addControl(r, { groupFooter: 0 }, 'label', { x: 0, y: 0 })
    r = addGroup(r, 'Author')
    const all = allControls(r).map(({ control }) => control)
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    expect(new Set(all.map((c) => c.name.toLowerCase())).size).toBe(all.length)
  })
})

describe('Control Source checks', () => {
  const fields = ['BookID', 'Title', 'Genre', 'Price']
  const ok = (text: string, band: Parameters<typeof checkControlSource>[1]['band'], prompts: string[] = []) =>
    checkControlSource(text, { source: 'tblBooks', fields, prompts, band })

  it('a field of the source (any case, stored in its own case) or blank', () => {
    expect(ok('price', 'detail')).toEqual({ ok: true, source: 'Price' })
    expect(ok('', 'detail')).toEqual({ ok: true, source: undefined })
    expect(ok('Nope', 'detail')).toEqual({ ok: false, message: "The Record Source 'tblBooks' has no field named 'Nope'." })
  })

  it('an expression must parse and use only fields of the source', () => {
    expect(ok('=Sum([Price])', { groupFooter: 0 })).toEqual({ ok: true, source: '=Sum([Price])' })
    expect(ok('=Count(*)', 'reportFooter')).toMatchObject({ ok: true })
    expect(ok('=Avg([Price])', 'detail')).toMatchObject({ ok: true })
    expect(ok('=Sum([Nope])', { groupFooter: 0 })).toEqual({ ok: false, message: "Can't find the field 'Nope' referred to in your expression." })
    expect(ok('=[[Price', 'detail')).toEqual({ ok: false, message: 'The expression you entered contains invalid syntax.' })
    expect(ok('=Sum(Sum([Price]))', 'reportFooter')).toMatchObject({ ok: false })
    // a parameter prompt of the source query is allowed
    expect(ok('=[Which genre?]', 'reportHeader', ['Which genre?'])).toMatchObject({ ok: true })
  })

  it('a table name before a field must be the Record Source', () => {
    expect(ok('=Sum([tblBooks].[Price])', { groupFooter: 0 })).toEqual({ ok: true, source: '=Sum([tblBooks].[Price])' })
    expect(ok('=[TBLBOOKS].[Title]', 'detail')).toMatchObject({ ok: true })
    expect(ok('=[Nope].[Price]', 'detail')).toEqual({ ok: false, message: "Can't find the field 'Nope.Price' referred to in your expression." })
    expect(ok('=Sum([tblLoans].[Price])', 'reportFooter')).toEqual({ ok: false, message: "Can't find the field 'tblLoans.Price' referred to in your expression." })
  })

  it('[Page] and [Pages] only in the Page Header or Footer; totals not there', () => {
    expect(ok('="Page " & [Page] & " of " & [Pages]', 'pageFooter')).toMatchObject({ ok: true })
    expect(ok('=[Page]', 'detail')).toEqual({ ok: false, message: '[Page] and [Pages] can only be used in the Page Header or Page Footer.' })
    expect(ok('=Sum([Price])', 'pageHeader')).toEqual({ ok: false, message: 'Totals such as Sum and Count can only be used in a Group Header or Footer, the Report Header or Footer, or the Detail section.' })
  })
})
