// Exercise tools: set_exercise_start, set_success_criteria, set_example_solution. Each replaces one part of
// the lesson's single exercise. On a PUBLISHED lesson the change is saved only if the lesson still passes
// validation (otherwise the report comes back and nothing changes); drafts may be incomplete.
import { z } from 'zod'
import { resolveStart, startWarnings } from '../../src/content/scenarios'
import { compileLesson } from '../../src/content/compile'
import { MAX_EXAMPLE_RECORDS } from '../../src/content/validateLesson'
import { LIMITS, slugify, validateCheckDetails } from '../../src/content/validate'
import type { Check } from '../../src/checks/types'
import type { ContentError, ExerciseStart, Lesson, SuccessCriterion } from '../../src/content/types'
import type { DatabaseModel, Dataset } from '../../src/model/types'
import { Refusal, capWarnings, done, echoLesson, loadLesson, mapPath, optRevision, unitTitleOf, updateLesson, type ToolContext, type ToolDef } from './common'
import { exampleShapeErrors } from '../modelShape'
import { sampleData } from './meta'
import { lessonIdArg } from './lessons'
import { expectedRevisionArg } from './units'

const EMSG = {
  tooManyCriteria: (count: number) => `criteria has ${count} items; a lesson can have at most ${LIMITS.criteria}. Merge some, or split the lesson.`,
  tooManyRows: (count: number) => `data has ${count.toLocaleString('en-GB')} records in all; a model answer can have at most ${MAX_EXAMPLE_RECORDS.toLocaleString('en-GB')}. Use the scenario's data plus only the records the pupil adds.`,
  next: 'Call validate_lesson to try the checks against the start and this model answer.',
  startBroken: 'The lesson\'s start database cannot be made: fix it with set_exercise_start first.',
  howToUse: 'This is the database the pupil starts with. To make the model answer: copy model and data, apply the change the pupil must make, and send the result to set_example_solution.',
}

const fmt = (e: ContentError, paths: [string, string][]) => {
  const p = mapPath(e.path, paths)
  return p ? `${p}: ${e.message}` : e.message
}

const CRITERIA_PATHS: [string, string][] = [['exercise.successCriteria', 'criteria'], ['exercise.start', 'start']]

/** Warnings from compiling the saved lesson (names the start lacks, and so on), in the tool's own paths. */
async function compileWarnings(ctx: ToolContext, lesson: Lesson): Promise<string[]> {
  const c = compileLesson(lesson, { unitTitle: await unitTitleOf(ctx, lesson.unitId) })
  return c.warnings.map(w => fmt(w, CRITERIA_PATHS))
}

const startShape = {
  lessonId: lessonIdArg,
  scenario: z.string().describe('The starting database: a scenario id from list_scenarios, e.g. "library".'),
  relationships: z.boolean().describe('true to start with the scenario\'s relationships, false to start without any (for lessons where pupils create them).'),
  tables: z.array(z.string()).optional().describe('Optional. Keep only these tables of the scenario (e.g. ["tblBooks"]). Leave out to keep them all.'),
  withoutKeys: z.array(z.string()).optional().describe('Optional. Remove the primary key of these tables, so the pupil sets it (relationships that need the key are dropped too).'),
  savedQueries: z.array(z.looseObject({})).optional().describe('Optional. Saved queries the pupil starts with: QueryDef objects { name, sources, joins, columns, totals } (shape and example in guide://authoring, "Database shapes").'),
  forms: z.array(z.looseObject({})).optional().describe('Optional. Forms the pupil starts with: FormDef objects (shape and example in guide://authoring).'),
  reports: z.array(z.looseObject({})).optional().describe('Optional. Reports the pupil starts with: ReportDef objects (shape and example in guide://authoring).'),
  expectedRevision: expectedRevisionArg,
}

const criterionShape = z.strictObject({
  id: z.string().optional().describe('Optional. A slug unique in the lesson; made from the text when left out.'),
  text: z.string().describe('What the pupil must achieve, in words a pupil understands (1 to 300 characters).'),
  checks: z.array(z.looseObject({
    id: z.string().optional().describe('Optional. Unique in the lesson; c1, c2, … when left out.'),
    kind: z.string().describe('The check kind (describe_check_kinds lists them).'),
  })).optional().describe('The checks that decide this criterion (all must pass). Required unless selfCheck is true.'),
  selfCheck: z.boolean().optional().describe('true for a tick-box the pupil ticks themselves (no checks; not counted when marking).'),
})

export const exerciseTools: ToolDef[] = [
  {
    name: 'set_exercise_start',
    title: 'Set the starting database',
    description: 'Sets the database the pupil starts the exercise with: a scenario (list_scenarios), with or without its relationships, optionally only some tables, some primary keys removed, and saved queries, forms or reports added. Replaces the previous start. Returns warnings worth a look.',
    input: startShape,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const start: ExerciseStart = { scenario: args.scenario as string, relationships: args.relationships as boolean }
      for (const k of ['tables', 'withoutKeys', 'savedQueries', 'forms', 'reports'] as const) {
        if (args[k] !== undefined) (start as unknown as Record<string, unknown>)[k] = args[k]
      }
      const current = await loadLesson(ctx, args.lessonId)
      const resolved = resolveStart(start)
      if (!resolved.ok) throw new Refusal(resolved.errors)
      const saved = await updateLesson(ctx, args.lessonId, l => ({ ...l, exercise: { ...l.exercise, start } }), {
        expectedRevision: optRevision(args.expectedRevision), exercise: true, paths: [['exercise.start', '']], unitTitle: await unitTitleOf(ctx, current.unitId),
      })
      const warnings = startWarnings(start).map(w => fmt(w, []))
      return done({ ...echoLesson(saved), start, warnings: capWarnings(warnings) })
    },
  },
  {
    name: 'set_success_criteria',
    title: 'Set the success criteria',
    description: 'Replaces the lesson\'s success criteria. Each criterion is a sentence for the pupil plus the checks that decide it (all must pass), or a self-check tick-box (selfCheck: true). Every check is validated (describe_check_kinds explains the kinds); a bad check is refused with its path, e.g. criteria[0].checks[1].expect.type. Returns warnings worth a look.',
    input: {
      lessonId: lessonIdArg,
      criteria: z.array(criterionShape).describe(`The new list of success criteria, in the order pupils see them (at most ${LIMITS.criteria}).`),
      expectedRevision: expectedRevisionArg,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const given = args.criteria as { id?: string; text: string; checks?: Record<string, unknown>[]; selfCheck?: boolean }[]
      if (given.length > LIMITS.criteria) throw new Refusal([{ path: 'criteria', message: EMSG.tooManyCriteria(given.length) }])
      const current = await loadLesson(ctx, args.lessonId)
      // Fill in missing ids: criterion ids from the text, check ids c1, c2, … (unique in the lesson).
      const takenCriteria = new Set(given.flatMap(c => (typeof c.id === 'string' ? [c.id] : [])))
      const takenChecks = new Set(given.flatMap(c => (c.checks ?? []).flatMap(k => (typeof k.id === 'string' ? [k.id] : []))))
      let next = 1
      const freshCheckId = () => { while (takenChecks.has(`c${next}`)) next++; takenChecks.add(`c${next}`); return `c${next}` }
      const errors: ContentError[] = []
      const criteria: SuccessCriterion[] = given.map((c, i) => {
        let id = c.id
        if (id === undefined) { id = slugify(c.text, takenCriteria); takenCriteria.add(id) }
        if (c.selfCheck === true && c.checks === undefined) return { id, text: c.text, selfCheck: true }
        const checks = (c.checks ?? []).map((k, j) => {
          const v = validateCheckDetails({ ...k, id: k.id ?? freshCheckId() }, `criteria[${i}].checks[${j}]`)
          if (!v.ok) { errors.push(...v.errors); return k }
          return v.value
        }) as unknown as Check[]
        const out = { id, text: c.text, checks } as SuccessCriterion
        if (c.selfCheck !== undefined) (out as unknown as Record<string, unknown>).selfCheck = c.selfCheck
        return out
      })
      if (errors.length) throw new Refusal(errors)
      const saved = await updateLesson(ctx, args.lessonId, l => ({ ...l, exercise: { ...l.exercise, successCriteria: criteria } }), {
        expectedRevision: optRevision(args.expectedRevision), exercise: true, paths: CRITERIA_PATHS, unitTitle: await unitTitleOf(ctx, current.unitId),
      })
      return done({
        ...echoLesson(saved),
        criteria: saved.exercise.successCriteria.map(c => ('selfCheck' in c ? { id: c.id, text: c.text, selfCheck: true } : { id: c.id, text: c.text, checks: c.checks.length })),
        warnings: capWarnings(await compileWarnings(ctx, saved)),
      })
    },
  },
  {
    name: 'set_example_solution',
    title: 'Set the model answer',
    description: `Stores the teacher's model answer: the whole database (model and data) a pupil would end with after doing the exercise correctly. Start from get_start_workspace, apply the change the pupil must make, and send it here. Its shape is checked now (paths such as model.tables[0].fields[1].type); validate_lesson runs every check on it (each must pass) and publish_lesson needs it. Never shown to pupils. At most ${MAX_EXAMPLE_RECORDS.toLocaleString('en-GB')} records.`,
    input: {
      lessonId: lessonIdArg,
      model: z.looseObject({
        tables: z.array(z.looseObject({})).describe('Each table: { name, fields: [ … ], primaryKey: [ … ] } as in the simulator\'s saved files.'),
        relationships: z.array(z.looseObject({})).describe('The relationships.'),
        queries: z.array(z.looseObject({})).describe('The saved queries.'),
        forms: z.array(z.looseObject({})).optional().describe('Optional. The forms.'),
        reports: z.array(z.looseObject({})).optional().describe('Optional. The reports.'),
      }).describe('The database design: { tables, relationships, queries, forms?, reports? }.'),
      data: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).describe('The records of each table: { "tblBooks": [ { "BookID": 1, … }, … ], … }.'),
      expectedRevision: expectedRevisionArg,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(args, ctx) {
      const model = args.model as unknown as DatabaseModel
      const data = args.data as Dataset
      const rows = Object.values(data).reduce((s, r) => s + r.length, 0)
      if (rows > MAX_EXAMPLE_RECORDS) throw new Refusal([{ path: 'data', message: EMSG.tooManyRows(rows) }])
      const errors = exampleShapeErrors(model, data)
      if (errors.length) throw new Refusal(errors)
      const current = await loadLesson(ctx, args.lessonId)
      const saved = await updateLesson(ctx, args.lessonId, l => ({ ...l, exercise: { ...l.exercise, example: { model, data } } }), {
        expectedRevision: optRevision(args.expectedRevision), exercise: true, paths: [['exercise.example', '']], unitTitle: await unitTitleOf(ctx, current.unitId),
      })
      return done({ ...echoLesson(saved), tables: model.tables.length, records: rows, next: EMSG.next })
    },
  },
]

exerciseTools.push({
  name: 'get_start_workspace',
  title: 'Get the start database',
  description: 'Returns the lesson\'s starting database as set by set_exercise_start: the resolved model (tables with fields, types and keys, relationships, saved queries, forms, reports) and the visible data (at most 50 records per table unless includeData is true). Copy it, apply the change the pupil must make, and send it to set_example_solution.',
  input: {
    lessonId: lessonIdArg,
    includeData: z.boolean().optional().describe('Optional. true for every record; by default at most 50 per table.'),
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async run(args, ctx) {
    const lesson = await loadLesson(ctx, args.lessonId)
    const r = resolveStart(lesson.exercise.start)
    if (!r.ok) throw new Refusal([{ path: 'start', message: EMSG.startBroken }, ...r.errors.map(e => ({ path: e.path ? `start.${e.path}` : 'start', message: e.message }))])
    const { data, rowCounts, complete } = sampleData(r.value.data, args.includeData === true ? Infinity : 50)
    return done({ ...echoLesson(lesson), model: r.value.model as unknown as Record<string, unknown>, data, rowCounts, complete, howToUse: EMSG.howToUse })
  },
})

export const EXERCISE_MESSAGES = EMSG
