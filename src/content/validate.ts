// Runtime validators for units and lessons from the authoring client, and slugs for their ids.
// Pure and browser-safe. Validators never throw and never mutate their input: they return a copy
// with strings trimmed, or every problem found with the path of the value at fault.
// (Check kinds are validated in depth by Task 2; here a check is an object with a string id and kind.)

/* oxlint-disable no-control-regex -- slugify matches non-ASCII characters on purpose */
import type { AggregateFn, Check, ReportTotal } from '../checks/types'
import type { DataType, FormControlKind, Indexed, NumberSize, ReportControlKind, SortDir, TotalKind } from '../model/types'
import { validateTourSteps } from '../tour/validate'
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
  /** 100 KB of HTML text: the same as SANITIZE_LIMITS.maxChars in sanitize.ts (not imported, to keep DOMPurify out of here). */
  bodyHtml: 100 * 1024,
} as const

type Obj = Record<string, unknown>

class Ctx {
  errors: ContentError[] = []
  add(path: string, message: string) { this.errors.push({ path, message }) }
}

const join = (path: string, key: string | number) =>
  typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * Ids that clash with Object.prototype names. `constructor` and `prototype` are valid slugs, so they
 * are refused explicitly; the store and loader must still key content by Map / null-prototype objects.
 */
export const RESERVED_IDS: ReadonlySet<string> = new Set(['constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'])
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const JSON_MAX_DEPTH = 64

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
  reserved: (id: string) => `"${id}" is a reserved word: choose another id.`,
  notJson: 'Expected plain JSON data (text, numbers, true/false, null, lists and objects).',
  reservedKey: (key: string) => `The key "${key}" is not allowed: rename it.`,
  tooDeep: `Nested more than ${JSON_MAX_DEPTH} levels deep.`,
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
  if (RESERVED_IDS.has(t)) { c.add(path, MSG.reserved(t)); return undefined }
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
  return jsonClone(c, path, xs) as T[]
}

/**
 * A deep copy of plain JSON data. Anything else (functions, symbols, dates, NaN, cycles, …) and the
 * keys "__proto__", "constructor" and "prototype" are reported with their path instead of throwing.
 */
function jsonClone(c: Ctx, path: string, x: unknown, depth = 0): unknown {
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return x
  if (typeof x === 'number') { if (Number.isFinite(x)) return x; c.add(path, MSG.notJson); return null }
  if (depth >= JSON_MAX_DEPTH) { c.add(path, MSG.tooDeep); return null }
  if (Array.isArray(x)) return x.map((v, i) => jsonClone(c, join(path, i), v, depth + 1))
  const proto = typeof x === 'object' ? Object.getPrototypeOf(x) : undefined
  if (proto === Object.prototype || proto === null) {
    const out: Obj = {}
    for (const k of Object.keys(x as Obj)) {
      const v = (x as Obj)[k]
      if (RESERVED_KEYS.has(k)) { c.add(join(path, k), MSG.reservedKey(k)); continue }
      if (v === undefined) continue
      out[k] = jsonClone(c, join(path, k), v, depth + 1)
    }
    return out
  }
  c.add(path, MSG.notJson)
  return null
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
const LESSON_OPTIONAL = ['walkthrough'] as const
const EXERCISE_REQUIRED = ['start', 'successCriteria'] as const
const EXERCISE_OPTIONAL = ['example'] as const
const START_REQUIRED = ['scenario', 'relationships'] as const
const START_OPTIONAL = ['tables', 'withoutKeys', 'savedQueries', 'forms', 'reports'] as const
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
  if (x.withoutKeys !== undefined) {
    const ts = list(c, join(path, 'withoutKeys'), x.withoutKeys)
    if (ts) start.withoutKeys = ts.map((t, i) => text(c, join(join(path, 'withoutKeys'), i), t, 1, LIMITS.tableName)!)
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
  return { ...(jsonClone(c, path, x) as Obj), id, kind } as Check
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
      exercise.example = jsonClone(c, ep, { model: ex.model, data: ex.data }) as Exercise['example']
    }
  }
  return exercise
}

export function validateLesson(x: unknown, opts: ValidateLessonOptions = {}): Result<Lesson> {
  const c = new Ctx()
  if (!shape(c, '', x, LESSON_REQUIRED, LESSON_OPTIONAL)) return { ok: false, errors: c.errors }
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
    // Measured before trimming, so padding cannot smuggle in a larger body.
    bodyHtml: typeof x.bodyHtml === 'string' && x.bodyHtml.length > LIMITS.bodyHtml
      ? (c.add('bodyHtml', MSG.maxLength(LIMITS.bodyHtml, x.bodyHtml.length)), '')
      : text(c, 'bodyHtml', x.bodyHtml, 0, LIMITS.bodyHtml)!,
    hints: (hints ?? []).map((h, i) => text(c, join('hints', i), h, 1, LIMITS.hint)!),
    exercise: validateExercise(c, 'exercise', x.exercise)!,
  }
  if (x.walkthrough !== undefined) {
    const w = validateTourSteps(x.walkthrough, 'walkthrough')
    if (w.ok) value.walkthrough = w.value
    else c.errors.push(...w.errors)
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
  if (!taken.has(base) && !RESERVED_IDS.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const candidate = base.slice(0, 64 - suffix.length).replace(/-+$/, '') + suffix
    if (!taken.has(candidate)) return candidate
  }
}

// ===== Checks, saved queries, forms and reports in depth (Plan 5 Task 2) =====
// validateLesson above only checks that each check has an id and a kind. The compiler (compile.ts) runs
// validateCheckDetails on every check and validateQueryDef/FormDef/ReportDef on the start objects.
// Values inside checks are kept as written (not trimmed): names and match values may be significant.

/**
 * A check as the authoring client writes it. For `query` checks and a report's `result`, the reference
 * model and the visible/hidden datasets are NOT written by the author: the compiler fills them in from
 * the lesson's scenario.
 */
type Authored<C> = C extends { kind: 'query' } ? Omit<C, 'referenceModel' | 'visible' | 'hidden'> & QueryCheckOptIns
  : C extends { kind: 'report' } ? Omit<C, 'result'> & { result?: { totals: ReportTotal[] } }
  : C
export type AuthoredCheck = Authored<Check>

/** Lesson-only switches on a query check, read by checkLesson (the check itself ignores them). */
export interface QueryCheckOptIns {
  /** The right answer really is no rows: do not report an empty reference result. */
  allowEmptyResult?: boolean
  /** The right answer really is every record of the table: do not warn about it. */
  allowAllRows?: boolean
  /** The reference may pick records by ID numbers (the hidden data has different IDs, so this is rarely right). */
  allowKeyLiterals?: boolean
}

// ----- messages (drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md) -----
const CHECK_MSG = {
  blank: 'Must not be empty.',
  oneOf: (values: readonly string[], got: string) => `Must be one of ${values.map((v) => `"${v}"`).join(', ')} (got ${got}).`,
  unknownKind: (kind: string, kinds: readonly string[]) => `Unknown check kind "${kind}". Use one of: ${kinds.join(', ')} (describe_check_kinds explains each).`,
  filledIn: (key: string) => `Remove "${key}": it is filled in from the lesson's scenario when the lesson is compiled.`,
  nonEmptyList: 'Give at least one item.',
  wholeMin: (min: number) => `Expected a whole number of ${min} or more.`,
  positive: 'Expected a number greater than 0.',
  notNegative: 'Expected a number of 0 or more.',
  cellValue: 'Expected text, a number, true/false or null.',
  textOrNumber: 'Expected text or a number.',
  emptyMatch: 'Give at least one field to match.',
  noSamples: 'Give at least one value in "shouldPass" or "shouldFail".',
  fieldSize: 'Expected a whole number of characters from 1 to 255, or one of "Byte", "Integer", "LongInteger", "Single", "Double".',
  band: 'Expected "reportFooter" or { "groupFooter": <group level, 0 = outermost> }.',
  groupKey: 'A Group Footer total needs "groupKey": the group\'s value as the report prints it (for example "Sci-Fi").',
  calculatedNeedsResult: 'A "calculated" check needs "result" so the report can be built on the data: add "result": { "totals": [] }.',
  fitsPage: '"fitsPage" can only be true; leave it out otherwise.',
  trueOnly: 'This can only be true; leave it out otherwise.',
  groupsLength: (n: number) => `Must have one entry per group (${n}); use null for a group without this band.`,
}

const NAME_MAX = 64
const VALUE_MAX = 300
const EXPRESSION_MAX = 1000
const SQL_MAX = 20000

const DATA_TYPES = ['ShortText', 'LongText', 'Number', 'Currency', 'DateTime', 'YesNo', 'AutoNumber'] as const satisfies readonly DataType[]
const NUMBER_SIZES = ['Byte', 'Integer', 'LongInteger', 'Single', 'Double'] as const satisfies readonly NumberSize[]
const INDEXED = ['No', 'YesDuplicates', 'YesNoDuplicates'] as const satisfies readonly Indexed[]
const SORT_DIRS = ['asc', 'desc'] as const satisfies readonly SortDir[]
const TOTAL_KINDS = ['GroupBy', 'Sum', 'Avg', 'Count', 'Min', 'Max', 'Where'] as const satisfies readonly TotalKind[]
const AGGREGATES = ['Sum', 'Avg', 'Count', 'Min', 'Max'] as const satisfies readonly AggregateFn[]
const FORM_CONTROL_KINDS = ['label', 'textbox', 'checkbox', 'combobox'] as const satisfies readonly FormControlKind[]
const REPORT_CONTROL_KINDS = ['label', 'textbox', 'line'] as const satisfies readonly ReportControlKind[]
const FORM_SECTIONS = ['header', 'detail', 'footer'] as const
const ALIGNS = ['left', 'center', 'right'] as const
const FORM_VIEWS = ['single', 'continuous'] as const
const ORIENTATIONS = ['portrait', 'landscape'] as const
const FIELD_EXPECT_KEYS = ['type', 'fieldSize', 'format', 'inputMask', 'defaultValue', 'validationText', 'required', 'indexed', 'lookupValues'] as const

const shown = (x: unknown) => (typeof x === 'string' ? `"${x.length > 40 ? x.slice(0, 40) + '…' : x}"` : JSON.stringify(x) ?? String(x))

/** Non-blank text of at most `max` characters, kept as written. */
function nonBlank(c: Ctx, path: string, x: unknown, max = NAME_MAX): void {
  if (x === undefined) return
  if (typeof x !== 'string') return c.add(path, MSG.notText)
  if (x.trim().length === 0) return c.add(path, CHECK_MSG.blank)
  if (x.length > max) c.add(path, MSG.maxLength(max, x.length))
}
/** Any text (empty allowed) of at most `max` characters. */
function anyText(c: Ctx, path: string, x: unknown, max = VALUE_MAX): void {
  if (x === undefined) return
  if (typeof x !== 'string') return c.add(path, MSG.notText)
  if (x.length > max) c.add(path, MSG.maxLength(max, x.length))
}
function bool(c: Ctx, path: string, x: unknown): void {
  if (x !== undefined && typeof x !== 'boolean') c.add(path, MSG.bool)
}
function oneOf(c: Ctx, path: string, x: unknown, values: readonly string[]): void {
  if (x !== undefined && !(typeof x === 'string' && values.includes(x))) c.add(path, CHECK_MSG.oneOf(values, shown(x)))
}
function wholeMin(c: Ctx, path: string, x: unknown, min: number): void {
  if (x !== undefined && !(typeof x === 'number' && Number.isInteger(x) && x >= min)) c.add(path, CHECK_MSG.wholeMin(min))
}
function positive(c: Ctx, path: string, x: unknown): void {
  if (x !== undefined && !(typeof x === 'number' && Number.isFinite(x) && x > 0)) c.add(path, CHECK_MSG.positive)
}
function notNegative(c: Ctx, path: string, x: unknown): void {
  if (x !== undefined && !(typeof x === 'number' && Number.isFinite(x) && x >= 0)) c.add(path, CHECK_MSG.notNegative)
}
/** A list whose items are each checked by `each`; `min` items at least. */
function items(c: Ctx, path: string, x: unknown, each: (path: string, item: unknown) => void, min = 0): void {
  const xs = list(c, path, x)
  if (!xs) return
  if (xs.length < min) c.add(path, CHECK_MSG.nonEmptyList)
  xs.forEach((item, i) => each(join(path, i), item))
}
const names = (c: Ctx, path: string, x: unknown, min = 1) => items(c, path, x, (p, v) => nonBlank(c, p, v), min)
const texts = (c: Ctx, path: string, x: unknown) => items(c, path, x, (p, v) => anyText(c, p, v))
/** A list of objects with the given fields, each checked by `each`. */
function objects(c: Ctx, path: string, x: unknown, required: readonly string[], optional: readonly string[], each: (path: string, o: Obj) => void, min = 0): void {
  items(c, path, x, (p, o) => { if (shape(c, p, o, required, optional)) each(p, o) }, min)
}
/** An object used as a map: every value checked by `each`. */
function map(c: Ctx, path: string, x: unknown, each: (path: string, v: unknown) => void): Obj | undefined {
  if (x === undefined) return undefined
  if (!isObj(x)) { c.add(path, MSG.notObject); return undefined }
  for (const [k, v] of Object.entries(x)) each(join(path, k), v)
  return x
}
function cellValue(c: Ctx, path: string, x: unknown): void {
  const ok = x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))
  if (!ok) c.add(path, CHECK_MSG.cellValue)
}
function match(c: Ctx, path: string, x: unknown): void {
  const m = map(c, path, x, (p, v) => cellValue(c, p, v))
  if (m && Object.keys(m).length === 0) c.add(path, CHECK_MSG.emptyMatch)
}
const sortList = (c: Ctx, path: string, x: unknown) =>
  objects(c, path, x, ['field', 'dir'], [], (p, o) => { nonBlank(c, join(p, 'field'), o.field); oneOf(c, join(p, 'dir'), o.dir, SORT_DIRS) })
function totalBand(c: Ctx, path: string, x: unknown): boolean {
  if (x === undefined || x === 'reportFooter') return false
  if (isObj(x) && Object.keys(x).length === 1 && typeof x.groupFooter === 'number' && Number.isInteger(x.groupFooter) && x.groupFooter >= 0) return true
  c.add(path, CHECK_MSG.band)
  return false
}

/** How one check kind is checked: its own fields (besides id, kind, failMessage) and the ones the compiler fills in. */
interface KindSpec {
  required: readonly string[]
  optional: readonly string[]
  filled?: readonly string[]
  check: (c: Ctx, path: string, x: Obj) => void
}

const FILLED_IN = ['referenceModel', 'visible', 'hidden'] as const

function reportResult(c: Ctx, path: string, x: unknown): void {
  if (x === undefined) return
  if (isObj(x)) for (const k of FILLED_IN) if (x[k] !== undefined) c.add(join(path, k), CHECK_MSG.filledIn(k))
  if (!shape(c, path, x, ['totals'], FILLED_IN)) return
  objects(c, join(path, 'totals'), x.totals, ['band', 'fn', 'referenceSql'], ['field', 'groupKey'], (p, t) => {
    const group = totalBand(c, join(p, 'band'), t.band)
    oneOf(c, join(p, 'fn'), t.fn, AGGREGATES)
    nonBlank(c, join(p, 'field'), t.field)
    nonBlank(c, join(p, 'referenceSql'), t.referenceSql, SQL_MAX)
    nonBlank(c, join(p, 'groupKey'), t.groupKey, VALUE_MAX)
    if (group && t.groupKey === undefined) c.add(join(p, 'groupKey'), CHECK_MSG.groupKey)
  })
}

const tableOnly: KindSpec = { required: ['table'], optional: [], check: (c, p, x) => nonBlank(c, join(p, 'table'), x.table) }

/** One entry per check kind; TypeScript refuses to compile if a kind of `Check` is missing here. */
const CHECK_SPECS: { [K in Check['kind']]: KindSpec } = {
  tableExists: tableOnly,
  field: {
    required: ['table', 'field', 'expect'], optional: [],
    check: (c, p, x) => {
      nonBlank(c, join(p, 'table'), x.table)
      nonBlank(c, join(p, 'field'), x.field)
      const ep = join(p, 'expect')
      if (x.expect === undefined || !shape(c, ep, x.expect, [], FIELD_EXPECT_KEYS)) return
      const e = x.expect
      oneOf(c, join(ep, 'type'), e.type, DATA_TYPES)
      const size = e.fieldSize
      if (size !== undefined && !(typeof size === 'number' && Number.isInteger(size) && size >= 1 && size <= 255)
        && !(typeof size === 'string' && (NUMBER_SIZES as readonly string[]).includes(size))) c.add(join(ep, 'fieldSize'), CHECK_MSG.fieldSize)
      for (const k of ['format', 'inputMask', 'defaultValue', 'validationText'] as const) anyText(c, join(ep, k), e[k])
      bool(c, join(ep, 'required'), e.required)
      oneOf(c, join(ep, 'indexed'), e.indexed, INDEXED)
      texts(c, join(ep, 'lookupValues'), e.lookupValues)
    },
  },
  primaryKey: {
    required: ['table', 'fields'], optional: [],
    check: (c, p, x) => { nonBlank(c, join(p, 'table'), x.table); names(c, join(p, 'fields'), x.fields) },
  },
  validationRule: {
    required: ['table', 'field', 'shouldPass', 'shouldFail'], optional: [],
    check: (c, p, x) => {
      nonBlank(c, join(p, 'table'), x.table)
      nonBlank(c, join(p, 'field'), x.field)
      texts(c, join(p, 'shouldPass'), x.shouldPass)
      texts(c, join(p, 'shouldFail'), x.shouldFail)
      if (Array.isArray(x.shouldPass) && Array.isArray(x.shouldFail) && x.shouldPass.length + x.shouldFail.length === 0) c.add(join(p, 'shouldPass'), CHECK_MSG.noSamples)
    },
  },
  record: {
    required: ['table', 'match'], optional: [],
    check: (c, p, x) => { nonBlank(c, join(p, 'table'), x.table); match(c, join(p, 'match'), x.match) },
  },
  recordCount: {
    required: ['table', 'count'], optional: [],
    check: (c, p, x) => { nonBlank(c, join(p, 'table'), x.table); wholeMin(c, join(p, 'count'), x.count, 0) },
  },
  noInvalidData: tableOnly,
  relationship: {
    required: ['oneTable', 'oneField', 'manyTable', 'manyField', 'enforceIntegrity'], optional: [],
    check: (c, p, x) => {
      for (const k of ['oneTable', 'oneField', 'manyTable', 'manyField']) nonBlank(c, join(p, k), x[k])
      bool(c, join(p, 'enforceIntegrity'), x.enforceIntegrity)
    },
  },
  query: {
    required: ['query', 'referenceSql', 'orderMatters', 'columnOrderMatters'], optional: ['sortKeys', 'parameterRuns', 'allowEmptyResult', 'allowAllRows', 'allowKeyLiterals'], filled: FILLED_IN,
    check: (c, p, x) => {
      nonBlank(c, join(p, 'query'), x.query)
      nonBlank(c, join(p, 'referenceSql'), x.referenceSql, SQL_MAX)
      bool(c, join(p, 'orderMatters'), x.orderMatters)
      bool(c, join(p, 'columnOrderMatters'), x.columnOrderMatters)
      names(c, join(p, 'sortKeys'), x.sortKeys)
      bool(c, join(p, 'allowEmptyResult'), x.allowEmptyResult)
      bool(c, join(p, 'allowAllRows'), x.allowAllRows)
      bool(c, join(p, 'allowKeyLiterals'), x.allowKeyLiterals)
      objects(c, join(p, 'parameterRuns'), x.parameterRuns, ['pupil', 'reference'], [], (rp, run) => {
        map(c, join(rp, 'pupil'), run.pupil, (vp, v) => anyText(c, vp, v))
        items(c, join(rp, 'reference'), run.reference, (vp, v) => {
          if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) c.add(vp, CHECK_MSG.textOrNumber)
        })
      }, 1)
    },
  },
  queryStructure: {
    required: ['query'], optional: ['showsFields', 'sortedBy', 'calcAlias', 'hasParameter'],
    check: (c, p, x) => {
      nonBlank(c, join(p, 'query'), x.query)
      names(c, join(p, 'showsFields'), x.showsFields)
      sortList(c, join(p, 'sortedBy'), x.sortedBy)
      nonBlank(c, join(p, 'calcAlias'), x.calcAlias)
      bool(c, join(p, 'hasParameter'), x.hasParameter)
    },
  },
  form: {
    required: ['source'], optional: ['form', 'fields', 'controlKinds', 'captions', 'expressions', 'defaultView', 'style', 'records'],
    check: (c, p, x) => {
      nonBlank(c, join(p, 'source'), x.source)
      nonBlank(c, join(p, 'form'), x.form)
      names(c, join(p, 'fields'), x.fields)
      map(c, join(p, 'controlKinds'), x.controlKinds, (kp, v) => { if (v === undefined) c.add(kp, MSG.missing); else oneOf(c, kp, v, FORM_CONTROL_KINDS) })
      objects(c, join(p, 'captions'), x.captions, ['text'], ['section'], (cp, o) => {
        nonBlank(c, join(cp, 'text'), o.text, VALUE_MAX)
        oneOf(c, join(cp, 'section'), o.section, FORM_SECTIONS)
      })
      objects(c, join(p, 'expressions'), x.expressions, ['anyOf'], ['section'], (ep, o) => {
        names(c, join(ep, 'anyOf'), o.anyOf)
        oneOf(c, join(ep, 'section'), o.section, FORM_SECTIONS)
      })
      oneOf(c, join(p, 'defaultView'), x.defaultView, FORM_VIEWS)
      objects(c, join(p, 'style'), x.style, ['field'], ['bold', 'minFontSize', 'align'], (sp, o) => {
        nonBlank(c, join(sp, 'field'), o.field, VALUE_MAX)
        bool(c, join(sp, 'bold'), o.bold)
        positive(c, join(sp, 'minFontSize'), o.minFontSize)
        oneOf(c, join(sp, 'align'), o.align, ALIGNS)
      })
      const rp = join(p, 'records')
      if (x.records !== undefined && shape(c, rp, x.records, ['table', 'match'], [])) {
        nonBlank(c, join(rp, 'table'), x.records.table)
        match(c, join(rp, 'match'), x.records.match)
      }
    },
  },
  report: {
    required: ['source'], optional: ['report', 'groupBy', 'sortedBy', 'titleText', 'aggregates', 'orientation', 'pageFooter', 'fitsPage', 'calculated', 'result'],
    check: (c, p, x) => {
      nonBlank(c, join(p, 'source'), x.source)
      nonBlank(c, join(p, 'report'), x.report)
      objects(c, join(p, 'groupBy'), x.groupBy, ['field'], ['dir', 'header', 'footer'], (gp, g) => {
        nonBlank(c, join(gp, 'field'), g.field)
        oneOf(c, join(gp, 'dir'), g.dir, SORT_DIRS)
        bool(c, join(gp, 'header'), g.header)
        bool(c, join(gp, 'footer'), g.footer)
      })
      sortList(c, join(p, 'sortedBy'), x.sortedBy)
      nonBlank(c, join(p, 'titleText'), x.titleText, VALUE_MAX)
      objects(c, join(p, 'aggregates'), x.aggregates, ['band', 'fn'], ['field'], (ap, a) => {
        totalBand(c, join(ap, 'band'), a.band)
        oneOf(c, join(ap, 'fn'), a.fn, AGGREGATES)
        nonBlank(c, join(ap, 'field'), a.field)
      })
      oneOf(c, join(p, 'orientation'), x.orientation, ORIENTATIONS)
      const pp = join(p, 'pageFooter')
      if (x.pageFooter !== undefined && shape(c, pp, x.pageFooter, [], ['texts', 'noDate', 'noPageNumbers'])) {
        if (x.pageFooter.texts !== undefined) items(c, join(pp, 'texts'), x.pageFooter.texts, (tp, t) => nonBlank(c, tp, t, VALUE_MAX))
        for (const k of ['noDate', 'noPageNumbers'] as const) {
          if (x.pageFooter[k] !== undefined && x.pageFooter[k] !== true) c.add(join(pp, k), CHECK_MSG.trueOnly)
        }
      }
      if (x.fitsPage !== undefined && x.fitsPage !== true) c.add(join(p, 'fitsPage'), CHECK_MSG.fitsPage)
      objects(c, join(p, 'calculated'), x.calculated, ['expression', 'label'], [], (cp, o) => {
        nonBlank(c, join(cp, 'expression'), o.expression, EXPRESSION_MAX)
        nonBlank(c, join(cp, 'label'), o.label, VALUE_MAX)
      })
      if (x.calculated !== undefined && x.result === undefined) c.add(join(p, 'calculated'), CHECK_MSG.calculatedNeedsResult)
      reportResult(c, join(p, 'result'), x.result)
    },
  },
}

/** Every check kind, in the order the documentation lists them. */
export const CHECK_KINDS = Object.keys(CHECK_SPECS) as readonly Check['kind'][]

const isKind = (k: unknown): k is Check['kind'] => typeof k === 'string' && Object.prototype.hasOwnProperty.call(CHECK_SPECS, k)

/** The fields a check of this kind may have besides id, kind and failMessage (required first). */
export function checkKindFields(kind: Check['kind']): string[] {
  const s = CHECK_SPECS[kind]
  return [...s.required, ...s.optional]
}

/**
 * Validates one authored check in depth: required fields, types, enums and nested shapes for its kind.
 * Paths are prefixed with `path` (for example `exercise.successCriteria[0].checks[1]`). Never throws;
 * returns a deep copy.
 */
export function validateCheckDetails(x: unknown, path = ''): Result<AuthoredCheck> {
  const c = new Ctx()
  if (!isObj(x)) return { ok: false, errors: [{ path, message: MSG.notObject }] }
  const kp = join(path, 'kind')
  if (x.kind === undefined) c.add(kp, MSG.missing)
  else if (typeof x.kind !== 'string') c.add(kp, MSG.notText)
  else if (!isKind(x.kind)) c.add(kp, CHECK_MSG.unknownKind(x.kind, CHECK_KINDS))
  if (!isKind(x.kind)) {
    if (x.id === undefined) c.add(join(path, 'id'), MSG.missing)
    return { ok: false, errors: c.errors }
  }
  const spec = CHECK_SPECS[x.kind]
  const filled = spec.filled ?? []
  for (const k of filled) if (x[k] !== undefined) c.add(join(path, k), CHECK_MSG.filledIn(k))
  shape(c, path, x, ['id', 'kind', ...spec.required], ['failMessage', ...spec.optional, ...filled])
  text(c, join(path, 'id'), x.id, 1, LIMITS.checkId)
  text(c, join(path, 'failMessage'), x.failMessage, 1, VALUE_MAX)
  spec.check(c, path, x)
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, value: structuredClone(x) as AuthoredCheck }
}

// ----- saved queries, forms and reports in an exercise's start -----

function queryDef(c: Ctx, p: string, x: unknown): void {
  if (!shape(c, p, x, ['name', 'sources', 'joins', 'columns', 'totals'], [])) return
  nonBlank(c, join(p, 'name'), x.name)
  names(c, join(p, 'sources'), x.sources)
  objects(c, join(p, 'joins'), x.joins, ['leftTable', 'leftField', 'rightTable', 'rightField'], [], (jp, j) => {
    for (const k of ['leftTable', 'leftField', 'rightTable', 'rightField']) nonBlank(c, join(jp, k), j[k])
  })
  objects(c, join(p, 'columns'), x.columns, ['field', 'show', 'criteria'], ['table', 'total', 'sort'], (cp, col) => {
    nonBlank(c, join(cp, 'field'), col.field, EXPRESSION_MAX)
    bool(c, join(cp, 'show'), col.show)
    items(c, join(cp, 'criteria'), col.criteria, (vp, v) => anyText(c, vp, v, EXPRESSION_MAX))
    nonBlank(c, join(cp, 'table'), col.table)
    oneOf(c, join(cp, 'total'), col.total, TOTAL_KINDS)
    oneOf(c, join(cp, 'sort'), col.sort, SORT_DIRS)
  }, 1)
  bool(c, join(p, 'totals'), x.totals)
}

function rect(c: Ctx, p: string, x: unknown): void {
  if (!shape(c, p, x, ['x', 'y', 'w', 'h'], [])) return
  for (const k of ['x', 'y', 'w', 'h']) if (x[k] !== undefined) finite(c, join(p, k), x[k])
}

function control(c: Ctx, p: string, o: Obj, kinds: readonly string[], form: boolean): void {
  nonBlank(c, join(p, 'id'), o.id)
  oneOf(c, join(p, 'kind'), o.kind, kinds)
  nonBlank(c, join(p, 'name'), o.name)
  anyText(c, join(p, 'caption'), o.caption)
  anyText(c, join(p, 'source'), o.source, EXPRESSION_MAX)
  rect(c, join(p, 'rect'), o.rect)
  const sp = join(p, 'style')
  if (o.style !== undefined && shape(c, sp, o.style, [], ['bold', 'italic', 'fontSize', 'align', 'format'])) {
    bool(c, join(sp, 'bold'), o.style.bold)
    bool(c, join(sp, 'italic'), o.style.italic)
    positive(c, join(sp, 'fontSize'), o.style.fontSize)
    oneOf(c, join(sp, 'align'), o.style.align, ALIGNS)
    anyText(c, join(sp, 'format'), o.style.format)
  }
  if (form) texts(c, join(p, 'rowSource'), o.rowSource)
}

function section(c: Ctx, p: string, x: unknown, kinds: readonly string[], form: boolean): void {
  if (!shape(c, p, x, ['height', 'controls'], [])) return
  notNegative(c, join(p, 'height'), x.height)
  const optional = form ? ['caption', 'source', 'style', 'rowSource'] : ['caption', 'source', 'style']
  objects(c, join(p, 'controls'), x.controls, ['id', 'kind', 'name', 'rect'], optional, (cp, o) => control(c, cp, o, kinds, form))
}

function formDef(c: Ctx, p: string, x: unknown): void {
  if (!shape(c, p, x, ['name', 'source', 'defaultView', 'width', 'header', 'detail', 'footer'], [])) return
  nonBlank(c, join(p, 'name'), x.name)
  nonBlank(c, join(p, 'source'), x.source)
  oneOf(c, join(p, 'defaultView'), x.defaultView, FORM_VIEWS)
  positive(c, join(p, 'width'), x.width)
  for (const k of ['header', 'detail', 'footer']) section(c, join(p, k), x[k], FORM_CONTROL_KINDS, true)
}

function reportDef(c: Ctx, p: string, x: unknown): void {
  const bands = ['reportHeader', 'pageHeader', 'detail', 'pageFooter', 'reportFooter']
  if (!shape(c, p, x, ['name', 'source', 'groups', 'sort', 'page', 'groupHeaders', 'groupFooters', ...bands], [])) return
  nonBlank(c, join(p, 'name'), x.name)
  nonBlank(c, join(p, 'source'), x.source)
  objects(c, join(p, 'groups'), x.groups, ['field', 'dir', 'header', 'footer'], [], (gp, g) => {
    nonBlank(c, join(gp, 'field'), g.field)
    oneOf(c, join(gp, 'dir'), g.dir, SORT_DIRS)
    bool(c, join(gp, 'header'), g.header)
    bool(c, join(gp, 'footer'), g.footer)
  })
  sortList(c, join(p, 'sort'), x.sort)
  const pp = join(p, 'page')
  if (shape(c, pp, x.page, ['orientation'], [])) oneOf(c, join(pp, 'orientation'), x.page.orientation, ORIENTATIONS)
  for (const k of bands) section(c, join(p, k), x[k], REPORT_CONTROL_KINDS, false)
  const groups = Array.isArray(x.groups) ? x.groups.length : undefined
  for (const k of ['groupHeaders', 'groupFooters']) {
    const kp = join(p, k)
    const xs = list(c, kp, x[k])
    if (!xs) continue
    if (groups !== undefined && xs.length !== groups) c.add(kp, CHECK_MSG.groupsLength(groups))
    xs.forEach((b, i) => { if (b !== null) section(c, join(kp, i), b, REPORT_CONTROL_KINDS, false) })
  }
}

/** Shape of a saved query (QueryDef) in an exercise's start; [] when it is well-formed. */
export function validateQueryDef(x: unknown, path = ''): ContentError[] {
  const c = new Ctx()
  queryDef(c, path, x)
  return c.errors
}
/** Shape of a form (FormDef) in an exercise's start; [] when it is well-formed. */
export function validateFormDef(x: unknown, path = ''): ContentError[] {
  const c = new Ctx()
  formDef(c, path, x)
  return c.errors
}
/** Shape of a report (ReportDef) in an exercise's start; [] when it is well-formed. */
export function validateReportDef(x: unknown, path = ''): ContentError[] {
  const c = new Ctx()
  reportDef(c, path, x)
  return c.errors
}
