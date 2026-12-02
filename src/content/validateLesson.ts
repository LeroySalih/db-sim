// Dry-run validation of a lesson (validate_lesson in the authoring tools). A lesson can be published
// only when this reports no problems: every check is well-formed, every checked criterion FAILS at the
// start, PASSES with the teacher's model answer, nothing is "unsure", and every reference SQL runs on
// the scenario's visible and hidden data. Pure and browser-safe (sql.js); never throws.
// (Task 1's structural validator in validate.ts is also called validateLesson; this one is checkLesson.)
import { runChecks } from '../checks/runChecks'
import type { Check, CheckResult, CheckStatus } from '../checks/types'
import { AccessDb } from '../engine/database'
import type { DatabaseModel, Dataset } from '../model/types'
import type { LessonInfo } from '../tasks/types'
import { compileLesson, type CompileOptions } from './compile'
import type { ContentError, Lesson } from './types'

export interface ValidationReport {
  ok: boolean
  /** Everything that stops the lesson being published, in plain English. */
  problems: string[]
  /** Each criterion decided by checks, run on the starting database (each must be 'fail'). */
  atStart: { criterionId: string; status: CheckStatus }[]
  /** Each criterion decided by checks, run on the model answer (each must be 'pass'); absent without one. */
  withExample?: { criterionId: string; status: CheckStatus; message: string }[]
  /** Not problems: names a check uses that the starting database lacks (fine if the pupil creates them). */
  warnings: string[]
}

export interface CheckLessonOptions extends CompileOptions {
  /** A model answer to try instead of the lesson's stored `exercise.example`. */
  example?: { model: DatabaseModel; data: Dataset }
}

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md).
const MSG = {
  noCriteria: 'Add at least one success criterion with checks: with only self-check criteria the exercise can never be marked.',
  alreadyPasses: (id: string) => `Criterion "${id}" already passes before the pupil does anything: change its checks or the starting database so that it fails at the start.`,
  unsureAtStart: (label: string, message: string) => `${label} can't be checked at the start: ${message}`,
  noExample: 'There is no model answer: add a model answer with set_example_solution so the checks can be tried. A lesson cannot be published without one.',
  badExample: 'The model answer is not a database: it needs "model" (with "tables", "relationships" and "queries" lists) and "data".',
  failsWithExample: (id: string, message: string) => `Criterion "${id}" fails with the model answer: ${message}`,
  hiddenOnly: ' The model answer and the reference agree on the visible data but not on the hidden data, so one of them only works for the visible rows (for example a hard-coded list of IDs or a typed-in total).',
  unsureWithExample: (label: string, message: string) => `${label} can't be checked with the model answer: ${message}`,
  checkLabel: (criterionId: string, n: string) => `Criterion "${criterionId}", check ${n}`,
  dataFailed: (label: string, dataset: string, why: string) => `${label}: the scenario's ${dataset} data could not be loaded: ${why}`,
  sqlFails: (label: string, what: string, dataset: string, why: string) => `${label}: ${what} does not run on the ${dataset} data: ${why}`,
  noRows: (label: string, what: string, dataset: string) => `${label}: ${what} gives no rows on the ${dataset} data; the first column of the first row is the expected total.`,
  sortKey: (label: string, key: string, columns: string[]) => `${label}: the sort key "${key}" is not a column of the reference result (${columns.join(', ')}).`,
  failed: (why: string) => `The lesson could not be validated: ${why}`,
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const fmt = (e: ContentError) => (e.path ? `${e.path}: ${e.message}` : e.message)

/** "Criterion "c", check n" for a compiled check id `<criterionId>/<n>`. */
function labelOf(checkId: string): string {
  const i = checkId.lastIndexOf('/')
  return MSG.checkLabel(checkId.slice(0, i), checkId.slice(i + 1))
}

interface SqlJob { what: string; sql: string; runs: (string | number)[][]; needsRow?: boolean; sortKeys?: string[] }

/** Runs each reference SQL on both datasets and names any that fail, give no rows, or lack a sort key. */
async function referenceProblems(c: Check): Promise<string[]> {
  let model: DatabaseModel, visible: Dataset, hidden: Dataset
  let jobs: SqlJob[]
  if (c.kind === 'query') {
    ;({ referenceModel: model, visible, hidden } = c)
    jobs = [{ what: 'the reference SQL', sql: c.referenceSql, runs: c.parameterRuns?.map((r) => r.reference) ?? [[]], sortKeys: c.sortKeys }]
  } else if (c.kind === 'report' && c.result) {
    ;({ referenceModel: model, visible, hidden } = c.result)
    jobs = c.result.totals.map((t, i) => ({ what: `the reference SQL of total ${i + 1}`, sql: t.referenceSql, runs: [[]], needsRow: true }))
  } else return []
  const label = labelOf(c.id)
  const out: string[] = []
  for (const [name, data] of [['visible', visible], ['hidden', hidden]] as const) {
    let db: AccessDb
    try {
      db = await AccessDb.create(model, data)
    } catch (e) {
      out.push(MSG.dataFailed(label, name, errorText(e)))
      continue
    }
    try {
      for (const job of jobs) {
        for (const params of job.runs) {
          let columns: string[], rows: unknown[]
          try {
            ;({ columns, rows } = db.exec(job.sql, params))
          } catch (e) {
            out.push(MSG.sqlFails(label, job.what, name, errorText(e)))
            break
          }
          if (job.needsRow && rows.length === 0) out.push(MSG.noRows(label, job.what, name))
          if (name === 'visible') {
            for (const k of job.sortKeys ?? []) if (!columns.some((col) => col.toLowerCase() === k.toLowerCase())) out.push(MSG.sortKey(label, k, columns))
          }
        }
      }
    } finally {
      db.close()
    }
  }
  return [...new Set(out)]
}

function statusOf(criterion: LessonInfo['criteria'][number], results: CheckResult[]): CheckStatus {
  const mine = results.filter((r) => criterion.checkIds.includes(r.checkId))
  if (mine.some((r) => r.status === 'fail')) return 'fail'
  if (mine.length === 0 || mine.some((r) => r.status === 'unsure')) return 'unsure'
  return 'pass'
}

function exampleOf(input: unknown, opts: CheckLessonOptions): unknown {
  if (opts.example !== undefined) return opts.example
  return isObj(input) && isObj(input.exercise) ? input.exercise.example : undefined
}

function isDatabase(x: unknown): x is { model: DatabaseModel; data: Dataset } {
  if (!isObj(x) || !isObj(x.model) || !isObj(x.data)) return false
  const m = x.model
  return Array.isArray(m.tables) && Array.isArray(m.relationships) && Array.isArray(m.queries)
}

/**
 * Dry-runs a lesson: compiles it, runs each reference SQL on the visible and hidden data, runs the checks
 * on the starting database and on the model answer (`opts.example`, else the lesson's `exercise.example`).
 * `ok` is true only when there are no problems. Never throws and never mutates its inputs.
 */
export async function checkLesson(input: Lesson, opts: CheckLessonOptions = {}): Promise<ValidationReport> {
  try {
    const compiled = compileLesson(input, opts)
    const warnings = compiled.warnings.map(fmt)
    if (!compiled.ok) return { ok: false, problems: compiled.errors.map(fmt), atStart: [], warnings }
    const { task } = compiled
    const criteria = (task.lesson?.criteria ?? []).filter((c) => !c.selfCheck)
    if (criteria.length === 0) return { ok: false, problems: [MSG.noCriteria], atStart: [], warnings }

    const problems: string[] = []
    for (const c of task.checks) problems.push(...(await referenceProblems(c)))

    const startResults = await runChecks(task.checks, structuredClone(task.start))
    const atStart = criteria.map((c) => ({ criterionId: c.id, status: statusOf(c, startResults) }))
    for (const a of atStart) if (a.status === 'pass') problems.push(MSG.alreadyPasses(a.criterionId))
    for (const r of startResults) if (r.status === 'unsure') problems.push(MSG.unsureAtStart(labelOf(r.checkId), r.message))

    const example = exampleOf(input, opts)
    if (example === undefined) {
      problems.push(MSG.noExample)
      return { ok: false, problems, atStart, warnings }
    }
    if (!isDatabase(example)) {
      problems.push(MSG.badExample)
      return { ok: false, problems, atStart, warnings }
    }
    const results = await runChecks(task.checks, structuredClone({ model: example.model, data: example.data }))
    const withExample = criteria.map((c) => {
      const status = statusOf(c, results)
      const mine = results.filter((r) => c.checkIds.includes(r.checkId))
      const shown = status === 'pass' ? mine : mine.filter((r) => r.status !== 'pass')
      return { criterionId: c.id, status, message: shown.map((r) => r.message).join(' ') }
    })
    for (const r of results) {
      const criterionId = compiled.criterionOf[r.checkId]
      if (r.status === 'fail') {
        const hiddenOnly = r.misconceptions.some((m) => m.id === 'works-only-on-visible-data')
        problems.push(MSG.failsWithExample(criterionId, r.message + (hiddenOnly ? MSG.hiddenOnly : '')))
      } else if (r.status === 'unsure') problems.push(MSG.unsureWithExample(labelOf(r.checkId), r.message))
    }
    return { ok: problems.length === 0, problems, atStart, withExample, warnings }
  } catch (e) {
    return { ok: false, problems: [MSG.failed(errorText(e))], atStart: [], warnings: [] }
  }
}
