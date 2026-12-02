import { formsOf, reportsOf } from '../model/types'
import type { DatabaseModel, Dataset, FormDef, QueryDef, ReportDef, Table } from '../model/types'
import type { OpResult, Workspace } from './types'

export type { OpResult, Workspace } from './types'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const FORBIDDEN = /[.![\]`]/

function maxAutoNumber(table: Table, rows: Dataset[string] | undefined): number {
  let max = 0
  for (const f of table.fields) {
    if (f.type !== 'AutoNumber') continue
    for (const row of rows ?? []) {
      const v = row[f.name]
      if (typeof v === 'number' && v > max) max = v
    }
  }
  return max
}

export function newWorkspace(model: DatabaseModel, data: Dataset): Workspace {
  const autoCounters: Record<string, number> = {}
  for (const t of model.tables) autoCounters[t.name] = maxAutoNumber(t, data[t.name])
  return { model, data, autoCounters, layout: { relationships: {} } }
}

/** Returns a message if `name` cannot be used for a table or query, otherwise null. */
export function checkObjectName(ws: Workspace, name: string, ignore?: string): string | null {
  if (name.trim().length === 0) return 'Enter a name for the object.'
  if (name !== name.trim()) return 'A name cannot start or end with a space.'
  if (name.length > 64) return 'A name can be no longer than 64 characters.'
  if (FORBIDDEN.test(name)) return "A name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`)."
  const lower = name.toLowerCase()
  const ign = ignore?.toLowerCase()
  const taken = [
    ...ws.model.tables.map((t) => t.name),
    ...ws.model.queries.map((q) => q.name),
    ...formsOf(ws.model).map((f) => f.name),
    ...reportsOf(ws.model).map((r) => r.name),
  ].some(
    (n) => n.toLowerCase() === lower && n.toLowerCase() !== ign,
  )
  if (taken) return `The object '${name}' already exists. Use a different name.`
  return null
}

/** Forms and reports with their record source renamed. Absent arrays stay absent. */
function renameSources(model: DatabaseModel, oldName: string, newName: string): { forms?: FormDef[]; reports?: ReportDef[] } {
  const out: { forms?: FormDef[]; reports?: ReportDef[] } = {}
  const re = (n: string) => (same(n, oldName) ? newName : n)
  if (model.forms) out.forms = model.forms.map((f) => (re(f.source) === f.source ? f : { ...f, source: newName }))
  if (model.reports) out.reports = model.reports.map((r) => (re(r.source) === r.source ? r : { ...r, source: newName }))
  return out
}

/** A message when a form or report reads from `name` (a table or query), else null. */
function usedByFormOrReport(ws: Workspace, kind: 'table' | 'query', name: string): string | null {
  const f = formsOf(ws.model).find((x) => same(x.source, name))
  if (f) return `The ${kind} '${name}' is used by the form '${f.name}'. Delete the form first.`
  const r = reportsOf(ws.model).find((x) => same(x.source, name))
  if (r) return `The ${kind} '${name}' is used by the report '${r.name}'. Delete the report first.`
  return null
}

export function createTable(ws: Workspace, table: Table): OpResult {
  const msg = checkObjectName(ws, table.name)
  if (msg) return { ok: false, message: msg }
  return {
    ok: true,
    value: {
      ...ws,
      model: { ...ws.model, tables: [...ws.model.tables, table] },
      data: { ...ws.data, [table.name]: [] },
      autoCounters: { ...ws.autoCounters, [table.name]: 0 },
    },
  }
}

export function renameTable(ws: Workspace, oldName: string, newName: string): OpResult {
  if (!ws.model.tables.some((t) => t.name === oldName)) {
    return { ok: false, message: `The table '${oldName}' does not exist.` }
  }
  const msg = checkObjectName(ws, newName, oldName)
  if (msg) return { ok: false, message: msg }
  const re = (n: string) => (n === oldName ? newName : n)
  const reStar = (field: string) => (field === `${oldName}.*` ? `${newName}.*` : field) // the grid shows the name
  const queries: QueryDef[] = ws.model.queries.map((q) => ({
    ...q,
    sources: q.sources.map(re),
    joins: q.joins.map((j) => ({ ...j, leftTable: re(j.leftTable), rightTable: re(j.rightTable) })),
    columns: q.columns.map((c) => (c.table === undefined ? c : { ...c, table: re(c.table), field: reStar(c.field) })),
  }))
  const data: Dataset = {}
  for (const [k, v] of Object.entries(ws.data)) data[re(k)] = v
  const autoCounters: Record<string, number> = {}
  for (const [k, v] of Object.entries(ws.autoCounters)) autoCounters[re(k)] = v
  const relationships: Workspace['layout']['relationships'] = {}
  for (const [k, v] of Object.entries(ws.layout.relationships)) relationships[re(k)] = { ...v }
  const layout = { relationships }
  return {
    ok: true,
    value: {
      model: {
        ...ws.model,
        tables: ws.model.tables.map((t) => (t.name === oldName ? { ...t, name: newName } : t)),
        relationships: ws.model.relationships.map((r) => ({ ...r, oneTable: re(r.oneTable), manyTable: re(r.manyTable) })),
        queries,
        ...renameSources(ws.model, oldName, newName),
      },
      data,
      autoCounters,
      layout,
    },
  }
}

export function deleteTable(ws: Workspace, name: string): OpResult {
  if (!ws.model.tables.some((t) => t.name === name)) {
    return { ok: false, message: `The table '${name}' does not exist.` }
  }
  if (ws.model.relationships.some((r) => r.oneTable === name || r.manyTable === name)) {
    return {
      ok: false,
      message: 'To delete this table, you must first delete its relationships to other tables in the Relationships window.',
    }
  }
  const users = ws.model.queries.filter((q) => q.sources.includes(name))
  const blocker = users.find((q) => ws.model.queries.some((o) => o.name !== q.name && o.sources.includes(q.name)))
  if (blocker) {
    return { ok: false, message: `The table '${name}' is used by the query '${blocker.name}'. Delete the query first.` }
  }
  const inUse = usedByFormOrReport(ws, 'table', name)
  if (inUse) return { ok: false, message: inUse }
  // Queries that go with the table must not leave a form or report without its source.
  for (const q of users) {
    const qUse = usedByFormOrReport(ws, 'query', q.name)
    if (qUse) return { ok: false, message: qUse }
  }
  const removed = new Set(users.map((q) => q.name))
  const data = { ...ws.data }
  delete data[name]
  const autoCounters = { ...ws.autoCounters }
  delete autoCounters[name]
  const boxes = { ...ws.layout.relationships }
  delete boxes[name]
  return {
    ok: true,
    value: {
      ...ws,
      model: {
        ...ws.model,
        tables: ws.model.tables.filter((t) => t.name !== name),
        queries: ws.model.queries.filter((q) => !removed.has(q.name)),
      },
      data,
      autoCounters,
      layout: { ...ws.layout, relationships: boxes },
    },
  }
}

export function renameQuery(ws: Workspace, oldName: string, newName: string): OpResult {
  if (!ws.model.queries.some((q) => q.name === oldName)) {
    return { ok: false, message: `The query '${oldName}' does not exist.` }
  }
  const msg = checkObjectName(ws, newName, oldName)
  if (msg) return { ok: false, message: msg }
  const re = (n: string) => (n === oldName ? newName : n)
  const reStar = (field: string) => (field === `${oldName}.*` ? `${newName}.*` : field) // the grid shows the name
  const queries: QueryDef[] = ws.model.queries.map((q) => ({
    ...q,
    name: re(q.name),
    sources: q.sources.map(re),
    joins: q.joins.map((j) => ({ ...j, leftTable: re(j.leftTable), rightTable: re(j.rightTable) })),
    columns: q.columns.map((c) => (c.table === undefined ? c : { ...c, table: re(c.table), field: reStar(c.field) })),
  }))
  return { ok: true, value: { ...ws, model: { ...ws.model, queries, ...renameSources(ws.model, oldName, newName) } } }
}

export function deleteQuery(ws: Workspace, name: string): OpResult {
  if (!ws.model.queries.some((q) => q.name === name)) {
    return { ok: false, message: `The query '${name}' does not exist.` }
  }
  const user = ws.model.queries.find((q) => q.name !== name && q.sources.includes(name))
  if (user) {
    return { ok: false, message: `The query '${name}' is used by the query '${user.name}'. Delete that query first.` }
  }
  const inUse = usedByFormOrReport(ws, 'query', name)
  if (inUse) return { ok: false, message: inUse }
  return {
    ok: true,
    value: { ...ws, model: { ...ws.model, queries: ws.model.queries.filter((q) => q.name !== name) } },
  }
}
