// Shared pieces of the authoring tools: the tool definition type, results (structuredContent plus the
// same JSON as text), id checks, reading units and lessons, and saving lessons through the store.
// Node-only. Messages are drafted wording (docs/superpowers/plans/ui-wording-for-review.md); they never
// include lesson HTML or picture bytes, and only revision conflicts invite a retry.
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import type { ZodRawShape } from 'zod'
import { checkLesson, type ValidationReport } from '../../src/content/validateLesson'
import { validateLesson as validateLessonShape } from '../../src/content/validate'
import type { ContentError, Lesson, Result, Unit } from '../../src/content/types'
import { idError, STORE_LIMITS, type ContentStore } from '../store'
import { stableJson } from '../fsutil'
import type { LessonDom } from './dom'

export interface ToolContext {
  store: ContentStore
  dom: LessonDom
}

export interface ToolDef {
  name: string
  title: string
  description: string
  input: ZodRawShape
  annotations: ToolAnnotations
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<CallToolResult>
}

// ----- results -----

export type Json = Record<string, unknown>

/** A successful result: the data as structuredContent and as compact JSON text. */
export function done(data: Json): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

/** A refused call: `{ errors: [{ path, message }] }` (plus any extra data such as a validation report). */
export function refused(errors: ContentError[], extra: Json = {}): CallToolResult {
  const data = { errors, ...extra }
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: true }
}

export const refuse = (path: string, message: string, extra: Json = {}) => refused([{ path, message }], extra)

/** Thrown inside a tool to stop with these errors (caught by the dispatcher). */
export class Refusal extends Error {
  readonly errors: ContentError[]
  readonly extra: Json
  constructor(errors: ContentError[], extra: Json = {}) {
    super(errors.map(e => e.message).join(' '))
    this.errors = errors
    this.extra = extra
  }
}

// ----- wording -----

const n = (x: number) => x.toLocaleString('en-GB')

export const MSG = {
  badId: (field: string, why: string, where: string) => `${field}: ${why} Use ${where} to see the ids.`,
  noUnit: (id: string) => `Unit "${id}" does not exist. Use list_units to see the unit ids.`,
  noLesson: (id: string) => `Lesson "${id}" does not exist. Use get_unit (or list_units) to see the lesson ids.`,
  conflict: (storeMessage: string, tool: 'get_lesson' | 'get_unit') =>
    `${storeMessage.replace(/ Read it again and retry\.$/, '')} Call ${tool} to read the current version, then make your change to that version (pass its revision as expectedRevision).`,
  failed: (tool: string, readTool: string) =>
    `The server could not finish ${tool}. It may or may not have saved the change: call ${readTool} to see what is stored before doing anything else.`,
  tooLarge: (what: string, bytes: number) =>
    `${what} would make the lesson file ${n(Math.ceil(bytes / 1024))} KB; a lesson file can be at most ${n(STORE_LIMITS.fileBytes / 1024)} KB. Make the model answer or the lesson smaller.`,
  publishedEdit: (count: number) =>
    `This lesson is published, so its exercise can only be changed to one that still passes validation, and this change gives ${count} problem${count === 1 ? '' : 's'} (listed in "report"). Nothing was saved. Fix the problems, or call unpublish_lesson first.`,
  emptyBody: 'Add the lesson text first.',
  publishedEmpty: 'A published lesson needs text: write the lesson text, or call unpublish_lesson first.',
  duplicateUnitTitle: (title: string, id: string) => `There is already a unit called "${title}" (id "${id}"): use that unit, or choose a different title.`,
  duplicateLessonTitle: (title: string, id: string) => `This unit already has a lesson called "${title}" (id "${id}"): use that lesson, or choose a different title.`,
  requestTooLarge: (chars: number, max: number) => `The request is too large (${n(chars)} characters; the limit is ${n(max)}). Send pictures with add_image one at a time and keep model answers small.`,
}

// ----- ids -----

/** A tool argument that names a unit or lesson: a slug, never a path. Untrimmed on purpose: the client must use the echoed id. */
export function checkIdArg(field: string, value: unknown, where: string): ContentError | null {
  const why = idError(value)
  return why ? { path: field, message: MSG.badId(field, why, where) } : null
}

export async function loadUnit(ctx: ToolContext, unitId: unknown, field = 'unitId'): Promise<{ unit: Unit; lessons: Lesson[] }> {
  const bad = checkIdArg(field, unitId, 'list_units')
  if (bad) throw new Refusal([bad])
  const found = await ctx.store.getUnit(unitId as string)
  if (!found) throw new Refusal([{ path: field, message: MSG.noUnit(unitId as string) }])
  return found
}

export async function loadLesson(ctx: ToolContext, lessonId: unknown): Promise<Lesson> {
  const bad = checkIdArg('lessonId', lessonId, 'get_unit')
  if (bad) throw new Refusal([bad])
  const lesson = await ctx.store.getLesson(lessonId as string)
  if (!lesson) throw new Refusal([{ path: 'lessonId', message: MSG.noLesson(lessonId as string) }])
  return lesson
}

/** Every lesson id in the store (lesson ids are unique across units). */
export async function allLessonIds(ctx: ToolContext): Promise<Set<string>> {
  const ids = new Set<string>()
  for (const u of await ctx.store.listUnits()) {
    const found = await ctx.store.getUnit(u.id)
    for (const l of found?.lessons ?? []) ids.add(l.id)
  }
  return ids
}

/** Store errors as tool errors: `id` becomes the tool's field, a revision conflict says which tool to read with. */
export function storeErrors(errors: ContentError[], idField: string, readTool: 'get_lesson' | 'get_unit', paths: [string, string][] = []): ContentError[] {
  return errors.map(e => {
    if (e.path === 'revision') return { path: 'revision', message: MSG.conflict(e.message, readTool) }
    if (e.path === 'id') return { path: idField, message: e.message }
    return { path: mapPath(e.path, paths), message: e.message }
  })
}

/** Renames a path prefix (`exercise.successCriteria[0]…` -> `criteria[0]…`). */
export function mapPath(p: string, paths: [string, string][]): string {
  for (const [from, to] of paths) {
    if (p === from) return to
    if (p.startsWith(from + '.') || p.startsWith(from + '[')) {
      const rest = p.slice(from.length)
      return to ? to + rest : rest.replace(/^\./, '')
    }
  }
  return p
}

// ----- saving lessons -----

export type LessonEcho = { lessonId: string; unitId: string; title: string; revision: number; status: Lesson['status'] }
export const echoLesson = (l: Lesson): LessonEcho => ({ lessonId: l.id, unitId: l.unitId, title: l.title, revision: l.revision, status: l.status })
export const echoUnit = (u: Unit) => ({ unitId: u.id, title: u.title, revision: u.revision, status: u.status })

export interface SaveLessonOptions {
  /** The client's expectedRevision, if it sent one. */
  expectedRevision?: number
  /** Field paths of the lesson renamed for this tool's input. */
  paths?: [string, string][]
  /** Set when the change touches the exercise: a published lesson must still validate. */
  exercise?: boolean
  /** The unit's title for validation messages. */
  unitTitle?: string
}

/**
 * Applies `change` to the stored lesson and saves it. The change is re-applied to a fresh read if
 * another writer got in between (unless the client pinned a revision with expectedRevision).
 */
export async function updateLesson(ctx: ToolContext, lessonId: unknown, change: (l: Lesson) => Lesson, opts: SaveLessonOptions = {}): Promise<Lesson> {
  for (let attempt = 0; ; attempt++) {
    const current = await loadLesson(ctx, lessonId)
    if (opts.expectedRevision !== undefined && opts.expectedRevision !== current.revision) {
      throw new Refusal([{ path: 'revision', message: MSG.conflict(`"${current.title}" changed since you read it: the current revision is ${current.revision}.`, 'get_lesson') }])
    }
    const next = change(structuredClone(current))
    await checkLessonFits(ctx, next, current, opts)
    const saved = await ctx.store.putLesson(next, { expectedRevision: current.revision })
    if (saved.ok) return saved.value
    const conflict = saved.errors.some(e => e.path === 'revision')
    if (conflict && opts.expectedRevision === undefined && attempt < 3) continue
    throw new Refusal(storeErrors(saved.errors, 'lessonId', 'get_lesson', opts.paths))
  }
}

/** Structure, file size, and (for a published lesson's exercise) validation; throws a Refusal. */
export async function checkLessonFits(ctx: ToolContext, next: Lesson, current: Lesson | null, opts: SaveLessonOptions): Promise<void> {
  const shape = validateLessonShape(next)
  if (!shape.ok) throw new Refusal(shape.errors.map(e => ({ path: mapPath(e.path, opts.paths ?? []), message: e.message })))
  const bytes = Buffer.byteLength(stableJson.lesson({ ...shape.value, revision: next.revision + 1 }), 'utf8')
  if (bytes > STORE_LIMITS.fileBytes) throw new Refusal([{ path: opts.exercise ? 'data' : 'bodyHtml', message: MSG.tooLarge(opts.exercise ? 'The model answer' : 'The lesson text', bytes) }])
  if (current?.status === 'published' && next.status === 'published') {
    if (opts.exercise) {
      const report = await checkLesson(next, { unitTitle: opts.unitTitle })
      if (!report.ok) throw new Refusal([{ path: 'exercise', message: MSG.publishedEdit(report.problems.length) }], { ...echoLesson(current), report })
    }
    if (ctx.dom.isEmpty(next.bodyHtml)) throw new Refusal([{ path: 'bodyHtml', message: MSG.publishedEmpty }])
  }
}

/** checkLesson plus the publishing rule that a lesson needs text. */
export async function fullReport(ctx: ToolContext, lesson: Lesson, unitTitle: string): Promise<ValidationReport> {
  const report = await checkLesson(lesson, { unitTitle })
  if (!ctx.dom.isEmpty(lesson.bodyHtml)) return report
  return { ...report, ok: false, problems: [MSG.emptyBody, ...report.problems] }
}

export async function unitTitleOf(ctx: ToolContext, unitId: string): Promise<string> {
  return (await ctx.store.getUnit(unitId))?.unit.title ?? unitId
}

export const okResult = <T>(r: Result<T>, idField: string, readTool: 'get_lesson' | 'get_unit'): T => {
  if (!r.ok) throw new Refusal(storeErrors(r.errors, idField, readTool))
  return r.value
}

/** Optional integer argument (zod has already checked the type). */
export const optRevision = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined)

export const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
