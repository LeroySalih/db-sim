import { expect, test } from 'vitest'
import { detectMisconceptions, detectors } from '../../src/checks/misconceptions'
import { runChecks } from '../../src/checks/runChecks'
import type { QueryCheck } from '../../src/checks/types'
import type { GridColumn, QueryDef } from '../../src/model/types'
import { hiddenData, libraryModel, visibleData } from '../fixtures/library'

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({
  table,
  field,
  show: true,
  criteria: [],
  ...extra,
})
const query = (columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name: 'qryPupil',
  sources: ['tblBooks'],
  joins: [],
  columns,
  totals: false,
  ...extra,
})
const check = (referenceSql: string, extra: Partial<QueryCheck> = {}): QueryCheck => ({
  kind: 'query',
  query: 'qryPupil',
  referenceSql,
  referenceModel: libraryModel,
  visible: visibleData,
  hidden: hiddenData,
  orderMatters: false,
  columnOrderMatters: false,
  ...extra,
})
const messageOf = (id: string) => detectors.find((d) => d.id === id)?.message
const firstId = async (q: QueryDef, c: QueryCheck) => (await detectMisconceptions(q, c))[0]?.id

test('detectors are in table order with the exact messages', () => {
  expect(detectors.map((d) => d.id)).toEqual([
    'criteria-split-across-rows',
    'criteria-should-be-or',
    'like-without-wildcard',
    'wildcard-without-like',
    'boundary',
    'sort-wrong',
    'show-wrong',
    'quoted-number',
    'missing-join',
  ])
  expect(messageOf('boundary')).toBe('Check your boundary: should the value itself be included (>= or <=)?')
  expect(messageOf('missing-join')).toBe(
    "Your tables aren't joined, so every row is matched with every other row. Add a relationship or join line.",
  )
})

test('criteria-split-across-rows: AND criteria put on separate rows', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Genre', { criteria: ['Mystery'] }), col('tblBooks', 'Price', { criteria: ['', '<10'] })])
  const c = check("SELECT Title, Genre, Price FROM tblBooks WHERE Genre = 'Mystery' AND Price < 10")
  expect(await firstId(q, c)).toBe('criteria-split-across-rows')
})

test('criteria-should-be-or: OR criteria put on the same row', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Genre', { criteria: ['Mystery'] }), col('tblBooks', 'Price', { criteria: ['<7'] })])
  const c = check("SELECT Title, Genre, Price FROM tblBooks WHERE Genre = 'Mystery' OR Price < 7")
  expect(await firstId(q, c)).toBe('criteria-should-be-or')
})

test('like-without-wildcard: Like with no *', async () => {
  const q = query([col('tblBooks', 'Title', { criteria: ['Like "The"'] })])
  const c = check("SELECT Title FROM tblBooks WHERE Title LIKE 'The%'")
  expect(await firstId(q, c)).toBe('like-without-wildcard')
})

test('wildcard-without-like: = with a *', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Author', { criteria: ['="Mira*"'] })])
  const c = check("SELECT Title, Author FROM tblBooks WHERE Author LIKE 'Mira%'")
  expect(await firstId(q, c)).toBe('wildcard-without-like')
})

test('boundary: > where >= was needed', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>12'] })])
  const c = check('SELECT Title, Price FROM tblBooks WHERE Price >= 12')
  expect(await firstId(q, c)).toBe('boundary')
})

test('sort-wrong: ascending where descending was needed', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { sort: 'asc' })])
  const c = check('SELECT Title, Price FROM tblBooks ORDER BY Price DESC', { orderMatters: true, sortKeys: ['Price'] })
  expect(await firstId(q, c)).toBe('sort-wrong')
})

test('show-wrong: a criteria field left shown', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['<10'] })])
  const c = check('SELECT Title FROM tblBooks WHERE Price < 10')
  expect(await firstId(q, c)).toBe('show-wrong')
})

test('quoted-number: a quoted number compared with a total', async () => {
  const q = query([col('tblBooks', 'Genre', { total: 'GroupBy' }), col('tblBooks', 'Price', { total: 'Sum', criteria: ['>"20"'] })], {
    totals: true,
  })
  const c = check('SELECT Genre, Sum(Price) AS SumOfPrice FROM tblBooks GROUP BY Genre HAVING Sum(Price) > 20')
  expect(await firstId(q, c)).toBe('quoted-number')
})

test('missing-join: two tables with no join line', async () => {
  const q = query([col('tblMembers', 'Surname'), col('tblLoans', 'LoanDate')], { sources: ['tblMembers', 'tblLoans'] })
  const c = check(
    'SELECT tblMembers.Surname, tblLoans.LoanDate FROM tblMembers INNER JOIN tblLoans ON tblMembers.MemberID = tblLoans.MemberID',
  )
  expect(await detectMisconceptions(q, c)).toEqual([{ id: 'missing-join', message: messageOf('missing-join') }])
})

test('a correct query has no misconceptions', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>=12'] })])
  expect(await detectMisconceptions(q, check('SELECT Title, Price FROM tblBooks WHERE Price >= 12'))).toEqual([])
})

test('an unrelated wrong query (wrong field entirely) has no misconceptions', async () => {
  const q = query([col('tblBooks', 'Author'), col('tblBooks', 'Price', { show: false, criteria: ['<10'] })])
  expect(await detectMisconceptions(q, check('SELECT Title FROM tblBooks WHERE Price < 10'))).toEqual([])
})

test('a mutant matching only the visible data is not reported', async () => {
  // Fixing just the upper boundary (<12) matches the visible data, but hidden has a book at exactly 10.
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>=10 And <=12'] })])
  expect(await detectMisconceptions(q, check('SELECT Title, Price FROM tblBooks WHERE Price > 10 AND Price < 12'))).toEqual([])
})

test('the pupil query is not changed', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>12'], sort: 'asc' })])
  const before = structuredClone(q)
  await detectMisconceptions(q, check('SELECT Title, Price FROM tblBooks WHERE Price >= 12'))
  expect(q).toEqual(before)
})

test('every parameter run must match', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>[Min price]'] })])
  const c = check('SELECT Title, Price FROM tblBooks WHERE Price >= ?', {
    parameterRuns: [
      { pupil: { 'Min price': '12' }, reference: [12] },
      { pupil: { 'Min price': '10' }, reference: [10] },
    ],
  })
  expect(await firstId(q, c)).toBe('boundary')
})

test('runChecks reports misconceptions for a failing query check', async () => {
  const q = query([col('tblBooks', 'Title'), col('tblBooks', 'Price', { criteria: ['>12'] })])
  const [r] = await runChecks([{ id: 'q', ...check('SELECT Title, Price FROM tblBooks WHERE Price >= 12') }], {
    model: { ...structuredClone(libraryModel), queries: [q] },
    data: structuredClone(visibleData),
  })
  expect(r).toMatchObject({ status: 'fail', misconceptions: [{ id: 'boundary', message: messageOf('boundary') }] })
})
