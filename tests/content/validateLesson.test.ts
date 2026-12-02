// Dry-run lesson validation, checkLesson (Plan 5 Task 2).
import { describe, expect, it, vi } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import { compileLesson } from '../../src/content/compile'
import { resolveStart } from '../../src/content/scenarios'
import type { ExerciseStart } from '../../src/content/types'
import { checkLesson, findKeyLiteral, KEY_OFFSET, lintReferenceSql, referenceDependsOnKeys } from '../../src/content/validateLesson'
import { AccessDb } from '../../src/engine/database'
import type { QueryDef } from '../../src/model/types'
import { batchA } from '../../src/tasks/batchA'
import { batchC } from '../../src/tasks/batchC'
import { taskSet } from '../../src/tasks/index'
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
const keyProblem = (fragment: string, criterion = 'right-books') => `Criterion "${criterion}", check 1: The reference query picks records by their ID numbers (${fragment}), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead, e.g. Genre = 'Sci-Fi'.`
const EXAMPLE_KEYS = (fragment: string) => `Criterion "right-books", check 1: The model answer's query picks records by ID numbers (${fragment}); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead.`
const HARD_CODED = 'Criterion "right-books": the model answer and the reference agree on the visible data but not on the hidden data, so one of them only works for the visible rows (a hard-coded list of IDs or a typed-in total).'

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
      it('the original task agrees: same start, its start fails and the same answer passes', async () => {
        const lesson = c.lesson()
        expect(startOf(lesson.exercise.start)).toEqual(c.task.start)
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
    expect(report.problems).toEqual(['Criterion "text" fails with the model answer. The pupil would be told: "The Validation Text for Price should be exactly: Price must be between £0 and £50"'])
  })
  it('a reference SQL that does not run is named, on both datasets', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = 'SELECT Title, Colour FROM tblBooks'
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual(expect.arrayContaining([
      'Criterion "right-books", check 1: the reference query does not run on the visible data: no such column: Colour',
      'Criterion "right-books", check 1: the reference query does not run on the hidden data: no such column: Colour',
      'Criterion "right-books", check 1: if this lesson\'s exercise creates "Colour", note that query checks only see the start database (see describe_check_kinds); otherwise check the spelling.',
      expect.stringMatching(/"right-books", check 1 can't be checked with the model answer/),
    ]))
  })
  it('a hard-coded reference that is right only on the visible data is reported', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = 'SELECT Title, Author, Price FROM tblBooks WHERE BookID BETWEEN 5 AND 8'
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([keyProblem('BookID BETWEEN 5 AND 8')])
  })
  it('a hard-coded model answer (reference fine) is a problem about the model answer', async () => {
    const l: Obj = queryLesson()
    const hardCoded = fixturesC.t10.wrong.find((w) => w.misconception === 'works-only-on-visible-data')!
    const report = await checkLesson(withExample(l, withQueries(l, hardCoded.queries)) as never)
    expect(report.problems).toEqual([EXAMPLE_KEYS('BookID: Between 5 And 8')])
    expect(report.warnings).toEqual([])
  })
  it('HARD_CODED wording is still used for a hard-coded failure when allowKeyLiterals is set', async () => {
    const l: Obj = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", { allowKeyLiterals: true })
    const hardCoded = fixturesC.t10.wrong.find((w) => w.misconception === 'works-only-on-visible-data')!
    const report = await checkLesson(withExample(l, withQueries(l, hardCoded.queries)) as never)
    expect(report.problems).toEqual([HARD_CODED])
  })
  it('a reference wrong on a hidden row (not a hard-coded list) says so and shows the row', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = "SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE AND Published >= '2000-01-01'"
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([expect.stringMatching(/^Criterion "right-books": the reference or the model answer is wrong on the hidden data \(a hidden row such as \{.*Zero Gravity Gran.*\} is only in the model answer's result\)\.$/)])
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
      expect.stringMatching(/"odd", check 1 can't be checked at the start\. The pupil would be told: ".*lots/),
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
    l.exercise.successCriteria[0].checks.push({ id: 'n', kind: 'recordCount', table: 'tblFines', count: 0 })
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

// ----- fix round 1 (Task 2 review) -----

const books = (name: string, criteria: Record<string, string[]> = {}, fields = ['Title', 'Author', 'Price']): QueryDef => ({
  name, sources: ['tblBooks'], joins: [], totals: false,
  columns: fields.map((field) => ({ field, table: 'tblBooks', show: true, criteria: criteria[field] ?? [] })),
})
const queryWithSql = (sql: string, extra: Obj = {}): Obj => {
  const l: Obj = queryLesson()
  Object.assign(l.exercise.successCriteria[0].checks[0], { referenceSql: sql }, extra)
  return l
}

describe('checkLesson: a query check on something the exercise creates (review Important 1)', () => {
  const CREATED_TABLE = 'Criterion "awards-query", check 1: the reference query uses the table "tblAwards", which is not in the starting database. '
    + 'A query check can only use tables and fields that exist at the start; this lesson\'s exercise creates tblAwards. '
    + 'Put the creation in a different lesson or check the table design with tableExists/field/primaryKey checks instead.'
  const awardsLesson = (): Obj => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria = [
      { id: 'awards-table', text: 'There is a tblAwards table.', checks: [{ id: 'a', kind: 'tableExists', table: 'tblAwards' }] },
      { id: 'awards-query', text: 'qryAwards lists the awards.', checks: [{ id: 'q', kind: 'query', query: 'qryAwards', referenceSql: 'SELECT AwardName FROM tblAwards', orderMatters: false, columnOrderMatters: false }] },
    ]
    return l
  }
  const awardsExample = (l: Obj): Snapshot => {
    const s = startOf(l.exercise.start)
    s.model.tables.push({ name: 'tblAwards', fields: [{ name: 'AwardID', type: 'AutoNumber' }, { name: 'AwardName', type: 'ShortText' }], primaryKey: ['AwardID'] })
    s.data.tblAwards = [{ AwardID: 1, AwardName: 'Reader of the Year' }]
    s.model.queries.push({ name: 'qryAwards', sources: ['tblAwards'], joins: [], totals: false, columns: [{ field: 'AwardName', table: 'tblAwards', show: true, criteria: [] }] })
    return s
  }
  it('gives one author-voiced problem instead of SQL errors and the pupil-voiced message', async () => {
    const l = awardsLesson()
    const report = await checkLesson(withExample(l, awardsExample(l)) as never)
    expect(report.problems).toEqual([CREATED_TABLE])
  })
  it('names a created field the same way', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria[0].checks[0].referenceSql = 'SELECT Title, Author, Price FROM tblBooks WHERE Rating > 3'
    l.exercise.successCriteria.push({ id: 'rating', text: 'tblBooks has a Rating field.', checks: [{ id: 'r', kind: 'field', table: 'tblBooks', field: 'Rating', expect: { type: 'Number' } }] })
    const ex = withQueries(l, fixturesC.t10.correct)
    ex.model.tables[0].fields.push({ name: 'Rating', type: 'Number' })
    const report = await checkLesson(withExample(l, ex) as never)
    expect(report.problems).toEqual([
      'Criterion "right-books", check 1: the reference query uses the field "Rating", which is not in the starting database. '
      + 'A query check can only use tables and fields that exist at the start; this lesson\'s exercise creates Rating. '
      + 'Put the creation in a different lesson or check the table design with tableExists/field/primaryKey checks instead.',
    ])
  })
  it('does not change what the pupil is told at pupil time', async () => {
    const l = awardsLesson()
    const r = compileLesson(l as never)
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    const results = await runChecks(r.task.checks, awardsExample(l))
    expect(results.find((x) => x.checkId === 'awards-query/1')).toMatchObject({
      status: 'unsure', message: "Your query uses the table 'tblAwards', but the task's database has no table with that name. Check your table design matches the task.",
    })
  })
})

describe('checkLesson: empty and select-everything references (review Important 2)', () => {
  const EMPTY = 'Criterion "right-books", check 1: The reference query returns no rows on the visible data, so a pupil query that finds nothing would pass. Check the criteria in referenceSql.'
  it('a typo that empties the reference (and the example mirrors it) is a problem', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'SciFi' COLLATE NOCASE")
    const typo = fixturesC.t10.wrong.find((w) => w.name === 'genre misspelt')!
    const report = await checkLesson(withExample(l, withQueries(l, typo.queries)) as never)
    expect(report.problems).toEqual([EMPTY])
    expect(report.ok).toBe(false)
  })
  it('allowEmptyResult: true accepts an empty reference', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'SciFi' COLLATE NOCASE", { allowEmptyResult: true })
    const typo = fixturesC.t10.wrong.find((w) => w.name === 'genre misspelt')!
    const report = await checkLesson(withExample(l, withQueries(l, typo.queries)) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual([])
  })
  it('empty on the hidden data only is a warning', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Title = 'The Ember Crown' COLLATE NOCASE")
    const report = await checkLesson(withExample(l, withQueries(l, [books('qrySciFiBooks', { Title: ['"The Ember Crown"'] })])) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual(['Criterion "right-books", check 1: The reference query returns no rows on the hidden data. Check that this is intended (set "allowEmptyResult": true if it is).'])
  })
  it('a reference that returns every record of its table is a warning; allowAllRows silences it', async () => {
    const SELECT_ALL = 'Criterion "right-books", check 1: the reference query returns every record of tblBooks, so a query that selects everything would pass. Add criteria, or set "allowAllRows": true if that is intended.'
    const l = queryWithSql('SELECT Title, Author, Price FROM tblBooks')
    const report = await checkLesson(withExample(l, withQueries(l, [books('qrySciFiBooks')])) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual([SELECT_ALL])
    const quiet = await checkLesson(withExample(queryWithSql('SELECT Title, Author, Price FROM tblBooks', { allowAllRows: true }), withQueries(l, [books('qrySciFiBooks')])) as never)
    expect(quiet.warnings).toEqual([])
  })
})

describe('checkLesson: review minors', () => {
  const correctRule = (l: Obj) => fromBuild(l, fixturesA.t04.correct)
  it('withoutKeys + relationships:true that needs a removed key is a warning; library-no-keys too', async () => {
    const l: Obj = pkLesson()
    l.exercise.start = { scenario: 'library', relationships: true, withoutKeys: ['tblBooks'] }
    const r = compileLesson(l as never)
    expect(r.warnings).toEqual([{ path: 'exercise.start.relationships', message: 'relationships is true, but the relationship tblBooks.BookID – tblLoans.BookID needs the primary key of tblBooks, which this start removes, so the pupil starts without it.' }])
    l.exercise.start = { scenario: 'library-no-keys', relationships: true }
    expect(compileLesson(l as never).warnings).toEqual([{ path: 'exercise.start.relationships', message: 'relationships is true, but the scenario "library-no-keys" has no relationships (its tables have no primary keys), so the pupil starts without any.' }])
  })
  it('a check that already passes inside a failing multi-check criterion is a warning', async () => {
    const l: Obj = pkLesson()
    l.exercise.successCriteria[0].checks.push({ id: 'pk-books', kind: 'primaryKey', table: 'tblBooks', fields: ['BookID'] })
    const report = await checkLesson(withExample(l, fromBuild(l, fixturesA.t02.correct)) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual(['Criterion "loan-key", check 2 already passes at the start.'])
  })
  it('reference SQL lint problems are named', async () => {
    const l = queryWithSql("SELECT Title, Author, Price, -(Price > 10) AS Dear, Price > 20 AS VeryDear FROM tblBooks WHERE Published < date('now') AND ROUND(Price, 0) > 1 AND Genre = 'Sci-Fi' COLLATE NOCASE")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual(expect.arrayContaining([
      'Criterion "right-books", check 1: the reference SQL uses date(; use ACC_DATE() or ACC_NOW() instead (SQLite\'s own date functions use UTC, not local time).',
      'Criterion "right-books", check 1: the reference SQL uses \'now\'; use ACC_DATE() or ACC_NOW() instead (SQLite\'s own date functions use UTC, not local time).',
      'Criterion "right-books", check 1: the reference SQL uses ROUND(; use ACC_ROUND(x, n) instead (Access rounds halves to even).',
      'Criterion "right-books", check 1: the reference SQL column "Price > 20 AS VeryDear" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.',
    ]))
    expect(report.problems.filter((p) => p.includes('Dear"') && !p.includes('VeryDear'))).toEqual([])
  })
  it('the model answer\'s own database must build: unknown tables, bad rows, too many rows, null queries', async () => {
    const l = ruleLesson()
    const ghost = correctRule(l)
    ghost.data.tblGhost = []
    expect((await checkLesson(withExample(l, ghost) as never)).problems).toEqual(['The model answer has data for "tblGhost", which is not a table in its model.'])
    const orphan = correctRule(l)
    orphan.data.tblLoans.push({ LoanID: 999, BookID: 999, MemberID: 1, LoanDate: '2025-10-01', DueDate: '2025-10-15', Returned: false })
    expect((await checkLesson(withExample(l, orphan) as never)).problems).toEqual([expect.stringMatching(/^The model answer's database could not be built: /)])
    const big = correctRule(l)
    big.data.tblMembers = Array.from({ length: 200000 }, (_, i) => ({ MemberID: i + 1 }))
    const t0 = Date.now()
    expect((await checkLesson(withExample(l, big) as never)).problems).toEqual([`The model answer has ${200000 + big.data.tblBooks.length + big.data.tblLoans.length} records; the limit is 5000.`])
    expect(Date.now() - t0).toBeLessThan(3000)
    const nullQuery = correctRule(l)
    ;(nullQuery.model.queries as unknown[]).push(null)
    expect((await checkLesson(withExample(l, nullQuery) as never)).problems).toEqual([expect.stringMatching(/^The model answer is not a database/)])
  })
  it('opts.example rescues a malformed stored example', async () => {
    const l = ruleLesson()
    const broken = withExample(l, { model: 'nope', data: 3 } as never)
    expect((await checkLesson(broken as never)).ok).toBe(false)
    const report = await checkLesson(broken as never, { example: correctRule(l) })
    expect(report.problems).toEqual([])
    expect(report.ok).toBe(true)
  })
})

describe('lintReferenceSql', () => {
  it('flags UTC date functions, bare ROUND and unwrapped comparisons in the select list', () => {
    expect(lintReferenceSql("SELECT Title FROM tblBooks WHERE Published > datetime('now', '-1 year')")).toEqual([
      "uses datetime(; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time).",
      "uses 'now'; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time).",
    ])
    expect(lintReferenceSql("SELECT strftime('%Y', Published) FROM tblBooks")).toEqual(["uses strftime(; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time)."])
    expect(lintReferenceSql('SELECT round(Price) FROM tblBooks')).toEqual(['uses round(; use ACC_ROUND(x, n) instead (Access rounds halves to even).'])
    expect(lintReferenceSql('SELECT Title, (Price >= 10 AND InStock = -1) FROM tblBooks')).toEqual(['column "(Price >= 10 AND InStock = -1)" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.'])
    expect(lintReferenceSql('SELECT Title, Price <> 0 Priced FROM tblBooks')).toEqual(['column "Price <> 0 Priced" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.'])
  })
  it('accepts the simulator\'s own functions, -(…), CASE, IIF-like calls, strings and WHERE comparisons', () => {
    for (const sql of [
      'SELECT Title, -(Price > 10) AS Dear, CASE WHEN Price > 10 THEN -1 ELSE 0 END AS D2 FROM tblBooks WHERE Price > 10 AND Published < ACC_DATE()',
      "SELECT ACC_ROUND(Price * 1.2, 2) AS VAT, ACC_DATEADD(LoanDate, 14), ACC_NOW() FROM tblLoans, tblBooks WHERE Genre = 'a=b' OR Title LIKE 'x<y%'",
      "SELECT 'Price > 10' AS Label, COUNT(*) FROM tblBooks GROUP BY Genre HAVING COUNT(*) > 1",
      'SELECT Title FROM (SELECT Title, Price > 10 AS D FROM tblBooks) WHERE D',
    ]) expect(lintReferenceSql(sql), sql).toEqual([])
  })
  it('flags none of the existing tasks\' reference SQL', () => {
    const sqls = taskSet.tasks.flatMap((task) => task.checks.flatMap((c) =>
      c.kind === 'query' ? [c.referenceSql] : c.kind === 'report' && c.result ? c.result.totals.map((x) => x.referenceSql) : []))
    expect(sqls.length).toBeGreaterThanOrEqual(8)
    expect(sqls.map((sql) => [sql, lintReferenceSql(sql)]).filter(([, p]) => p.length > 0)).toEqual([])
  })
})

// ----- fix round 2 (Task 2 re-review) -----

describe('checkLesson: references that pick records by ID (re-review Important 1)', () => {
  const hardCodedQuery: QueryDef = { name: 'qrySciFiBooks', sources: ['tblBooks'], joins: [], totals: false, columns: [
    { field: 'Title', table: 'tblBooks', show: true, criteria: [] }, { field: 'Author', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Price', table: 'tblBooks', show: true, criteria: [] }, { field: 'BookID', table: 'tblBooks', show: false, criteria: ['In (5,6,7,8)'] }] }
  it('a key list in BOTH the reference and the model answer is a problem, plus a warning about the model answer', async () => {
    const l = queryWithSql('SELECT Title, Author, Price FROM tblBooks WHERE BookID IN (5,6,7,8)')
    const report = await checkLesson(withExample(l, withQueries(l, [hardCodedQuery])) as never)
    expect(report.problems).toEqual([keyProblem('BookID IN (5,6,7,8)')])
    expect(report.warnings).toEqual(['Criterion "right-books", check 1: the model answer\'s query picks records by their ID numbers (BookID: In (5,6,7,8)), but the hidden data has different IDs, so it only works for the visible rows.'])
    expect(report.ok).toBe(false)
  })
  it('allowKeyLiterals: true accepts it (no problem, no warning)', async () => {
    const l = queryWithSql('SELECT Title, Author, Price FROM tblBooks WHERE BookID IN (5,6,7,8)', { allowKeyLiterals: true })
    const report = await checkLesson(withExample(l, withQueries(l, [hardCodedQuery])) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual([])
  })
  it('report totals are checked too', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria.push({ id: 'rep', text: 'A report.', checks: [{ id: 'r', kind: 'report', source: 'tblBooks',
      result: { totals: [{ band: 'reportFooter', fn: 'Sum', field: 'Price', referenceSql: 'SELECT SUM(Price) FROM tblBooks WHERE BookID <= 20' }] } }] })
    const report = await checkLesson(withExample(l, fromBuild(l, fixturesA.t04.correct)) as never)
    expect(report.problems).toContain('Criterion "rep", check 1: The reference SQL of total 1 picks records by their ID numbers (BookID <= 20), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead, e.g. Genre = \'Sci-Fi\'.')
  })
  it('a report total that depends on the ID numbers gets report-specific advice (no allowKeyLiterals, which report checks do not have)', async () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria.push({ id: 'rep', text: 'A report.', checks: [{ id: 'r', kind: 'report', source: 'tblBooks',
      result: { totals: [{ band: 'reportFooter', fn: 'Sum', field: 'Price', referenceSql: 'SELECT SUM(Price) FROM tblBooks WHERE BookID - 20 <= 0' }] } }] })
    const report = await checkLesson(withExample(l, fromBuild(l, fixturesA.t04.correct)) as never)
    const p = report.problems.find(x => x.startsWith('Criterion "rep", check 1: The reference SQL of total 1 gives a different total'))
    expect(p).toBe('Criterion "rep", check 1: The reference SQL of total 1 gives a different total when the ID numbers are different (it probably picks records by their ID numbers), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead (for example WHERE Genre = \'Sci-Fi\'), or total every record the report shows. A report total cannot pick records by ID number: if that is really what you want, use a query check instead.')
    expect(p).not.toContain('allowKeyLiterals')
  })
  const KEYS = ['BookID', 'MemberID', 'LoanID']
  it.each([
    ['SELECT Title FROM tblBooks WHERE BookID = 5', 'BookID = 5'],
    ['SELECT Title FROM tblBooks WHERE BookID BETWEEN 5 AND 8', 'BookID BETWEEN 5 AND 8'],
    ['SELECT LoanDate FROM tblLoans WHERE LoanID < 10', 'LoanID < 10'],
    ['SELECT Title FROM tblBooks b WHERE b.BookID > 4', 'b.BookID > 4'],
    ['SELECT Title FROM tblBooks WHERE 5 = BookID', '5 = BookID'],
    ['SELECT Title FROM tblBooks WHERE bookid not in (1, 2)', 'bookid not in (1, 2)'],
  ])('flags %s', (sql, fragment) => expect(findKeyLiteral(sql, KEYS)).toBe(fragment))
  it.each([
    'SELECT Title FROM tblBooks WHERE Price > 10',
    'SELECT FirstName FROM tblMembers WHERE Year = 7',
    "SELECT Title FROM tblBooks WHERE Genre = 'Sci-Fi'",
    'SELECT b.Title FROM tblBooks b JOIN tblLoans l ON l.BookID = b.BookID WHERE l.Returned = 0',
    'SELECT COUNT(*) FROM tblBooks',
    "SELECT Title FROM tblBooks WHERE Title = 'BookID = 5'",
    'SELECT Title FROM tblBooks WHERE BookID IN (SELECT BookID FROM tblLoans)',
    'SELECT Title FROM tblBooks WHERE MemberID = ?',
    'SELECT Title FROM tblBooks -- BookID = 5',
  ])('does not flag %s', (sql) => expect(findKeyLiteral(sql, KEYS)).toBeUndefined())
  it('flags none of the existing tasks\' reference SQL', () => {
    const found = taskSet.tasks.flatMap((task) => task.checks.flatMap((c) =>
      c.kind === 'query' ? [c.referenceSql] : c.kind === 'report' && c.result ? c.result.totals.map((x) => x.referenceSql) : []))
      .map((sql) => [sql, findKeyLiteral(sql, KEYS)]).filter(([, f]) => f !== undefined)
    expect(found).toEqual([])
  })
})

describe('lintReferenceSql false positives (re-review Important 2)', () => {
  it.each([
    'SELECT Title, 1 + CASE WHEN Price > 10 THEN 1 ELSE 0 END AS D FROM tblBooks',
    'SELECT Title, Price * CASE WHEN InStock = -1 THEN 1 ELSE 0 END AS D FROM tblBooks',
    'SELECT b.Title, (SELECT COUNT(*) FROM tblLoans l WHERE l.BookID = b.BookID) FROM tblBooks b',
    "SELECT Title FROM tblBooks WHERE Genre = 'now'",
    'SELECT Title -- , Price > 10\nFROM tblBooks /* ROUND(Price) date(\'now\') */',
  ])('accepts %s', (sql) => expect(lintReferenceSql(sql)).toEqual([]))
  it('still flags the true positives', () => {
    expect(lintReferenceSql('SELECT Title, Price BETWEEN 1 AND 5 AS X FROM tblBooks')).toEqual(['column "Price BETWEEN 1 AND 5 AS X" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.'])
    expect(lintReferenceSql('SELECT l.Returned = 0 AS Out FROM tblLoans l')).toEqual(['column "l.Returned = 0 AS Out" is a comparison: booleans must be -1/0: write -(Price > 10) or a CASE.'])
    expect(lintReferenceSql("SELECT date('now')")).toEqual([
      "uses date(; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time).",
      "uses 'now'; use ACC_DATE() or ACC_NOW() instead (SQLite's own date functions use UTC, not local time).",
    ])
    expect(lintReferenceSql('SELECT ROUND(Price, 2) FROM tblBooks')).toEqual(['uses ROUND(; use ACC_ROUND(x, n) instead (Access rounds halves to even).'])
  })
})

describe('re-review minors', () => {
  it('the select-all warning sees a table alias', async () => {
    for (const sql of ['SELECT b.Title, b.Author, b.Price FROM tblBooks b WHERE 1=1', 'SELECT b.Title, b.Author, b.Price FROM tblBooks AS b']) {
      const l = queryWithSql(sql)
      const report = await checkLesson(withExample(l, withQueries(l, [books('qrySciFiBooks')])) as never)
      expect(report.warnings, sql).toEqual(['Criterion "right-books", check 1: the reference query returns every record of tblBooks, so a query that selects everything would pass. Add criteria, or set "allowAllRows": true if that is intended.'])
    }
  })
  it('withoutKeys naming a table outside tables is a warning', () => {
    const l: Obj = ruleLesson()
    l.exercise.start = { scenario: 'library', relationships: false, tables: ['tblBooks'], withoutKeys: ['tblLoans'] }
    expect(compileLesson(l as never).warnings).toEqual([{ path: 'exercise.start.withoutKeys[0]', message: 'withoutKeys names "tblLoans", which is not in the start\'s tables list, so it has no effect.' }])
  })
})

// ----- fix round 3 (Task 2 re-review round 2) -----

describe('findKeyLiteral: quoted names and other spellings (round 3)', () => {
  const KEYS = ['BookID', 'MemberID', 'LoanID']
  it.each([
    ['SELECT Title FROM tblBooks WHERE [BookID] IN (5,6,7,8)', '[BookID] IN (5,6,7,8)'],
    ['SELECT Title FROM tblBooks WHERE "BookID" IN (5,6,7,8)', '"BookID" IN (5,6,7,8)'],
    ['SELECT Title FROM tblBooks WHERE tblBooks.[BookID] IN (5,6,7,8)', 'tblBooks.[BookID] IN (5,6,7,8)'],
    ['SELECT Title FROM tblBooks WHERE `BookID` IN (5,6,7,8)', '`BookID` IN (5,6,7,8)'],
    ['SELECT Title FROM tblBooks WHERE "tblBooks"."BookID" = 5', '"tblBooks"."BookID" = 5'],
    ['SELECT Title FROM tblBooks WHERE [tblBooks].[BookID] BETWEEN 5 AND 8', '[tblBooks].[BookID] BETWEEN 5 AND 8'],
    ['SELECT Title FROM tblBooks WHERE BookID IS 5', 'BookID IS 5'],
    ["SELECT Title FROM tblBooks WHERE BookID = '5'", "BookID = '5'"],
    ["SELECT Title FROM tblBooks WHERE BookID IN ('5','6')", "BookID IN ('5','6')"],
    ['SELECT Title FROM tblBooks WHERE BookID IN (?, 5)', 'BookID IN (?, 5)'],
    ['SELECT Title FROM tblBooks WHERE BookID = 2 + 3', 'BookID = 2 + 3'],
    ['SELECT Title FROM tblBooks WHERE BookID = 5 OR BookID = 6', 'BookID = 5, BookID = 6'],
    ['SELECT Title FROM tblBooks WHERE 5 = [BookID]', '5 = [BookID]'],
  ])('flags %s', (sql, fragment) => expect(findKeyLiteral(sql, KEYS)).toBe(fragment))
  it.each([
    'SELECT Title FROM tblBooks WHERE BookID IN (SELECT BookID FROM tblLoans)',
    'SELECT Title FROM tblBooks WHERE BookID = (SELECT MIN(BookID) FROM tblLoans)',
    'SELECT Title FROM tblBooks LIMIT 5 OFFSET 10',
    'SELECT Genre FROM tblBooks GROUP BY Genre HAVING COUNT(DISTINCT BookID) = 5',
    "SELECT Title FROM tblBooks WHERE Title = 'BookID = 5'",
    "SELECT Title FROM tblBooks WHERE Title = '[BookID] IN (5,6)'",
    'SELECT Title FROM tblBooks WHERE OldBookID = 5 OR BookIDX = 5 OR ISBN = 5',
    'SELECT Title FROM tblBooks WHERE BookID = ? OR BookID = :a OR BookID IN (?, :b)',
    'SELECT FirstName FROM tblMembers WHERE Year = 7',
    'SELECT Title FROM tblBooks WHERE ABS(BookID) = 5',
    'SELECT Title FROM tblBooks WHERE Title = "BookID" AND Price > 1',
    'SELECT Title FROM tblBooks WHERE BookID IS NULL',
    'SELECT Title FROM tblBooks WHERE [Price] > 10 AND "Genre" = \'Sci-Fi\'',
  ])('does not flag %s', (sql) => expect(findKeyLiteral(sql, KEYS)).toBeUndefined())
  it('still flags none of the existing tasks\' reference SQL', () => {
    const found = taskSet.tasks.flatMap((task) => task.checks.flatMap((c) =>
      c.kind === 'query' ? [c.referenceSql] : c.kind === 'report' && c.result ? c.result.totals.map((x) => x.referenceSql) : []))
      .map((sql) => [sql, findKeyLiteral(sql, KEYS)]).filter(([, f]) => f !== undefined)
    expect(found).toEqual([])
  })
})

describe('checkLesson: quoted key spellings are refused (round 3)', () => {
  it.each([
    ['[BookID] IN (5,6,7,8)'],
    ['"BookID" IN (5,6,7,8)'],
    ['tblBooks.[BookID] IN (5,6,7,8)'],
    ['`BookID` IN (5,6,7,8)'],
    ['BookID IS 5'],
    ["BookID = '5'"],
  ])('%s', async (where) => {
    const l = queryWithSql(`SELECT Title, Author, Price FROM tblBooks WHERE ${where}`)
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([keyProblem(where)])
    expect(report.ok).toBe(false)
  })
})

// ----- fix round 4 (Task 2 re-review round 3): text lint gaps and the key-shuffle net -----

const SHUFFLE = 'Criterion "right-books", check 1: The reference query returns different records when the ID numbers are different (it probably picks records by their ID numbers), but the hidden data has different IDs, so a correct pupil answer would be marked wrong. Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.'
const EXAMPLE_SHUFFLE = 'Criterion "right-books", check 1: The model answer\'s query returns different records when the ID numbers are different (it probably picks records by their ID numbers); a pupil who describes the records by their values would be marked wrong when the hidden data has different IDs. Describe the records by their values instead. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.'
/** The t10 model answer with one hidden extra column carrying a criterion. */
const exampleWith = (field: string, criterion: string): QueryDef => ({ name: 'qrySciFiBooks', sources: ['tblBooks'], joins: [], totals: false, columns: [
  { field: 'Title', table: 'tblBooks', show: true, criteria: [] }, { field: 'Author', table: 'tblBooks', show: true, criteria: [] },
  { field: 'Price', table: 'tblBooks', show: true, criteria: [] }, { field, table: field.includes(':') ? undefined : 'tblBooks', show: false, criteria: [criterion] }] })

describe('findKeyLiteral round 4', () => {
  const KEYS = ['BookID', 'MemberID', 'LoanID']
  it.each([
    ['SELECT Title FROM tblBooks WHERE BookID = "5"', 'BookID = "5"'],
    ['SELECT Title FROM tblBooks WHERE BookID IN ("5","6")', 'BookID IN ("5","6")'],
    ['SELECT Title FROM tblBooks WHERE BookID BETWEEN "5" AND "8"', 'BookID BETWEEN "5" AND "8"'],
    ['SELECT Title FROM tblBooks WHERE BookID NOT BETWEEN 5 AND 8', 'BookID NOT BETWEEN 5 AND 8'],
    ['SELECT Title FROM tblBooks WHERE BookID = (5)', 'BookID = (5)'],
    ['SELECT Title FROM tblBooks WHERE BookID = 5 + Price AND Genre = \'x\'', 'BookID = 5 + Price'],
    ['BookID=5', 'BookID=5'],
    ['BookID IN (5,6)', 'BookID IN (5,6)'],
    ['5=BookID', '5=BookID'],
    ['[BookID]=5', '[BookID]=5'],
    ['WHERE 5 = [BookID]', '5 = [BookID]'],
  ])('flags %s', (sql, fragment) => expect(findKeyLiteral(sql, KEYS)).toBe(fragment))
  it('does not read a spaced bracketed name as a key', () => {
    expect(findKeyLiteral('SELECT Title FROM tblBooks WHERE [Book ID] = 5', ['ID', 'BookID'])).toBeUndefined()
    expect(findKeyLiteral('SELECT Title FROM tblBooks WHERE `Loan ID` = 5', ['ID'])).toBeUndefined()
  })
})

describe('checkLesson round 4: each spelling gives exactly one problem', () => {
  it.each([
    ['BookID = "5"'], ['BookID IN ("5","6")'], ['BookID BETWEEN "5" AND "8"'], ['BookID NOT BETWEEN 5 AND 8'], ['BookID = (5)'],
  ])('reference: %s', async (where) => {
    const l = queryWithSql(`SELECT Title, Author, Price FROM tblBooks WHERE ${where}`)
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([keyProblem(where)])
  })
  it.each([
    ['BookID IN (SELECT 5 UNION SELECT 6)'],
    ["CAST('5' AS INTEGER) = BookID"],
    ['BookID - 4 = 1'],
    ['abs(BookID) < 9'],
  ])('reference, caught only by the key-shuffle net: %s', async (where) => {
    expect(findKeyLiteral(`SELECT Title FROM tblBooks WHERE ${where}`, ['BookID'])).toBeUndefined()
    const l = queryWithSql(`SELECT Title, Author, Price FROM tblBooks WHERE ${where}`)
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([SHUFFLE])
  })
  const LIMIT_WARNING = 'Criterion "right-books", check 1: The reference query returns different records when the ID numbers are different; it uses LIMIT with random() or a sort that can tie, so this may only be the order of tied rows. Check it does not pick records by their ID numbers. If picking by ID number is really what you want, set "allowKeyLiterals": true on this check.'
  it('a reference with LIMIT and no sort that depends on IDs is a problem (scan order follows the IDs)', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE AND BookID - 4 >= 2 LIMIT 10")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([SHUFFLE])
    expect(report.warnings).toEqual([])
  })
  it('LIMIT with a sort that can tie is only a warning', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE AND BookID - 4 >= 2 ORDER BY Price LIMIT 10")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.warnings).toEqual([LIMIT_WARNING])
    expect(report.problems.filter((p) => p.includes('ID numbers'))).toEqual([])
  })
  it('LIMIT with random() is never more than a warning (a random pick may or may not differ)', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE ORDER BY random() LIMIT 3")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect([[], [LIMIT_WARNING]]).toContainEqual(report.warnings)
    expect(report.problems.filter((p) => p.includes('ID numbers'))).toEqual([])
  })
  it('LIMIT sorted by the key ends in a problem (the order is fixed)', async () => {
    const l = queryWithSql("SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE AND BookID - 4 >= 2 ORDER BY Price, BookID LIMIT 10")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toContain(SHUFFLE)
  })
  it.each([
    ['BookID', 'In (?, 5)'], ['BookID', 'Not Between 5 And 8'], ['BookID', 'Is 5'], ['BookID', 'Is Not 5'],
    ['BookID', '>2+3'], ['BookID', '=(5)'], ['BookID', '"5"'],
  ])('model answer: %s %s', async (field, criterion) => {
    const l = queryLesson()
    const report = await checkLesson(withExample(l, withQueries(l, [exampleWith(field, criterion)])) as never)
    expect(report.problems).toEqual([EXAMPLE_KEYS(`${field}: ${criterion}`)])
  })
  it('model answer caught only by the key-shuffle net (a calculated column)', async () => {
    const l = queryLesson()
    const report = await checkLesson(withExample(l, withQueries(l, [exampleWith('Pick: [BookID]*1', '5 Or 6 Or 7 Or 8')])) as never)
    expect(report.problems).toEqual([EXAMPLE_SHUFFLE])
  })
})

describe('key-shuffle net: no false positives', () => {
  const lib = startOf({ scenario: 'library', relationships: true })
  it.each([
    "SELECT Title FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE",
    'SELECT Title FROM tblBooks WHERE Price > 10',
    'SELECT FirstName FROM tblMembers WHERE Year = 7',
    'SELECT b.Title, m.Surname FROM tblBooks b JOIN tblLoans l ON l.BookID = b.BookID JOIN tblMembers m ON m.MemberID = l.MemberID WHERE l.Returned = 0',
    'SELECT Genre, COUNT(*), SUM(Price) FROM tblBooks GROUP BY Genre',
    'SELECT Title FROM tblBooks WHERE BookID IN (SELECT BookID FROM tblLoans WHERE Returned = 0)',
    'SELECT BookID, Title FROM tblBooks WHERE Price > 10 ORDER BY BookID',
    'SELECT MemberID, COUNT(*) AS Loans FROM tblLoans GROUP BY MemberID',
    'SELECT COUNT(*) FROM tblBooks',
  ])('%s', async (sql) => expect(await referenceDependsOnKeys(sql, lib.model, lib.data)).toBe(false))
  it('flags a key-dependent one (sanity)', async () => {
    expect(await referenceDependsOnKeys('SELECT Title FROM tblBooks WHERE BookID < 9', lib.model, lib.data)).toBe(true)
  })
  it('flags none of the existing tasks\' reference SQL (query checks with their parameter runs, report totals)', async () => {
    const flagged: string[] = []
    for (const task of taskSet.tasks) {
      for (const c of task.checks) {
        if (c.kind === 'query') {
          if (await referenceDependsOnKeys(c.referenceSql, c.referenceModel, c.visible, c.parameterRuns?.map((r) => r.reference))) flagged.push(c.referenceSql)
        } else if (c.kind === 'report' && c.result) {
          for (const t of c.result.totals) if (await referenceDependsOnKeys(t.referenceSql, c.result.referenceModel, c.result.visible)) flagged.push(t.referenceSql)
        }
      }
    }
    expect(flagged).toEqual([])
  })
  it('does not mutate the model or data', async () => {
    const s = deepFreeze(startOf({ scenario: 'library', relationships: true }))
    expect(await referenceDependsOnKeys('SELECT Title FROM tblBooks WHERE BookID < 9', s.model, s.data)).toBe(true)
  })
  it('a 12-criterion query lesson validates in under 3 s', async () => {
    const l: Obj = queryLesson()
    l.exercise.successCriteria = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, text: `Criterion ${i}`, checks: [
      { id: `q${i}`, kind: 'query', query: 'qrySciFiBooks', referenceSql: "SELECT Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", orderMatters: false, columnOrderMatters: false }] }))
    const t0 = Date.now()
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([])
    expect(Date.now() - t0).toBeLessThan(3000)
  })
})

// ----- fix round 5 (Task 2 re-review round 4): parameters, offset, minors -----

describe('ID-shift test round 5', () => {
  const lib = startOf({ scenario: 'library', relationships: true })
  it('a parameter lookup by ID is legitimate; a hard-coded one is not; a non-key parameter is unaffected', async () => {
    expect(await referenceDependsOnKeys('SELECT Title FROM tblBooks WHERE BookID = ?', lib.model, lib.data, [[5]])).toBe(false)
    expect(await referenceDependsOnKeys('SELECT Title FROM tblBooks WHERE BookID = ? OR MemberID = ?', lib.model, lib.data, [[5, 7]])).toBe(false)
    expect(await referenceDependsOnKeys("SELECT Title FROM tblBooks WHERE Genre = ? COLLATE NOCASE AND BookID IN (SELECT 5 UNION SELECT 6)", lib.model, lib.data, [['Sci-Fi']])).toBe(true)
    expect(await referenceDependsOnKeys('SELECT Title FROM tblBooks WHERE BookID IN (SELECT 5) AND Price > ?', lib.model, lib.data, [[1]])).toBe(true)
    expect(await referenceDependsOnKeys('SELECT FirstName FROM tblMembers WHERE Year = ?', lib.model, lib.data, [[7]])).toBe(false)
  })
  it.each([
    'BookID % 2 = 0', 'BookID % 4 = 0', 'BookID % 5 = 0', 'BookID % 10 = 0', 'BookID % 100 = 5', 'BookID & 1 = 1',
    'BookID % 3 = 0', 'BookID % 7 = 0', 'BookID % 9 = 0', 'BookID % 11 = 0',
  ])('flags %s', async (where) => {
    expect(await referenceDependsOnKeys(`SELECT Title FROM tblBooks WHERE ${where}`, lib.model, lib.data)).toBe(true)
  })
  it.each([
    'SELECT MAX(BookID) FROM tblBooks',
    'SELECT MAX(BookID), MIN(LoanID) FROM tblLoans',
    'SELECT rowid, Title FROM tblBooks WHERE Price > 10',
    'SELECT b.BookID, COUNT(l.LoanID) FROM tblBooks b LEFT JOIN tblLoans l ON l.BookID = b.BookID GROUP BY b.BookID',
  ])('does not flag %s', async (sql) => expect(await referenceDependsOnKeys(sql, lib.model, lib.data)).toBe(false))
  it('the offset is prime-sized so small moduli change', () => {
    for (const m of [2, 3, 4, 5, 7, 8, 9, 10, 11, 16, 20, 100]) expect(KEY_OFFSET % m, String(m)).not.toBe(0)
  })
  it('a parameter lookup by ID through checkLesson passes (reference and model answer)', async () => {
    const l = queryWithSql('SELECT Title, Author, Price FROM tblBooks WHERE BookID = ?', {
      parameterRuns: [{ pupil: { 'Enter book ID': '5' }, reference: [5] }, { pupil: { 'Enter book ID': '8' }, reference: [8] }] })
    const report = await checkLesson(withExample(l, withQueries(l, [exampleWith('BookID', '[Enter book ID]')])) as never)
    expect(report.problems).toEqual([])
    expect(report.warnings).toEqual([])
  })
  it('a calculated label containing the ID is still flagged, with the escape hatch', async () => {
    const l = queryWithSql("SELECT 'B-' || BookID AS Code, Title, Author, Price FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE")
    const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
    expect(report.problems).toEqual([SHUFFLE])
    expect(SHUFFLE).toContain('set "allowKeyLiterals": true on this check.')
  })
  it('a moved copy that cannot be built is a warning, not silence', async () => {
    const real = AccessDb.create.bind(AccessDb)
    const spy = vi.spyOn(AccessDb, 'create').mockImplementation(async (model, data) => {
      if (Object.values(data).some((rows) => rows.some((r) => Object.values(r).some((v) => typeof v === 'number' && v >= KEY_OFFSET)))) throw new Error('disk full')
      return real(model, data)
    })
    try {
      const l = queryLesson()
      const report = await checkLesson(withExample(l, withQueries(l, fixturesC.t10.correct)) as never)
      expect(report.warnings).toEqual([
        'Criterion "right-books", check 1: could not run the ID-shift test: disk full',
      ])
      expect(report.problems).toEqual([])
    } finally {
      spy.mockRestore()
    }
  })
})
