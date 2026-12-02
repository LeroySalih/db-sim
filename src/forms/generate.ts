// Form Wizard and quick form generators: build a FormDef for some fields of a table or saved query.
// Pure and headless: never throws, never changes the workspace or its inputs. The definitions are
// the same ones Form Design edits (no hidden state).
import { resolveRecordSource } from '../exprs/recordSource'
import { formsOf, reportsOf } from '../model/types'
import type { DataType, FormControl, FormControlKind, FormDef } from '../model/types'
import { canonicalSource } from '../workspace/forms'
import type { Workspace } from '../workspace/types'

export type FormLayout = 'columnar' | 'tabular'

export interface GenerateFormOptions {
  name: string
  /** Table or saved-query name (any case). */
  source: string
  /** Field names, in the order they go on the form. Names the source does not have are left out. */
  fields: string[]
  layout: FormLayout
  /** Caption of the title label in the Form Header; defaults to the form name. */
  title?: string
}

/** A field a record source offers: its name, display type (null for a calculated column) and lookup values. */
export interface SourceField {
  name: string
  type: DataType | null
  lookupValues?: string[]
}

const lower = (s: string) => s.toLowerCase()

/**
 * The fields of a table (its own fields, in order) or a saved query (its columns, via
 * `resolveRecordSource`); a query column named like a field of one of the query's source tables
 * keeps that field's lookup values. Empty when the source is missing or cannot be worked out.
 */
export function sourceFields(ws: Workspace, source: string): SourceField[] {
  try {
    const table = ws.model.tables.find((t) => lower(t.name) === lower(source))
    if (table) return table.fields.map((f) => ({ name: f.name, type: f.type, ...(f.lookupValues ? { lookupValues: f.lookupValues } : {}) }))
    const r = resolveRecordSource(ws, source)
    if (!r.ok) return []
    const query = ws.model.queries.find((q) => lower(q.name) === lower(source))
    const tables = (query?.sources ?? []).map((s) => ws.model.tables.find((t) => lower(t.name) === lower(s))).filter((t) => t !== undefined)
    return r.rs.columns.map((name, i) => {
      const field = tables.flatMap((t) => t.fields).find((f) => lower(f.name) === lower(name))
      return { name, type: r.rs.types[i] ?? null, ...(field?.lookupValues ? { lookupValues: field.lookupValues } : {}) }
    })
  } catch {
    return []
  }
}

/**
 * `base` if no saved table, query, form or report (nor any name in `alsoTaken`) has it, ignoring
 * case; otherwise `base` followed by the first free number (`frmBooks1`, `frmBooks2`…). A `base`
 * that already ends in a number counts on from it (`Report1` → `Report2`, not `Report11`).
 */
export function uniqueObjectName(ws: Workspace, base: string, alsoTaken: string[] = []): string {
  const m = ws.model
  const taken = new Set([...m.tables, ...m.queries, ...formsOf(m), ...reportsOf(m)].map((o) => lower(o.name)))
  for (const n of alsoTaken) taken.add(lower(n))
  if (!taken.has(lower(base))) return base
  const numbered = /^(.*\D)(\d+)$/.exec(base)
  if (numbered) {
    let k = Number(numbered[2]) + 1
    while (taken.has(lower(`${numbered[1]}${k}`))) k++
    return `${numbered[1]}${k}`
  }
  let n = 1
  while (taken.has(lower(`${base}${n}`))) n++
  return `${base}${n}`
}

// ---- layout constants (pixels) -----------------------------------------------------------------

const MARGIN = 16
const TITLE = { y: 8, h: 32, headerHeight: 48, style: { bold: true, fontSize: 16 } }
const ROW_H = 24
const COLUMNAR = { width: 400, labelX: 16, labelW: 120, controlX: 144, controlW: 220, checkW: 24, top: 8, pitch: 32 }
const TABULAR = { labelY: 48, headerHeight: 76, detailHeight: 28, controlY: 2, gap: 8, minWidth: 400, checkW: 24 }

/** Tabular column width for a field's type. */
function columnWidth(type: DataType | null): number {
  switch (type) {
    case 'LongText':
      return 160
    case 'Number':
    case 'AutoNumber':
      return 80
    case 'Currency':
      return 90
    case 'DateTime':
      return 100
    case 'YesNo':
      return 60
    default:
      return 120
  }
}

const kindOf = (f: SourceField): FormControlKind => (f.type === 'YesNo' ? 'checkbox' : f.lookupValues ? 'combobox' : 'textbox')
const PREFIX: Record<FormControlKind, string> = { label: 'lbl', textbox: 'txt', checkbox: 'chk', combobox: 'cbo' }

/** Hands out unique control ids and names (names ignoring case, with a number added on a clash). */
function namer() {
  let id = 0
  const names = new Set<string>()
  return {
    id: () => `ctl${++id}`,
    name: (base: string) => {
      let name = base
      for (let n = 1; names.has(lower(name)); n++) name = `${base}${n}`
      names.add(lower(name))
      return name
    },
  }
}

function boundControl(f: SourceField, ids: ReturnType<typeof namer>, rect: FormControl['rect']): FormControl {
  const kind = kindOf(f)
  const c: FormControl = { id: ids.id(), kind, name: ids.name(`${PREFIX[kind]}${f.name}`), source: f.name, rect }
  if (kind === 'combobox' && f.lookupValues) c.rowSource = [...f.lookupValues]
  return c
}

/**
 * The form the Form Wizard (or Create → Form) makes. Columnar: a label and a bound control per
 * field, one row each, as a single form. Tabular: field labels in the Form Header, the controls in
 * one Detail row, as a continuous form. Either way the Form Header holds a bold title label.
 */
export function generateForm(opts: GenerateFormOptions, ws: Workspace): FormDef {
  const available = sourceFields(ws, opts.source)
  const fields: SourceField[] = []
  for (const name of opts.fields ?? []) {
    const f = available.find((a) => lower(a.name) === lower(String(name)))
    if (f) fields.push(f)
  }
  // The source's own spelling when it exists (as saveForm stores it).
  const source = canonicalSource(ws.model, opts.source) ?? opts.source
  const ids = namer()
  const title = (width: number): FormControl => ({
    id: ids.id(),
    kind: 'label',
    name: ids.name('Auto_Header0'),
    caption: opts.title ?? opts.name,
    rect: { x: MARGIN, y: TITLE.y, w: width - 2 * MARGIN, h: TITLE.h },
    style: { ...TITLE.style },
  })

  if (opts.layout === 'tabular') {
    const widths = fields.map((f) => columnWidth(f.type))
    const xs: number[] = []
    let x = MARGIN
    for (const w of widths) {
      xs.push(x)
      x += w + TABULAR.gap
    }
    const width = Math.max(TABULAR.minWidth, x - TABULAR.gap + MARGIN)
    const header: FormControl[] = [title(width)]
    for (const [i, f] of fields.entries()) {
      header.push({
        id: ids.id(),
        kind: 'label',
        name: ids.name(`lbl${f.name}`),
        caption: f.name,
        rect: { x: xs[i], y: TABULAR.labelY, w: widths[i], h: ROW_H },
      })
    }
    const detail = fields.map((f, i) =>
      boundControl(f, ids, { x: xs[i], y: TABULAR.controlY, w: kindOf(f) === 'checkbox' ? TABULAR.checkW : widths[i], h: ROW_H }),
    )
    return {
      name: opts.name,
      source,
      defaultView: 'continuous',
      width,
      header: { height: TABULAR.headerHeight, controls: header },
      detail: { height: TABULAR.detailHeight, controls: detail },
      footer: { height: 0, controls: [] },
    }
  }

  const header = [title(COLUMNAR.width)]
  const detail: FormControl[] = []
  for (const [i, f] of fields.entries()) {
    const y = COLUMNAR.top + COLUMNAR.pitch * i
    detail.push({
      id: ids.id(),
      kind: 'label',
      name: ids.name(`lbl${f.name}`),
      caption: f.name,
      rect: { x: COLUMNAR.labelX, y, w: COLUMNAR.labelW, h: ROW_H },
    })
    detail.push(
      boundControl(f, ids, { x: COLUMNAR.controlX, y, w: kindOf(f) === 'checkbox' ? COLUMNAR.checkW : COLUMNAR.controlW, h: ROW_H }),
    )
  }
  return {
    name: opts.name,
    source,
    defaultView: 'single',
    width: COLUMNAR.width,
    header: { height: TITLE.headerHeight, controls: header },
    detail: { height: 16 + COLUMNAR.pitch * fields.length, controls: detail },
    footer: { height: 0, controls: [] },
  }
}
