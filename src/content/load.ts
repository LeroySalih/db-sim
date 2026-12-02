// Published content in the app: the unit and lesson files (found at build time with import.meta.glob
// in src/tasks/index.ts) are validated and merged into the task set after the built-in tasks. Pure and
// browser-safe. A file that cannot be used is skipped with a message (listed in a development-only
// banner); nothing here throws. Content is keyed by Map, never by plain-object lookups, so ids such
// as "constructor" can do no harm.
import { compileLesson } from './compile'
import type { ContentError, Lesson, Unit } from './types'
import { validateLesson, validateUnit } from './validate'
import type { TaskDef, TaskSet, TaskUnit } from '../tasks/types'

export interface LoadedContent {
  /** Published units, by order then id. */
  units: Unit[]
  /** Published lessons of those units, by unit then lesson order (then id). Never with a model answer. */
  lessons: Lesson[]
  /** One sentence per file that could not be used. */
  problems: string[]
}

/** The unit heading of the built-in tasks. Its id cannot clash with a content id (slugs have no ':'). */
export const GUIDED_PRACTICE = { id: 'builtin:guided-practice', title: 'Guided practice' } as const

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md, "Lessons in the app").
const MSG = {
  notData: (file: string) => `${file}: the file is not valid lesson data (is it valid JSON?), so it was skipped.`,
  notUnitData: (file: string) => `${file}: the file is not valid unit data (is it valid JSON?), so it was skipped.`,
  stray: (file: string) => `${file}: not a unit or lesson file, so it was ignored.`,
  invalid: (file: string, why: string) => `${file}: ${why}`,
  unitFolder: (id: string, folder: string) => `The unit id "${id}" does not match its folder "${folder}".`,
  noUnit: (file: string, unitId: string) => `${file}: its unit "${unitId}" has no unit.json, so it was skipped.`,
  duplicate: (file: string, id: string, first: string) => `${file}: the lesson id "${id}" is already used by ${first}, so it was skipped.`,
  notCompiled: (file: string, why: string) => `${file}: the lesson could not be used: ${why}`,
  more: (n: number) => ` (and ${n} more)`,
}

const UNIT_FILE = /^content\/units\/([^/]+)\/unit\.json$/
const LESSON_FILE = /^content\/units\/([^/]+)\/lessons\/([^/]+)\.json$/

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const lessonFile = (unitId: string, id: string) => `content/units/${unitId}/lessons/${id}.json`
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** "path: message" for the first three errors, then how many more. */
function summarise(errors: ContentError[]): string {
  const shown = errors.slice(0, 3).map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; ')
  return errors.length > 3 ? shown + MSG.more(errors.length - 3) : shown
}

/** A lesson file's data without its model answer (copies; the input is not changed). */
function withoutExample(x: Record<string, unknown>): Record<string, unknown> {
  if (!isObj(x.exercise) || !('example' in x.exercise)) return x
  const { example: _example, ...exercise } = x.exercise
  return { ...x, exercise }
}

/**
 * Validates the content modules (path -> parsed JSON, as import.meta.glob gives them, `null` for a
 * file that was not valid JSON). Only published lessons of published units are kept, sorted; drafts
 * are left out silently; everything else that cannot be used is listed in `problems`.
 */
export function loadContent(modules: Record<string, unknown>): LoadedContent {
  const problems: string[] = []
  const entries = Object.keys(modules)
    .sort(byText)
    .map((key) => ({ file: key.replace(/^\/+/, ''), value: modules[key] }))

  // Units first: a lesson needs to know whether its unit is published.
  const units = new Map<string, Unit>()
  const unitState = new Map<string, 'published' | 'draft' | 'invalid'>()
  for (const { file, value } of entries) {
    const m = UNIT_FILE.exec(file)
    if (!m) continue
    const folder = m[1]
    if (!isObj(value)) {
      unitState.set(folder, 'invalid')
      problems.push(MSG.notUnitData(file))
      continue
    }
    const r = validateUnit(value)
    const errors: ContentError[] = r.ok ? [] : r.errors
    if (r.ok && r.value.id !== folder) errors.push({ path: 'id', message: MSG.unitFolder(r.value.id, folder) })
    if (!r.ok || errors.length) {
      unitState.set(folder, 'invalid')
      problems.push(MSG.invalid(file, summarise(errors)))
      continue
    }
    unitState.set(folder, r.value.status === 'published' ? 'published' : 'draft')
    if (r.value.status === 'published') units.set(folder, r.value)
  }

  const lessons: Lesson[] = []
  for (const { file, value } of entries) {
    if (UNIT_FILE.test(file)) continue
    const m = LESSON_FILE.exec(file)
    if (!m) {
      problems.push(MSG.stray(file))
      continue
    }
    const [, folder, name] = m
    if (!isObj(value)) {
      problems.push(MSG.notData(file))
      continue
    }
    if (value.status === 'draft') continue // includes the build's stub for unpublished lessons
    const state = unitState.get(folder)
    if (state === undefined) {
      problems.push(MSG.noUnit(file, folder))
      continue
    }
    if (state !== 'published') continue // a draft unit hides its lessons; an invalid one is already reported
    const r = validateLesson(withoutExample(value), { expectId: name, expectUnitId: folder })
    if (!r.ok) {
      problems.push(MSG.invalid(file, summarise(r.errors)))
      continue
    }
    if (r.value.status !== 'published') continue
    const { example: _example, ...exercise } = r.value.exercise
    lessons.push({ ...r.value, exercise })
  }

  const sortedUnits = [...units.values()].sort((a, b) => a.order - b.order || byText(a.id, b.id))
  const unitRank = new Map(sortedUnits.map((u, i) => [u.id, i]))
  lessons.sort((a, b) => unitRank.get(a.unitId)! - unitRank.get(b.unitId)! || a.order - b.order || byText(a.id, b.id))

  // Task ids are `lesson:<id>`, so a lesson id may be used once: the first (in unit order) wins.
  const firstFile = new Map<string, string>()
  const unique: Lesson[] = []
  for (const l of lessons) {
    const file = lessonFile(l.unitId, l.id)
    const first = firstFile.get(l.id)
    if (first !== undefined) {
      problems.push(MSG.duplicate(file, l.id, first))
      continue
    }
    firstFile.set(l.id, file)
    unique.push(l)
  }
  return { units: sortedUnits, lessons: unique, problems }
}

/** A small number (0..99999) that changes when the content changes; 0 when there are no lessons. */
export function contentHash(content: LoadedContent): number {
  if (content.lessons.length === 0) return 0
  const text = JSON.stringify({ units: content.units, lessons: content.lessons })
  let h = 0x811c9dc5 // FNV-1a, 32 bit
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % 100000
}

/**
 * The app's task set: the built-in tasks first (unchanged, the unit "Guided practice"), then each
 * published lesson compiled to a task (`lesson:<id>`, numbered on from the built-in tasks) under its
 * unit. The id stays the built-in one so saved progress keeps loading; the version adds the content
 * hash so exports show which content they were made with. A lesson that does not compile is skipped
 * with a message; a unit with no usable lesson gets no heading.
 */
export function buildTaskSet(builtIn: TaskSet, content: LoadedContent): TaskSet {
  const problems = [...content.problems]
  const unitById = new Map(content.units.map((u) => [u.id, u]))
  const taskIdsByUnit = new Map<string, string[]>()
  const lessonTasks: TaskDef[] = []
  for (const lesson of content.lessons) {
    const unit = unitById.get(lesson.unitId)
    const file = lessonFile(lesson.unitId, lesson.id)
    if (!unit) {
      problems.push(MSG.noUnit(file, lesson.unitId))
      continue
    }
    const r = compileLesson(lesson, { unitTitle: unit.title })
    if (!r.ok) {
      problems.push(MSG.notCompiled(file, summarise(r.errors)))
      continue
    }
    const task: TaskDef = { ...r.task, number: builtIn.tasks.length + lessonTasks.length + 1 }
    lessonTasks.push(task)
    const ids = taskIdsByUnit.get(unit.id) ?? []
    ids.push(task.id)
    taskIdsByUnit.set(unit.id, ids)
  }
  const units: TaskUnit[] = [
    { id: GUIDED_PRACTICE.id, title: GUIDED_PRACTICE.title, taskIds: builtIn.tasks.map((t) => t.id) },
    ...content.units.flatMap((u) => {
      const taskIds = taskIdsByUnit.get(u.id)
      return taskIds ? [{ id: u.id, title: u.title, taskIds }] : []
    }),
  ]
  return {
    id: builtIn.id,
    version: builtIn.version + contentHash(content),
    title: builtIn.title,
    tasks: [...builtIn.tasks, ...lessonTasks],
    units,
    problems,
  }
}
