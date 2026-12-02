// Unit tools: list_units, get_unit, create_unit, update_unit, reorder_units, delete_unit, publish_unit,
// unpublish_unit. Units are folders of lessons; a unit's id is a slug made from its title and never changes.
import { z } from 'zod'
import { slugify } from '../../src/content/validate'
import type { Lesson, Unit } from '../../src/content/types'
import {
  MAX_RETRIES, MSG, Refusal, backoff, checkIdArg, done, echoUnit, fullReport, loadUnit, optRevision, sameTitle, storeErrors,
  unreadableFiles, type ToolContext, type ToolDef,
} from './common'
import { PUBLISH_NOTE } from '../guide'

export const unitIdArg = z.string().describe('The unit id (a slug such as "queries"), exactly as returned by create_unit or list_units.')
export const expectedRevisionArg = z.number().int().optional()
  .describe('Optional. The revision you last read (from get_unit/get_lesson or the last result). If the stored revision differs, nothing is saved and you are told to read it again.')

const UMSG = {
  nothingToChange: 'Nothing to change: give title and/or summary.',
  orderMissing: (field: string, ids: string[]) => `${field} must list every id exactly once. Missing: ${ids.map(i => `"${i}"`).join(', ')}.`,
  orderUnknown: (field: string, ids: string[], where: string) => `${field} lists ids that do not exist here: ${ids.map(i => `"${i}"`).join(', ')}. Use ${where} to see the ids.`,
  orderDuplicate: (field: string, ids: string[]) => `${field} lists ${ids.map(i => `"${i}"`).join(', ')} more than once: list every id exactly once.`,
  wouldDelete: (title: string, count: number) =>
    `Nothing was deleted. Deleting unit "${title}" would also delete its ${count} lesson${count === 1 ? '' : 's'} (listed in "wouldDelete"). To delete them, call delete_unit again with confirm: true.`,
  otherFiles: (id: string, count: number) =>
    `It would also delete ${count} other file${count === 1 ? '' : 's'} or folder${count === 1 ? '' : 's'} in the unit's folder (listed in "wouldDelete.otherFiles"): move anything you want to keep out of content/units/${id} first.`,
  retired: (count: number) => count === 0 ? 'The unit id is retired: a new unit never gets it (the deleted ids are listed in content/.deleted-ids.json; commit that file too).'
    : `Pupils who worked on ${count === 1 ? 'this lesson' : 'these lessons'} keep their saved progress in their browsers, but it is hidden now. The unit and lesson ids are retired: a new unit or lesson never gets them (the deleted ids are listed in content/.deleted-ids.json; commit that file too).`,
  noPublishedLessons: 'This unit has no published lessons yet, so pupils will see nothing in it until you publish one (publish_lesson).',
  alreadyPublished: 'The unit was already published; nothing changed.',
  alreadyDraft: 'The unit was already a draft; nothing changed.',
  unpublished: 'The unit and its lessons are hidden from pupils once the content files are committed and pushed.',
  partial: (applied: string[]) => `The new order was only partly saved: ${applied.length ? applied.map(i => `"${i}"`).join(', ') + ' now have their new place' : 'nothing was changed'} (listed in "applied"). Read the list again and send the full order again.`,
  couldNotCheck: 'could not check',
}

/** Applies `change` to the stored unit and saves it (re-reading if another writer got in between). */
export async function updateUnit(ctx: ToolContext, unitId: unknown, change: (u: Unit) => Unit, expectedRevision?: number): Promise<Unit> {
  for (let attempt = 0; ; attempt++) {
    const { unit } = await loadUnit(ctx, unitId)
    if (expectedRevision !== undefined && expectedRevision !== unit.revision) {
      throw new Refusal([{ path: 'revision', message: MSG.conflict(`"${unit.title}" changed since you read it: the current revision is ${unit.revision}.`, 'get_unit') }])
    }
    const saved = await ctx.store.putUnit(change({ ...unit }), { expectedRevision: unit.revision })
    if (saved.ok) return saved.value
    if (saved.errors.some(e => e.path === 'revision') && expectedRevision === undefined) {
      if (attempt < MAX_RETRIES) { await backoff(attempt); continue }
      throw new Refusal([{ path: 'revision', message: MSG.contended }])
    }
    throw new Refusal(storeErrors(saved.errors, 'unitId', 'get_unit'))
  }
}

/** The full-list rule of reorder_units / reorder_lessons; returns the problems (empty when the list is exact). */
export function orderProblems(field: string, given: unknown[], existing: string[], where: string) {
  const errors = given.flatMap((id, i) => {
    const bad = checkIdArg(`${field}[${i}]`, id, where)
    return bad ? [bad] : []
  })
  if (errors.length) return errors
  const ids = given as string[]
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const id of ids) (seen.has(id) ? dup : seen).add(id)
  const missing = existing.filter(id => !seen.has(id))
  const unknown = [...seen].filter(id => !existing.includes(id))
  if (missing.length) errors.push({ path: field, message: UMSG.orderMissing(field, missing) })
  if (unknown.length) errors.push({ path: field, message: UMSG.orderUnknown(field, unknown, where) })
  if (dup.size) errors.push({ path: field, message: UMSG.orderDuplicate(field, [...dup]) })
  return errors
}

const lessonSummary = (l: Lesson) => ({
  id: l.id, title: l.title, order: l.order, status: l.status, revision: l.revision,
  criteriaCount: l.exercise.successCriteria.length, hasExample: l.exercise.example !== undefined,
})

const unitSummary = (u: Unit, lessonCount: number) => ({
  id: u.id, title: u.title, ...(u.summary !== undefined ? { summary: u.summary } : {}), order: u.order, status: u.status, revision: u.revision, lessonCount,
})

export const unitTools: ToolDef[] = [
  {
    name: 'list_units',
    title: 'List units',
    description: 'Lists every unit in order with its id, title, summary, status (draft or published), revision and number of lessons, plus "unreadable": content files that exist but cannot be read (for example after a git merge conflict). No lesson text: use get_unit for a unit\'s lessons.',
    input: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(_args, ctx) {
      const units = []
      for (const u of await ctx.store.listUnits()) units.push(unitSummary(u, (await ctx.store.getUnit(u.id))?.lessons.length ?? 0))
      return done({ units, unreadable: await unreadableFiles(ctx) })
    },
  },
  {
    name: 'get_unit',
    title: 'Get a unit',
    description: 'Returns one unit and a summary of each of its lessons (id, title, order, status, revision, number of success criteria, whether a model answer is set), plus "unreadable": files in the unit that exist but cannot be read. Lesson validation is "unknown" unless validate is true, which dry-runs every lesson (slower).',
    input: {
      unitId: unitIdArg,
      validate: z.boolean().optional().describe('Optional. true to dry-run every lesson (as validate_lesson does) and report "ok" or "problems" with a count for each.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(args, ctx) {
      const { unit, lessons } = await loadUnit(ctx, args.unitId)
      const out = []
      for (const l of lessons) {
        if (args.validate !== true) { out.push({ ...lessonSummary(l), validation: 'unknown' }); continue }
        try {
          const report = await fullReport(ctx, l, unit.title)
          out.push({ ...lessonSummary(l), validation: report.ok ? 'ok' : 'problems', problemCount: report.problems.length })
        } catch (e) {
          if (!(e instanceof Refusal)) throw e
          out.push({ ...lessonSummary(l), validation: UMSG.couldNotCheck, reason: e.errors[0]?.message ?? '' })
        }
      }
      const unreadable = (await unreadableFiles(ctx, unit.id)).map(u => ({ file: u.file.slice(unit.id.length + 1) || u.file, reason: u.reason }))
      return done({ ...echoUnit(unit), ...(unit.summary !== undefined ? { summary: unit.summary } : {}), order: unit.order, lessons: out, unreadable })
    },
  },
  {
    name: 'create_unit',
    title: 'Create a unit',
    description: 'Creates a draft unit (a named group of lessons) at the end of the unit list. Its id is made from the title and returned as unitId: use that id from now on. Titles must be different from other units\' titles.',
    input: {
      title: z.string().describe('The unit title pupils see, 1 to 120 characters, e.g. "Queries".'),
      summary: z.string().optional().describe('Optional. One or two sentences about the unit, at most 500 characters.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async run(args, ctx) {
      const title = args.title as string
      for (let attempt = 0; ; attempt++) {
        const units = await ctx.store.listUnits()
        const same = units.find(u => sameTitle(u.title, title))
        if (same) throw new Refusal([{ path: 'title', message: MSG.duplicateUnitTitle(same.title, same.id) }])
        const onDisk = (await ctx.store.idsOnDisk()).units
        const base = slugify(title, new Set())
        if (onDisk.includes(base) && !units.some(u => u.id === base)) throw new Refusal([{ path: 'title', message: MSG.unreadable(`content/units/${base}`) }])
        // Never the id of a deleted unit; the store checks again under its lock.
        const id = slugify(title, new Set([...units.map(u => u.id), ...onDisk, ...(await ctx.store.retiredIds()).units]))
        const order = units.reduce((m, u) => Math.max(m, u.order), 0) + 1
        const unit: Unit = { id, title, ...(args.summary !== undefined ? { summary: args.summary as string } : {}), order, status: 'draft', revision: 0 }
        const saved = await ctx.store.putUnit(unit, { expectedRevision: 0 })
        if (saved.ok) return done({ ...echoUnit(saved.value), ...(saved.value.summary !== undefined ? { summary: saved.value.summary } : {}), order: saved.value.order })
        if (saved.errors.some(e => e.path === 'revision') && attempt < MAX_RETRIES) continue // the id was taken meanwhile
        throw new Refusal(storeErrors(saved.errors, 'unitId', 'get_unit'))
      }
    },
  },
  {
    name: 'update_unit',
    title: 'Update a unit',
    description: 'Changes a unit\'s title and/or summary (an empty summary removes it). The unit id never changes. Pass expectedRevision to be sure you are not overwriting someone else\'s change.',
    input: {
      unitId: unitIdArg,
      title: z.string().optional().describe('Optional. The new title, 1 to 120 characters, different from other units\' titles.'),
      summary: z.string().optional().describe('Optional. The new summary, at most 500 characters; "" removes it.'),
      expectedRevision: expectedRevisionArg,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      if (args.title === undefined && args.summary === undefined) throw new Refusal([{ path: '', message: UMSG.nothingToChange }])
      await loadUnit(ctx, args.unitId)
      if (typeof args.title === 'string') {
        const same = (await ctx.store.listUnits()).find(u => u.id !== args.unitId && sameTitle(u.title, args.title as string))
        if (same) throw new Refusal([{ path: 'title', message: MSG.duplicateUnitTitle(same.title, same.id) }])
      }
      const saved = await updateUnit(ctx, args.unitId, u => {
        const next: Unit = { ...u }
        if (typeof args.title === 'string') next.title = args.title
        if (args.summary === '') delete next.summary
        else if (typeof args.summary === 'string') next.summary = args.summary
        return next
      }, optRevision(args.expectedRevision))
      return done({ ...echoUnit(saved), ...(saved.summary !== undefined ? { summary: saved.summary } : {}), order: saved.order })
    },
  },
  {
    name: 'reorder_units',
    title: 'Reorder units',
    description: 'Puts the units in the order given. unitIds must list EVERY unit id exactly once (list_units shows them); a list with missing, unknown or repeated ids is refused and nothing changes.',
    input: {
      unitIds: z.array(z.string()).describe('Every unit id, in the new order.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const units = await ctx.store.listUnits()
      const errors = orderProblems('unitIds', args.unitIds as unknown[], units.map(u => u.id), 'list_units')
      if (errors.length) throw new Refusal(errors)
      const out = []
      const applied: string[] = []
      for (const [i, id] of (args.unitIds as string[]).entries()) {
        const u = units.find(x => x.id === id)!
        let saved = u
        if (u.order !== i + 1) {
          try {
            saved = await updateUnit(ctx, id, x => ({ ...x, order: i + 1 }))
          } catch (e) {
            if (!(e instanceof Refusal)) throw e
            throw new Refusal([...e.errors, { path: 'unitIds', message: UMSG.partial(applied) }], { applied })
          }
          applied.push(id)
        }
        out.push({ id: saved.id, title: saved.title, order: saved.order, revision: saved.revision })
      }
      return done({ units: out })
    },
  },
  {
    name: 'delete_unit',
    title: 'Delete a unit',
    description: 'Deletes a unit AND all its lessons (and anything else in its folder). Without confirm: true it deletes nothing and returns what would be deleted (the lesson titles and count, unreadable files and any other files in the folder): show that to the teacher before confirming. Pictures are kept. Deleted unit and lesson ids are never reused.',
    input: {
      unitId: unitIdArg,
      confirm: z.boolean().optional().describe('true to really delete. Leave it out first to see what would be deleted.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    async run(args, ctx) {
      const { unit, lessons } = await loadUnit(ctx, args.unitId)
      // Lesson files that exist but cannot be read are deleted too, so they are listed and counted; so is
      // everything else in the unit's folder (stray files, subfolders), which is never removed unlisted.
      const readable = new Set(lessons.map(l => `${unit.id}/lessons/${l.id}.json`))
      const unreadable = (await unreadableFiles(ctx, unit.id)).filter(u => !readable.has(u.file))
      const known = new Set(['unit.json', 'lessons/', ...[...readable, ...unreadable.map(u => u.file)].map(f => f.slice(unit.id.length + 1))])
      const otherFiles = ((await ctx.store.unitFiles(unit.id)) ?? []).filter(f => !known.has(f))
      if (args.confirm !== true) {
        const unreadableLessons = unreadable.filter(u => /^[^/]+\/lessons\/[a-z0-9][a-z0-9-]{0,63}\.json$/.test(u.file))
        const count = lessons.length + unreadableLessons.length
        return done({
          deleted: false,
          wouldDelete: {
            unit: { id: unit.id, title: unit.title, status: unit.status },
            lessons: lessons.map(l => ({ id: l.id, title: l.title, status: l.status })),
            unreadable: unreadable.map(u => ({ file: u.file.slice(unit.id.length + 1), reason: u.reason })),
            otherFiles,
            lessonCount: count,
          },
          message: UMSG.wouldDelete(unit.title, count) + (otherFiles.length ? ' ' + UMSG.otherFiles(unit.id, otherFiles.length) : ''),
        })
      }
      const r = await ctx.store.deleteUnit(unit.id)
      if (!r.ok) throw new Refusal(storeErrors(r.errors, 'unitId', 'get_unit'))
      return done({
        deleted: true, unitId: unit.id, title: unit.title, deletedLessons: r.value.deletedLessons,
        ...(otherFiles.length ? { deletedOtherFiles: otherFiles } : {}),
        notes: [UMSG.retired(r.value.deletedLessons.length)],
      })
    },
  },
  {
    name: 'publish_unit',
    title: 'Publish a unit',
    description: 'Marks a unit as published so its published lessons are shown to pupils (after the content files are committed and pushed). Draft lessons in it stay hidden.',
    input: { unitId: unitIdArg },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const { unit, lessons } = await loadUnit(ctx, args.unitId)
      const warnings = lessons.some(l => l.status === 'published') ? [] : [UMSG.noPublishedLessons]
      if (unit.status === 'published') return done({ ...echoUnit(unit), warnings, notes: [UMSG.alreadyPublished] })
      const saved = await updateUnit(ctx, unit.id, u => ({ ...u, status: 'published' }))
      return done({ ...echoUnit(saved), warnings, notes: [PUBLISH_NOTE] })
    },
  },
  {
    name: 'unpublish_unit',
    title: 'Unpublish a unit',
    description: 'Makes a unit a draft again, hiding it and all its lessons from pupils (after the content files are committed and pushed). The lessons keep their own status.',
    input: { unitId: unitIdArg },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const { unit } = await loadUnit(ctx, args.unitId)
      if (unit.status === 'draft') return done({ ...echoUnit(unit), notes: [UMSG.alreadyDraft] })
      const saved = await updateUnit(ctx, unit.id, u => ({ ...u, status: 'draft' }))
      return done({ ...echoUnit(saved), notes: [UMSG.unpublished] })
    },
  },
]

export const UNIT_MESSAGES = UMSG
