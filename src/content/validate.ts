// Runtime validators for units and lessons from the authoring client, and slugs for their ids.
// Pure and browser-safe. Validators never throw and never mutate their input: they return a copy
// with strings trimmed, or every problem found with the path of the value at fault.
// (Check kinds are validated in depth by Task 2; here a check is an object with a string id and kind.)

/* oxlint-disable no-control-regex -- slugify matches non-ASCII characters on purpose */
import type { Check } from '../checks/types'
import type { ContentError, Exercise, ExerciseStart, Lesson, Result, SuccessCriterion, Unit } from './types'

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const LIMITS = {
  title: 120,
  summary: 500,
  hints: 20,
  hint: 500,
  criteria: 12,
  criterionText: 300,
  checkId: 64,
  checkKind: 64,
  tableName: 64,
  /** 200 KB of HTML text. */
  bodyHtml: 200 * 1024,
} as const

type Obj = Record<string, unknown>

class Ctx {
  errors: ContentError[] = []
  add(path: string, message: string) { this.errors.push({ path, message }) }
}

const join = (path: string, key: string | number) =>
  typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

// ----- messages (drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md) -----
const MSG = {
  notObject: 'Expected an object ({ … }).',
  missing: 'Required field is missing.',
  unknown: (key: string, allowed: readonly string[]) => `Unknown field "${key}": remove it. Allowed fields here: ${allowed.join(', ')}.`,
  notText: 'Expected text (a string).',
  length: (min: number, max: number, n: number) => `Must be ${min}–${max} characters after trimming spaces (it has ${n}).`,
  maxLength: (max: number, n: number) => `Must be at most ${max} characters (it has ${n}).`,
  slug: (v: string) => `Must be a slug: lowercase letters a–z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "${v}").`,
  finite: 'Expected a finite number.',
  whole: 'Expected a whole number of 0 or more.',
  status: 'Must be "draft" or "published".',
  bool: 'Expected true or false.',
  list: 'Expected a list ([ … ]).',
  maxItems: (max: number, n: number) => `At most ${max} items allowed (it has ${n}).`,
  duplicate: (id: string, what: string) => `Duplicate id "${id}": every ${what} id in this lesson must be different.`,
  noChecks: 'Add at least one check, or make this a self-check criterion with "selfCheck": true.',
  selfTrue: '"selfCheck" must be true; leave it out for a criterion decided by checks.',
  selfWithChecks: 'A self-check criterion has no checks: remove "checks" or remove "selfCheck".',
  expected: (expected: string, got: string) => `Must be "${expected}" (where this file is stored), got "${got}".`,
}

/** Reports unknown keys and missing required ones. Returns false when `x` is not an object. */
function shape(c: Ctx, path: string, x: unknown, required: readonly string[], optional: readonly string[]): x is Obj {
  if (!isObj(x)) { c.add(path, MSG.notObject); return false }
  const allowed = [...required, ...optional]
  for (const k of Object.keys(x)) if (!allowed.includes(k)) c.add(join(path, k), MSG.unknown(k, allowed))
  for (const k of required) if (x[k] === undefined) c.add(join(path, k), MSG.missing)
  return true
}

function text(c: Ctx, path: string, x: unknown, min: number, max: number): string | undefined {
  if (x === undefined) return undefined // reported by shape()
  if (typeof x !== 'string') { c.add(path, MSG.notText); return undefined }
  const t = x.trim()
  if (t.length < min || t.length > max) { c.add(path, min === 0 ? MSG.maxLength(max, t.length) : MSG.length(min, max, t.length)); return undefined }
  return t
}

function slug(c: Ctx, path: string, x: unknown): string | undefined {
  if (x === undefined) return undefined
  if (typeof x !== 'string') { c.add(path, MSG.notText); return undefined }
  const t = x.trim()
  if (!SLUG_RE.test(t)) { c.add(path, MSG.slug(t.length > 80 ? t.slice(0, 80) + '…' : t)); return undefined }
  return t
}

function finite(c: Ctx, path: string, x: unknown): number | undefined {
  if (x === undefined) return undefined
  if (typeof x !== 'number' || !Number.isFinite(x)) { c.add(path, MSG.finite); return undefined }
  return x
}

function whole(c: Ctx, path: string, x: unknown): number | undefined {
  if (x === undefined) return undefined
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 0) { c.add(path, MSG.whole); return undefined }
  return x
}

function status(c: Ctx, path: string, x: unknown): Unit['status'] | undefined {
  if (x === undefined) return undefined
  if (x !== 'draft' && x !== 'published') { c.add(path, MSG.status); return undefined }
  return x
}

function list(c: Ctx, path: string, x: unknown, max?: number): unknown[] | undefined {
  if (x === undefined) return undefined
  if (!Array.isArray(x)) { c.add(path, MSG.list); return undefined }
  if (max !== undefined && x.length > max) { c.add(path, MSG.maxItems(max, x.length)); return undefined }
  return x
}

/** A list of objects, each kept as a deep copy (their inner shape is checked by Task 2). */
function objectList<T>(c: Ctx, path: string, x: unknown): T[] | undefined {
  const xs = list(c, path, x)
  if (!xs) return undefined
  xs.forEach((o, i) => { if (!isObj(o)) c.add(join(path, i), MSG.notObject) })
  return structuredClone(xs) as T[]
}

// ----- units -----

const UNIT_REQUIRED = ['id', 'title', 'order', 'status', 'revision'] as const
const UNIT_OPTIONAL = ['summary'] as const

export function validateUnit(x: unknown): Result<Unit> {
  const c = new Ctx()
  if (!shape(c, '', x, UNIT_REQUIRED, UNIT_OPTIONAL)) return { ok: false, errors: c.errors }
  const value: Unit = {
    id: slug(c, 'id', x.id)!,
    title: text(c, 'title', x.title, 1, LIMITS.title)!,
    order: finite(c, 'order', x.order)!,
    status: status(c, 'status', x.status)!,
    revision: whole(c, 'revision', x.revision)!,
  }
  if (x.summary !== undefined) {
    const s = text(c, 'summary', x.summary, 0, LIMITS.summary)
    if (s !== undefined) value.summary = s
  }
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, value }
}

// ----- lessons -----

const LESSON_REQUIRED = ['id', 'unitId', 'title', 'order', 'status', 'revision', 'bodyHtml', 'hints', 'exercise'] as const
const EXERCISE_REQUIRED = ['start', 'successCriteria'] as const
const EXERCISE_OPTIONAL = ['example'] as const
const START_REQUIRED = ['scenario', 'relationships'] as const
const START_OPTIONAL = ['tables', 'savedQueries', 'forms', 'reports'] as const
const CRITERION_REQUIRED = ['id', 'text'] as const
const CRITERION_OPTIONAL = ['checks', 'selfCheck'] as const
const EXAMPLE_REQUIRED = ['model', 'data'] as const

export interface ValidateLessonOptions {
  /** The lesson id the file is stored under; `id` must equal it. */
  expectId?: string
  /** The unit the file is stored under; `unitId` must equal it. */
  expectUnitId?: string
}

function validateStart(c: Ctx, path: string, x: unknown): ExerciseStart | undefined {
  if (x === undefined) return undefined
  if (!shape(c, path, x, START_REQUIRED, START_OPTIONAL)) return undefined
  const start: ExerciseStart = {
    scenario: slug(c, join(path, 'scenario'), x.scenario)!,
    relationships: x.relationships as boolean,
  }
  if (x.relationships !== undefined && typeof x.relationships !== 'boolean') c.add(join(path, 'relationships'), MSG.bool)
  if (x.tables !== undefined) {
    const ts = list(c, join(path, 'tables'), x.tables)
    if (ts) start.tables = ts.map((t, i) => text(c, join(join(path, 'tables'), i), t, 1, LIMITS.tableName)!)
  }
  if (x.savedQueries !== undefined) start.savedQueries = objectList(c, join(path, 'savedQueries'), x.savedQueries)
  if (x.forms !== undefined) start.forms = objectList(c, join(path, 'forms'), x.forms)
  if (x.reports !== undefined) start.reports = objectList(c, join(path, 'reports'), x.reports)
  return start
}

function validateCheck(c: Ctx, path: string, x: unknown, seen: Set<string>): Check | undefined {
  if (!isObj(x)) { c.add(path, MSG.notObject); return undefined }
  for (const k of ['id', 'kind']) if (x[k] === undefined) c.add(join(path, k), MSG.missing)
  const id = text(c, join(path, 'id'), x.id, 1, LIMITS.checkId)
  const kind = text(c, join(path, 'kind'), x.kind, 1, LIMITS.checkKind)
  if (id !== undefined) {
    if (seen.has(id)) c.add(join(path, 'id'), MSG.duplicate(id, 'check'))
    seen.add(id)
  }
  return { ...structuredClone(x), id, kind } as Check
}

function validateCriterion(c: Ctx, path: string, x: unknown, criterionIds: Set<string>, checkIds: Set<string>): SuccessCriterion | undefined {
  if (!shape(c, path, x, CRITERION_REQUIRED, CRITERION_OPTIONAL)) return undefined
  const id = slug(c, join(path, 'id'), x.id)
  if (id !== undefined) {
    if (criterionIds.has(id)) c.add(join(path, 'id'), MSG.duplicate(id, 'criterion'))
    criterionIds.add(id)
  }
  const t = text(c, join(path, 'text'), x.text, 1, LIMITS.criterionText)!
  if (x.selfCheck !== undefined) {
    if (x.selfCheck !== true) c.add(join(path, 'selfCheck'), MSG.selfTrue)
    else if (x.checks !== undefined) c.add(join(path, 'checks'), MSG.selfWithChecks)
    return { id: id!, text: t, selfCheck: true }
  }
  const xs = list(c, join(path, 'checks'), x.checks)
  if (x.checks === undefined || (xs && xs.length === 0)) c.add(join(path, 'checks'), MSG.noChecks)
  const checks = (xs ?? []).map((k, i) => validateCheck(c, join(join(path, 'checks'), i), k, checkIds)!)
  return { id: id!, text: t, checks }
}

function validateExercise(c: Ctx, path: string, x: unknown): Exercise | undefined {
  if (x === undefined) return undefined
  if (!shape(c, path, x, EXERCISE_REQUIRED, EXERCISE_OPTIONAL)) return undefined
  const start = validateStart(c, join(path, 'start'), x.start)
  const cp = join(path, 'successCriteria')
  const xs = list(c, cp, x.successCriteria, LIMITS.criteria)
  const criterionIds = new Set<string>()
  const checkIds = new Set<string>()
  const successCriteria = (xs ?? []).map((k, i) => validateCriterion(c, join(cp, i), k, criterionIds, checkIds)!)
  const exercise: Exercise = { start: start!, successCriteria }
  if (x.example !== undefined) {
    const ep = join(path, 'example')
    if (shape(c, ep, x.example, EXAMPLE_REQUIRED, [])) {
      const ex = x.example
      if (ex.model !== undefined && !isObj(ex.model)) c.add(join(ep, 'model'), MSG.notObject)
      if (ex.data !== undefined && !isObj(ex.data)) c.add(join(ep, 'data'), MSG.notObject)
      exercise.example = structuredClone({ model: ex.model, data: ex.data }) as Exercise['example']
    }
  }
  return exercise
}

export function validateLesson(x: unknown, opts: ValidateLessonOptions = {}): Result<Lesson> {
  const c = new Ctx()
  if (!shape(c, '', x, LESSON_REQUIRED, [])) return { ok: false, errors: c.errors }
  const id = slug(c, 'id', x.id)
  if (id !== undefined && opts.expectId !== undefined && id !== opts.expectId) c.add('id', MSG.expected(opts.expectId, id))
  const unitId = slug(c, 'unitId', x.unitId)
  if (unitId !== undefined && opts.expectUnitId !== undefined && unitId !== opts.expectUnitId) c.add('unitId', MSG.expected(opts.expectUnitId, unitId))
  const hints = list(c, 'hints', x.hints, LIMITS.hints)
  const value: Lesson = {
    id: id!,
    unitId: unitId!,
    title: text(c, 'title', x.title, 1, LIMITS.title)!,
    order: finite(c, 'order', x.order)!,
    status: status(c, 'status', x.status)!,
    revision: whole(c, 'revision', x.revision)!,
    bodyHtml: text(c, 'bodyHtml', x.bodyHtml, 0, LIMITS.bodyHtml)!,
    hints: (hints ?? []).map((h, i) => text(c, join('hints', i), h, 1, LIMITS.hint)!),
    exercise: validateExercise(c, 'exercise', x.exercise)!,
  }
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, value }
}

// ----- slugs -----

const FOLD: Record<string, string> = { ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', þ: 'th', ð: 'd', đ: 'd', ł: 'l', ı: 'i', ħ: 'h', ŧ: 't' }

/** Lowercase ASCII slug of `title` (letters, digits, hyphens; ≤ 64), unique against `taken` with -2, -3 …. */
export function slugify(title: string, taken: Set<string>): string {
  const folded = title.normalize('NFKD').toLowerCase()
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x00-\x7f]/g, ch => FOLD[ch] ?? ' ')
  const base = folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 64).replace(/-+$/, '') || 'untitled'
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const candidate = base.slice(0, 64 - suffix.length).replace(/-+$/, '') + suffix
    if (!taken.has(candidate)) return candidate
  }
}
