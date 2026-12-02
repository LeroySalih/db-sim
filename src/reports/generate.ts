// Report Wizard and quick report generators: build a ReportDef for some fields of a table or saved
// query, with up to two grouping levels, two sort fields and summaries. Pure and headless: never
// throws, never changes the workspace or its inputs. The definitions are the same ones Report
// Design edits (no hidden state), and they build with the report engine (./build).
//
// Layout (pixels, x is relative to the left margin; the usable width is the page width less both
// 48px margins: 698 portrait, 1027 landscape):
// - Report Header (height 56): a bold 18px title label at x 0, and `=Date()` right-aligned, its
//   right edge at the usable width.
// - Page Header: Stepped (height 32) = a bold label per Detail column above a line under the
//   labels; Block = empty (height 0).
// - Group Header i (height 28, indented 24px per level): a bold text box bound to the group field;
//   Block puts a label with the field name beside it.
// - Detail (height 20): a text box per field that is not grouped, left to right with 8px gaps,
//   widths from the field type; Block puts an 80px label with the field name beside each value.
// - Group Footer i / Report Footer (only when there are summaries): one row per kind (Sum, Avg,
//   Min, Max, then Count): a label with the kind's name, and `=Sum([Field])` etc. under the field's
//   value column; Count is `=Count(*)`.
// - Page Footer (height 32): `=Now()` on the left, `="Page " & [Page] & " of " & [Pages]` right.
//
// Width: when the columns are wider than a portrait page, the report is made landscape (with a
// note); when they are wider than a landscape page, every width is scaled down (never below 40) so
// they fit. (Landscape is tried before scaling, so a report of ten or more ordinary fields comes out
// landscape rather than squeezed; the brief's "≥ 10 fields switches to landscape" case.)
import type { Band, ControlStyle, DataType, Rect, ReportControl, ReportDef, ReportGroup, SortDir } from '../model/types'
import { sourceFields } from '../forms/generate'
import { canonicalSource } from '../workspace/forms'
import type { Workspace } from '../workspace/types'
import { PAGE_MARGIN, pageSize, type Orientation } from './paginate'

export type ReportLayout = 'stepped' | 'block'
export type SummaryKind = 'Sum' | 'Avg' | 'Min' | 'Max' | 'Count'

export interface GenerateReportOptions {
  name: string
  /** Table or saved-query name (any case). */
  source: string
  /** Field names in column order. Names the source does not have are left out. */
  fields: string[]
  /** Grouping levels, outermost first (two at most; more are left out with a note). */
  groups: string[]
  /** Sort fields after the groups (two at most; more are left out with a note). */
  sort: { field: string; dir: SortDir }[]
  /**
   * Summaries: Sum/Avg/Min/Max of a Number or Currency field that is in `fields` and not grouped
   * (others are left out); `Count` in any entry adds a `=Count(*)` row (its field is not used).
   */
  summaries: { field: string; kinds: SummaryKind[] }[]
  layout: ReportLayout
  orientation: Orientation
  /** Caption of the title in the Report Header; '' or missing means the report name. */
  title?: string
}

export interface GeneratedReport {
  def: ReportDef
  /** Drafted messages about choices the generator made (landscape, left-out groups or sorts). */
  notes: string[]
}

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const LANDSCAPE_NOTE = 'The report was made landscape so every column fits.'
export const TOO_MANY_GROUPS = 'Only two grouping levels are used; the others were left out.'
export const TOO_MANY_SORTS = 'Only two sort fields are used; the others were left out.'

const MAX_GROUPS = 2
const MAX_SORTS = 2
const GAP = 8
const ROW_H = 20
const MIN_W = 40
const BLOCK_LABEL = { w: 80, gap: 4, min: 24 }
const REPORT_HEADER = { height: 56, titleY: 8, titleH: 32, dateW: 160, dateH: 20 }
const PAGE_HEADER = { height: 32, labelY: 4, lineY: 28 }
const GROUP_HEADER = { height: 28, y: 4, indent: 24 }
const FOOTER = { top: 4, pitch: 24, bottom: 4, labelW: 60, countW: 70 }
const PAGE_FOOTER = { height: 32, y: 6, w: 200 }
const TITLE_STYLE: ControlStyle = { bold: true, fontSize: 18 }
const NUMERIC_KINDS = ['Sum', 'Avg', 'Min', 'Max'] as const

const lower = (s: string) => s.toLowerCase()

/** Summaries (Sum/Avg/Min/Max) are offered for Number and Currency fields only. */
export const summarisable = (type: DataType | null): boolean => type === 'Number' || type === 'Currency'

interface FieldInfo {
  name: string
  type: DataType | null
  /** Text field size when known. */
  size?: number
}

/** The source's fields with their type and, for text, the field size (a query column takes it from a source table's field of that name). */
export function reportFields(ws: Workspace, source: string): FieldInfo[] {
  const fields = sourceFields(ws, source)
  const table = ws.model.tables.find((t) => lower(t.name) === lower(source))
  const query = ws.model.queries.find((q) => lower(q.name) === lower(source))
  const tables = table ? [table] : (query?.sources ?? []).flatMap((s) => ws.model.tables.filter((t) => lower(t.name) === lower(s)))
  return fields.map((f) => {
    const field = tables.flatMap((t) => t.fields).find((x) => lower(x.name) === lower(f.name))
    const size = typeof field?.fieldSize === 'number' ? field.fieldSize : undefined
    return { name: f.name, type: f.type, ...(size !== undefined ? { size } : {}) }
  })
}

/** Column width for a field: text 140–180 by field size, Number 70, Currency 80, Date/Time 90, Yes/No 40. */
export function columnWidth(f: FieldInfo): number {
  switch (f.type) {
    case 'Number':
    case 'AutoNumber':
      return 70
    case 'Currency':
      return 80
    case 'DateTime':
      return 90
    case 'YesNo':
      return 40
    case 'LongText':
      return 180
    case 'ShortText': {
      const size = f.size ?? 255
      return size <= 30 ? 140 : size <= 60 ? 160 : 180
    }
    default:
      // a calculated query column
      return 140
  }
}

/**
 * Scales widths down by one factor so their sum is at most `target`, never below each one's `min`
 * (those held at their minimum leave the rest of the room to the others). Widths are floored, so
 * the sum never exceeds `target` unless the minimums alone do.
 */
function fitWidths(items: { w: number; min: number }[], target: number): number[] {
  const atMin = new Set<number>()
  for (;;) {
    const free = items.map((_, i) => i).filter((i) => !atMin.has(i))
    const room = target - [...atMin].reduce((a, i) => a + items[i].min, 0)
    const total = free.reduce((a, i) => a + items[i].w, 0)
    const f = total > 0 ? Math.max(0, room) / total : 0
    const tooSmall = free.filter((i) => Math.floor(items[i].w * f) < items[i].min)
    if (tooSmall.length === 0 || free.length === 0) return items.map((it, i) => (atMin.has(i) ? it.min : Math.floor(it.w * f)))
    for (const i of tooSmall) atMin.add(i)
  }
}

const usableWidth = (o: Orientation) => pageSize(o).width - 2 * PAGE_MARGIN

/** Hands out unique control ids (`ctl1`, `ctl2`…) and names (ignoring case, a number added on a clash). */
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
type Namer = ReturnType<typeof namer>

function control(ids: Namer, kind: ReportControl['kind'], name: string, rect: Rect, extra: Partial<ReportControl> = {}): ReportControl {
  return { id: ids.id(), kind, name: ids.name(name), rect, ...extra }
}

interface Column {
  field: FieldInfo
  /** Block only: the label beside the value. */
  label?: { x: number; w: number }
  x: number
  w: number
}

/** Lays the Detail columns out left to right; Block puts a label before each value. */
function layColumns(fields: FieldInfo[], widths: number[], labelW: number, block: boolean): Column[] {
  const cols: Column[] = []
  let x = 0
  for (const [i, field] of fields.entries()) {
    if (block) {
      const label = { x, w: labelW }
      x += labelW + BLOCK_LABEL.gap
      cols.push({ field, label, x, w: widths[i] })
    } else cols.push({ field, x, w: widths[i] })
    x += widths[i] + GAP
  }
  return cols
}
const rowRight = (cols: Column[]) => (cols.length === 0 ? 0 : cols[cols.length - 1].x + cols[cols.length - 1].w)

/**
 * The report the Report Wizard (or Create → Report) makes, and notes about choices made for the
 * pupil. Never throws: a missing source gives a report with no fields.
 */
export function generateReportWithNotes(opts: GenerateReportOptions, ws: Workspace): GeneratedReport {
  try {
    return generate(opts, ws)
  } catch {
    return { def: blank(String(opts?.name ?? ''), String(opts?.source ?? '')), notes: [] }
  }
}

/** `generateReportWithNotes(...).def`. */
export function generateReport(opts: GenerateReportOptions, ws: Workspace): ReportDef {
  return generateReportWithNotes(opts, ws).def
}

function blank(name: string, source: string): ReportDef {
  return {
    name,
    source,
    groups: [],
    sort: [],
    page: { orientation: 'portrait' },
    reportHeader: { height: 0, controls: [] },
    pageHeader: { height: 0, controls: [] },
    groupHeaders: [],
    detail: { height: ROW_H, controls: [] },
    groupFooters: [],
    pageFooter: { height: 0, controls: [] },
    reportFooter: { height: 0, controls: [] },
  }
}

function generate(opts: GenerateReportOptions, ws: Workspace): GeneratedReport {
  const notes: string[] = []
  const available = reportFields(ws, opts.source)
  const find = (name: unknown) => available.find((a) => lower(a.name) === lower(String(name)))
  const source = canonicalSource(ws.model, opts.source) ?? opts.source
  const block = opts.layout === 'block'

  const chosen: FieldInfo[] = []
  for (const name of opts.fields ?? []) {
    const f = find(name)
    if (f && !chosen.includes(f)) chosen.push(f)
  }

  const groupFields: FieldInfo[] = []
  let extraGroups = false
  for (const name of opts.groups ?? []) {
    const f = find(name)
    if (!f || groupFields.includes(f)) continue
    if (groupFields.length === MAX_GROUPS) extraGroups = true
    else groupFields.push(f)
  }
  if (extraGroups) notes.push(TOO_MANY_GROUPS)

  const sort: { field: string; dir: SortDir }[] = []
  let extraSorts = false
  for (const s of opts.sort ?? []) {
    const f = find(s?.field)
    if (!f || groupFields.includes(f) || sort.some((x) => x.field === f.name)) continue
    if (sort.length === MAX_SORTS) extraSorts = true
    else sort.push({ field: f.name, dir: s.dir === 'desc' ? 'desc' : 'asc' })
  }
  if (extraSorts) notes.push(TOO_MANY_SORTS)

  const detailFields = chosen.filter((f) => !groupFields.includes(f))

  // Summary rows: Sum, Avg, Min, Max (each over the fields that asked for it), then Count.
  const rows: { kind: SummaryKind; fields: FieldInfo[] }[] = []
  for (const kind of NUMERIC_KINDS) {
    const fields = detailFields.filter(
      (f) => summarisable(f.type) && (opts.summaries ?? []).some((s) => lower(String(s?.field)) === lower(f.name) && (s.kinds ?? []).includes(kind)),
    )
    if (fields.length > 0) rows.push({ kind, fields })
  }
  if ((opts.summaries ?? []).some((s) => (s?.kinds ?? []).includes('Count'))) rows.push({ kind: 'Count', fields: [] })
  const hasSummaries = rows.length > 0

  // Widths: landscape before scaling.
  let orientation: Orientation = opts.orientation === 'landscape' ? 'landscape' : 'portrait'
  let widths = detailFields.map(columnWidth)
  let labelW = BLOCK_LABEL.w
  let cols = layColumns(detailFields, widths, labelW, block)
  if (orientation === 'portrait' && rowRight(cols) > usableWidth('portrait')) {
    orientation = 'landscape'
    notes.push(LANDSCAPE_NOTE)
  }
  const usable = usableWidth(orientation)
  if (rowRight(cols) > usable) {
    const n = detailFields.length
    const fixed = (n - 1) * GAP + (block ? n * BLOCK_LABEL.gap : 0)
    // Block labels share the scaling with the values, with a lower floor.
    const items = [...widths.map((w) => ({ w, min: MIN_W })), ...(block ? [{ w: labelW * n, min: BLOCK_LABEL.min * n }] : [])]
    const fitted = fitWidths(items, usable - fixed)
    widths = fitted.slice(0, n)
    if (block) labelW = Math.floor(fitted[n] / n)
    cols = layColumns(detailFields, widths, labelW, block)
  }

  const ids = namer()
  const title = opts.title || opts.name

  // Report Header
  const reportHeader: Band = {
    height: REPORT_HEADER.height,
    controls: [
      control(ids, 'label', 'lblReportTitle', { x: 0, y: REPORT_HEADER.titleY, w: usable - REPORT_HEADER.dateW - GAP, h: REPORT_HEADER.titleH }, {
        caption: title,
        style: { ...TITLE_STYLE },
      }),
      control(ids, 'textbox', 'txtReportDate', { x: usable - REPORT_HEADER.dateW, y: REPORT_HEADER.titleY, w: REPORT_HEADER.dateW, h: REPORT_HEADER.dateH }, {
        source: '=Date()',
        style: { align: 'right' },
      }),
    ],
  }

  // Page Header
  const pageHeader: Band =
    block || cols.length === 0
      ? { height: 0, controls: [] }
      : {
          height: PAGE_HEADER.height,
          controls: [
            ...cols.map((c) =>
              control(ids, 'label', `lbl${c.field.name}`, { x: c.x, y: PAGE_HEADER.labelY, w: c.w, h: ROW_H }, { caption: c.field.name, style: { bold: true } }),
            ),
            control(ids, 'line', 'lnPageHeader', { x: 0, y: PAGE_HEADER.lineY, w: rowRight(cols), h: 0 }),
          ],
        }

  // Group Headers
  const groupHeaders: Band[] = groupFields.map((f, level) => {
    const x = GROUP_HEADER.indent * level
    const controls: ReportControl[] = []
    let boxX = x
    if (block) {
      controls.push(control(ids, 'label', `lbl${f.name}`, { x, y: GROUP_HEADER.y, w: BLOCK_LABEL.w, h: ROW_H }, { caption: f.name, style: { bold: true } }))
      boxX = x + BLOCK_LABEL.w + BLOCK_LABEL.gap
    }
    const w = Math.max(MIN_W, Math.min(columnWidth(f), usable - boxX))
    controls.push(control(ids, 'textbox', `txt${f.name}`, { x: boxX, y: GROUP_HEADER.y, w, h: ROW_H }, { source: f.name, style: { bold: true } }))
    return { height: GROUP_HEADER.height, controls }
  })

  // Detail
  const detail: Band = {
    height: ROW_H,
    controls: cols.flatMap((c) => [
      ...(c.label ? [control(ids, 'label', `lbl${c.field.name}`, { x: c.label.x, y: 0, w: c.label.w, h: ROW_H }, { caption: c.field.name })] : []),
      control(ids, 'textbox', `txt${c.field.name}`, { x: c.x, y: 0, w: c.w, h: ROW_H }, { source: c.field.name }),
    ]),
  }

  // Summaries
  const summaryBand = (prefix: string): Band => {
    const controls: ReportControl[] = []
    let y = FOOTER.top
    for (const row of rows) {
      if (row.kind === 'Count') {
        controls.push(control(ids, 'label', `lbl${prefix}Count`, { x: 0, y, w: FOOTER.labelW, h: ROW_H }, { caption: 'Count' }))
        controls.push(control(ids, 'textbox', `txt${prefix}Count`, { x: FOOTER.labelW + GAP, y, w: FOOTER.countW, h: ROW_H }, { source: '=Count(*)' }))
        y += FOOTER.pitch
        continue
      }
      const rects = row.fields.map((f) => {
        const c = cols.find((x) => x.field === f)!
        return { f, x: c.x, w: c.w }
      })
      // The label goes in the first free place in the row (the left edge, or just after a total)
      // that is inside the page; when there is none, on a line of its own above the totals.
      const free = (x: number) => x + FOOTER.labelW <= usable && rects.every((r) => x + FOOTER.labelW + GAP <= r.x || x >= r.x + r.w + GAP)
      const labelX = [0, ...rects.map((r) => r.x + r.w + GAP)].find(free)
      if (labelX === undefined) {
        controls.push(control(ids, 'label', `lbl${prefix}${row.kind}`, { x: 0, y, w: FOOTER.labelW, h: ROW_H }, { caption: row.kind }))
        y += FOOTER.pitch
      } else {
        controls.push(control(ids, 'label', `lbl${prefix}${row.kind}`, { x: labelX, y, w: FOOTER.labelW, h: ROW_H }, { caption: row.kind }))
      }
      for (const r of rects) {
        controls.push(control(ids, 'textbox', `txt${prefix}${row.kind}${r.f.name}`, { x: r.x, y, w: r.w, h: ROW_H }, { source: `=${row.kind}([${r.f.name}])` }))
      }
      y += FOOTER.pitch
    }
    return { height: y + FOOTER.bottom, controls }
  }
  const groupFooters: (Band | null)[] = groupFields.map((_, level) => (hasSummaries ? summaryBand(`Group${level + 1}`) : null))

  // Page Footer
  const pageFooter: Band = {
    height: PAGE_FOOTER.height,
    controls: [
      control(ids, 'textbox', 'txtNow', { x: 0, y: PAGE_FOOTER.y, w: PAGE_FOOTER.w, h: ROW_H }, { source: '=Now()' }),
      control(ids, 'textbox', 'txtPage', { x: usable - PAGE_FOOTER.w, y: PAGE_FOOTER.y, w: PAGE_FOOTER.w, h: ROW_H }, {
        source: '="Page " & [Page] & " of " & [Pages]',
        style: { align: 'right' },
      }),
    ],
  }

  const reportFooter: Band = hasSummaries ? summaryBand('Report') : { height: 0, controls: [] }

  const groups: ReportGroup[] = groupFields.map((f) => ({ field: f.name, dir: 'asc', header: true, footer: hasSummaries }))

  return {
    def: {
      name: opts.name,
      source,
      groups,
      sort,
      page: { orientation },
      reportHeader,
      pageHeader,
      groupHeaders,
      detail,
      groupFooters,
      pageFooter,
      reportFooter,
    },
    notes,
  }
}

