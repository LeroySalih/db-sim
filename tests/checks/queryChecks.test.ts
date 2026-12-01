import { expect, test } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { Check, CheckResult, PupilState, QueryCheck } from '../../src/checks/types'
import type { GridColumn, QueryDef } from '../../src/model/types'
import { hiddenData, libraryModel, visibleData } from '../fixtures/library'

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({
  table,
  field,
  show: true,
  criteria: [],
  ...extra,
})
const query = (name: string, sources: string[], columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name,
  sources,
  joins: [],
  columns,
  totals: false,
  ...extra,
})
const pupilWith = (...queries: QueryDef[]): PupilState => ({
  model: { ...structuredClone(libraryModel), queries },
  data: structuredClone(visibleData),
})
const check = (extra: Partial<QueryCheck>): Check => ({
  id: 'q',
  kind: 'query',
  query: 'qryCheap',
  referenceSql: 'SELECT Title, Price, Published, InStock FROM tblBooks WHERE Price < 10',
  referenceModel: libraryModel,
  visible: visibleData,
  hidden: hiddenData,
  orderMatters: false,
  columnOrderMatters: false,
  ...extra,
})
async function one(c: Check, state: PupilState): Promise<CheckResult> {
  const [r] = await runChecks([c], state)
  return r
}

const cheapColumns = (priceCriteria: string[] = ['<10']) => [
  col('tblBooks', 'Title'),
  col('tblBooks', 'Price', { criteria: priceCriteria }),
  col('tblBooks', 'Published'),
  col('tblBooks', 'InStock'),
]

test('missing query fails', async () => {
  const r = await one(check({}), pupilWith())
  expect(r).toMatchObject({ status: 'fail', message: "There's no saved query called 'qryCheap'." })
})

test('correct pupil query passes on both datasets', async () => {
  const r = await one(check({}), pupilWith(query('QRYCHEAP', ['tblBooks'], cheapColumns())))
  expect(r).toEqual({ checkId: 'q', status: 'pass', message: expect.any(String), misconceptions: [] })
})

test('pupil query wrong on visible fails with row-count message', async () => {
  const r = await one(check({}), pupilWith(query('qryCheap', ['tblBooks'], cheapColumns(['<12']))))
  expect(r).toMatchObject({
    status: 'fail',
    message: 'Your query returned 7 rows; the expected answer has 6. Check your criteria.',
    misconceptions: [],
  })
})

test('visible ok hidden wrong fails with works-only-on-visible-data', async () => {
  // The pupil picks out the cheap visible books by ID instead of by price.
  const ids = ['1', '2', '4', '6', '8', '10']
  const q = query('qryCheap', ['tblBooks'], [...cheapColumns([]), col('tblBooks', 'BookID', { show: false, criteria: ids })])
  const r = await one(check({}), pupilWith(q))
  const message =
    "Your query gives the right answer for this data, but not for other data. Check you haven't typed in values that only happen to match these records."
  expect(r).toEqual({
    checkId: 'q',
    status: 'fail',
    message,
    misconceptions: [{ id: 'works-only-on-visible-data', message }],
  })
})

test('unknown field gives unsure', async () => {
  const q = query('qryCheap', ['tblMembers'], [col('tblMembers', 'Surnme')])
  const r = await one(check({ referenceSql: 'SELECT Surname FROM tblMembers' }), pupilWith(q))
  expect(r).toMatchObject({
    status: 'unsure',
    message: 'Your query uses [Surnme], but the table has no field with that name. Check your table design matches the task.',
  })
})

test('type mismatch gives fail with access message', async () => {
  const r = await one(check({}), pupilWith(query('qryCheap', ['tblBooks'], cheapColumns(['"abc"']))))
  expect(r).toMatchObject({ status: 'fail', message: 'When you run this query, Access says: "Data type mismatch in criteria expression."' })
})

test('a broken reference query is unsure, not fail', async () => {
  const r = await one(check({ referenceSql: 'SELECT Nope FROM tblBooks' }), pupilWith(query('qryCheap', ['tblBooks'], cheapColumns())))
  expect(r.status).toBe('unsure')
  expect(r.message).toMatch(/^Couldn't check this query: /)
})

test('parameter runs each compared', async () => {
  const q = query('qryGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Genre', { show: false, criteria: ['[Enter genre]'] })])
  const runs: NonNullable<QueryCheck['parameterRuns']> = [
    { pupil: { 'Enter genre': 'Mystery' }, reference: ['Mystery'] },
    { pupil: { 'ENTER GENRE': 'sci-fi' }, reference: ['Sci-Fi'] },
  ]
  const base: Partial<QueryCheck> = { query: 'qryGenre', referenceSql: 'SELECT Title FROM tblBooks WHERE Genre = ? COLLATE NOCASE' }
  expect((await one(check({ ...base, parameterRuns: runs }), pupilWith(q))).status).toBe('pass')

  // The second run's answer differs, so the check fails even though the first run matches.
  const second = check({ ...base, parameterRuns: [runs[0], { pupil: { 'Enter genre': 'Sci-Fi' }, reference: ['Mystery'] }] })
  expect(await one(second, pupilWith(q))).toMatchObject({ status: 'fail', message: 'Your query returned 2 rows; the expected answer has 3. Check your criteria.' })

  // Without parameter runs the prompt counts as an unknown field.
  const noRuns = check({ query: 'qryGenre', referenceSql: 'SELECT Title FROM tblBooks' })
  expect(await one(noRuns, pupilWith(q))).toMatchObject({ status: 'unsure' })
})

test('saved queries can be used as sources', async () => {
  const cheap = query('qryCheap', ['tblBooks'], cheapColumns())
  const onTop = query('qryCheapTitles', ['qryCheap'], [col('qryCheap', 'Title', { sort: 'asc' })])
  const r = await one(
    check({ query: 'qryCheapTitles', referenceSql: 'SELECT Title FROM tblBooks WHERE Price < 10 ORDER BY Title', orderMatters: true }),
    pupilWith(cheap, onTop),
  )
  expect(r.status).toBe('pass')
})

test('right rows in the wrong order fail with the order message', async () => {
  const q = query('qryCheap', ['tblBooks'], [col('tblBooks', 'Title', { sort: 'desc' }), col('tblBooks', 'Price', { show: false, criteria: ['<10'] })])
  const ref: Partial<QueryCheck> = { referenceSql: 'SELECT Title FROM tblBooks WHERE Price < 10 ORDER BY Title', orderMatters: true }
  const c = check(ref)
  const r = await one(check({ ...ref, sortKeys: ['Title'] }), pupilWith(q))
  expect(r).toMatchObject({ status: 'fail', message: 'Your rows are right but in the wrong order. Check the Sort row.' })
  // Without sort keys a tie can't be told from a wrong sort.
  expect(await one(c, pupilWith(q))).toMatchObject({ status: 'unsure', message: "Couldn't check the row order for this query." })
})

test('ties on the sort keys pass in any order', async () => {
  const q = query('qryCheap', ['tblBooks'], [col('tblBooks', 'Genre', { sort: 'asc' }), col('tblBooks', 'Title', { sort: 'desc' })])
  const c = check({ referenceSql: 'SELECT Genre, Title FROM tblBooks ORDER BY Genre, Title', orderMatters: true, sortKeys: ['Genre'] })
  expect((await one(c, pupilWith(q))).status).toBe('pass')
  // Sorting on Title alone is genuinely wrong.
  const wrong = query('qryCheap', ['tblBooks'], [col('tblBooks', 'Genre'), col('tblBooks', 'Title', { sort: 'asc' })])
  expect(await one(c, pupilWith(wrong))).toMatchObject({ status: 'fail', message: 'Your rows are right but in the wrong order. Check the Sort row.' })
})

test('a table the task database does not have gives unsure', async () => {
  const q = query('qryCheap', ['Books'], [col('Books', 'Title')])
  expect(await one(check({}), pupilWith(q))).toMatchObject({
    status: 'unsure',
    message: "Your query uses the table 'Books', but the task's database has no table with that name. Check your table design matches the task.",
  })
})

test('a prompt worded differently from the task gives unsure, saying so', async () => {
  const q = query('qryGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Genre', { show: false, criteria: ['[Which genre?]'] })])
  const c = check({
    query: 'qryGenre',
    referenceSql: 'SELECT Title FROM tblBooks WHERE Genre = ? COLLATE NOCASE',
    parameterRuns: [{ pupil: { 'Enter genre': 'Mystery' }, reference: ['Mystery'] }],
  })
  expect(await one(c, pupilWith(q))).toMatchObject({
    status: 'unsure',
    message: 'Your query asks for [Which genre?], but the task expects a different prompt. Check the wording in the brackets matches the task.',
  })
})

test('a run that does not answer a prompt gives unsure', async () => {
  const q = query('qryGenre', ['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Genre', { show: false, criteria: ['[Enter genre]'] })])
  const c = check({
    query: 'qryGenre',
    referenceSql: 'SELECT Title FROM tblBooks WHERE Genre = ?',
    parameterRuns: [
      { pupil: { 'Enter genre': 'Mystery' }, reference: ['Mystery'] },
      { pupil: {}, reference: ['Sci-Fi'] },
    ],
  })
  expect(await one(c, pupilWith(q))).toMatchObject({ status: 'unsure' })
})

test('a reference written to the authoring contract matches the compiled pupil query', async () => {
  // Calculated Yes/No, Access rounding and a date criterion, end to end on both datasets.
  const q = query('qryRecent', ['tblBooks'], [
    col('tblBooks', 'Title'),
    { field: 'Expensive: [Price]>10', show: true, criteria: [] },
    { field: 'WithVAT: Round([Price]*1.2,1)', show: true, criteria: [] },
    col('tblBooks', 'Published', { show: false, criteria: ['>=#01/01/2018#'] }),
  ])
  const c = check({
    query: 'qryRecent',
    referenceSql:
      "SELECT Title, -(Price > 10) AS Expensive, ACC_ROUND(Price * 1.2, 1) AS WithVAT FROM tblBooks WHERE Published >= '2018-01-01'",
  })
  expect(await one(c, pupilWith(q))).toMatchObject({ status: 'pass' })
})

// queryStructure

const structure = (extra: Partial<Extract<Check, { kind: 'queryStructure' }>>): Check => ({
  id: 's',
  kind: 'queryStructure',
  query: 'qryGenre',
  ...extra,
})
const genreQuery = query('qryGenre', ['tblBooks'], [
  col('tblBooks', 'Genre', { sort: 'asc', criteria: ['[Enter genre]'] }),
  col('tblBooks', 'Title', { sort: 'desc' }),
  col('tblBooks', 'VAT: [Price]*0.2'),
])

test('structure: sortedBy and hasParameter', async () => {
  const state = pupilWith(genreQuery)
  const ok = structure({
    sortedBy: [
      { field: 'genre', dir: 'asc' },
      { field: 'Title', dir: 'desc' },
    ],
    hasParameter: true,
  })
  expect((await one(ok, state)).status).toBe('pass')

  const wrongDir = structure({ sortedBy: [{ field: 'Genre', dir: 'asc' }, { field: 'Title', dir: 'asc' }] })
  expect((await one(wrongDir, state)).status).toBe('fail')
  const tooFew = structure({ sortedBy: [{ field: 'Genre', dir: 'asc' }] })
  expect((await one(tooFew, state)).status).toBe('fail')

  const noParam = pupilWith(query('qryGenre', ['tblBooks'], [col('tblBooks', 'Genre', { criteria: ['"Mystery"'] })]))
  expect((await one(structure({ hasParameter: true }), noParam)).status).toBe('fail')
})

test('structure: showsFields and calcAlias', async () => {
  const state = pupilWith(genreQuery)
  expect((await one(structure({ showsFields: ['title', 'Genre'], calcAlias: 'vat' }), state)).status).toBe('pass')
  expect((await one(structure({ showsFields: ['Price'] }), state)).status).toBe('fail')
  expect((await one(structure({ calcAlias: 'Total' }), state)).status).toBe('fail')
})

test('structure: missing query fails', async () => {
  expect(await one(structure({ hasParameter: true }), pupilWith())).toMatchObject({
    status: 'fail',
    message: "There's no saved query called 'qryGenre'.",
  })
})
