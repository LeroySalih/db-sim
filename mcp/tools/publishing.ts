// validate_lesson, publish_lesson, unpublish_lesson. A lesson is published only when it has text and the
// dry run (checkLesson, with the stored model answer) finds no problems: every checked criterion fails at
// the start and passes with the model answer, and every reference SQL runs on the visible and hidden data.
import { MSG, Refusal, capWarnings, done, echoLesson, fullReport, loadLesson, loadUnit, missingImages, runCheck, storeErrors, type ToolDef } from './common'
import { lessonIdArg } from './lessons'
import { PUBLISH_NOTE } from '../guide'

const PMSG = {
  refused: (count: number) => `The lesson cannot be published: validation found ${count} problem${count === 1 ? '' : 's'} (listed in "report"). Fix them, then call publish_lesson again.`,
  draftUnit: (title: string) => `Its unit "${title}" is a draft, so pupils will not see this lesson until you call publish_unit.`,
  alreadyPublished: 'The lesson was already published; nothing changed.',
  alreadyDraft: 'The lesson was already a draft; nothing changed.',
  unpublished: 'The lesson is hidden from pupils once the content files are committed and pushed. Pupils\' saved work for it is kept.',
}

export const publishingTools: ToolDef[] = [
  {
    name: 'validate_lesson',
    title: 'Validate a lesson',
    description: 'Dry-runs the lesson without changing it: the lesson must have text, every check must be well-formed, every checked criterion must FAIL on the starting database and PASS with the model answer, and every reference SQL must run on the visible and hidden data. Returns the report (ok, problems, atStart, withExample, warnings).',
    input: { lessonId: lessonIdArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(args, ctx) {
      const lesson = await loadLesson(ctx, args.lessonId)
      const { unit } = await loadUnit(ctx, lesson.unitId)
      return done({ ...echoLesson(lesson), report: await fullReport(ctx, lesson, unit.title) })
    },
  },
  {
    name: 'publish_lesson',
    title: 'Publish a lesson',
    description: 'Publishes a lesson after validating it (as validate_lesson). Refused, with the report, while validation finds problems, and refused when the lesson has no text. A lesson in a draft unit is saved as published but stays hidden until publish_unit. Pupils see it after the content files are committed and pushed.',
    input: { lessonId: lessonIdArg },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const lesson = await loadLesson(ctx, args.lessonId)
      const { unit } = await loadUnit(ctx, lesson.unitId)
      const checks = await runCheck(ctx, lesson, unit.title)
      const report = await fullReport(ctx, lesson, unit.title, checks)
      if (!report.ok) {
        const errors = [
          ...(ctx.dom.isEmpty(lesson.bodyHtml) ? [{ path: 'bodyHtml', message: MSG.emptyBody }] : []),
          ...(await missingImages(ctx, lesson.bodyHtml)).map(src => ({ path: 'bodyHtml', message: MSG.missingImage(src) })),
          ...(checks.ok ? [] : [{ path: 'exercise', message: PMSG.refused(checks.problems.length) }]),
        ]
        throw new Refusal(errors, { ...echoLesson(lesson), report })
      }
      const notes = unit.status === 'draft' ? [PMSG.draftUnit(unit.title)] : []
      if (lesson.status === 'published') return done({ ...echoLesson(lesson), unitStatus: unit.status, warnings: capWarnings(report.warnings), notes: [PMSG.alreadyPublished, ...notes] })
      const saved = await ctx.store.putLesson({ ...lesson, status: 'published' }, { expectedRevision: lesson.revision })
      if (!saved.ok) throw new Refusal(storeErrors(saved.errors, 'lessonId', 'get_lesson'))
      return done({ ...echoLesson(saved.value), unitStatus: unit.status, warnings: capWarnings(report.warnings), notes: [...notes, PUBLISH_NOTE] })
    },
  },
  {
    name: 'unpublish_lesson',
    title: 'Unpublish a lesson',
    description: 'Makes a lesson a draft again so pupils no longer see it (after the content files are committed and pushed). Nothing else changes; pupils\' saved work is kept.',
    input: { lessonId: lessonIdArg },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const lesson = await loadLesson(ctx, args.lessonId)
      if (lesson.status === 'draft') return done({ ...echoLesson(lesson), notes: [PMSG.alreadyDraft] })
      const saved = await ctx.store.putLesson({ ...lesson, status: 'draft' }, { expectedRevision: lesson.revision })
      if (!saved.ok) throw new Refusal(storeErrors(saved.errors, 'lessonId', 'get_lesson'))
      return done({ ...echoLesson(saved.value), notes: [PMSG.unpublished] })
    },
  },
]

export const PUBLISHING_MESSAGES = PMSG
