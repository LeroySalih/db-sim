// Lesson -> TaskDef compiler. A lesson's exercise becomes an ordinary task (id `lesson:<id>`) so the
// existing task sidebar, checks and progress storage run it unchanged. Pure and browser-safe.
import type { Check } from '../checks/types'
import type { DatabaseModel } from '../model/types'
import type { LessonInfo, TaskDef } from '../tasks/types'
import { resolveStart, scenarioData, startWarnings, type ScenarioData } from './scenarios'
import type { ContentError, Lesson } from './types'
import { validateCheckDetails, validateLesson, type AuthoredCheck } from './validate'

export interface CompileOptions {
  /** The unit's title, shown as the task's skill and above the lesson (defaults to the unit id). */
  unitTitle?: string
}

export type CompileResult =
  | { ok: true; task: TaskDef; criterionOf: Record<string, string>; warnings: ContentError[] }
  | { ok: false; errors: ContentError[]; warnings: ContentError[] }

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md).
const MSG = {
  noTable: (table: string) => `The table "${table}" is not in the starting database: this is fine only if the pupil creates it.`,
  noField: (table: string, field: string) => `The table "${table}" in the starting database has no field "${field}": this is fine only if the pupil adds it.`,
  noSource: (name: string) => `There is no table or saved query called "${name}" in the starting database: this is fine only if the pupil creates it.`,
  failed: (why: string) => `The lesson could not be compiled: ${why}`,
  noScenarioData: (id: string) => `The scenario "${id}" has no data.`,
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : `${path}.${key}`)

/**
 * Names a check uses that the start does not have. Only warnings: the pupil may be asked to create them.
 * No warning for a tableExists check, nor for any check on a table that a tableExists check in the same
 * lesson asks the pupil to create (`created`, lower case).
 */
function nameWarnings(c: AuthoredCheck, model: DatabaseModel, path: string, created: Set<string>): ContentError[] {
  const out: ContentError[] = []
  const table = (key: string, name: string) => {
    const t = model.tables.find((x) => same(x.name, name))
    if (!t && !created.has(name.trim().toLowerCase())) out.push({ path: join(path, key), message: MSG.noTable(name) })
    return t
  }
  const field = (t: ReturnType<typeof table>, key: string, name: string) => {
    if (t && !t.fields.some((f) => same(f.name, name))) out.push({ path: key, message: MSG.noField(t.name, name) })
  }
  const source = (key: string, name: string) => {
    if (!model.tables.some((t) => same(t.name, name)) && !model.queries.some((q) => same(q.name, name))) out.push({ path: join(path, key), message: MSG.noSource(name) })
  }
  switch (c.kind) {
    case 'tableExists':
      break // the pupil creates it
    case 'recordCount':
    case 'noInvalidData':
      table('table', c.table)
      break
    case 'field':
    case 'validationRule':
      field(table('table', c.table), join(path, 'field'), c.field)
      break
    case 'primaryKey': {
      const t = table('table', c.table)
      c.fields.forEach((f, i) => field(t, join(join(path, 'fields'), i), f))
      break
    }
    case 'record': {
      const t = table('table', c.table)
      for (const f of Object.keys(c.match)) field(t, join(join(path, 'match'), f), f)
      break
    }
    case 'relationship':
      field(table('oneTable', c.oneTable), join(path, 'oneField'), c.oneField)
      field(table('manyTable', c.manyTable), join(path, 'manyField'), c.manyField)
      break
    case 'form':
      source('source', c.source)
      if (c.records) table('records.table', c.records.table)
      break
    case 'report':
      source('source', c.source)
      break
    case 'query':
    case 'queryStructure':
      break // the pupil saves the query
  }
  return out
}

/** The runnable check: the compiler's id, and for query/report result checks the scenario's model and data. */
function fill(c: AuthoredCheck, id: string, model: DatabaseModel, data: ScenarioData): Check {
  const ref = () => ({ referenceModel: structuredClone(model), visible: structuredClone(data.visible), hidden: structuredClone(data.hidden) })
  if (c.kind === 'query') return { ...structuredClone(c), id, ...ref() }
  if (c.kind === 'report' && c.result) return { ...structuredClone(c), id, result: { ...ref(), totals: structuredClone(c.result.totals) } }
  return { ...structuredClone(c), id } as Check
}

/**
 * Compiles a lesson into a TaskDef: id `lesson:<id>`, number = order, skill = unit title, no plain-text
 * instructions (the sidebar shows the lesson body), the lesson's hints, the resolved start snapshot and
 * every criterion's checks flattened with ids `<criterionId>/<n>` (n from 1). `criterionOf` maps each
 * check id back to its criterion. Every check is validated in depth; names the start lacks are warnings.
 * Never throws and never mutates the lesson.
 */
export function compileLesson(input: Lesson, opts: CompileOptions = {}): CompileResult {
  try {
    const structural = validateLesson(input)
    if (!structural.ok) return { ok: false, errors: structural.errors, warnings: [] }
    const lesson = structural.value
    const errors: ContentError[] = []
    const warnings: ContentError[] = []

    const start = resolveStart(lesson.exercise.start)
    if (!start.ok) errors.push(...start.errors.map((e) => ({ path: e.path ? `exercise.start.${e.path}` : 'exercise.start', message: e.message })))
    const data = scenarioData(lesson.exercise.start.scenario)

    if (start.ok) {
      warnings.push(...startWarnings(lesson.exercise.start).map((w) => ({ path: `exercise.start.${w.path}`, message: w.message })))
      if (!data) errors.push({ path: 'exercise.start.scenario', message: MSG.noScenarioData(lesson.exercise.start.scenario) })
    }

    // Validate every check first, so warnings can see which tables the lesson creates.
    const valid: { criterion: number; path: string; id: string; check: AuthoredCheck }[] = []
    lesson.exercise.successCriteria.forEach((cr, ci) => {
      if ('selfCheck' in cr) return
      cr.checks.forEach((raw, i) => {
        const path = `exercise.successCriteria[${ci}].checks[${i}]`
        const r = validateCheckDetails(raw, path)
        if (!r.ok) return errors.push(...r.errors)
        valid.push({ criterion: ci, path, id: `${cr.id}/${i + 1}`, check: r.value })
      })
    })
    const created = new Set(valid.flatMap((v) => (v.check.kind === 'tableExists' ? [v.check.table.trim().toLowerCase()] : [])))

    const checks: Check[] = []
    const criterionOf: Record<string, string> = {}
    const criteria: LessonInfo['criteria'] = lesson.exercise.successCriteria.map((cr, ci) => {
      if ('selfCheck' in cr) return { id: cr.id, text: cr.text, selfCheck: true as const, checkIds: [] }
      const mine = valid.filter((v) => v.criterion === ci)
      for (const v of mine) {
        criterionOf[v.id] = cr.id
        if (start.ok && data) {
          warnings.push(...nameWarnings(v.check, start.value.model, v.path, created))
          checks.push(fill(v.check, v.id, start.value.model, data))
        }
      }
      return { id: cr.id, text: cr.text, checkIds: mine.map((v) => v.id) }
    })
    if (errors.length || !start.ok) return { ok: false, errors, warnings }

    const unitTitle = opts.unitTitle ?? lesson.unitId
    const task: TaskDef = {
      id: `lesson:${lesson.id}`,
      number: lesson.order,
      title: lesson.title,
      skill: unitTitle,
      instructions: [],
      hints: [...lesson.hints],
      start: start.value,
      checks,
      lesson: { unitId: lesson.unitId, unitTitle, bodyHtml: lesson.bodyHtml, criteria },
      ...(lesson.walkthrough?.length ? { tour: structuredClone(lesson.walkthrough) } : {}),
    }
    return { ok: true, task, criterionOf, warnings }
  } catch (e) {
    return { ok: false, errors: [{ path: '', message: MSG.failed(e instanceof Error ? e.message : String(e)) }], warnings: [] }
  }
}
