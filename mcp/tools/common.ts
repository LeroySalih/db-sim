// Shared pieces of the authoring tools: the tool definition type, results (structuredContent plus the
// same JSON as text), id checks, reading units and lessons (and saying when a file exists but cannot be
// read), saving lessons through the store, running the dry run in the check worker, and picture checks.
// Node-only. Messages are drafted wording (docs/superpowers/plans/ui-wording-for-review.md); they never
// include lesson HTML or picture bytes, and only revision conflicts invite a retry.
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import type { ZodRawShape } from 'zod'
import type { ValidationReport } from '../../src/content/validateLesson'
import { validateLesson as validateLessonShape } from '../../src/content/validate'
import type { ContentError, Lesson, Result, Unit } from '../../src/content/types'
import { idError, STORE_LIMITS, type ContentStore } from '../store'
import { stableJson } from '../fsutil'
import { CheckFailure, type Checker } from '../checker'
import type { LessonDom } from './dom'

export interface ToolContext {
  store: ContentStore
  dom: LessonDom
  checker: Checker
  /** Aborted when the client cancels this call. */
  signal?: AbortSignal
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
const seconds = (ms: number) => `${Number((ms / 1000).toFixed(1)).toLocaleString('en-GB')} s`

export const MAX_WARNINGS = 50

export const MSG = {
  badId: (field: string, why: string, where: string) => `${field}: ${why} Use ${where} to see the ids.`,
  noUnit: (id: string) => `Unit "${id}" does not exist. Use list_units to see the unit ids.`,
  noLesson: (id: string) => `Lesson "${id}" does not exist. Use get_unit (or list_units) to see the lesson ids.`,
  unreadable: (file: string) => `A file with this name already exists but can't be read: ${file}. Fix or delete it first (it may contain a git merge conflict).`,
  conflict: (storeMessage: string, tool: 'get_lesson' | 'get_unit') =>
    `${storeMessage.replace(/ Read it again and retry\.$/, '')} Call ${tool} to read the current version, then make your change to that version (pass its revision as expectedRevision).`,
  contended: 'Another change was made at the same moment; try again.',
  failed: (tool: string, readTool: string) =>
    `The server could not finish ${tool}. It may or may not have saved the change: call ${readTool} to see what is stored before doing anything else.`,
  tooLarge: (what: string, bytes: number) =>
    `${what} would make the lesson file ${n(Math.ceil(bytes / 1024))} KB; a lesson file can be at most ${n(STORE_LIMITS.fileBytes / 1024)} KB. Make the model answer or the lesson smaller.`,
  publishedEdit: (count: number) =>
    `This lesson is published, so its exercise can only be changed to one that still passes validation, and this change gives ${count} problem${count === 1 ? '' : 's'} (listed in "report"). Nothing was saved. Fix the problems, or call unpublish_lesson first.`,
  emptyBody: 'Add the lesson text first.',
  publishedEmpty: 'A published lesson needs text: write the lesson text, or call unpublish_lesson first.',
  publishedPicture: (problem: string) => `${problem} This lesson is published, so its pictures must exist: nothing was saved. Fix the picture (use the html that add_image returned), or call unpublish_lesson first.`,
  duplicateUnitTitle: (title: string, id: string) => `There is already a unit called "${title}" (id "${id}"): use that unit, or choose a different title.`,
  duplicateLessonTitle: (title: string, id: string) => `This unit already has a lesson called "${title}" (id "${id}"): use that lesson, or choose a different title.`,
  requestTooLarge: (chars: number, max: number) => `The request is too large (${n(chars)} characters; the limit is ${n(max)}). Send pictures with add_image one at a time and keep model answers small.`,
  missingImage: (src: string) => `The image ${src} does not exist. Add it with add_image and use the returned html.`,
  checkTimeout: (ms: number, running?: string) =>
    `Checking this lesson took too long (more than ${seconds(ms)}) and was stopped.${running ? ` It was running ${running}.` : ''} A reference query probably never finishes (recursive WITH, a cross join of many tables, randomblob). Simplify the reference SQL.`,
  checkCrash: (running?: string) =>
    `Checking this lesson stopped unexpectedly (it probably used too much memory).${running ? ` It was running ${running}.` : ''} A reference query probably never finishes (recursive WITH, a cross join of many tables, randomblob). Simplify the reference SQL.`,
  checkCancelled: 'The check was cancelled.',
  checkMemory: (mb: number, running?: string) =>
    `Checking this lesson used too much memory (more than ${n(mb)} MB) and was stopped.${running ? ` It was running ${running}.` : ''} A reference query probably builds a huge result (recursive WITH, a cross join of many tables, randomblob, sorting very large values). Simplify the reference SQL.`,
  checkUnavailable: (reason?: string) =>
    `The lesson checker could not be started${reason ? ` (${reason})` : ''}, so the lesson was not checked. Make sure the project's packages are installed (npm install) and Node is 22.15 or newer, then start the server again.`,
  imageCase: (src: string) => `The image ${src} must start with lowercase "lesson-assets/" (web addresses are case-sensitive): use the html that add_image returned.`,
  moreWarnings: (count: number) => `… and ${count} more.`,
}

/** At most MAX_WARNINGS warnings, then one "and N more". */
export function capWarnings(list: string[]): string[] {
  return list.length <= MAX_WARNINGS ? list : [...list.slice(0, MAX_WARNINGS), MSG.moreWarnings(list.length - MAX_WARNINGS)]
}

// ----- ids and unreadable files -----

/** A tool argument that names a unit or lesson: a slug, never a path. Untrimmed on purpose: the client must use the echoed id. */
export function checkIdArg(field: string, value: unknown, where: string): ContentError | null {
  const why = idError(value)
  return why ? { path: field, message: MSG.badId(field, why, where) } : null
}

export interface Unreadable { file: string; reason: string }

/** Files under content/units (optionally one unit's folder) that exist but could not be read. Paths relative to content/units. */
export async function unreadableFiles(ctx: ToolContext, unitId?: string): Promise<Unreadable[]> {
  const prefix = unitId ? `content/units/${unitId}/` : 'content/units/'
  const out = new Map<string, string>()
  for (const p of await ctx.store.problems()) {
    if (!(p.file + '/').startsWith(prefix) && !p.file.startsWith(prefix)) continue
    const file = p.file.slice('content/units/'.length)
    if (!out.has(file)) out.set(file, p.message)
  }
  return [...out].map(([file, reason]) => ({ file, reason }))
}

/** The unreadable file that holds unit `id` (its folder or unit.json), if any. */
async function unreadableUnit(ctx: ToolContext, id: string): Promise<Unreadable | undefined> {
  return (await unreadableFiles(ctx, id)).find(u => u.file === id || u.file === `${id}/unit.json`)
}

/** The unreadable lesson file named `id`.json in any unit, if any. */
export async function unreadableLesson(ctx: ToolContext, id: string): Promise<Unreadable | undefined> {
  return (await unreadableFiles(ctx)).find(u => new RegExp(`^[^/]+/lessons/${id}\\.json$`).test(u.file))
}

export async function loadUnit(ctx: ToolContext, unitId: unknown, field = 'unitId'): Promise<{ unit: Unit; lessons: Lesson[] }> {
  const bad = checkIdArg(field, unitId, 'list_units')
  if (bad) throw new Refusal([bad])
  const found = await ctx.store.getUnit(unitId as string)
  if (found) return found
  const u = await unreadableUnit(ctx, unitId as string)
  throw new Refusal([{ path: field, message: u ? MSG.unreadable(`content/units/${u.file}`) : MSG.noUnit(unitId as string) }])
}

export async function loadLesson(ctx: ToolContext, lessonId: unknown): Promise<Lesson> {
  const bad = checkIdArg('lessonId', lessonId, 'get_unit')
  if (bad) throw new Refusal([bad])
  const lesson = await ctx.store.getLesson(lessonId as string)
  if (lesson) return lesson
  const u = await unreadableLesson(ctx, lessonId as string)
  throw new Refusal([{ path: 'lessonId', message: u ? MSG.unreadable(`content/units/${u.file}`) : MSG.noLesson(lessonId as string) }])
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

// ----- saving -----

export type LessonEcho = { lessonId: string; unitId: string; title: string; revision: number; status: Lesson['status'] }
export const echoLesson = (l: Lesson): LessonEcho => ({ lessonId: l.id, unitId: l.unitId, title: l.title, revision: l.revision, status: l.status })
export const echoUnit = (u: Unit) => ({ unitId: u.id, title: u.title, revision: u.revision, status: u.status })

/** Without the client's expectedRevision a contended write is retried this many times, with a short backoff. */
export const MAX_RETRIES = 10
export const backoff = (attempt: number) => new Promise(r => setTimeout(r, Math.min(5 * 2 ** attempt, 200) + Math.random() * 10))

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
    if (conflict && opts.expectedRevision === undefined) {
      if (attempt < MAX_RETRIES) { await backoff(attempt); continue }
      throw new Refusal([{ path: 'revision', message: MSG.contended }])
    }
    throw new Refusal(storeErrors(saved.errors, 'lessonId', 'get_lesson', opts.paths))
  }
}

/** Structure, file size, and (for a published lesson) the publishing gates; throws a Refusal. */
export async function checkLessonFits(ctx: ToolContext, next: Lesson, current: Lesson | null, opts: SaveLessonOptions): Promise<void> {
  const shape = validateLessonShape(next)
  if (!shape.ok) throw new Refusal(shape.errors.map(e => ({ path: mapPath(e.path, opts.paths ?? []), message: e.message })))
  const bytes = Buffer.byteLength(stableJson.lesson({ ...shape.value, revision: next.revision + 1 }), 'utf8')
  if (bytes > STORE_LIMITS.fileBytes) throw new Refusal([{ path: opts.exercise ? 'data' : 'bodyHtml', message: MSG.tooLarge(opts.exercise ? 'The model answer' : 'The lesson text', bytes) }])
  if (current?.status === 'published' && next.status === 'published') {
    if (opts.exercise) {
      const report = await fullReport(ctx, next, opts.unitTitle ?? next.unitId)
      if (!report.ok) throw new Refusal([{ path: 'exercise', message: MSG.publishedEdit(report.problems.length) }], { ...echoLesson(current), report })
    }
    if (ctx.dom.isEmpty(next.bodyHtml)) throw new Refusal([{ path: 'bodyHtml', message: MSG.publishedEmpty }])
    // New text must not point at a missing or wrong-case picture (the text it replaces is not re-checked).
    if (next.bodyHtml !== current.bodyHtml) {
      const pictures = await imageProblems(ctx, next.bodyHtml)
      if (pictures.length) throw new Refusal(pictures.map(p => ({ path: 'bodyHtml', message: MSG.publishedPicture(p) })), echoLesson(current))
    }
  }
}

// ----- the dry run and pictures -----

/** checkLesson in the check worker; a timeout, crash or cancel becomes a Refusal at path "checks". */
export async function runCheck(ctx: ToolContext, lesson: Lesson, unitTitle: string): Promise<ValidationReport> {
  try {
    return await ctx.checker.check(lesson, unitTitle, ctx.signal)
  } catch (e) {
    if (!(e instanceof CheckFailure)) throw e
    const message = e.kind === 'timeout' ? MSG.checkTimeout(ctx.checker.timeoutMs, e.running)
      : e.kind === 'memory' ? MSG.checkMemory(ctx.checker.memoryMb, e.running)
        : e.kind === 'crash' ? MSG.checkCrash(e.running)
          : e.kind === 'unavailable' ? MSG.checkUnavailable(e.reason)
            : MSG.checkCancelled
    throw new Refusal([{ path: 'checks', message }], echoLesson(lesson))
  }
}

/**
 * Problems with the text's lesson pictures (the sanitiser accepts the folder name in any case): a src that is
 * not exactly `lesson-assets/…` in lowercase, or a picture that is not stored. One message per picture.
 */
export async function imageProblems(ctx: ToolContext, html: string): Promise<string[]> {
  const srcs = [...new Set(ctx.dom.imageSources(html).filter(s => s.toLowerCase().startsWith('lesson-assets/')))]
  if (srcs.length === 0) return []
  const have = new Set(await ctx.store.listAssets())
  return srcs.flatMap(src => (!src.startsWith('lesson-assets/') ? [MSG.imageCase(src)] : have.has(src) ? [] : [MSG.missingImage(src)]))
}

/** The dry run plus the publishing rules for the text: it must show something, and its pictures must exist. */
export async function fullReport(ctx: ToolContext, lesson: Lesson, unitTitle: string, checked?: ValidationReport): Promise<ValidationReport> {
  const report = checked ?? await runCheck(ctx, lesson, unitTitle)
  const text = [
    ...(ctx.dom.isEmpty(lesson.bodyHtml) ? [MSG.emptyBody] : []),
    ...(await imageProblems(ctx, lesson.bodyHtml)),
  ]
  return text.length ? { ...report, ok: false, problems: [...text, ...report.problems] } : report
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
