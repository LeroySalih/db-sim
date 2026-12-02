// Report Design edits (Plan 4 Task 10): add, move, resize, delete and change controls in any band,
// band heights, grouping and sorting (at most two of each), the Record Source, the orientation and
// the Report/Page Header and Footer; and the check of a typed Control Source. Pure and headless:
// every function returns a new ReportDef (or the SAME object when nothing changes: an unknown id,
// band or index, a refused name, a third group…) and never mutates its input. Positions and sizes
// snap to the 4px grid and stay inside the control's band and the design width; control ids and
// names (ignoring case) are never duplicated.
//
// Bands: Report Header, Page Header, Group Header (one per group, outermost first; null when the
// group has no header section), Detail, Group Footer (same), Page Footer, Report Footer. A group's
// `header`/`footer` flag and its band go together: turning one on creates an empty band, turning it
// off (or removing the group) deletes the band and its controls.
import type { Expr } from '../dialect/ast'
import { parseExpression } from '../dialect/parser'
import { emitSqlite } from '../dialect/toSqlite'
import { INVALID_SYNTAX, UNKNOWN_FIELD } from '../exprs/evaluate'
import { clamp, finite, MIN_SIZE, nextId, numberedName, patchControl, sameRect, snap, snapUp, uniqueName, withStyle } from '../designer/geometry'
import type { Band, ControlStyle, ReportControl, ReportControlKind, ReportDef, ReportGroup, SortDir } from '../model/types'
import { PAGE_MARGIN, pageSize, type Orientation } from './paginate'

export type BandRef = 'reportHeader' | 'pageHeader' | 'detail' | 'pageFooter' | 'reportFooter' | { groupHeader: number } | { groupFooter: number }

/** At most two grouping levels and two sort fields (as the Report Wizard). */
export const MAX_GROUPS = 2
export const MAX_SORTS = 2
/** Controls are kept within this width (A4 landscape less 3px, on the grid): wider than a portrait page, so a too-wide report can be made and is warned about. */
export const MAX_WIDTH = 1120
/** Height of a band created by turning a section on. */
export const NEW_BAND_HEIGHT = 32

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const PAGE_ONLY = '[Page] and [Pages] can only be used in the Page Header or Page Footer.'
export const NO_TOTALS_HERE =
  'Totals such as Sum and Count can only be used in a Group Header or Footer, the Report Header or Footer, or the Detail section.'
export const unknownFieldMessage = (field: string, source: string) => `The Record Source '${source}' has no field named '${field}'.`

const ROW_H = 20
const LABEL_W = 100
const PAIR_GAP = 8
const SIZE: Record<ReportControlKind, { w: number; h: number }> = {
  label: { w: 80, h: ROW_H },
  textbox: { w: 120, h: ROW_H },
  line: { w: 120, h: 0 },
}
const BOUND_W = 140
const UNBOUND_STEM: Record<ReportControlKind, string> = { label: 'Label', textbox: 'Text', line: 'Line' }
const PROPS: Record<ReportControlKind, readonly string[]> = {
  label: ['name', 'caption', 'style'],
  textbox: ['name', 'source', 'style'],
  line: ['name', 'style'],
}
const AGGREGATES = new Set(['sum', 'avg', 'count', 'min', 'max'])

const lower = (s: string) => s.toLowerCase()

// ---- bands ----

const FIXED = ['reportHeader', 'pageHeader', 'detail', 'pageFooter', 'reportFooter'] as const
type FixedBand = (typeof FIXED)[number]

/** A stable string for a band ('detail', 'groupHeader0', 'groupFooter1'…). */
export function bandKey(ref: BandRef): string {
  if (typeof ref === 'string') return ref
  return 'groupHeader' in ref ? `groupHeader${ref.groupHeader}` : `groupFooter${ref.groupFooter}`
}

/** The band a `bandKey` names, or undefined. */
export function parseBandKey(key: string): BandRef | undefined {
  if ((FIXED as readonly string[]).includes(key)) return key as FixedBand
  const m = /^group(Header|Footer)(\d)$/.exec(key)
  if (!m) return undefined
  return m[1] === 'Header' ? { groupHeader: Number(m[2]) } : { groupFooter: Number(m[2]) }
}

export const isPageBand = (ref: BandRef) => ref === 'pageHeader' || ref === 'pageFooter'

/** The band, or undefined when there is none (a group without that section, or no such group). */
export function getBand(r: ReportDef, ref: BandRef): Band | undefined {
  if (typeof ref === 'string') return r[ref]
  const b = 'groupHeader' in ref ? r.groupHeaders[ref.groupHeader] : r.groupFooters[ref.groupFooter]
  return b ?? undefined
}

function withBand(r: ReportDef, ref: BandRef, band: Band): ReportDef {
  if (typeof ref === 'string') return { ...r, [ref]: band }
  if ('groupHeader' in ref) return { ...r, groupHeaders: r.groupHeaders.map((b, i) => (i === ref.groupHeader ? band : b)) }
  return { ...r, groupFooters: r.groupFooters.map((b, i) => (i === ref.groupFooter ? band : b)) }
}

/** Every band there is (hidden ones of height 0 included), in printed order. */
export function bandsOf(r: ReportDef): { ref: BandRef; key: string; band: Band }[] {
  const refs: BandRef[] = [
    'reportHeader',
    'pageHeader',
    ...r.groupHeaders.map((_, i) => ({ groupHeader: i })),
    'detail',
    ...r.groupFooters.map((_, i) => ({ groupFooter: i })).reverse(),
    'pageFooter',
    'reportFooter',
  ]
  return refs.flatMap((ref) => {
    const band = getBand(r, ref)
    return band ? [{ ref, key: bandKey(ref), band }] : []
  })
}

export function allControls(r: ReportDef): { band: BandRef; control: ReportControl }[] {
  return bandsOf(r).flatMap(({ ref, band }) => band.controls.map((control) => ({ band: ref, control })))
}

export function findControl(r: ReportDef, id: string): { band: BandRef; control: ReportControl; index: number } | undefined {
  for (const { ref, band } of bandsOf(r)) {
    const index = band.controls.findIndex((c) => c.id === id)
    if (index !== -1) return { band: ref, control: band.controls[index], index }
  }
  return undefined
}

const names = (r: ReportDef) => allControls(r).map(({ control }) => control.name)

export function uniqueControlName(r: ReportDef, base: string): string {
  return uniqueName(names(r), base)
}

export function nextControlId(r: ReportDef): string {
  return nextId(allControls(r).map(({ control }) => control.id))
}

/** The usable width of the page (inside both margins). */
export function usableWidth(orientation: Orientation): number {
  return pageSize(orientation).width - 2 * PAGE_MARGIN
}

/** The x just right of a band's rightmost control (8px gap), or 0 for an empty band. */
export function nextFreeX(r: ReportDef, ref: BandRef): number {
  const rights = (getBand(r, ref)?.controls ?? []).map((c) => c.rect.x + c.rect.w)
  return rights.length === 0 ? 0 : snapUp(Math.max(...rights) + 8)
}

/** The y just below a band's lowest control (4px gap), or 4 for an empty band. */
export function nextFreeY(r: ReportDef, ref: BandRef): number {
  const bottoms = (getBand(r, ref)?.controls ?? []).map((c) => c.rect.y + c.rect.h)
  return bottoms.length === 0 ? 4 : snapUp(Math.max(...bottoms) + 4)
}

function updateControl(r: ReportDef, id: string, fn: (c: ReportControl, band: Band) => ReportControl): ReportDef {
  const at = findControl(r, id)
  if (!at) return r
  const band = getBand(r, at.band) as Band
  const next = fn(at.control, band)
  if (next === at.control) return r
  return withBand(r, at.band, { ...band, controls: band.controls.map((c, i) => (i === at.index ? next : c)) })
}

// ---- controls ----

export interface AddOptions {
  /** Bind a text box to this field; a label with the field's name goes with it. */
  field?: string
  /** Where that label goes: beside the text box (default), in the Page Header above it (Stepped), or none. */
  label?: 'beside' | 'pageHeader' | 'none'
  /** A label's caption (defaults to its name). */
  caption?: string
}

/** Grows `band` so a control of height `h` fits from y 0. */
const fitHeight = (band: Band, h: number) => (band.height < h ? { ...band, height: snapUp(Math.max(h, ROW_H)) } : band)

/**
 * Adds a control of `kind` to the band with its top-left at `at` (snapped, clamped into the band and
 * the design width; a band too short for it grows). With `opts.field` a text box bound to the field
 * is added with its label. The new controls are the last of their bands (a label beside comes first).
 */
export function addControl(r: ReportDef, ref: BandRef, kind: ReportControlKind, at: { x: number; y: number }, opts: AddOptions = {}): ReportDef {
  const start = getBand(r, ref)
  if (!start) return r
  const field = opts.field !== undefined && opts.field !== '' && kind === 'textbox' ? opts.field : undefined
  const labelAt = field === undefined ? 'none' : (opts.label ?? 'beside')
  const size = field !== undefined ? { w: BOUND_W, h: ROW_H } : SIZE[kind]
  const total = labelAt === 'beside' ? LABEL_W + PAIR_GAP + size.w : size.w
  const band = fitHeight(start, size.h)
  const x = clamp(snap(finite(at.x)), 0, MAX_WIDTH - total)
  const y = clamp(snap(finite(at.y)), 0, band.height - size.h)
  const taken = names(r)
  const ids = allControls(r).map(({ control }) => control.id)
  const newId = () => {
    const id = nextId(ids)
    ids.push(id)
    return id
  }
  const newName = (base: string, numbered: boolean) => {
    const name = numbered ? numberedName(taken, base) : uniqueName(taken, base)
    taken.push(name)
    return name
  }
  let out = r
  const added: ReportControl[] = []
  if (field === undefined) {
    const name = newName(UNBOUND_STEM[kind], true)
    added.push({ id: newId(), kind, name, ...(kind === 'label' ? { caption: opts.caption ?? name } : {}), rect: { x, y, ...size } })
  } else {
    let boxX = x
    if (labelAt === 'beside') {
      added.push({ id: newId(), kind: 'label', name: newName(`lbl${field}`, false), caption: field, rect: { x, y, w: LABEL_W, h: size.h } })
      boxX = x + LABEL_W + PAIR_GAP
    } else if (labelAt === 'pageHeader' && ref !== 'pageHeader') {
      const ph = fitHeight(out.pageHeader, 4 + ROW_H)
      const label: ReportControl = {
        id: newId(),
        kind: 'label',
        name: newName(`lbl${field}`, false),
        caption: field,
        rect: { x, y: clamp(4, 0, ph.height - ROW_H), w: size.w, h: ROW_H },
        style: { bold: true },
      }
      out = withBand(out, 'pageHeader', { ...ph, controls: [...ph.controls, label] })
    }
    added.push({ id: newId(), kind: 'textbox', name: newName(`txt${field}`, false), source: field, rect: { x: boxX, y, ...size } })
  }
  const target = ref === 'pageHeader' ? fitHeight(out.pageHeader, size.h) : band
  return withBand(out, ref, { ...target, controls: [...target.controls, ...added] })
}

/** Moves control `id` by (dx, dy), snapped and kept inside its band and the design width. */
export function moveControl(r: ReportDef, id: string, dx: number, dy: number): ReportDef {
  dx = finite(dx)
  dy = finite(dy)
  if (dx === 0 && dy === 0) return r
  return updateControl(r, id, (c, band) => {
    const q = c.rect
    const rect = { ...q, x: clamp(snap(q.x + dx), 0, MAX_WIDTH - q.w), y: clamp(snap(q.y + dy), 0, band.height - q.h) }
    return sameRect(rect, q) ? c : { ...c, rect }
  })
}

/** Resizes control `id` by (dw, dh): snapped, at least 8 wide (8 high; a line may be 0), not past its band. */
export function resizeControl(r: ReportDef, id: string, dw: number, dh: number): ReportDef {
  dw = finite(dw)
  dh = finite(dh)
  if (dw === 0 && dh === 0) return r
  return updateControl(r, id, (c, band) => {
    const q = c.rect
    const minH = c.kind === 'line' ? 0 : MIN_SIZE
    const w = Math.max(MIN_SIZE, Math.min(snap(q.w + dw), MAX_WIDTH - q.x))
    const h = Math.max(minH, Math.min(snap(q.h + dh), band.height - q.y))
    const rect = { ...q, w, h }
    return sameRect(rect, q) ? c : { ...c, rect }
  })
}

export function deleteControl(r: ReportDef, id: string): ReportDef {
  const at = findControl(r, id)
  if (!at) return r
  const band = getBand(r, at.band) as Band
  return withBand(r, at.band, { ...band, controls: band.controls.filter((c) => c.id !== id) })
}

export type ControlPatch = Partial<Omit<ReportControl, 'id' | 'rect' | 'kind'>>

/**
 * Applies `patch` to control `id` (keys set to undefined are removed; keys its kind does not have
 * are ignored: a label has no Control Source, a text box no Caption, a line neither). A blank name,
 * or a name another control has (ignoring case), is refused.
 */
export function setControl(r: ReportDef, id: string, patch: ControlPatch): ReportDef {
  if (patch.name !== undefined) {
    const name = patch.name
    if (name.trim() === '') return r
    if (allControls(r).some(({ control }) => control.id !== id && lower(control.name) === lower(name))) return r
  }
  return updateControl(r, id, (c) => patchControl(c, patch, PROPS[c.kind]))
}

/** Merges `patch` into the style of each control in `ids` (false bold/italic and undefined keys are removed). */
export function setControlStyle(r: ReportDef, ids: string[], patch: Partial<ControlStyle>): ReportDef {
  return ids.reduce((acc, id) => updateControl(acc, id, (c) => withStyle(c, patch)), r)
}

/** Sets a band's height (snapped), never above the bottom of its lowest control. */
export function setBandHeight(r: ReportDef, ref: BandRef, h: number): ReportDef {
  const band = getBand(r, ref)
  if (!band || !Number.isFinite(h)) return r
  const lowest = Math.max(0, ...band.controls.map((c) => c.rect.y + c.rect.h))
  const height = Math.max(lowest, snap(Math.max(0, h)))
  return height === band.height ? r : withBand(r, ref, { ...band, height })
}

export function setRecordSource(r: ReportDef, source: string): ReportDef {
  return r.source === source ? r : { ...r, source }
}

export function setOrientation(r: ReportDef, orientation: Orientation): ReportDef {
  return r.page.orientation === orientation ? r : { ...r, page: { ...r.page, orientation } }
}

/** True when the Report (or Page) Header/Footer is shown: either band has height or controls. */
export function sectionsShown(r: ReportDef, which: 'report' | 'page'): boolean {
  const [head, foot] = which === 'report' ? [r.reportHeader, r.reportFooter] : [r.pageHeader, r.pageFooter]
  return [head, foot].some((b) => b.height > 0 || b.controls.length > 0)
}

/** Shows the Report (or Page) Header and Footer (empty bands of a default height), or hides them, deleting their controls. */
export function showSections(r: ReportDef, which: 'report' | 'page', show: boolean): ReportDef {
  if (sectionsShown(r, which) === show) return r
  const [head, foot] = which === 'report' ? (['reportHeader', 'reportFooter'] as const) : (['pageHeader', 'pageFooter'] as const)
  const band = (b: Band): Band => (show ? { ...b, height: Math.max(b.height, NEW_BAND_HEIGHT) } : { height: 0, controls: [] })
  return { ...r, [head]: band(r[head]), [foot]: band(r[foot]) }
}

// ---- grouping and sorting ----

const emptyBand = (): Band => ({ height: NEW_BAND_HEIGHT, controls: [] })
const moveItem = <T>(a: T[], from: number, to: number): T[] => {
  const out = [...a]
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item)
  return out
}
const validIndex = (i: number, n: number) => Number.isInteger(i) && i >= 0 && i < n

/** Adds an innermost grouping level with a header section (empty) and no footer. Refused past two levels or for a field already grouped. */
export function addGroup(r: ReportDef, field: string, dir: SortDir = 'asc'): ReportDef {
  if (field.trim() === '' || r.groups.length >= MAX_GROUPS || r.groups.some((g) => lower(g.field) === lower(field))) return r
  return {
    ...r,
    groups: [...r.groups, { field, dir, header: true, footer: false }],
    groupHeaders: [...r.groupHeaders, emptyBand()],
    groupFooters: [...r.groupFooters, null],
  }
}

/** Removes grouping level `index` with its Group Header and Footer and their controls. */
export function removeGroup(r: ReportDef, index: number): ReportDef {
  if (!validIndex(index, r.groups.length)) return r
  const drop = <T>(a: T[]) => a.filter((_, i) => i !== index)
  return { ...r, groups: drop(r.groups), groupHeaders: drop(r.groupHeaders), groupFooters: drop(r.groupFooters) }
}

/** Moves grouping level `from` to `to`, with its bands. */
export function moveGroup(r: ReportDef, from: number, to: number): ReportDef {
  const n = r.groups.length
  if (!validIndex(from, n) || !validIndex(to, n) || from === to) return r
  return {
    ...r,
    groups: moveItem(r.groups, from, to),
    groupHeaders: moveItem(r.groupHeaders, from, to),
    groupFooters: moveItem(r.groupFooters, from, to),
  }
}

/**
 * Changes grouping level `index`. Turning `header` (or `footer`) on creates an empty band; turning
 * it off deletes the band and its controls. A field another level already uses is refused.
 */
export function setGroup(r: ReportDef, index: number, patch: Partial<ReportGroup>): ReportDef {
  if (!validIndex(index, r.groups.length)) return r
  const g = r.groups[index]
  if (patch.field !== undefined && (patch.field.trim() === '' || r.groups.some((o, i) => i !== index && lower(o.field) === lower(patch.field as string)))) return r
  const next: ReportGroup = { ...g, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }
  if (JSON.stringify(next) === JSON.stringify(g)) return r
  const band = (on: boolean, b: Band | null | undefined): Band | null => (on ? (b ?? emptyBand()) : null)
  return {
    ...r,
    groups: r.groups.map((x, i) => (i === index ? next : x)),
    groupHeaders: r.groupHeaders.map((b, i) => (i === index && next.header !== g.header ? band(next.header, b) : b)),
    groupFooters: r.groupFooters.map((b, i) => (i === index && next.footer !== g.footer ? band(next.footer, b) : b)),
  }
}

/** Adds a sort field (after the grouping). Refused past two, or for a field already sorted on. */
export function addSort(r: ReportDef, field: string, dir: SortDir = 'asc'): ReportDef {
  if (field.trim() === '' || r.sort.length >= MAX_SORTS || r.sort.some((s) => lower(s.field) === lower(field))) return r
  return { ...r, sort: [...r.sort, { field, dir }] }
}

export function removeSort(r: ReportDef, index: number): ReportDef {
  if (!validIndex(index, r.sort.length)) return r
  return { ...r, sort: r.sort.filter((_, i) => i !== index) }
}

export function moveSort(r: ReportDef, from: number, to: number): ReportDef {
  const n = r.sort.length
  if (!validIndex(from, n) || !validIndex(to, n) || from === to) return r
  return { ...r, sort: moveItem(r.sort, from, to) }
}

export function setSort(r: ReportDef, index: number, patch: Partial<{ field: string; dir: SortDir }>): ReportDef {
  if (!validIndex(index, r.sort.length)) return r
  if (patch.field !== undefined && (patch.field.trim() === '' || r.sort.some((o, i) => i !== index && lower(o.field) === lower(patch.field as string)))) return r
  const s = r.sort[index]
  const next = { field: patch.field ?? s.field, dir: patch.dir ?? s.dir }
  if (next.field === s.field && next.dir === s.dir) return r
  return { ...r, sort: r.sort.map((x, i) => (i === index ? next : x)) }
}

// ---- Control Source ----

export interface SourceContext {
  /** The Record Source's name (for messages). */
  source: string
  /** Its field names. */
  fields: string[]
  /** A saved query's parameter prompts (an expression may use them). */
  prompts: string[]
  /** The band of the control. */
  band: BandRef
}

export type SourceCheck = { ok: true; source: string | undefined } | { ok: false; message: string }

function walk(e: Expr, visit: (e: Expr) => void) {
  visit(e)
  switch (e.k) {
    case 'unary':
      return walk(e.e, visit)
    case 'bin':
      walk(e.l, visit)
      return walk(e.r, visit)
    case 'like':
      walk(e.e, visit)
      return walk(e.pattern, visit)
    case 'between':
      walk(e.e, visit)
      walk(e.lo, visit)
      return walk(e.hi, visit)
    case 'in':
      walk(e.e, visit)
      return e.list.forEach((x) => walk(x, visit))
    case 'isnull':
      return walk(e.e, visit)
    case 'call':
      return e.args.forEach((x) => walk(x, visit))
    default:
      return
  }
}

/**
 * Checks a typed Control Source. Blank: unbound. A field of the source (any case): stored with the
 * field's own name. `=expression`: it must parse, use only fields of the source (or the source
 * query's prompts), use totals (Sum/Avg/Count/Min/Max) only outside the Page Header and Footer, and
 * [Page]/[Pages] only in them.
 */
export function checkControlSource(text: string, ctx: SourceContext): SourceCheck {
  const typed = text.trim()
  if (typed === '') return { ok: true, source: undefined }
  const fieldOf = (name: string) => ctx.fields.find((f) => lower(f) === lower(name))
  if (!typed.startsWith('=')) {
    const field = fieldOf(typed)
    return field === undefined ? { ok: false, message: unknownFieldMessage(typed, ctx.source) } : { ok: true, source: field }
  }
  let ast: Expr
  try {
    ast = parseExpression(typed.slice(1), { aggregates: true })
  } catch {
    return { ok: false, message: INVALID_SYNTAX }
  }
  const page = isPageBand(ctx.band)
  let problem: string | null = null
  walk(ast, (e) => {
    if (problem) return
    if (e.k === 'call' && AGGREGATES.has(lower(e.name)) && page) problem = NO_TOTALS_HERE
    if (e.k !== 'ref') return
    const n = lower(e.name)
    if (e.table === undefined && (n === 'page' || n === 'pages')) {
      if (!page) problem = PAGE_ONLY
      return
    }
    if (e.table !== undefined) {
      // [Table].[Field]: a column literally named so, or a field of the Record Source named as its own.
      const ok = fieldOf(`${e.table}.${e.name}`) !== undefined || (lower(e.table) === lower(ctx.source) && fieldOf(e.name) !== undefined)
      if (!ok) problem = UNKNOWN_FIELD(`${e.table}.${e.name}`)
      return
    }
    if (fieldOf(e.name) === undefined && !ctx.prompts.some((p) => lower(p) === n)) problem = UNKNOWN_FIELD(e.name)
  })
  if (problem) return { ok: false, message: problem }
  // Anything else the expression engine objects to (a total inside a total, an unknown function…).
  try {
    emitSqlite(ast, { resolve: () => ({ sql: 'NULL', type: 'Calculated' }) }, undefined, [...ctx.prompts], { aggregates: true })
  } catch (e) {
    return { ok: false, message: e instanceof Error && e.message ? e.message : INVALID_SYNTAX }
  }
  return { ok: true, source: typed }
}
