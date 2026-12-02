import { expect, test } from 'vitest'
import { compareResults } from '../../src/checks/compare'
import type { ResultSet } from '../../src/engine/database'

const rs = (columns: string[], rows: ResultSet['rows']): ResultSet => ({ columns, rows })
const loose = { orderMatters: false, columnOrderMatters: false }
const strict = { orderMatters: true, columnOrderMatters: true }

test('null equals null in result comparison', () => {
  expect(compareResults(rs(['A'], [[null], [1]]), rs(['A'], [[null], [1]]), strict)).toEqual({ equal: true })
  expect(compareResults(rs(['A'], [[null]]), rs(['A'], [[0]]), strict)).toMatchObject({ equal: false, reason: 'values' })
})

test('currency float tolerance', () => {
  expect(compareResults(rs(['P'], [[0.1 + 0.2]]), rs(['P'], [[0.3]]), strict)).toEqual({ equal: true })
  expect(compareResults(rs(['P'], [[0.31]]), rs(['P'], [[0.3]]), strict)).toMatchObject({ equal: false, reason: 'values' })
})

test('booleans match -1/0, dates and strings compare exactly', () => {
  const pupil = rs(['InStock', 'Published', 'Title'], [[true, '2020-01-01', 'Abc'], [false, '2021-02-02', 'Def']])
  expect(compareResults(pupil, rs(['InStock', 'Published', 'Title'], [[-1, '2020-01-01', 'Abc'], [0, '2021-02-02', 'Def']]), strict)).toEqual({ equal: true })
  expect(compareResults(pupil, rs(['InStock', 'Published', 'Title'], [[-1, '2020-01-01', 'abc'], [0, '2021-02-02', 'Def']]), strict)).toMatchObject({ equal: false, reason: 'values' })
  // A plain number never equals a string.
  expect(compareResults(rs(['A'], [['1']]), rs(['A'], [[1]]), strict)).toMatchObject({ equal: false, reason: 'values' })
})

test('multiset compare ignores order unless required', () => {
  const a = rs(['N'], [[1], [2], [2]])
  const b = rs(['N'], [[2], [1], [2]])
  expect(compareResults(a, b, loose)).toEqual({ equal: true })
  expect(compareResults(rs(['N'], [[2], [1], [3]]), rs(['N'], [[1], [2], [3]]), { orderMatters: true, columnOrderMatters: false, sortKeys: ['N'] })).toEqual({
    equal: false,
    reason: 'order',
    detail: 'Your rows are right but in the wrong order. Check the Sort row.',
  })
  // Duplicates count: [1,1,2] is not [1,2,2].
  expect(compareResults(rs(['N'], [[1], [1], [2]]), b, loose)).toMatchObject({ equal: false, reason: 'values' })
})

test('row count difference', () => {
  expect(compareResults(rs(['N'], [[1], [2], [3]]), rs(['N'], [[1], [2]]), loose)).toEqual({
    equal: false,
    reason: 'rowCount',
    detail: 'Your query returned 3 rows; the expected answer has 2. Check your criteria.',
  })
})

test('row and column counts of one are singular', () => {
  expect(compareResults(rs(['N'], [[1]]), rs(['N'], [[1], [2]]), loose)).toMatchObject({
    detail: 'Your query returned 1 row; the expected answer has 2. Check your criteria.',
  })
  expect(compareResults(rs(['A'], [[1]]), rs(['A', 'B'], [[1, 2]]), loose)).toMatchObject({ detail: 'Your query shows 1 column; the task needs 2.' })
})

test('column count difference', () => {
  expect(compareResults(rs(['A', 'B'], [[1, 2]]), rs(['A'], [[1]]), loose)).toEqual({
    equal: false,
    reason: 'columns',
    detail: 'Your query shows 2 columns; the task needs 1.',
  })
})

test('column mapping by name when order does not matter', () => {
  const pupil = rs(['title', 'Price'], [['X', 1], ['Y', 2]])
  const ref = rs(['Price', 'Title'], [[2, 'Y'], [1, 'X']])
  expect(compareResults(pupil, ref, loose)).toEqual({ equal: true })
  expect(compareResults(pupil, ref, { orderMatters: false, columnOrderMatters: true })).toMatchObject({ equal: false })
})

test('column mapping by values when names differ', () => {
  const pupil = rs(['Expr1', 'Title'], [[10, 'X'], [20, 'Y']])
  const ref = rs(['Title', 'Total'], [['X', 10], ['Y', 20]])
  expect(compareResults(pupil, ref, loose)).toEqual({ equal: true })
  const wrong = rs(['Expr1', 'Title'], [[11, 'X'], [20, 'Y']])
  expect(compareResults(wrong, ref, loose)).toMatchObject({ equal: false, reason: 'columns' })
})

test('swapped columns with equal value multisets still line up', () => {
  const ref = rs(['A', 'B'], [[1, 2], [2, 3], [3, 1]])
  const pupil = rs(['Expr1', 'Expr2'], [[2, 1], [3, 2], [1, 3]])
  expect(compareResults(pupil, ref, loose)).toEqual({ equal: true })
  expect(compareResults(pupil, ref, { orderMatters: true, columnOrderMatters: false })).toEqual({ equal: true })
})

test('two Yes/No columns are matched by how their rows line up', () => {
  const ref = rs(['X', 'Y'], [[-1, 0], [0, -1]])
  const pupil = rs(['P', 'Q'], [[false, true], [true, false]])
  expect(compareResults(pupil, ref, loose)).toEqual({ equal: true })
})

test('a boolean column is only matched by value to numbers in -1, 0, 1', () => {
  expect(compareResults(rs(['P'], [[true], [false]]), rs(['X'], [[2], [0]]), loose)).toMatchObject({ equal: false, reason: 'columns' })
  // Compared positionally, truthiness still applies.
  expect(compareResults(rs(['P'], [[true], [false]]), rs(['X'], [[2], [0]]), strict)).toEqual({ equal: true })
})

test('too many column assignments is unsure', () => {
  const names = Array.from({ length: 8 }, (_, i) => `C${i}`)
  const pupilNames = names.map((n) => `Expr${n}`)
  // Every column holds the same values, but the rows never line up, so every assignment must be tried.
  const ref = rs(names, [names.map(() => 1), names.map(() => 2)])
  const pupil = rs(pupilNames, [names.map((_, i) => (i === 0 ? 2 : 1)), names.map((_, i) => (i === 0 ? 1 : 2))])
  expect(compareResults(pupil, ref, loose)).toMatchObject({ equal: false, reason: 'unsure' })
})

const ordered = (sortKeys?: string[]) => ({ orderMatters: true, columnOrderMatters: false, sortKeys })

test('rows tying on the sort keys may come out in any order', () => {
  const ref = rs(['Genre', 'Title'], [['A', 'x'], ['A', 'y'], ['B', 'z']])
  const tiesSwapped = rs(['Genre', 'Title'], [['A', 'y'], ['A', 'x'], ['B', 'z']])
  expect(compareResults(tiesSwapped, ref, ordered(['genre']))).toEqual({ equal: true })
})

test('a wrong sort still fails with sort keys', () => {
  const ref = rs(['Genre', 'Title'], [['A', 'x'], ['A', 'y'], ['B', 'z']])
  const wrong = rs(['Genre', 'Title'], [['B', 'z'], ['A', 'x'], ['A', 'y']])
  expect(compareResults(wrong, ref, ordered(['Genre']))).toEqual({
    equal: false,
    reason: 'order',
    detail: 'Your rows are right but in the wrong order. Check the Sort row.',
  })
  expect(compareResults(wrong, ref, ordered(['Nope']))).toMatchObject({ equal: false, reason: 'unsure' })
})

test('without sort keys, a different row order is always unsure', () => {
  const unsureOrder = { equal: false, reason: 'unsure', detail: "Couldn't check the row order for this query." }
  // Distinct rows: could still be a legitimate tie on an unknown sort column.
  expect(compareResults(rs(['N'], [[2], [1], [3]]), rs(['N'], [[1], [2], [3]]), ordered())).toEqual(unsureOrder)
  expect(compareResults(rs(['N'], [[2], [1], [2]]), rs(['N'], [[1], [2], [2]]), ordered())).toEqual(unsureOrder)
  // The same order still passes.
  expect(compareResults(rs(['N'], [[1], [2]]), rs(['N'], [[1], [2]]), ordered())).toEqual({ equal: true })
})
