// Form Design edits (Plan 4 Task 6): add, move, resize, delete and change controls, section
// heights, the Default View and the Record Source. Pure and headless: every function returns a new
// FormDef (or the SAME object when nothing changes, e.g. an unknown control id) and never mutates
// its input. Positions and sizes snap to a 4px grid and stay inside the control's section; control
// ids and names (ignoring case) are never duplicated.
import type { ControlStyle, FormControl, FormControlKind, FormDef, FormSection, Rect } from '../model/types'

export type SectionKey = 'header' | 'detail' | 'footer'
export const SECTIONS: SectionKey[] = ['header', 'detail', 'footer']

/** The design grid (pixels). */
export const GRID = 4
/** The smallest width or height a control can be resized to. */
export const MIN_SIZE = 8
/** Gap between a bound control's label and the control (label width + gap = 128, as the wizard). */
const LABEL_W = 120
const PAIR_GAP = 8
const ROW_H = 24

/** Default sizes of a new control. */
const SIZE: Record<FormControlKind, { w: number; h: number }> = {
  label: { w: 80, h: ROW_H },
  textbox: { w: 120, h: ROW_H },
  checkbox: { w: 24, h: ROW_H },
  combobox: { w: 120, h: ROW_H },
}
/** Width of the control of a label + control pair (a field added from the field list). */
const BOUND_W: Record<FormControlKind, number> = { label: LABEL_W, textbox: 220, checkbox: 24, combobox: 220 }
/** Name prefix of a bound control (as the Form Wizard names them). */
const BOUND_PREFIX: Record<FormControlKind, string> = { label: 'lbl', textbox: 'txt', checkbox: 'chk', combobox: 'cbo' }
/** Name stem of an unbound control (Access's Text0, Label1, Check2, Combo3…). */
const UNBOUND_STEM: Record<FormControlKind, string> = { label: 'Label', textbox: 'Text', checkbox: 'Check', combobox: 'Combo' }

export const snap = (n: number): number => Math.round(n / GRID) * GRID
const snapUp = (n: number): number => Math.ceil(n / GRID) * GRID
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, Math.max(lo, hi)))
const lower = (s: string) => s.toLowerCase()

/** Every control with its section, in order (Form Header, Detail, Form Footer). */
export function allControls(f: FormDef): { section: SectionKey; control: FormControl }[] {
  return SECTIONS.flatMap((section) => f[section].controls.map((control) => ({ section, control })))
}

/** Where the control `id` is, or undefined. */
export function findControl(f: FormDef, id: string): { section: SectionKey; control: FormControl; index: number } | undefined {
  for (const section of SECTIONS) {
    const index = f[section].controls.findIndex((c) => c.id === id)
    if (index !== -1) return { section, control: f[section].controls[index], index }
  }
  return undefined
}

/** `base` if no control has that name (ignoring case), else `base1`, `base2`… */
export function uniqueControlName(f: FormDef, base: string): string {
  const taken = new Set(allControls(f).map(({ control }) => lower(control.name)))
  if (!taken.has(lower(base))) return base
  let n = 1
  while (taken.has(lower(`${base}${n}`))) n++
  return `${base}${n}`
}

/** The first free `stem<n>` from 0 (Text0, Text1…), ignoring case. */
function numberedName(f: FormDef, stem: string, alsoTaken: string[] = []): string {
  const taken = new Set([...allControls(f).map(({ control }) => lower(control.name)), ...alsoTaken.map(lower)])
  let n = 0
  while (taken.has(lower(`${stem}${n}`))) n++
  return `${stem}${n}`
}

/** A control id no control has: `ctl<n>` after the highest `ctl` number in use. */
export function nextControlId(f: FormDef, alsoTaken: string[] = []): string {
  const ids = new Set([...allControls(f).map(({ control }) => control.id), ...alsoTaken])
  let n = 0
  for (const id of ids) {
    const m = /^ctl(\d+)$/.exec(id)
    if (m) n = Math.max(n, Number(m[1]))
  }
  let id = `ctl${n + 1}`
  while (ids.has(id)) id = `ctl${++n + 1}`
  return id
}

/** The y just below the lowest control of a section (8px gap), or 8 for an empty one. */
export function nextFreeY(f: FormDef, section: SectionKey): number {
  const bottoms = f[section].controls.map((c) => c.rect.y + c.rect.h)
  return bottoms.length === 0 ? 8 : snapUp(Math.max(...bottoms) + 8)
}

const withSection = (f: FormDef, key: SectionKey, section: FormSection): FormDef => ({ ...f, [key]: section })

/** Replaces control `id` using `fn` (which may return the same control: then `f` itself is returned). */
function updateControl(f: FormDef, id: string, fn: (c: FormControl, s: FormSection) => FormControl): FormDef {
  const at = findControl(f, id)
  if (!at) return f
  const s = f[at.section]
  const next = fn(at.control, s)
  if (next === at.control) return f
  return withSection(f, at.section, { ...s, controls: s.controls.map((c, i) => (i === at.index ? next : c)) })
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

export interface AddOptions {
  /** Bind to this field: adds a label (caption = field) and the control side by side, like dropping a field. */
  field?: string
  /** A label's caption (defaults to its name). */
  caption?: string
  /** A combo box's own value list (copied). */
  rowSource?: string[]
}

/**
 * Adds a control of `kind` to `section` with its top-left at `at` (snapped, clamped into the
 * section; a section too short for it grows). With `opts.field` a label + bound control pair is
 * added (the pair kept inside the form's width). The new controls are the last of the section's
 * controls (label first).
 */
export function addControl(f: FormDef, section: SectionKey, kind: FormControlKind, at: { x: number; y: number }, opts: AddOptions = {}): FormDef {
  const s = f[section]
  const bound = opts.field !== undefined && opts.field !== '' && kind !== 'label'
  const size = bound ? { w: BOUND_W[kind], h: ROW_H } : SIZE[kind]
  const total = bound ? LABEL_W + PAIR_GAP + size.w : size.w
  const x = clamp(snap(at.x), 0, f.width - total)
  const height = s.height < size.h ? snapUp(size.h) : s.height
  const y = clamp(snap(at.y), 0, height - size.h)
  const added: FormControl[] = []
  const rowSource = opts.rowSource ? { rowSource: [...opts.rowSource] } : {}
  if (bound) {
    const field = opts.field as string
    const labelId = nextControlId(f)
    const labelName = uniqueControlName(f, `${BOUND_PREFIX.label}${field}`)
    added.push({ id: labelId, kind: 'label', name: labelName, caption: field, rect: { x, y, w: LABEL_W, h: size.h } })
    const withLabel = { ...f, [section]: { ...s, controls: [...s.controls, added[0]] } }
    added.push({
      id: nextControlId(withLabel),
      kind,
      name: uniqueControlName(withLabel, `${BOUND_PREFIX[kind]}${field}`),
      source: field,
      rect: { x: x + LABEL_W + PAIR_GAP, y, w: size.w, h: size.h },
      ...(kind === 'combobox' ? rowSource : {}),
    })
  } else {
    const name = numberedName(f, UNBOUND_STEM[kind])
    added.push({
      id: nextControlId(f),
      kind,
      name,
      ...(kind === 'label' ? { caption: opts.caption ?? name } : {}),
      rect: { x, y, w: size.w, h: size.h },
      ...(kind === 'combobox' ? rowSource : {}),
    })
  }
  return withSection(f, section, { height, controls: [...s.controls, ...added] })
}

/** Moves control `id` by (dx, dy), snapped to the grid and kept inside its section. */
export function moveControl(f: FormDef, id: string, dx: number, dy: number): FormDef {
  return updateControl(f, id, (c, s) => {
    const r = c.rect
    const rect = { ...r, x: clamp(snap(r.x + dx), 0, f.width - r.w), y: clamp(snap(r.y + dy), 0, s.height - r.h) }
    return sameRect(rect, r) ? c : { ...c, rect }
  })
}

/** Resizes control `id` by (dw, dh): snapped, at least 8×8, and not past its section's edges. */
export function resizeControl(f: FormDef, id: string, dw: number, dh: number): FormDef {
  return updateControl(f, id, (c, s) => {
    const r = c.rect
    const w = Math.max(MIN_SIZE, Math.min(snap(r.w + dw), f.width - r.x))
    const h = Math.max(MIN_SIZE, Math.min(snap(r.h + dh), s.height - r.y))
    const rect = { ...r, w, h }
    return sameRect(rect, r) ? c : { ...c, rect }
  })
}

export function deleteControl(f: FormDef, id: string): FormDef {
  const at = findControl(f, id)
  if (!at) return f
  const s = f[at.section]
  return withSection(f, at.section, { ...s, controls: s.controls.filter((c) => c.id !== id) })
}

export type ControlPatch = Partial<Omit<FormControl, 'id' | 'rect' | 'kind'>>

/**
 * Applies `patch` to control `id` (keys set to undefined are removed). A blank name, or a name
 * another control already has (ignoring case), is refused: the same `f` is returned.
 */
export function setControl(f: FormDef, id: string, patch: ControlPatch): FormDef {
  if (patch.name !== undefined) {
    const name = patch.name
    if (name.trim() === '') return f
    if (allControls(f).some(({ control }) => control.id !== id && lower(control.name) === lower(name))) return f
  }
  return updateControl(f, id, (c) => {
    const next: FormControl = { ...c }
    const out = next as unknown as Record<string, unknown>
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete out[k]
      else out[k] = Array.isArray(v) ? [...v] : v
    }
    return JSON.stringify(next) === JSON.stringify(c) ? c : next
  })
}

/** Sets a section's height (snapped), never above the bottom of its lowest control. */
export function setSectionHeight(f: FormDef, section: SectionKey, h: number): FormDef {
  const s = f[section]
  const lowest = Math.max(0, ...s.controls.map((c) => c.rect.y + c.rect.h))
  const height = Math.max(lowest, snap(Math.max(0, h)))
  return height === s.height ? f : withSection(f, section, { ...s, height })
}

export function setDefaultView(f: FormDef, v: FormDef['defaultView']): FormDef {
  return f.defaultView === v ? f : { ...f, defaultView: v }
}

/** Changes the Record Source. Controls are kept (a field the new source lacks is flagged by the designer). */
export function setRecordSource(f: FormDef, source: string): FormDef {
  return f.source === source ? f : { ...f, source }
}

/**
 * Merges `patch` into the style of each control in `ids` (unknown ids are skipped). A key set to
 * undefined, or bold/italic set to false, is removed; an empty style is removed.
 */
export function setControlStyle(f: FormDef, ids: string[], patch: Partial<ControlStyle>): FormDef {
  let next = f
  for (const id of ids) {
    next = updateControl(next, id, (c) => {
      const style: Record<string, unknown> = { ...c.style }
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === false) delete style[k]
        else style[k] = v
      }
      const cleaned = Object.keys(style).length === 0 ? undefined : (style as ControlStyle)
      if (JSON.stringify(cleaned) === JSON.stringify(c.style)) return c
      const out: FormControl = { ...c }
      if (cleaned) out.style = cleaned
      else delete out.style
      return out
    })
  }
  return next
}
