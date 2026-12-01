// Compares a pupil's query result with the reference answer. The reference is
// raw SQLite output (Yes/No as -1/0) while the pupil's is typed (booleans), so
// values are normalised before comparing.

import type { ResultSet } from '../engine/database'
import type { CellValue } from '../model/types'

export interface CompareOptions {
  orderMatters: boolean
  columnOrderMatters: boolean
}

export type CompareResult = { equal: true } | { equal: false; reason: 'columns' | 'rowCount' | 'values' | 'order'; detail: string }

const VALUES_MESSAGE = "Some of your results don't match the expected answer. Check your criteria and calculated fields."

function numbersEqual(a: number, b: number): boolean {
  if (a === b) return true
  const diff = Math.abs(a - b)
  if (diff <= 1e-9) return true
  return diff <= 1e-6 * Math.max(Math.abs(a), Math.abs(b))
}

/** True when two cells mean the same value: booleans match -1/0, numbers within tolerance, strings exactly. */
export function valuesEqual(a: CellValue, b: CellValue): boolean {
  if (a === null || b === null) return a === b
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b
  if (typeof a === 'boolean' && typeof b === 'number') return a === (b !== 0)
  if (typeof a === 'number' && typeof b === 'boolean') return b === (a !== 0)
  if (typeof a === 'number' && typeof b === 'number') return numbersEqual(a, b)
  if (typeof a === 'string' && typeof b === 'string') return a === b
  return false
}

const rowsEqual = (a: CellValue[], b: CellValue[]) => a.length === b.length && a.every((v, i) => valuesEqual(v, b[i]))

/** Multiset equality by greedy matching (equality has a tolerance, so items can't be sorted into keys). */
function sameMultiset<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): boolean {
  if (a.length !== b.length) return false
  const used = new Array<boolean>(b.length).fill(false)
  return a.every((x) => {
    const i = b.findIndex((y, j) => !used[j] && eq(x, y))
    if (i < 0) return false
    used[i] = true
    return true
  })
}

/** For each reference column, the index of the pupil column that holds it; null when one can't be matched. */
function mapColumns(pupil: ResultSet, ref: ResultSet, columnOrderMatters: boolean): number[] | null {
  if (columnOrderMatters) return ref.columns.map((_, i) => i)
  const columnValues = (r: ResultSet, i: number) => r.rows.map((row) => row[i])
  const used = new Set<number>()
  const mapping: number[] = new Array(ref.columns.length).fill(-1)
  // Names first, so a same-named column isn't taken by another column's value match.
  ref.columns.forEach((name, j) => {
    const i = pupil.columns.findIndex((p, k) => !used.has(k) && p.toLowerCase() === name.toLowerCase())
    if (i >= 0) {
      mapping[j] = i
      used.add(i)
    }
  })
  for (let j = 0; j < ref.columns.length; j++) {
    if (mapping[j] >= 0) continue
    const want = columnValues(ref, j)
    const i = pupil.columns.findIndex((_, k) => !used.has(k) && sameMultiset(columnValues(pupil, k), want, valuesEqual))
    if (i < 0) return null
    mapping[j] = i
    used.add(i)
  }
  return mapping
}

export function compareResults(pupil: ResultSet, ref: ResultSet, o: CompareOptions): CompareResult {
  const n = pupil.columns.length
  const m = ref.columns.length
  if (n !== m) return { equal: false, reason: 'columns', detail: `Your query shows ${n} columns; the task needs ${m}.` }
  if (pupil.rows.length !== ref.rows.length) {
    return {
      equal: false,
      reason: 'rowCount',
      detail: `Your query returned ${pupil.rows.length} rows; the expected answer has ${ref.rows.length}. Check your criteria.`,
    }
  }
  const mapping = mapColumns(pupil, ref, o.columnOrderMatters)
  if (!mapping) {
    return {
      equal: false,
      reason: 'columns',
      detail: "Your query's columns don't match the task. Check the fields you show and the names of calculated fields.",
    }
  }
  const rows = pupil.rows.map((row) => mapping.map((i) => row[i]))
  if (o.orderMatters) {
    if (rows.every((row, i) => rowsEqual(row, ref.rows[i]))) return { equal: true }
    if (sameMultiset(rows, ref.rows, rowsEqual)) {
      return { equal: false, reason: 'order', detail: 'Your rows are right but in the wrong order. Check the Sort row.' }
    }
    return { equal: false, reason: 'values', detail: VALUES_MESSAGE }
  }
  return sameMultiset(rows, ref.rows, rowsEqual) ? { equal: true } : { equal: false, reason: 'values', detail: VALUES_MESSAGE }
}
