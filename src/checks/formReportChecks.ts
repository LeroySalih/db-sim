// Form and report checks (Plan 4 Task 11; spec 2026-12-02-forms-reports-design §5.5).
//
// Structural rules inspect the pupil's SAVED form or report definition. The check names a form or
// report exactly when the task names one; otherwise every form/report whose Record Source is the
// required source is tried, and the check passes if any of them passes (the feedback is for the one
// that got furthest through the rules). Nothing saved on the source is a 'fail' with a specific
// message.
//
// Result rules build the pupil's report with the report engine (src/reports/build.ts) on fresh
// databases made from the task's reference model with the visible AND the hidden data, and compare
// each total's printed value with the task's reference SQL (numerically, with a small tolerance, so
// £ signs and decimal places don't matter). A typed-in number is right on the visible data at most,
// so it fails on the hidden data. A total is found by its band and its Control Source (`=Sum([Price])`,
// `=sum(Price)`...), never by its name.
//
// Discipline (as the query checks): a problem the pupil can see in their design is a 'fail'; a report
// that won't build because of a missing source or field fails with the build message; anything that
// may be a simulator or task-authoring problem is 'unsure'. Pure: inputs are never changed, and every
// database opened here is closed.
import { ParseError, type Expr } from '../dialect/ast'
import { parseExpression } from '../dialect/parser'
import { AccessDb } from '../engine/database'
import type { Band, CellValue, DatabaseModel, Dataset, FormControl, FormDef, ReportControl, ReportDef } from '../model/types'
import { formsOf, reportsOf } from '../model/types'
import { buildReport, REPORT_FAILED } from '../reports/build'
import { widerThanPage } from '../reports/paginate'
import type { PlacedBand, RenderedReport } from '../reports/types'
import { newWorkspace } from '../workspace/workspace'
import type { Misconception, QueryOutcome } from './queryChecks'
import type { AggregateFn, FormCheck, ReportCheck, ReportTotal, TotalBand } from './types'

// ---- drafted wording (docs/superpowers/plans/ui-wording-for-review.md) ----

export const NO_FORM = (source: string) => `There is no form based on ${source} yet. Create one with the Form Wizard.`
export const NO_REPORT = (source: string) => `There is no report based on ${source} yet. Create one with the Report Wizard.`
export const REPORT_WORKS_ONLY_ON_VISIBLE =
  "Your report's totals are right for this data, but not for other data. Check each total is worked out by Access, for example =Sum([Price]), and not typed in."
/** A real =Count([X]) that is right on the visible data only: X is missing in some hidden records. */
export const COUNT_OF_FIELD_MISSES_NULLS = (field: string) =>
  `=Count([${field}]) counts only the records that have a ${field}, so it gives the wrong number when a ${field} is missing. To count every record, use =Count(*).`
/** Any other real total (worked out by Access) that is right on the visible data only. */
export const TOTAL_WRONG_ON_OTHER_DATA = (band: string, wanted: string) =>
  `The ${band} works out a total, but it gives the wrong answer on other data. Check its Control Source: it should show ${wanted}.`

export const MISCONCEPTIONS = {
  typedTotal: {
    id: 'typed-total',
    message: 'A number typed into a report stays the same when the data changes. Use a calculated text box such as =Sum([Price]) so Access works the total out.',
  },
  totalInWrongBand: {
    id: 'total-in-wrong-band',
    message:
      'A total works out the rows of the section it is in (in the Detail section, just one record). Put a total for each group in the Group Footer and a total for the whole report in the Report Footer.',
  },
  groupWithoutHeader: {
    id: 'group-without-header',
    message: "A group needs a Group Header to show which group the records below it belong to. In Group, Sort, and Total, choose 'with a header section'.",
  },
  noSortAfterGroup: {
    id: 'no-sort-after-group',
    message: 'Grouping puts the groups in order, but not the records inside each group. Add a sort under the group in Group, Sort, and Total.',
  },
} as const

const pass = (message: string): QueryOutcome => ({ status: 'pass', message })
const fail = (message: string, misconceptions?: Misconception[]): QueryOutcome => ({ status: 'fail', message, ...(misconceptions?.length ? { misconceptions } : {}) })
const unsure = (message: string): QueryOutcome => ({ status: 'unsure', message })

const lower = (s: string) => s.toLowerCase()
const same = (a: string, b: string) => lower(a) === lower(b)
const contains = (text: string | undefined, part: string) => text !== undefined && lower(text).includes(lower(part.trim()))
/** An expression compared loosely: case, spaces and a leading = ignored. */
const squash = (s: string) => lower(s).replace(/\s+/g, '').replace(/^=/, '')
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const dirName = (d: 'asc' | 'desc') => (d === 'asc' ? 'Ascending' : 'Descending')
const couldNotCheck = (why: string) => unsure(`Couldn't check this report: ${why}`)

/** A rule's verdict: null when it holds. */
type Rule<D> = (def: D) => QueryOutcome | null

/**
 * Tries each candidate against the rules in order. Passes with the first candidate that passes;
 * otherwise fails with the outcome of the candidate that got furthest (the first such, on a tie).
 */
async function bestOf<D>(candidates: D[], rules: Rule<D>[], extra: (d: D) => Promise<QueryOutcome | null>, passed: (d: D) => string): Promise<QueryOutcome> {
  let best: { score: number; outcome: QueryOutcome } | null = null
  for (const d of candidates) {
    let score = 0
    let outcome: QueryOutcome | null = null
    for (const rule of rules) {
      outcome = rule(d)
      if (outcome) break
      score++
    }
    if (!outcome) {
      outcome = await extra(d)
      if (!outcome || outcome.status === 'pass') return pass(passed(d))
      score++
      // Unsure beats a fail on another candidate: this one may well be right.
      if (outcome.status === 'unsure') score += 0.5
    }
    if (!best || score > best.score) best = { score, outcome }
  }
  return best!.outcome
}

// ---- forms ----

const SECTIONS = ['header', 'detail', 'footer'] as const
const SECTION_NAMES = { header: 'Form Header', detail: 'Detail', footer: 'Form Footer' } as const
const KIND_NAMES = { label: 'a label', textbox: 'a text box', checkbox: 'a check box', combobox: 'a combo box' } as const
const isBound = (c: FormControl) => c.kind !== 'label' && c.source !== undefined && c.source.trim() !== '' && !c.source.trim().startsWith('=')

/** Bound controls in tab/position order: header, detail, footer; then top to bottom, left to right. */
function boundInOrder(f: FormDef): FormControl[] {
  return SECTIONS.flatMap((s) =>
    [...(f[s]?.controls ?? [])].filter(isBound).sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x),
  )
}
const allFormControls = (f: FormDef): FormControl[] => SECTIONS.flatMap((s) => f[s]?.controls ?? [])
const boundTo = (f: FormDef, field: string) => allFormControls(f).filter((c) => isBound(c) && same(c.source!.trim(), field))

function formRules(c: FormCheck): Rule<FormDef>[] {
  const rules: Rule<FormDef>[] = []
  if (c.fields) {
    const want = c.fields
    rules.push((f) => {
      const missing = want.find((w) => boundTo(f, w).length === 0)
      if (missing !== undefined) return fail(`The form ${f.name} has no control for the ${missing} field.`)
      const order = boundInOrder(f)
        .map((x) => x.source!.trim())
        .filter((s) => want.some((w) => same(w, s)))
      // First appearance of each wanted field, in form order.
      const seen: string[] = []
      for (const s of order) if (!seen.some((x) => same(x, s))) seen.push(s)
      const ok = seen.length === want.length && seen.every((s, i) => same(s, want[i]))
      return ok ? null : fail(`On the form ${f.name} the fields should be in this order: ${want.join(', ')}.`)
    })
  }
  if (c.controlKinds) {
    for (const [field, kind] of Object.entries(c.controlKinds)) {
      rules.push((f) => {
        const bound = boundTo(f, field)
        if (bound.length === 0) return fail(`The form ${f.name} has no control for the ${field} field.`)
        return bound.some((x) => x.kind === kind) ? null : fail(`On the form ${f.name}, ${field} should be ${KIND_NAMES[kind]}.`)
      })
    }
  }
  for (const cap of c.captions ?? []) {
    rules.push((f) => {
      const sections = cap.section ? [cap.section] : SECTIONS
      const found = sections.some((s) => (f[s]?.controls ?? []).some((x) => x.kind === 'label' && contains(x.caption, cap.text)))
      if (found) return null
      const where = cap.section ? `The ${SECTION_NAMES[cap.section]} of ${f.name}` : `The form ${f.name}`
      return fail(`${where} has no label saying "${cap.text}".`)
    })
  }
  for (const ex of c.expressions ?? []) {
    rules.push((f) => {
      const sections = ex.section ? [ex.section] : SECTIONS
      const want = ex.anyOf.map(squash)
      const found = sections.some((s) => (f[s]?.controls ?? []).some((x) => x.kind === 'textbox' && x.source !== undefined && want.includes(squash(x.source))))
      if (found) return null
      const where = ex.section ? `the ${SECTION_NAMES[ex.section]} of ${f.name}` : `the form ${f.name}`
      return fail(`There is no text box in ${where} whose Control Source is ${ex.anyOf.join(' or ')}.`)
    })
  }
  if (c.defaultView) {
    const view = c.defaultView
    rules.push((f) => {
      if (f.defaultView === view) return null
      return fail(
        view === 'single'
          ? `The form ${f.name} should show one record at a time (Default View: Single Form). Use the Columnar layout.`
          : `The form ${f.name} should show many records at once (Default View: Continuous Forms). Use the Tabular layout.`,
      )
    })
  }
  for (const st of c.style ?? []) {
    rules.push((f) => {
      const bound = boundTo(f, st.field)
      const labels = allFormControls(f).filter((x) => x.kind === 'label' && contains(x.caption, st.field))
      const targets = bound.length ? bound : labels
      const name = bound.length ? st.field : `"${st.field}"`
      if (targets.length === 0) return fail(`The form ${f.name} has no control for ${name}.`)
      const problems = targets.map((x) => {
        const s = x.style ?? {}
        if (st.bold && !s.bold) return `On the form ${f.name}, ${name} should be bold.`
        if (st.minFontSize !== undefined && (s.fontSize ?? 0) < st.minFontSize)
          return `On the form ${f.name}, make ${name} at least ${st.minFontSize} point: its Font Size is ${s.fontSize === undefined ? 'not set' : s.fontSize}.`
        if (st.align && (s.align ?? 'left') !== st.align) return `On the form ${f.name}, ${name} should be ${st.align === 'center' ? 'centred' : `${st.align}-aligned`}.`
        return null
      })
      if (problems.some((p) => p === null)) return null
      return fail(problems[0]!)
    })
  }
  return rules
}

/**
 * The structural part of a form check. The `records` part is checked by runChecks against the
 * pupil's data (like a `record` check) once this passes.
 */
export async function checkFormStructure(model: DatabaseModel, c: FormCheck): Promise<QueryOutcome> {
  const forms = formsOf(model)
  let candidates: FormDef[]
  if (c.form !== undefined) {
    const named = forms.find((f) => same(f.name, c.form!))
    if (!named) return fail(`There's no saved form called '${c.form}'.`)
    if (!same(named.source, c.source)) return fail(`The form ${named.name} is based on ${named.source}. It should be based on ${c.source}.`)
    candidates = [named]
  } else {
    candidates = forms.filter((f) => same(f.source, c.source))
    if (candidates.length === 0) return fail(NO_FORM(c.source))
  }
  return bestOf(candidates, formRules(c), async () => null, (f) => `The form ${f.name} is set up correctly.`)
}

// ---- reports: reading control sources ----

const AGGREGATE_NAMES: Record<string, AggregateFn> = { sum: 'Sum', avg: 'Avg', count: 'Count', min: 'Min', max: 'Max' }

/** fn(arg) when a text box's Control Source is exactly one total: `=Sum([Price])`, `=count(*)`. */
function totalOf(c: ReportControl): { fn: AggregateFn; field?: string } | null {
  if (c.kind !== 'textbox') return null
  const src = (c.source ?? '').trim()
  if (!src.startsWith('=')) return null
  let e: Expr
  try {
    e = parseExpression(src.slice(1), { aggregates: true })
  } catch (err) {
    if (err instanceof ParseError) return null
    throw err
  }
  if (e.k !== 'call' || e.args.length !== 1) return null
  const fn = AGGREGATE_NAMES[lower(e.name)]
  if (!fn) return null
  const arg = e.args[0]
  return arg.k === 'ref' ? { fn, field: arg.name } : { fn }
}

const matchesTotal = (c: ReportControl, want: { fn: AggregateFn; field?: string }) => {
  const t = totalOf(c)
  if (!t || t.fn !== want.fn) return false
  return want.field === undefined || (t.field !== undefined && same(t.field, want.field))
}

const NUMBER_TEXT = /^\(?-?£?-?\s*\d[\d,]*(\.\d+)?\)?$|^\(?-?£?-?\s*\.\d+\)?$/

/** The number a printed text shows (£, thousands commas, brackets for negatives), or null. */
export function printedNumber(text: string): number | null {
  const t = text.trim()
  if (!NUMBER_TEXT.test(t)) return null
  const negative = t.startsWith('(') || t.includes('-')
  const n = Number(t.replace(/[()£,\s-]/g, ''))
  return Number.isFinite(n) ? (negative ? -n : n) : null
}

/** A number typed straight into a label or text box (`48.47`, `£48.47`, `=48.47`, `="48.47"`). */
function isTypedNumber(c: ReportControl): boolean {
  if (c.kind === 'label') return printedNumber(c.caption ?? '') !== null
  if (c.kind !== 'textbox') return false
  const src = (c.source ?? '').trim()
  if (!src.startsWith('=')) return false
  const body = src.slice(1).trim().replace(/^"(.*)"$/, '$1')
  return printedNumber(body) !== null
}

const shown = (b: Band | null | undefined): b is Band => b !== null && b !== undefined && b.height > 0

function bandOf(def: ReportDef, band: TotalBand): Band | null {
  if (band === 'reportFooter') return shown(def.reportFooter) ? def.reportFooter : null
  const g = def.groups[band.groupFooter]
  const b = def.groupFooters[band.groupFooter]
  return g && g.footer && shown(b) ? b : null
}

/** Every band of a report with an identity, for finding a total in the wrong place. */
function allBands(def: ReportDef): { key: string; band: Band }[] {
  const out: { key: string; band: Band }[] = [
    { key: 'reportHeader', band: def.reportHeader },
    { key: 'pageHeader', band: def.pageHeader },
    ...def.groupHeaders.map((band, i) => ({ key: `gh${i}`, band: band! })),
    { key: 'detail', band: def.detail },
    ...def.groupFooters.map((band, i) => ({ key: `gf${i}`, band: band! })),
    { key: 'pageFooter', band: def.pageFooter },
    { key: 'reportFooter', band: def.reportFooter },
  ]
  return out.filter((x) => x.band !== null && x.band !== undefined)
}
const FOOTERS = /^(reportFooter|gf\d+)$/
const allReportControls = (def: ReportDef) => allBands(def).flatMap((b) => b.band.controls)

const FN_WORDS: Record<AggregateFn, string> = { Sum: 'Sum', Avg: 'Average', Count: 'Count', Min: 'Minimum', Max: 'Maximum' }
function wantedTotal(fn: AggregateFn, field?: string): string {
  if (fn === 'Count') return field === undefined ? 'a Count of the records' : `a Count of ${field}`
  return `the ${FN_WORDS[fn]} of ${field ?? 'the values'}`
}
function bandName(c: ReportCheck, def: ReportDef | null, band: TotalBand): string {
  if (band === 'reportFooter') return 'Report Footer'
  const field = c.groupBy?.[band.groupFooter]?.field ?? def?.groups[band.groupFooter]?.field
  return field === undefined ? `Group Footer ${band.groupFooter + 1}` : `Group Footer for ${field}`
}

/** Fails a missing total, explaining a typed number or a total in another section when there is one. */
function missingTotal(c: ReportCheck, def: ReportDef, want: { band: TotalBand; fn: AggregateFn; field?: string }): QueryOutcome {
  const message = `The ${bandName(c, def, want.band)} should show ${wantedTotal(want.fn, want.field)}.`
  const band = bandOf(def, want.band)
  if (band && band.controls.some(isTypedNumber)) return fail(message, [MISCONCEPTIONS.typedTotal])
  // A total in another footer is a real total of other rows; in a header, the Detail or a page
  // section it is in the wrong place.
  const elsewhere = allBands(def).some((b) => !FOOTERS.test(b.key) && b.band.controls.some((x) => matchesTotal(x, want)))
  if (elsewhere) return fail(message, [MISCONCEPTIONS.totalInWrongBand])
  return fail(message)
}

// ---- reports: structural rules ----

function reportRules(c: ReportCheck): Rule<ReportDef>[] {
  const rules: Rule<ReportDef>[] = []
  for (const [i, g] of (c.groupBy ?? []).entries()) {
    rules.push((def) => {
      const has = def.groups[i]
      if (!has || !same(has.field, g.field)) {
        const at = def.groups.findIndex((x) => same(x.field, g.field))
        if (at >= 0) return fail(`In ${def.name}, ${g.field} should be grouping level ${i + 1}.`)
        return fail(`The report ${def.name} has no group on ${g.field}. Add one in Group, Sort, and Total.`)
      }
      if (g.dir && has.dir !== g.dir) return fail(`The ${g.field} group of ${def.name} should be sorted ${dirName(g.dir)}.`)
      if (g.header && (!has.header || !shown(def.groupHeaders[i]))) {
        return fail(`The ${g.field} group of ${def.name} should have a Group Header.`, [MISCONCEPTIONS.groupWithoutHeader])
      }
      if (g.footer && (!has.footer || !shown(def.groupFooters[i]))) return fail(`The ${g.field} group of ${def.name} should have a Group Footer.`)
      return null
    })
  }
  if (c.sortedBy) {
    const want = c.sortedBy
    rules.push((def) => {
      const ok = def.sort.length === want.length && want.every((w, i) => same(def.sort[i].field, w.field) && def.sort[i].dir === w.dir)
      if (ok) return null
      const wanted = want.map((s) => `${s.field} (${dirName(s.dir)})`).join(', then ')
      if (def.groups.length > 0) {
        // Grouped, but a wanted sort field is not sorted on at all (and is not itself a group).
        const unsorted = want.some((w) => !def.sort.some((s) => same(s.field, w.field)) && !def.groups.some((g) => same(g.field, w.field)))
        return fail(`Inside each group, ${def.name} should be sorted by ${wanted}. Add a sort in Group, Sort, and Total.`, unsorted ? [MISCONCEPTIONS.noSortAfterGroup] : [])
      }
      return fail(`The report ${def.name} should be sorted by ${wanted}. Add a sort in Group, Sort, and Total.`)
    })
  }
  if (c.titleText !== undefined) {
    const text = c.titleText
    rules.push((def) =>
      shown(def.reportHeader) && def.reportHeader.controls.some((x) => x.kind === 'label' && contains(x.caption, text))
        ? null
        : fail(`The Report Header of ${def.name} has no title saying "${text}".`),
    )
  }
  for (const a of c.aggregates ?? []) {
    rules.push((def) => (bandOf(def, a.band)?.controls.some((x) => matchesTotal(x, a)) ? null : missingTotal(c, def, a)))
  }
  for (const calc of c.calculated ?? []) {
    rules.push((def) =>
      allReportControls(def).some((x) => x.kind === 'label' && contains(x.caption, calc.label)) ? null : fail(`${def.name} has no label saying "${calc.label}".`),
    )
  }
  if (c.orientation) {
    const o = c.orientation
    const word = o === 'portrait' ? 'Portrait' : 'Landscape'
    rules.push((def) => (def.page.orientation === o ? null : fail(`The report ${def.name} should be ${lower(word)}. Choose ${word} on the Page Setup tab.`)))
  }
  if (c.pageFooter) {
    const pf = c.pageFooter
    const pageBands = (def: ReportDef) => [def.pageHeader, def.pageFooter].filter(shown).flatMap((b) => b.controls)
    for (const text of pf.texts ?? []) {
      rules.push((def) =>
        shown(def.pageFooter) && def.pageFooter.controls.some((x) => x.kind !== 'line' && (contains(x.caption, text) || contains(x.source, text)))
          ? null
          : fail(`The Page Footer of ${def.name} has nothing saying "${text}".`),
      )
    }
    if (pf.noDate) {
      rules.push((def) =>
        allReportControls(def).some((x) => x.source !== undefined && /\b(date|now)\s*\(/i.test(x.source))
          ? fail(`${def.name} still prints the date. Click that text box in Design View and delete it.`)
          : null,
      )
    }
    if (pf.noPageNumbers) {
      rules.push((def) =>
        pageBands(def).some((x) => x.source !== undefined && /\[pages?\]/i.test(x.source))
          ? fail(`${def.name} still prints page numbers in its Page Header or Footer. Click that text box in Design View and delete it.`)
          : null,
      )
    }
  }
  if (c.fitsPage) {
    rules.push((def) =>
      widerThanPage(
        allReportControls(def).map((x) => x.rect),
        def.page.orientation,
      )
        ? fail(`Some controls on ${def.name} go past the right edge of the page. Make them narrower or move them left so the report fits the page.`)
        : null,
    )
  }
  return rules
}

// ---- reports: result rules ----

const KEY_MARK = (level: number) => `__check_key_${level}`
const CALC_MARK = (calc: number, id: string) => `__check_calc_${calc}_${id}`
const MARK_RECT = { x: 0, y: 0, w: 1, h: 1 }

/**
 * A copy of the pupil's report with hidden text boxes the checker reads: each Group Footer gets the
 * values of its group fields (so a footer is matched to its group by the engine's own grouping), and
 * the Detail gets the wanted calculation beside each calculated text box, formatted the same way.
 */
function marked(def: ReportDef, c: ReportCheck): ReportDef {
  const m = structuredClone(def)
  m.groupFooters = m.groupFooters.map((b, level) => {
    if (!b) return b
    const keys: ReportControl[] = m.groups.slice(0, level + 1).map((g, l) => ({ id: KEY_MARK(l), kind: 'textbox', name: KEY_MARK(l), source: g.field, rect: { ...MARK_RECT } }))
    return { ...b, controls: [...b.controls, ...keys] }
  })
  const calcs: ReportControl[] = []
  for (const [k, calc] of (c.calculated ?? []).entries()) {
    for (const x of def.detail.controls) {
      if (x.kind !== 'textbox' || !(x.source ?? '').trim().startsWith('=')) continue
      calcs.push({ id: CALC_MARK(k, x.id), kind: 'textbox', name: CALC_MARK(k, x.id), source: calc.expression, rect: { ...MARK_RECT }, style: { ...(x.style ?? {}) } })
    }
  }
  m.detail = { ...m.detail, controls: [...m.detail.controls, ...calcs] }
  return m
}

const placedBands = (r: RenderedReport): PlacedBand[] => r.pages.flatMap((p) => p.bands)
const textOf = (b: PlacedBand, id: string) => b.controls.find((x) => x.id === id)?.text

/** The model a pupil's report is built on: the task's tables and queries, plus the pupil's other queries. */
function buildModel(c: NonNullable<ReportCheck['result']>, pupil: DatabaseModel): DatabaseModel {
  const own = c.referenceModel.queries
  const extra = pupil.queries.filter((q) => !own.some((r) => same(r.name, q.name)))
  return { ...structuredClone(c.referenceModel), queries: [...structuredClone(own), ...structuredClone(extra)], forms: [], reports: [] }
}

async function expectedValue(model: DatabaseModel, data: Dataset, sql: string): Promise<{ ok: true; value: CellValue } | { ok: false; message: string }> {
  let db: AccessDb | undefined
  try {
    db = await AccessDb.create(model, data)
    const rs = db.exec(sql)
    return { ok: true, value: rs.rows[0]?.[0] ?? null }
  } catch (e) {
    return { ok: false, message: errorText(e) }
  } finally {
    db?.close()
  }
}

const shownNumber = (n: number, decimals: boolean) => (decimals ? n.toFixed(2) : String(n))
const TOLERANCE = 0.005

/** Values printed for one total: the band instances (matched to the group by groupKey) and the pupil's matching text boxes in them. */
function printedTotals(report: RenderedReport, t: ReportTotal, controlIds: string[]): string[] | 'no-group' {
  const kind = t.band === 'reportFooter' ? 'reportFooter' : 'groupFooter'
  const level = t.band === 'reportFooter' ? undefined : t.band.groupFooter
  let bands = placedBands(report).filter((b) => b.kind === kind && b.level === level)
  if (level !== undefined && t.groupKey !== undefined) {
    const key = t.groupKey
    bands = bands.filter((b) => same((textOf(b, KEY_MARK(level)) ?? '').trim(), key.trim()))
    if (bands.length === 0) return 'no-group'
  }
  return bands.flatMap((b) => controlIds.map((id) => textOf(b, id)).filter((x): x is string => x !== undefined))
}

async function checkResult(c: ReportCheck, pupil: DatabaseModel, def: ReportDef): Promise<QueryOutcome | null> {
  const r = c.result
  if (!r) return null
  const model = buildModel(r, pupil)
  const withMarks = marked(def, c)

  // Which of the pupil's controls stand for each total: real totals first, else typed numbers.
  const plan = r.totals.map((t) => {
    const band = bandOf(def, t.band)
    const real = (band?.controls ?? []).filter((x) => matchesTotal(x, t))
    if (real.length) return { t, ids: real.map((x) => x.id), typed: false }
    const typed = (band?.controls ?? []).filter(isTypedNumber)
    return { t, ids: typed.map((x) => x.id), typed: true }
  })
  for (const p of plan) {
    if (p.ids.length === 0) return missingTotal(c, def, p.t)
  }

  for (const [data, visible] of [
    [r.visible, true],
    [r.hidden, false],
  ] as const) {
    let built
    try {
      built = await buildReport(newWorkspace(structuredClone(model), structuredClone(data)), withMarks, {})
    } catch (e) {
      return couldNotCheck(errorText(e))
    }
    if (!built.ok) return built.message === REPORT_FAILED ? couldNotCheck(built.message) : fail(built.message)
    const report = built.report

    for (const p of plan) {
      const expected = await expectedValue(model, data, p.t.referenceSql)
      if (!expected.ok) return couldNotCheck(expected.message)
      const texts = printedTotals(report, p.t, p.ids)
      if (texts === 'no-group') return couldNotCheck(`the data has no group '${p.t.groupKey}'.`)
      if (texts.length === 0) return couldNotCheck('the total was not printed.')
      const want = expected.value === null ? null : Number(expected.value)
      if (want !== null && !Number.isFinite(want)) return couldNotCheck(`the expected value '${String(expected.value)}' is not a number.`)
      const right = (text: string) => {
        if (want === null) return text.trim() === ''
        const got = printedNumber(text)
        return got !== null && Math.abs(got - want) <= TOLERANCE
      }
      if (texts.some(right)) continue
      if (!visible) {
        if (p.typed) return fail(REPORT_WORKS_ONLY_ON_VISIBLE, [MISCONCEPTIONS.typedTotal])
        // A real total (not typed in) that is wrong only on the hidden data: say what it does.
        const mine = (bandOf(def, p.t.band)?.controls ?? []).filter((x) => p.ids.includes(x.id)).map(totalOf)
        const countOf = p.t.fn === 'Count' ? mine.find((x) => x?.fn === 'Count' && x.field !== undefined) : undefined
        if (countOf?.field !== undefined) return fail(COUNT_OF_FIELD_MISSES_NULLS(countOf.field))
        return fail(TOTAL_WRONG_ON_OTHER_DATA(bandName(c, def, p.t.band), wantedTotal(p.t.fn, p.t.field)))
      }
      if (p.typed) return missingTotal(c, def, p.t)
      const text = texts[0]
      if (text === '#Error') {
        const why = report.warnings.find((w) => w !== '' && !/wider than the page|taller than the page/.test(w))
        return fail(`The ${bandName(c, def, p.t.band)} shows #Error instead of ${wantedTotal(p.t.fn, p.t.field)}.${why ? ` ${why}` : ''}`)
      }
      const got = printedNumber(text)
      if (got === null) return fail(`The ${bandName(c, def, p.t.band)} shows "${text}" instead of ${wantedTotal(p.t.fn, p.t.field)}.`)
      const decimals = want === null || !Number.isInteger(want) || !Number.isInteger(got)
      const shouldBe = want === null ? 'empty' : shownNumber(want, decimals)
      const where =
        p.t.band === 'reportFooter'
          ? `The ${p.t.fn === 'Count' ? 'Count' : 'total'} in the Report Footer`
          : `The total for ${c.groupBy?.[p.t.band.groupFooter]?.field ?? def.groups[p.t.band.groupFooter].field} '${p.t.groupKey}'`
      return fail(`${where} should be ${shouldBe} but your report shows ${shownNumber(got, decimals)}.`)
    }

    for (const [k, calc] of (c.calculated ?? []).entries()) {
      const detail = placedBands(report).filter((b) => b.kind === 'detail')
      if (detail.length === 0) continue // no rows: nothing to compare on this dataset
      const candidates = def.detail.controls.filter((x) => x.kind === 'textbox' && (x.source ?? '').trim().startsWith('='))
      const matching = candidates.some((x) => detail.every((b) => textOf(b, x.id) !== '#Error' && textOf(b, x.id) === textOf(b, CALC_MARK(k, x.id))))
      if (!matching) {
        const message = `The Detail section of ${def.name} has no text box showing ${calc.expression}.`
        return visible ? fail(message) : fail(`The calculated text box on ${def.name} is right for this data, but not for other data. Check it shows ${calc.expression}.`)
      }
    }
  }
  return null
}

export async function checkReport(model: DatabaseModel, c: ReportCheck): Promise<QueryOutcome> {
  const reports = reportsOf(model)
  let candidates: ReportDef[]
  if (c.report !== undefined) {
    const named = reports.find((r) => same(r.name, c.report!))
    if (!named) return fail(`There's no saved report called '${c.report}'.`)
    if (!same(named.source, c.source)) return fail(`The report ${named.name} is based on ${named.source}. It should be based on ${c.source}.`)
    candidates = [named]
  } else {
    candidates = reports.filter((r) => same(r.source, c.source))
    if (candidates.length === 0) return fail(NO_REPORT(c.source))
  }
  const structural = reportRules(c)
  const hasStructure = structural.length > 0
  return bestOf(
    candidates,
    structural,
    (def) => checkResult(c, model, def),
    (def) => (c.result && c.result.totals.length > 0 && !hasStructure ? `The totals on ${def.name} are right.` : `The report ${def.name} is set up correctly.`),
  )
}
