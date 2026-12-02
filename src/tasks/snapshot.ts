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

function queryTouchesTable(q: QueryDef, table: string): boolean {
  return q.sources.includes(table) || q.columns.some((c) => c.table === table)
    || q.joins.some((j) => j.leftTable === table || j.rightTable === table)
}
function queryUsesField(q: QueryDef, table: string, field: string): boolean {
  return q.columns.some((c) => c.field === field && (c.table === undefined || c.table === table))
    || q.joins.some((j) => (j.leftTable === table && j.leftField === field) || (j.rightTable === table && j.rightField === field))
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
  o.model.tables = o.model.tables.filter((t) => t.name !== name)
  delete o.data[name]
  o.model.relationships = o.model.relationships.filter((r) => !relTouches(r, name))
  o.model.queries = o.model.queries.filter((q) => !queryTouchesTable(q, name))
  return o
}

/** Removes a field from the table, its row values, its primary key entry, and relationships/queries using it. */
export function withoutField(s: Snapshot, table: string, field: string): Snapshot {
  const o = clone(s)
  const t = o.model.tables.find((x) => x.name === table)
  if (t) {
    t.fields = t.fields.filter((f) => f.name !== field)
    t.primaryKey = t.primaryKey.filter((k) => k !== field)
  }
  for (const row of o.data[table] ?? []) delete row[field]
  o.model.relationships = o.model.relationships.filter((r) => !relUsesField(r, table, field))
  o.model.queries = o.model.queries.filter((q) => !queryUsesField(q, table, field))
  return o
}

/** Shallow-merges `patch` into one field's definition. */
export function withFieldChanged(s: Snapshot, table: string, field: string, patch: Partial<Field>): Snapshot {
  const o = clone(s)
  const f = o.model.tables.find((t) => t.name === table)?.fields.find((x) => x.name === field)
  if (f) Object.assign(f, patch)
  return o
}

/**
 * Removes the last `n` rows of a table (all rows if omitted). Rows of child tables that reference
 * a removed row through any relationship are removed first (recursively), so the snapshot stays valid.
 */
export function withRecordsRemoved(s: Snapshot, table: string, n?: number): Snapshot {
  const o = clone(s)
  const removeFrom = (tbl: string, count: number | undefined, seen: Set<string>) => {
    const rows = o.data[tbl] ?? []
    const k = count === undefined ? rows.length : Math.min(count, rows.length)
    if (k === 0) return
    const removed = rows.splice(rows.length - k, k)
    if (seen.has(tbl)) return
    seen.add(tbl)
    for (const r of o.model.relationships.filter((x) => x.oneTable === tbl)) {
      const gone = new Set(removed.map((row) => row[r.oneField]))
      const kept = new Set(rows.map((row) => row[r.oneField]))
      const orphan = (row: Record<string, unknown>) => gone.has(row[r.manyField] as never) && !kept.has(row[r.manyField] as never)
      const child = o.data[r.manyTable] ?? []
      o.data[r.manyTable] = child.filter((row) => !orphan(row))
    }
    seen.delete(tbl)
  }
  removeFrom(table, n, new Set())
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
  let o = clone(s)
  for (const t of s.model.tables) if (!names.includes(t.name)) o = withoutTable(o, t.name)
  return o
}

/** A fresh workspace from the task's start state; shares no objects with the task or other workspaces. */
export function startWorkspace(task: TaskDef): Workspace {
  return newWorkspace(structuredClone(task.start.model), structuredClone(task.start.data))
}
