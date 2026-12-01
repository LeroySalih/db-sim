// Compares a pupil's query result with the reference answer. The reference is
// raw SQLite output (Yes/No as -1/0) while the pupil's is typed (booleans), so
// values are normalised before comparing.

import type { ResultSet } from '../engine/database'
import type { CellValue } from '../model/types'

export interface CompareOptions {
  orderMatters: boolean
  columnOrderMatters: boolean
  /** Reference column names in sort priority; rows tying on these may come out in any order. */
  sortKeys?: string[]
}

/** 'unsure' means the comparison couldn't be decided reliably. */
export type CompareResult =
  | { equal: true }
  | { equal: false; reason: 'columns' | 'rowCount' | 'values' | 'order' | 'unsure'; detail: string }

/** Most column assignments tried when columns have to be matched by their values. */
export const MAX_COLUMN_ASSIGNMENTS = 5040

const VALUES_MESSAGE = "Some of your results don't match the expected answer. Check your criteria and calculated fields."
const ORDER_MESSAGE = 'Your rows are right but in the wrong order. Check the Sort row.'
const ORDER_UNSURE = "Couldn't check the row order for this query."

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

/** Like valuesEqual, but a boolean only matches -1, 0 or 1, so a number column isn't taken for a Yes/No one. */
function mappingValuesEqual(a: CellValue, b: CellValue): boolean {
  const n = typeof a === 'number' ? a : typeof b === 'number' ? b : null
  if ((typeof a === 'boolean' || typeof b === 'boolean') && n !== null && n !== -1 && n !== 0 && n !== 1) return false
  return valuesEqual(a, b)
}

/**
 * Yields each way to assign pupil columns to reference columns: by position when column
 * order matters, else by name and then by matching value multisets.
 */
function* columnAssignments(pupil: ResultSet, ref: ResultSet, columnOrderMatters: boolean): Generator<number[]> {
  if (columnOrderMatters) {
    yield ref.columns.map((_, i) => i)
    return
  }
  const columnValues = (r: ResultSet, i: number) => r.rows.map((row) => row[i])
  const taken = new Set<number>()
  const current: number[] = new Array(ref.columns.length).fill(-1)
  // Names first, so a same-named column isn't taken by another column's value match.
  ref.columns.forEach((name, j) => {
    const i = pupil.columns.findIndex((p, k) => !taken.has(k) && p.toLowerCase() === name.toLowerCase())
    if (i >= 0) {
      current[j] = i
      taken.add(i)
    }
  })
  const open = ref.columns.map((_, j) => j).filter((j) => current[j] < 0)
  const candidates = open.map((j) => {
    const want = columnValues(ref, j)
    return pupil.columns.map((_, k) => k).filter((k) => !taken.has(k) && sameMultiset(columnValues(pupil, k), want, mappingValuesEqual))
  })
  function* place(n: number): Generator<number[]> {
    if (n === open.length) {
      yield [...current]
      return
    }
    for (const k of candidates[n]) {
      if (taken.has(k)) continue
      taken.add(k)
      current[open[n]] = k
      yield* place(n + 1)
      taken.delete(k)
    }
  }
  yield* place(0)
}

/** Compares rows already put in reference column order. */
function compareRows(rows: CellValue[][], ref: ResultSet, o: CompareOptions): CompareResult {
  if (!sameMultiset(rows, ref.rows, rowsEqual)) return { equal: false, reason: 'values', detail: VALUES_MESSAGE }
  if (!o.orderMatters || rows.every((row, i) => rowsEqual(row, ref.rows[i]))) return { equal: true }
  const wrongOrder: CompareResult = { equal: false, reason: 'order', detail: ORDER_MESSAGE }
  if (o.sortKeys) {
    const keys = o.sortKeys.map((k) => ref.columns.findIndex((c) => c.toLowerCase() === k.toLowerCase()))
    if (keys.some((k) => k < 0)) return { equal: false, reason: 'unsure', detail: ORDER_UNSURE }
    const sameKeys = rows.every((row, i) => keys.every((k) => valuesEqual(row[k], ref.rows[i][k])))
    return sameKeys ? { equal: true } : wrongOrder
  }
  // Without sort keys a tie can't be told apart from a wrong sort, so only report rows that are all different.
  const tie = ref.rows.some((r, i) => ref.rows.some((s, j) => j > i && rowsEqual(r, s)))
  return tie ? { equal: false, reason: 'unsure', detail: ORDER_UNSURE } : wrongOrder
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
  // Accept if any assignment fits; otherwise report the most specific failure (unsure, then order, then values).
  const rank = { unsure: 0, order: 1, values: 2, columns: 3, rowCount: 3 } as const
  let best: CompareResult | undefined
  let tried = 0
  for (const mapping of columnAssignments(pupil, ref, o.columnOrderMatters)) {
    if (++tried > MAX_COLUMN_ASSIGNMENTS) return { equal: false, reason: 'unsure', detail: "Couldn't match up the columns of this query." }
    const result = compareRows(
      pupil.rows.map((row) => mapping.map((i) => row[i])),
      ref,
      o,
    )
    if (result.equal) return result
    if (!best || (!best.equal && rank[result.reason] < rank[best.reason])) best = result
  }
  return (
    best ?? {
      equal: false,
      reason: 'columns',
      detail: "Your query's columns don't match the task. Check the fields you show and the names of calculated fields.",
    }
  )
}
