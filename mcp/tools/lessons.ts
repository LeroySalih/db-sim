// Lesson tools: create_lesson, get_lesson, update_lesson, set_walkthrough, reorder_lessons, delete_lesson.
// Lesson text is cleaned with sanitizeLessonHtml BEFORE it reaches the (strict) store: what was removed
// comes back as warnings so the client can fix its HTML; text that cannot be cleaned is refused.
import { z } from 'zod'
import { LIMITS, slugify } from '../../src/content/validate'
import { SANITIZE_LIMITS } from '../../src/content/sanitize'
import { TOUR_LIMITS, validateTourSteps } from '../../src/tour/validate'
import type { Lesson } from '../../src/content/types'
import {
  MAX_RETRIES, MSG, Refusal, capWarnings, checkLessonFits, done, echoLesson, loadLesson, loadUnit, imageProblems, optRevision, sameTitle,
  storeErrors, unreadableLesson, updateLesson, type ToolContext, type ToolDef,
} from './common'
import { expectedRevisionArg, orderProblems, unitIdArg } from './units'

export const lessonIdArg = z.string().describe('The lesson id (a slug such as "sort-a-query"), exactly as returned by create_lesson or get_unit.')

const n = (x: number) => x.toLocaleString('en-GB')

const LMSG = {
  bodyTooLong: (chars: number) => `bodyHtml is too long: it has ${n(chars)} characters; the limit is ${n(SANITIZE_LIMITS.maxChars)}. Shorten the text, or split the lesson in two.`,
  tooManyHints: (count: number) => `hints has ${count} hints; a lesson can have at most ${LIMITS.hints}. Merge or remove some.`,
  nothingToChange: 'Nothing to change: give title, bodyHtml and/or hints.',
  walkthroughNext: 'Try it: open the lesson in the simulator and press Show me. Each step must ring the thing it names; follow it to the end and press Check.',
  wouldDelete: (title: string, status: string) => `Nothing was deleted. To delete the ${status} lesson "${title}", call delete_lesson again with confirm: true.`,
  retired: (id: string) => `Pupils who worked on this lesson keep their saved progress in their browsers, but it is hidden now. The id "${id}" is retired: a new lesson never gets it (the deleted ids are listed in content/.deleted-ids.json; commit that file too).`,
  tooLongAfterCleaning: (chars: number) => `The text is too long after cleaning (${n(chars)} characters; the limit is ${n(LIMITS.bodyHtml)}). Shorten it.`,
  nowEmpty: 'The saved text is now empty (everything was removed). Send the text again.',
  wouldWipe: 'This would replace the lesson text with nothing, so nothing was saved. Send the text again, or pass allowEmpty: true to empty it on purpose.',
  partial: (applied: string[]) => `The new order was only partly saved: ${applied.length ? applied.map(i => `"${i}"`).join(', ') + ' now have their new place' : 'nothing was changed'} (listed in "applied"). Read the list again with get_unit and send the full order again.`,
}

/**
 * Cleans lesson HTML: the sanitised text plus warnings (what was removed, pictures that do not exist, text
 * that ended up empty), or a Refusal for text that cannot be cleaned.
 */
export async function cleanBody(ctx: ToolContext, html: string): Promise<{ html: string; warnings: string[]; empty: boolean }> {
  if (html.length > SANITIZE_LIMITS.maxChars) throw new Refusal([{ path: 'bodyHtml', message: LMSG.bodyTooLong(html.length) }])
  const s = ctx.dom.sanitize(html)
  if (s.error !== undefined) throw new Refusal([{ path: 'bodyHtml', message: s.error }])
  if (s.html.length > LIMITS.bodyHtml) throw new Refusal([{ path: 'bodyHtml', message: LMSG.tooLongAfterCleaning(s.html.length) }])
  const empty = ctx.dom.isEmpty(s.html)
  const warnings = [...s.removed, ...(await imageProblems(ctx, s.html))]
  if (empty && html.trim() !== '' && (s.removed.length > 0 || !ctx.dom.isEmpty(html))) warnings.push(LMSG.nowEmpty)
  return { html: s.html, warnings, empty }
}

/**
 * A free lesson id for `title`: not a file name on disk (so an unreadable file is never overwritten) and
 * not the id of a deleted lesson (pupils' saved progress is kept by lesson id, so it would attach to the
 * new lesson). The store checks both again under its lock when the lesson is saved.
 */
async function newLessonId(ctx: ToolContext, title: string): Promise<string> {
  const base = slugify(title, new Set())
  const onDisk = (await ctx.store.idsOnDisk()).lessons.map(l => l.id)
  if (onDisk.includes(base) && !(await ctx.store.getLesson(base))) {
    const u = await unreadableLesson(ctx, base)
    if (u) throw new Refusal([{ path: 'title', message: MSG.unreadable(`content/units/${u.file}`) }])
  }
  return slugify(title, new Set([...onDisk, ...(await ctx.store.retiredIds()).lessons]))
}

function duplicateTitle(lessons: Lesson[], title: string, except?: string): Refusal | null {
  const same = lessons.find(l => l.id !== except && sameTitle(l.title, title))
  return same ? new Refusal([{ path: 'title', message: MSG.duplicateLessonTitle(same.title, same.id) }]) : null
}

export const lessonTools: ToolDef[] = [
  {
    name: 'create_lesson',
    title: 'Create a lesson',
    description: 'Creates a draft lesson at the end of a unit, with an empty exercise on the "library" scenario (relationships on, no success criteria, no model answer). Its id is made from the title and returned as lessonId: use that id from now on. bodyHtml is cleaned: anything removed is listed in "warnings" so you can fix it.',
    input: {
      unitId: unitIdArg,
      title: z.string().describe('The lesson title pupils see, 1 to 120 characters, different from the other lessons in the unit.'),
      bodyHtml: z.string().optional().describe('Optional. The lesson text as HTML (see guide://authoring for the allowed tags). Can be set later with update_lesson.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(args, ctx) {
      const title = args.title as string
      const body = typeof args.bodyHtml === 'string' ? await cleanBody(ctx, args.bodyHtml) : { html: '', warnings: [] }
      for (let attempt = 0; ; attempt++) {
        const { unit, lessons } = await loadUnit(ctx, args.unitId)
        const dup = duplicateTitle(lessons, title)
        if (dup) throw dup
        const lesson: Lesson = {
          id: await newLessonId(ctx, title), unitId: unit.id, title,
          order: lessons.reduce((m, l) => Math.max(m, l.order), 0) + 1, status: 'draft', revision: 0,
          bodyHtml: body.html, hints: [],
          exercise: { start: { scenario: 'library', relationships: true }, successCriteria: [] },
        }
        await checkLessonFits(ctx, lesson, null, {})
        const saved = await ctx.store.putLesson(lesson, { expectedRevision: 0 })
        if (saved.ok) return done({ ...echoLesson(saved.value), order: saved.value.order, warnings: capWarnings(body.warnings) })
        if (saved.errors.some(e => e.path === 'revision') && attempt < MAX_RETRIES) continue // the id was taken meanwhile
        throw new Refusal(storeErrors(saved.errors, 'lessonId', 'get_lesson'))
      }
    },
  },
  {
    name: 'get_lesson',
    title: 'Get a lesson',
    description: 'Returns the whole lesson: title, status, revision, body HTML, hints and the exercise (start, success criteria with their checks, and the model answer).',
    input: { lessonId: lessonIdArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(args, ctx) {
      const lesson = await loadLesson(ctx, args.lessonId)
      return done({ ...echoLesson(lesson), lesson: lesson as unknown as Record<string, unknown> })
    },
  },
  {
    name: 'update_lesson',
    title: 'Update a lesson',
    description: 'Changes a lesson\'s title, text (bodyHtml) and/or hints; each one given replaces the old one. bodyHtml is cleaned and the cleaned text is saved: anything removed is listed in "warnings" (fix your HTML and send it again). Allowed on published lessons too (they stay published).',
    input: {
      lessonId: lessonIdArg,
      title: z.string().optional().describe('Optional. The new title, 1 to 120 characters.'),
      bodyHtml: z.string().optional().describe('Optional. The new lesson text as HTML (see guide://authoring). Replacing text with nothing needs allowEmpty: true.'),
      allowEmpty: z.boolean().optional().describe('Optional. true to allow bodyHtml to replace the existing text with nothing (it is refused otherwise, to prevent an accidental wipe).'),
      hints: z.array(z.string()).optional().describe(`Optional. The new list of hints, shown one at a time (at most ${LIMITS.hints}, each at most ${LIMITS.hint} characters; [] removes them).`),
      expectedRevision: expectedRevisionArg,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      if (args.title === undefined && args.bodyHtml === undefined && args.hints === undefined) throw new Refusal([{ path: '', message: LMSG.nothingToChange }])
      const hints = args.hints as string[] | undefined
      if (hints && hints.length > LIMITS.hints) throw new Refusal([{ path: 'hints', message: LMSG.tooManyHints(hints.length) }])
      const current = await loadLesson(ctx, args.lessonId)
      const body = typeof args.bodyHtml === 'string' ? await cleanBody(ctx, args.bodyHtml) : null
      if (body?.empty && !ctx.dom.isEmpty(current.bodyHtml) && args.allowEmpty !== true) throw new Refusal([{ path: 'bodyHtml', message: LMSG.wouldWipe }], { ...echoLesson(current), warnings: capWarnings(body.warnings) })
      if (typeof args.title === 'string') {
        const dup = duplicateTitle((await loadUnit(ctx, current.unitId)).lessons, args.title, current.id)
        if (dup) throw dup
      }
      const saved = await updateLesson(ctx, args.lessonId, l => ({
        ...l,
        ...(typeof args.title === 'string' ? { title: args.title } : {}),
        ...(body ? { bodyHtml: body.html } : {}),
        ...(hints ? { hints } : {}),
      }), { expectedRevision: optRevision(args.expectedRevision) })
      return done({ ...echoLesson(saved), warnings: capWarnings(body?.warnings ?? []) })
    },
  },
  {
    name: 'set_walkthrough',
    title: 'Set the Show me walkthrough',
    description: `Sets the lesson's "Show me" walkthrough: the steps that dim the screen, ring one control and say what to do, on a practice copy that is undone when it ends. steps replaces the old list; [] removes it (the lesson then has no Show me button). Each step is { id, text, target?, typed?, advance?, skipIf?, missing } as described in guide://authoring ("Walkthroughs"). At most ${TOUR_LIMITS.steps} steps. Allowed on published lessons too (they stay published).`,
    input: {
      lessonId: lessonIdArg,
      steps: z.array(z.looseObject({})).describe(`The steps in order (at most ${TOUR_LIMITS.steps}; [] removes the walkthrough). Shape and an example in guide://authoring, "Walkthroughs".`),
      expectedRevision: expectedRevisionArg,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const checked = validateTourSteps(args.steps, 'steps')
      if (!checked.ok) throw new Refusal(checked.errors)
      const steps = checked.value
      const saved = await updateLesson(ctx, args.lessonId, l => {
        const { walkthrough: _old, ...rest } = l
        return steps.length ? { ...rest, walkthrough: steps } : rest
      }, { expectedRevision: optRevision(args.expectedRevision), paths: [['walkthrough', 'steps']] })
      return done({ ...echoLesson(saved), stepCount: steps.length, ...(steps.length ? { next: LMSG.walkthroughNext } : {}) })
    },
  },
  {
    name: 'reorder_lessons',
    title: 'Reorder lessons',
    description: 'Puts a unit\'s lessons in the order given. lessonIds must list EVERY lesson id of the unit exactly once (get_unit shows them); a list with missing, unknown or repeated ids is refused and nothing changes.',
    input: {
      unitId: unitIdArg,
      lessonIds: z.array(z.string()).describe('Every lesson id of the unit, in the new order.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const { lessons } = await loadUnit(ctx, args.unitId)
      const errors = orderProblems('lessonIds', args.lessonIds as unknown[], lessons.map(l => l.id), 'get_unit')
      if (errors.length) throw new Refusal(errors)
      const out = []
      const applied: string[] = []
      for (const [i, id] of (args.lessonIds as string[]).entries()) {
        const l = lessons.find(x => x.id === id)!
        let saved = l
        if (l.order !== i + 1) {
          try {
            saved = await updateLesson(ctx, id, x => ({ ...x, order: i + 1 }))
          } catch (e) {
            if (!(e instanceof Refusal)) throw e
            throw new Refusal([...e.errors, { path: 'lessonIds', message: LMSG.partial(applied) }], { applied })
          }
          applied.push(id)
        }
        out.push({ id: saved.id, title: saved.title, order: saved.order, revision: saved.revision })
      }
      return done({ unitId: args.unitId as string, lessons: out })
    },
  },
  {
    name: 'delete_lesson',
    title: 'Delete a lesson',
    description: 'Deletes a lesson (and its exercise and model answer). Without confirm: true it deletes nothing and returns what would be deleted. Pictures are kept. Pupils\' saved work for it is kept in their browsers but hidden, as the lesson disappears from the site; its id is never reused.',
    input: {
      lessonId: lessonIdArg,
      confirm: z.boolean().optional().describe('true to really delete. Leave it out first to see what would be deleted.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    async run(args, ctx) {
      const lesson = await loadLesson(ctx, args.lessonId)
      if (args.confirm !== true) {
        return done({
          deleted: false,
          wouldDelete: { lesson: { id: lesson.id, unitId: lesson.unitId, title: lesson.title, status: lesson.status, criteriaCount: lesson.exercise.successCriteria.length } },
          message: LMSG.wouldDelete(lesson.title, lesson.status),
        })
      }
      const r = await ctx.store.deleteLesson(lesson.id)
      if (!r.ok) throw new Refusal(storeErrors(r.errors, 'lessonId', 'get_lesson'))
      return done({ deleted: true, lessonId: lesson.id, unitId: lesson.unitId, title: lesson.title, notes: [LMSG.retired(lesson.id)] })
    },
  },
]

export const LESSON_MESSAGES = LMSG
