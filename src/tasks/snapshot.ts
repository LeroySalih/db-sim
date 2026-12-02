// Pure start-snapshot helpers for task authors. Each deep-clones its input (structuredClone)
// and returns a new snapshot; inputs are never mutated.
import type { DatabaseModel, Dataset, Field, QueryDef, Relationship } from '../model/types'
import type { Workspace } from '../workspace/types'
import { newWorkspace } from '../workspace/workspace'
import { taskLibraryModel, taskVisibleData } from './library'
import type { TaskDef } from './types'

export interface Snapshot { model: DatabaseModel; data: Dataset }

/** Library model (enforced relationships) with the VISIBLE data, as a fresh deep copy. */
export function baseSnapshot(): Snapshot {
  return structuredClone({ model: taskLibraryModel, data: taskVisibleData })
}

const clone = (s: Snapshot): Snapshot => structuredClone(s)

function requireTable(s: Snapshot, name: string) {
  const t = s.model.tables.find((x) => x.name === name)
  if (!t) throw new Error(`Unknown table "${name}"`)
  return t
}
function requireField(s: Snapshot, table: string, field: string) {
  const f = requireTable(s, table).fields.find((x) => x.name === field)
  if (!f) throw new Error(`Unknown field "${table}.${field}"`)
  return f
}

function queryTouchesTable(q: QueryDef, table: string): boolean {
  return q.sources.includes(table) || q.columns.some((c) => c.table === table)
    || q.joins.some((j) => j.leftTable === table || j.rightTable === table)
}
function queryUsesField(q: QueryDef, table: string, field: string): boolean {
  return q.columns.some((c) => c.field === field && (c.table === undefined || c.table === table))
    || q.joins.some((j) => (j.leftTable === table && j.leftField === field) || (j.rightTable === table && j.rightField === field))
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** Drops forms and reports whose record source matches `gone`. */
function dropFormsAndReports(o: Snapshot, gone: (source: string) => boolean): void {
  if (o.model.forms) o.model.forms = o.model.forms.filter((f) => !gone(f.source))
  if (o.model.reports) o.model.reports = o.model.reports.filter((r) => !gone(r.source))
}
const relTouches = (r: Relationship, t: string) => r.oneTable === t || r.manyTable === t

/** Relationships touching `table.field` on either side. */
const relUsesField = (r: Relationship, t: string, f: string) =>
  (r.oneTable === t && r.oneField === f) || (r.manyTable === t && r.manyField === f)

/** Removes every relationship; tables and data are untouched. */
export function withoutRelationships(s: Snapshot): Snapshot {
  const o = clone(s)
  o.model.relationships = []
  return o
}

/**
 * Clears `primaryKey` on all tables (or the named ones). A relationship needs a unique one-side,
 * so relationships whose one-side field is no longer in a primary key or unique index are dropped too.
 */
export function withoutPrimaryKeys(s: Snapshot, tables?: string[]): Snapshot {
  const o = clone(s)
  for (const t of o.model.tables) if (!tables || tables.includes(t.name)) t.primaryKey = []
  o.model.relationships = o.model.relationships.filter((r) => {
    const t = o.model.tables.find((x) => x.name === r.oneTable)
    if (!t) return false
    const f = t.fields.find((x) => x.name === r.oneField)
    return t.primaryKey.includes(r.oneField) || f?.indexed === 'YesNoDuplicates'
  })
  return o
}

/** Removes a table, its data, and any relationship or saved query that touches it. */
export function withoutTable(s: Snapshot, name: string): Snapshot {
  const o = clone(s)
  requireTable(o, name)
  o.model.tables = o.model.tables.filter((t) => t.name !== name)
  delete o.data[name]
  o.model.relationships = o.model.relationships.filter((r) => !relTouches(r, name))
  const gone = new Set(o.model.queries.filter((q) => queryTouchesTable(q, name)).map((q) => q.name.toLowerCase()))
  o.model.queries = o.model.queries.filter((q) => !queryTouchesTable(q, name))
  dropFormsAndReports(o, (src) => same(src, name) || gone.has(src.toLowerCase()))
  return o
}

/** Removes a field from the table, its row values, its primary key entry, and relationships/queries using it. */
export function withoutField(s: Snapshot, table: string, field: string): Snapshot {
  const o = clone(s)
  requireField(o, table, field)
  const t = requireTable(o, table)
  t.fields = t.fields.filter((f) => f.name !== field)
  t.primaryKey = t.primaryKey.filter((k) => k !== field)
  for (const row of o.data[table] ?? []) delete row[field]
  o.model.relationships = o.model.relationships.filter((r) => !relUsesField(r, table, field))
  const dead = new Set(o.model.queries.filter((q) => queryUsesField(q, table, field)).map((q) => q.name.toLowerCase()))
  o.model.queries = o.model.queries.filter((q) => !queryUsesField(q, table, field))
  dropFormsAndReports(o, (src) => dead.has(src.toLowerCase()))
  return o
}

/** Shallow-merges `patch` into one field's definition. */
export function withFieldChanged(s: Snapshot, table: string, field: string, patch: Partial<Field>): Snapshot {
  const o = clone(s)
  Object.assign(requireField(o, table, field), structuredClone(patch))
  return o
}

/**
 * Removes the last `n` rows of a table (all if omitted; n is clamped to the row count). Child rows
 * that reference a removed row through an ENFORCED relationship are removed first, cascading down
 * through grandchildren, so the snapshot stays valid. Non-enforced relationships are left alone.
 */
export function withRecordsRemoved(s: Snapshot, table: string, n?: number): Snapshot {
  const o = clone(s)
  requireTable(o, table)
  const cascade = (tbl: string, removed: Record<string, unknown>[]) => {
    if (removed.length === 0) return
    for (const r of o.model.relationships.filter((x) => x.oneTable === tbl && x.enforceIntegrity)) {
      const kept = new Set((o.data[tbl] ?? []).map((row) => row[r.oneField]))
      const gone = new Set(removed.map((row) => row[r.oneField]).filter((v) => !kept.has(v as never)))
      const child = o.data[r.manyTable] ?? []
      const dead = child.filter((row) => gone.has(row[r.manyField]))
      if (dead.length === 0) continue
      o.data[r.manyTable] = child.filter((row) => !gone.has(row[r.manyField]))
      cascade(r.manyTable, dead)
    }
  }
  const rows = o.data[table] ?? []
  const k = n === undefined ? rows.length : Math.max(0, Math.min(n, rows.length))
  const removed = k === 0 ? [] : rows.splice(rows.length - k, k)
  cascade(table, removed)
  return o
}

/** Appends a saved query. */
export function withSavedQuery(s: Snapshot, q: QueryDef): Snapshot {
  const o = clone(s)
  o.model.queries.push(structuredClone(q))
  return o
}

/** Keeps only the named tables; drops other tables, their data, and relationships/queries touching them. */
export function onlyTables(s: Snapshot, names: string[]): Snapshot {
  for (const n of names) requireTable(s, n)
  let o = clone(s)
  for (const t of s.model.tables) if (!names.includes(t.name)) o = withoutTable(o, t.name)
  return o
}

/** A fresh workspace from the task's start state; shares no objects with the task or other workspaces. */
export function startWorkspace(task: TaskDef): Workspace {
  return newWorkspace(structuredClone(task.start.model), structuredClone(task.start.data))
}
