// The dry run behind validate_lesson and publish_lesson, as run INSIDE the check worker (mcp/checkWorker.ts).
// It reports progress (which check's reference SQL is about to run) so that, if client-written SQL never
// finishes and the worker is killed, the server can say which check it was. Then it runs checkLesson.
// A model answer that is not a database is reported as such, never as a raw JavaScript error.
import { checkLesson, type ValidationReport } from '../src/content/validateLesson'
import { compileLesson } from '../src/content/compile'
import { AccessDb } from '../src/engine/database'
import type { Lesson } from '../src/content/types'
import { exampleShapeErrors } from './modelShape'

export type Progress = (label: string) => void

const RMSG = {
  checks: 'the checks on the starting database and the model answer',
  unreadableExample: (first: string, more: number) =>
    `The model answer could not be read: ${first.replace(/\.$/, '')}${more ? ` (and ${more} more)` : ''}. Send it again with set_example_solution.`,
  internal: 'The model answer could not be read: it does not have the shape described in guide://authoring (tables with fields and primaryKey, relationships, queries). Send it again with set_example_solution.',
}

const labelOf = (checkId: string) => {
  const i = checkId.lastIndexOf('/')
  return i < 0 ? `check ${checkId}` : `criterion "${checkId.slice(0, i)}", check ${checkId.slice(i + 1)}`
}

/** Runs each reference SQL once on the visible data, announcing it first (errors are left to checkLesson). */
async function probeReferences(lesson: Lesson, unitTitle: string, progress: Progress): Promise<void> {
  const c = compileLesson(lesson, { unitTitle })
  if (!c.ok) return
  for (const check of c.task.checks) {
    const jobs: { sql: string; params: (string | number)[] }[] = []
    let model, data
    if (check.kind === 'query') {
      model = check.referenceModel; data = check.visible
      for (const params of check.parameterRuns?.map(r => r.reference) ?? [[]]) jobs.push({ sql: check.referenceSql, params })
    } else if (check.kind === 'report' && check.result) {
      model = check.result.referenceModel; data = check.result.visible
      for (const t of check.result.totals) jobs.push({ sql: t.referenceSql, params: [] })
    }
    if (!model || !data || jobs.length === 0) continue
    progress(labelOf(check.id))
    let db: AccessDb | undefined
    try {
      db = await AccessDb.create(model, data)
      for (const j of jobs) { try { db.exec(j.sql, j.params) } catch { /* reported by checkLesson */ } }
    } catch {
      // reported by checkLesson
    } finally {
      db?.close()
    }
  }
}

const RAW_ERROR = /TypeError|ReferenceError|RangeError|Cannot read propert|is not a function|is not iterable|undefined \(reading/

export async function runLessonCheck(lesson: Lesson, unitTitle: string, progress: Progress = () => {}): Promise<ValidationReport> {
  await probeReferences(lesson, unitTitle, progress)
  progress(RMSG.checks)
  const example = lesson.exercise?.example
  const shape = example === undefined ? [] : exampleShapeErrors(example.model, example.data)
  if (shape.length) {
    const { example: _drop, ...exercise } = lesson.exercise
    const report = await checkLesson({ ...lesson, exercise }, { unitTitle })
    const first = `${shape[0].path}: ${shape[0].message}`
    const problems = report.problems.map(p => (/no model answer/.test(p) ? RMSG.unreadableExample(first, shape.length - 1) : p))
    return { ...report, ok: false, problems }
  }
  const report = await checkLesson(lesson, { unitTitle })
  if (!report.problems.some(p => RAW_ERROR.test(p))) return report
  return { ...report, ok: false, problems: [...new Set(report.problems.map(p => (RAW_ERROR.test(p) ? RMSG.internal : p)))] }
}

export const RUN_MESSAGES = RMSG
