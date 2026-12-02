// Record insert/update/delete with Access validation, key rules and referential integrity.
// Pure: inputs are never mutated; changed rows and data arrays are always copies.

import { AccessDb } from '../engine/database'
import type { CellValue, Dataset, Field, Relationship, Table } from '../model/types'
import { validateValue } from '../validation/value'
import { DUPLICATE_KEY_MESSAGE } from './design'
import type { OpResult, Workspace } from './types'

export const RI_ORPHAN = (table: string) =>
  `You cannot add or change a record because a related record is required in table '${table}'.`
export const RI_CHILDREN = (table: string) =>
  `You cannot delete or change the record because table '${table}' includes related records.`

const AUTONUMBER_EDIT = "You can't change this field because it is an AutoNumber."
const NULL_KEY = 'Index or primary key cannot contain a Null value.'

export interface RecordError {
  field?: string
  message: string
}
type Fail = { ok: false; field?: string; message: string }
type Row = Record<string, CellValue>

export function openDb(ws: Workspace): Promise<AccessDb> {
  return AccessDb.create(ws.model, ws.data)
}

async function withDb<T>(ws: Workspace, fn: (db: AccessDb) => T | Promise<T>): Promise<T> {
  const db = await openDb(ws)
  try {
    return await fn(db)
  } finally {
    db.close()
  }
}

const tableOf = (ws: Workspace, name: string): Table | undefined => ws.model.tables.find((t) => t.name === name)
const missingTable = (name: string): Fail => ({ ok: false, message: `The table '${name}' does not exist.` })

type Check = { ok: true; value: CellValue } | { ok: false; message: string }

function validateIn(db: AccessDb, ws: Workspace, table: string, field: string, input: string): Check {
  const f = tableOf(ws, table)?.fields.find((x) => x.name === field)
  if (!f) return { ok: false, message: `The field '${field}' does not exist in '${table}'.` }
  return validateValue(db, f, input)
}

export function validateField(ws: Workspace, table: string, field: string, input: string): Promise<Check> {
  return withDb(ws, (db) => validateIn(db, ws, table, field, input))
}

/** Access compares text without regard to case. */
function same(a: CellValue, b: CellValue): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase()
  return a === b
}
const present = (v: CellValue | undefined): v is Exclude<CellValue, null> => v !== null && v !== undefined

/** Key/index uniqueness for `row` against `others` (rows of the same table, excluding the row itself). */
function checkKeys(t: Table, row: Row, others: Row[]): Fail | null {
  if (t.primaryKey.length) {
    const nullField = t.primaryKey.find((k) => !present(row[k]))
    if (nullField !== undefined) return { ok: false, field: nullField, message: NULL_KEY }
    if (others.some((o) => t.primaryKey.every((k) => same(o[k], row[k])))) {
      return { ok: false, field: t.primaryKey.length === 1 ? t.primaryKey[0] : undefined, message: DUPLICATE_KEY_MESSAGE }
    }
  }
  for (const f of t.fields) {
    if (f.indexed === 'YesNoDuplicates' && present(row[f.name]) && others.some((o) => present(o[f.name]) && same(o[f.name], row[f.name]))) {
      return { ok: false, field: f.name, message: DUPLICATE_KEY_MESSAGE }
    }
  }
  return null
}

const enforced = (ws: Workspace): Relationship[] => ws.model.relationships.filter((r) => r.enforceIntegrity)

/** Non-null foreign keys (limited to `only` fields when given) must exist in the one table. */
function checkParents(ws: Workspace, data: Dataset, table: string, row: Row, only?: string[]): Fail | null {
  for (const r of enforced(ws)) {
    if (r.manyTable !== table || (only && !only.includes(r.manyField))) continue
    const v = row[r.manyField]
    if (present(v) && !(data[r.oneTable] ?? []).some((p) => same(p[r.oneField], v))) {
      return { ok: false, field: r.manyField, message: RI_ORPHAN(r.oneTable) }
    }
  }
  return null
}

/** Removes `rows` from `table` in `work`, cascading to children; returns an error message if blocked. */
function removeRows(ws: Workspace, work: Dataset, table: string, rows: Row[]): string | null {
  const gone = new Set(rows)
  work[table] = (work[table] ?? []).filter((r) => !gone.has(r))
  for (const rel of enforced(ws)) {
    if (rel.oneTable !== table) continue
    const children = (work[rel.manyTable] ?? []).filter((c) => present(c[rel.manyField]) && rows.some((r) => same(r[rel.oneField], c[rel.manyField])))
    if (!children.length) continue
    if (!rel.cascadeDelete) return RI_CHILDREN(rel.manyTable)
    const err = removeRows(ws, work, rel.manyTable, children)
    if (err) return err
  }
  return null
}

/** A key value changed from `oldRow` to `newRow`: cascade it to children, or block. */
function propagateKeys(ws: Workspace, work: Dataset, table: string, oldRow: Row, newRow: Row): string | null {
  for (const rel of enforced(ws)) {
    if (rel.oneTable !== table || same(oldRow[rel.oneField], newRow[rel.oneField])) continue
    const old = oldRow[rel.oneField]
    if (!present(old)) continue
    const children = (work[rel.manyTable] ?? []).filter((c) => same(c[rel.manyField], old))
    if (!children.length) continue
    if (!rel.cascadeUpdate) return RI_CHILDREN(rel.manyTable)
    const updated = new Map(children.map((c) => [c, { ...c, [rel.manyField]: newRow[rel.oneField] }]))
    work[rel.manyTable] = work[rel.manyTable].map((c) => updated.get(c) ?? c)
    for (const [c, n] of updated) {
      const err = propagateKeys(ws, work, rel.manyTable, c, n)
      if (err) return err
    }
  }
  return null
}

const withData = (ws: Workspace, data: Dataset, autoCounters = ws.autoCounters): OpResult => ({
  ok: true,
  value: { ...ws, data: { ...ws.data, ...data }, autoCounters: { ...autoCounters } },
})

export async function insertRecord(ws: Workspace, table: string, inputs: Record<string, string>): Promise<OpResult | Fail> {
  const t = tableOf(ws, table)
  if (!t) return missingTable(table)
  return withDb(ws, (db): OpResult | Fail => {
    const row: Row = {}
    const counter = (ws.autoCounters[table] ?? 0) + 1
    for (const f of t.fields) {
      if (f.type === 'AutoNumber') {
        row[f.name] = counter
        continue
      }
      const text = f.name in inputs ? inputs[f.name] : (f.defaultValue ?? '')
      const v = validateValue(db, f, text)
      if (!v.ok) return { ok: false, field: f.name, message: v.message }
      row[f.name] = v.value
    }
    const bad = checkKeys(t, row, ws.data[table] ?? []) ?? checkParents(ws, ws.data, table, row)
    if (bad) return bad
    const hasAuto = t.fields.some((f) => f.type === 'AutoNumber')
    return withData(ws, { [table]: [...(ws.data[table] ?? []), row] }, hasAuto ? { ...ws.autoCounters, [table]: counter } : ws.autoCounters)
  })
}

export async function updateRecord(ws: Workspace, table: string, rowIndex: number, changes: Record<string, string>): Promise<OpResult | Fail> {
  const t = tableOf(ws, table)
  if (!t) return missingTable(table)
  const rows = ws.data[table] ?? []
  const old = rows[rowIndex]
  if (!Number.isInteger(rowIndex) || !old) return { ok: false, message: `The record ${rowIndex} does not exist in '${table}'.` }
  return withDb(ws, (db): OpResult | Fail => {
    const row: Row = { ...old }
    const changed: string[] = []
    for (const name of Object.keys(changes)) {
      const f: Field | undefined = t.fields.find((x) => x.name === name)
      if (!f) return { ok: false, field: name, message: `The field '${name}' does not exist in '${table}'.` }
      if (f.type === 'AutoNumber') return { ok: false, field: name, message: AUTONUMBER_EDIT }
      const v = validateValue(db, f, changes[name])
      if (!v.ok) return { ok: false, field: name, message: v.message }
      row[name] = v.value
      changed.push(name)
    }
    const bad =
      checkKeys(t, row, rows.filter((_, i) => i !== rowIndex)) ?? checkParents(ws, ws.data, table, row, changed)
    if (bad) return bad
    const work: Dataset = { [table]: rows.map((r, i) => (i === rowIndex ? row : r)) }
    const view = { ...ws.data, ...work }
    const err = propagateKeys(ws, view, table, old, row)
    if (err) return { ok: false, message: err }
    return withData(ws, view)
  })
}

export async function deleteRecord(ws: Workspace, table: string, rowIndex: number): Promise<OpResult | Fail> {
  if (!tableOf(ws, table)) return missingTable(table)
  const row = (ws.data[table] ?? [])[rowIndex]
  if (!Number.isInteger(rowIndex) || !row) return { ok: false, message: `The record ${rowIndex} does not exist in '${table}'.` }
  const work: Dataset = { ...ws.data }
  const err = removeRows(ws, work, table, [row])
  if (err) return { ok: false, message: err }
  return withData(ws, work)
}
