// Dry-run lesson validation, checkLesson (Plan 5 Task 2).
import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import { compileLesson } from '../../src/content/compile'
import { resolveStart } from '../../src/content/scenarios'
import type { ExerciseStart } from '../../src/content/types'
import { checkLesson } from '../../src/content/validateLesson'
import type { QueryDef } from '../../src/model/types'
import { batchA } from '../../src/tasks/batchA'
import { batchC } from '../../src/tasks/batchC'
import { startWorkspace, type Snapshot } from '../../src/tasks/snapshot'
import type { TaskDef } from '../../src/tasks/types'
import { newWorkspace } from '../../src/workspace/workspace'
import { fixtures as fixturesA, type Build } from '../tasks/fixtures/batchA'
import { fixtures as fixturesC } from '../tasks/fixtures/batchC'
import { pkLesson, queryLesson, ruleLesson } from './fixtures/lessons'

function deepFreeze<X>(o: X): X {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
type Obj = Record<string, any>

const startOf = (start: ExerciseStart): Snapshot => {
  const r = resolveStart(start)
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r.value
}
/** A batch A fixture builder applied to the lesson's start state. */
const fromBuild = (lesson: Obj, build: Build): Snapshot => {
  const s = startOf(lesson.exercise.start)
  return build(newWorkspace(s.model, s.data))
}
/** The lesson's start state with these queries saved. */
const withQueries = (lesson: Obj, queries: QueryDef[]): Snapshot => {
  const s = startOf(lesson.exercise.start)
  s.model.queries.push(...structuredClone(queries))
  return s
}
const withExample = (lesson: Obj, example: Snapshot) => ({ ...lesson, exercise: { ...lesson.exercise, example } })

const t = (tasks: TaskDef[], id: string) => tasks.find((x) => x.id === id)!

describe('checkLesson: three built-in tasks rewritten as lessons', () => {
  const cases = [
    { name: 't02 primary key', lesson: pkLesson, task: t(batchA, 't02'), correct: (l: Obj) => fromBuild(l, fixturesA.t02.correct),
      wrong: fixturesA.t02.wrong.map((w) => ({ name: w.name, checkId: w.checkId, state: (l: Obj) => fromBuild(l, w.build) })) },
    { name: 't04 validation rule', lesson: ruleLesson, task: t(batchA, 't04'), correct: (l: Obj) => fromBuild(l, fixturesA.t04.correct),
      wrong: fixturesA.t04.wrong.map((w) => ({ name: w.name, checkId: w.checkId, state: (l: Obj) => fromBuild(l, w.build) })) },
    { name: 't10 select query', lesson: queryLesson, task: t(batchC, 't10'), correct: (l: Obj) => withQueries(l, fixturesC.t10.correct),
      wrong: fixturesC.t10.wrong.map((w) => ({ name: w.name, checkId: w.checkId, state: (l: Obj) => withQueries(l, w.queries) })) },
  ]
  for (const c of cases) {
    describe(c.name, () => {
      it('validates OK with the task fixture\'s correct answer as the example', async () => {
        const lesson = c.lesson()
        const report = await checkLesson(deepFreeze(withExample(lesson, c.correct(lesson))) as never, { unitTitle: 'Guided practice again' })
        expect(report.problems).toEqual([])
        expect(report.ok).toBe(true)
        expect(report.warnings).toEqual([])
        const criteria = (lesson.exercise.successCriteria as Obj[]).filter((k) => !k.selfCheck).map((k) => k.id)
        expect(report.atStart).toEqual(criteria.map((criterionId) => ({ criterionId, status: 'fail' })))
        expect(report.withExample).toEqual(criteria.map((criterionId) => ({ criterionId, status: 'pass', message: expect.any(String) })))
      })
      it('the original task agrees: its start fails and the same answer passes', async () => {
        const lesson = c.lesson()
        const start = await runChecks(c.task.checks, startWorkspace(c.task))
        expect(start.every((r) => r.status === 'pass')).toBe(false)
        const original = await runChecks(c.task.checks, c.correct(lesson))
        expect(original.filter((r) => r.status !== 'pass')).toEqual([])
      })
      it('every wrong fixture fails the criterion holding the same check', async () => {
        const lesson = c.lesson()
        const r = compileLesson(lesson as never)
        if (!r.ok) throw new Error(JSON.stringify(r.errors))
        const authored = (lesson.exercise.successCriteria as Obj[]).flatMap((k) => (k.checks ?? []).map((ch: Obj, i: number) => [ch.id, `${k.id}/${i + 1}`]))
        const compiledId = Object.fromEntries(authored)
        for (const w of c.wrong) {
          const results = await runChecks(r.task.checks, w.state(lesson))
          const res = results.find((x) => x.checkId === compiledId[w.checkId])
          expect(res?.status, w.name).toBe('fail')
          const original = await runChecks(c.task.checks, w.state(lesson))
          expect(res?.message, w.name).toBe(original.find((x) => x.checkId === w.checkId)?.message)
        }
      })
    })
  }
})

describe('checkLesson problems', () => {
  const correctRule = (l: Obj) => fromBuild(l, fixturesA.t04.correct)

  it('no example: a problem asking for a model answer, but the start is still checked', async () => {
    const report = await checkLesson(ruleLesson() as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([expect.stringMatching(/add a model answer with set_example_solution/)])
    expect(report.withExample).toBeUndefined()
    expect(report.atStart.map((a) => a.status)).toEqual(['fail', 'fail'])
  })
  it('opts.example is used instead of the stored one', async () => {
    const l = ruleLesson()
    const report = await checkLesson(l as never, { example: correctRule(l) })
    expect(report.problems).toEqual([])
    expect(report.ok).toBe(true)
  })
  it('a criterion that already passes at the start is a problem', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria.push({ id: 'books-exist', text: 'There is a books table.', checks: [{ id: 'b', kind: 'tableExists', table: 'tblBooks' }] })
    const report = await checkLesson(withExample(l, correctRule(l)) as never)
    expect(report.ok).toBe(false)
    expect(report.atStart).toContainEqual({ criterionId: 'books-exist', status: 'pass' })
    expect(report.problems).toEqual([expect.stringMatching(/"books-exist".*already passes before the pupil does anything/)])
  })
  it('a wrong example is a problem naming the criterion and the check\'s message', async () => {
    const l = ruleLesson()
    const wrong = fixturesA.t04.wrong.find((w) => w.checkId === 't04-text')!
    const report = await checkLesson(withExample(l, fromBuild(l, wrong.build)) as never)
    expect(report.ok).toBe(false)
    expect(report.withExample).toContainEqual({ criterionId: 'text', status: 'fail', message: 'The Validation Text for Price should be exactly: Price must be between £0 and £50' })
    expect(report.problems).toEqual([expect.stringMatching(/"text" fails with the model answer: The Validation Text for Price should be exactly/)])
  })
  it('a reference SQL that does not run is named, on both datasets', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = 'SELECT Title, Colour FROM tblBooks'
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/"right-books", check 1: the reference SQL does not run on the visible data: .*Colour/),
      expect.stringMatching(/"right-books", check 1: the reference SQL does not run on the hidden data/),
      expect.stringMatching(/"right-books", check 1 can't be checked with the model answer/),
    ]))
  })
  it('a hard-coded reference that is right only on the visible data is reported', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = 'SELECT Title, Author, Price FROM tblBooks WHERE BookID BETWEEN 5 AND 8'
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([expect.stringMatching(/"right-books" fails with the model answer.*agree on the visible data but not on the hidden data/)])
  })
  it('a hard-coded model answer is reported the same way', async () => {
    const l: Obj = queryLesson()
    const hardCoded = fixturesC.t10.wrong.find((w) => w.misconception === 'works-only-on-visible-data')!
    const report = await checkLesson(withExample(l, withQueries(l, hardCoded.queries)) as never)
    expect(report.problems).toEqual([expect.stringMatching(/"right-books" fails with the model answer.*hidden data/)])
  })
  it('report totals: a reference SQL that errors or gives no rows is named', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria.push({ id: 'rep', text: 'A report counts the books.', checks: [{ id: 'r', kind: 'report', source: 'tblBooks',
      result: { totals: [{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblNope' },
        { band: 'reportFooter', fn: 'Sum', field: 'Price', referenceSql: 'SELECT Price FROM tblBooks WHERE 0' }] } }] })
    const report = await checkLesson(withExample(l, correctRule(l)) as never)
    expect(report.problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/"rep", check 1: the reference SQL of total 1 does not run on the visible data: .*tblNope/),
      expect.stringMatching(/"rep", check 1: the reference SQL of total 2 gives no rows on the visible data/),
    ]))
  })
  it('sortKeys that are not columns of the reference result are named', async () => {
    const l: Obj = queryLesson()
    Object.assign(l.exercise.successCriteria[0].checks[0], { orderMatters: true, sortKeys: ['Genre'] })
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual(expect.arrayContaining([expect.stringMatching(/"right-books", check 1: the sort key "Genre" is not a column of the reference result/)]))
  })
  it('an unsure check at the start is a problem', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria.push({ id: 'odd', text: 'Odd', checks: [{ id: 'o', kind: 'record', table: 'tblBooks', match: { Price: 'lots' } }] })
    const report = await checkLesson(withExample(l, correctRule(l)) as never)
    expect(report.atStart).toContainEqual({ criterionId: 'odd', status: 'unsure' })
    expect(report.problems).toEqual(expect.arrayContaining([
      expect.stringMatching(/"odd", check 1 can't be checked at the start: .*lots/),
      expect.stringMatching(/"odd", check 1 can't be checked with the model answer/),
    ]))
  })
  it('compile errors become problems with their paths; the start is not run', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria[0].checks[0].shouldPass = 'x'
    const report = await checkLesson(l as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([expect.stringMatching(/^exercise\.successCriteria\[0\]\.checks\[0\]\.shouldPass: Expected a list/)])
    expect(report.atStart).toEqual([])
  })
  it('a lesson with only self-check criteria is a problem', async () => {
    const l: Obj = pkLesson()
    l.exercise.successCriteria = [l.exercise.successCriteria[1]]
    const report = await checkLesson(withExample(l, startOf(l.exercise.start)) as never)
    expect(report.problems).toEqual([expect.stringMatching(/at least one success criterion with checks/)])
  })
  it('a malformed example is a problem, not a crash', async () => {
    const report = await checkLesson(withExample(ruleLesson(), { model: { tables: 'x' }, data: {} } as never) as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([expect.stringMatching(/model answer.*not a database/i)])
  })
  it('warnings are passed through', async () => {
    const l: Obj = pkLesson()
    l.exercise.successCriteria[0].checks.push({ id: 'n', kind: 'tableExists', table: 'tblFines' })
    const report = await checkLesson(l as never)
    expect(report.warnings).toEqual([expect.stringMatching(/^exercise\.successCriteria\[0\]\.checks\[1\]\.table: .*tblFines/)])
  })
  it('never mutates the lesson or the example; never throws', async () => {
    const l = ruleLesson()
    const ex = deepFreeze(correctRule(l))
    const lesson = deepFreeze(withExample(l, ex))
    const before = JSON.stringify(lesson)
    await checkLesson(lesson as never, { example: ex })
    expect(JSON.stringify(lesson)).toBe(before)
    for (const x of [null, 1, {}, { exercise: {} }]) {
      const r = await checkLesson(x as never)
      expect(r.ok).toBe(false)
      expect(r.problems.length).toBeGreaterThan(0)
    }
  })
})
