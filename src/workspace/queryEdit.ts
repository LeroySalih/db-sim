// Headless editing of a query-design grid (QueryDef). Pure: every function returns a new
// QueryDef and never mutates its inputs. Interprets column text the way src/query/compile.ts does.
// Where the spec left a detail open, the conservative choice is noted in a one-line comment.

import { compileQuery, ALIAS } from '../query/compile'
import type { DatabaseModel, GridColumn, QueryDef, SortDir, TotalKind } from '../model/types'
import { autoJoins } from './relationships'

type Join = QueryDef['joins'][number]

const lower = (s: string) => s.toLowerCase()
const unbracket = (s: string) => s.trim().replace(/^\[(.*)\]$/, '$1')
const same = (a: string, b: string) => lower(a) === lower(b)

export const emptyQuery = (name: string): QueryDef => ({ name, sources: [], joins: [], columns: [], totals: false })

const blankColumn = (): GridColumn => ({ field: '', show: true, criteria: [''] })

/** Column names a source exposes: a table's fields, or a saved query's result columns (as compiled). */
function sourceColumns(model: DatabaseModel, name: string): { name: string; fields: string[] } | null {
  const table = model.tables.find((t) => same(t.name, name))
  if (table) return { name: table.name, fields: table.fields.map((f) => f.name) }
  const saved = model.queries.find((x) => same(x.name, name))
  if (!saved) return null
  try {
    return { name: saved.name, fields: compileQuery(saved, model).columnNames }
  } catch {
    return { name: saved.name, fields: [] } // a broken saved query exposes no columns
  }
}

const resolvedSources = (q: QueryDef, model: DatabaseModel) =>
  q.sources.flatMap((s) => {
    const r = sourceColumns(model, s)
    return r ? [r] : []
  })

const withColumns = (q: QueryDef, columns: GridColumn[]): QueryDef => ({ ...q, columns })
const inRange = (q: QueryDef, i: number) => Number.isInteger(i) && i >= 0 && i < q.columns.length
const patchColumn = (q: QueryDef, i: number, patch: Partial<GridColumn>): QueryDef =>
  // Out-of-range index: unchanged.
  inRange(q, i) ? withColumns(q, q.columns.map((c, k) => (k === i ? { ...c, ...patch } : c))) : q

const sameJoin = (a: Join, b: Join) =>
  (same(a.leftTable, b.leftTable) && same(a.leftField, b.leftField) && same(a.rightTable, b.rightTable) && same(a.rightField, b.rightField)) ||
  (same(a.leftTable, b.rightTable) && same(a.leftField, b.rightField) && same(a.rightTable, b.leftTable) && same(a.rightField, b.leftField))

// ---- sources and joins ----

/** Unknown names, names already present and the query itself are ignored (unchanged). */
export function addSource(q: QueryDef, model: DatabaseModel, name: string): QueryDef {
  const src = sourceColumns(model, name)
  if (!src || same(src.name, q.name) || q.sources.some((s) => same(s, src.name))) return q
  const sources = [...q.sources, src.name]
  const joins = [...q.joins]
  for (const j of autoJoins(model, sources)) {
    const involvesNew = same(j.leftTable, src.name) || same(j.rightTable, src.name)
    if (involvesNew && !joins.some((x) => sameJoin(x, j))) joins.push(j)
  }
  return { ...q, sources, joins }
}

export function removeSource(q: QueryDef, name: string): QueryDef {
  return {
    ...q,
    sources: q.sources.filter((s) => !same(s, name)),
    joins: q.joins.filter((j) => !same(j.leftTable, name) && !same(j.rightTable, name)),
    columns: q.columns.filter((c) => c.table === undefined || !same(c.table, name)),
  }
}

/** A join duplicating an existing one (either direction) is ignored. */
export function addJoin(q: QueryDef, join: Join): QueryDef {
  return q.joins.some((j) => sameJoin(j, join)) ? q : { ...q, joins: [...q.joins, { ...join }] }
}

export function removeJoin(q: QueryDef, index: number): QueryDef {
  return Number.isInteger(index) && index >= 0 && index < q.joins.length ? { ...q, joins: q.joins.filter((_, i) => i !== index) } : q
}

// ---- grid columns ----

/** Splits `Table.Field` / `[Table].[Field]` into its two parts, or null. */
const QUALIFIED = /^(\[[^\]]+\]|[^.[\]]+)\.(\[[^\]]+\]|[^.[\]]+)$/

/** What `text` means as a column: the stored field text and the owning source (undefined when none/ambiguous). */
function interpret(q: QueryDef, model: DatabaseModel, text: string): { field: string; table?: string } {
  const t = text.trim()
  if (t === '') return { field: '' }
  const sources = resolvedSources(q, model)
  const findSource = (n: string) => sources.find((s) => same(s.name, unbracket(n)))

  if (t === '*') return sources.length === 1 ? { field: '*', table: sources[0].name } : { field: '*' }
  if (/\.\*$/.test(t)) {
    const s = findSource(t.slice(0, -2))
    return s ? { field: `${s.name}.*`, table: s.name } : { field: t } // unknown table: kept as typed
  }

  // A bare field name (compile looks this up first, case-insensitively, `[Field]` allowed).
  const bare = unbracket(t)
  const hits = sources.flatMap((s) => {
    const f = s.fields.find((x) => same(x, bare))
    return f === undefined ? [] : [{ source: s.name, field: f }]
  })
  if (hits.length === 1) return { field: hits[0].field, table: hits[0].source }
  if (hits.length > 1) return { field: hits[0].field } // ambiguous: table stays undefined until chosen

  const qual = QUALIFIED.exec(t)
  if (qual) {
    const s = findSource(qual[1])
    const f = s?.fields.find((x) => same(x, unbracket(qual[2])))
    if (s && f !== undefined) return { field: f, table: s.name }
  }
  if (ALIAS.test(t)) return { field: t } // calculated field: stored whole, no table
  return { field: t } // unknown name: kept as typed (Access treats it as a parameter prompt)
}

/** Creates blank columns up to colIndex when it is beyond the end. A new field under a totals row starts as GroupBy. */
export function setColumnField(q: QueryDef, model: DatabaseModel, colIndex: number, text: string): QueryDef {
  if (!Number.isInteger(colIndex) || colIndex < 0) return q
  const columns = [...q.columns]
  while (columns.length <= colIndex) columns.push(blankColumn())
  const cur = columns[colIndex]
  const { field, table } = interpret(q, model, text)
  const next: GridColumn = { ...cur, field }
  if (table === undefined) delete next.table
  else next.table = table
  if (field === '') delete next.total
  else if (q.totals && next.total === undefined) next.total = 'GroupBy'
  columns[colIndex] = next
  return withColumns(q, columns)
}

/** Rows grow on demand; a negative row is ignored. */
export function setCriteria(q: QueryDef, colIndex: number, row: number, text: string): QueryDef {
  if (!inRange(q, colIndex) || !Number.isInteger(row) || row < 0) return q
  const criteria = [...q.columns[colIndex].criteria]
  while (criteria.length <= row) criteria.push('')
  criteria[row] = text
  return patchColumn(q, colIndex, { criteria })
}

export function setSort(q: QueryDef, colIndex: number, dir: SortDir | undefined): QueryDef {
  if (!inRange(q, colIndex)) return q
  const next = { ...q.columns[colIndex] }
  if (dir === undefined) delete next.sort
  else next.sort = dir
  return withColumns(q, q.columns.map((c, i) => (i === colIndex ? next : c)))
}

export const setShow = (q: QueryDef, colIndex: number, show: boolean): QueryDef => patchColumn(q, colIndex, { show })

export function setTotal(q: QueryDef, colIndex: number, kind: TotalKind | undefined): QueryDef {
  if (!inRange(q, colIndex)) return q
  const next = { ...q.columns[colIndex] }
  if (kind === undefined) delete next.total
  else next.total = kind
  return withColumns(q, q.columns.map((c, i) => (i === colIndex ? next : c)))
}

/** On: columns with a field and no kind yet get GroupBy (kinds already set are kept). Off: every kind is cleared. */
export function setTotalsRow(q: QueryDef, on: boolean): QueryDef {
  if (!on) {
    return {
      ...q,
      totals: false,
      columns: q.columns.map((c) => {
        const { total: _total, ...rest } = c
        return rest
      }),
    }
  }
  return {
    ...q,
    totals: true,
    columns: q.columns.map((c) => (c.field.trim() !== '' && c.total === undefined ? { ...c, total: 'GroupBy' as const } : c)),
  }
}

/** Both indices must be in range, else unchanged. */
export function moveColumn(q: QueryDef, from: number, to: number): QueryDef {
  if (!inRange(q, from) || !inRange(q, to) || from === to) return q
  const columns = [...q.columns]
  const [c] = columns.splice(from, 1)
  columns.splice(to, 0, c)
  return withColumns(q, columns)
}

export const deleteColumn = (q: QueryDef, colIndex: number): QueryDef =>
  inRange(q, colIndex) ? withColumns(q, q.columns.filter((_, i) => i !== colIndex)) : q

/** Inserts a blank column before colIndex; colIndex === columns.length appends; beyond that is unchanged. */
export function insertColumn(q: QueryDef, colIndex: number): QueryDef {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex > q.columns.length) return q
  const columns = [...q.columns]
  columns.splice(colIndex, 0, blankColumn())
  return withColumns(q, columns)
}

/** Fills the first blank column (as Access does) or appends. Under a totals row a field starts as GroupBy. */
function place(q: QueryDef, col: GridColumn, grouped: boolean): QueryDef {
  const placed: GridColumn = q.totals && grouped ? { ...col, total: 'GroupBy' } : col
  const blank = q.columns.findIndex((c) => c.field.trim() === '')
  if (blank === -1) return withColumns(q, [...q.columns, placed])
  return withColumns(q, q.columns.map((c, i) => (i === blank ? { ...placed, ...(c.sort ? { sort: c.sort } : {}), criteria: c.criteria.some((x) => x !== '') ? c.criteria : placed.criteria } : c)))
}

/** Always sets `table` explicitly (the list pane knows which table was clicked). Unknown table/field: unchanged. */
export function addFieldFromList(q: QueryDef, model: DatabaseModel, table: string, field: string): QueryDef {
  const s = sourceColumns(model, table)
  const f = s?.fields.find((x) => same(x, field))
  if (!s || f === undefined) return q
  return place(q, { field: f, table: s.name, show: true, criteria: [''] }, true)
}

/** Adds a `Table.*` column (the `*` entry of a field list). Unknown table: unchanged. */
export function addStarFromList(q: QueryDef, model: DatabaseModel, table: string): QueryDef {
  const s = sourceColumns(model, table)
  if (!s) return q
  // No total kind on a star column: compile rejects grouping on `*`.
  return place(q, { field: `${s.name}.*`, table: s.name, show: true, criteria: [''] }, false)
}

/** Drops trailing columns with an empty field; use before compile/save. */
export function cleanQuery(q: QueryDef): QueryDef {
  let end = q.columns.length
  while (end > 0 && q.columns[end - 1].field.trim() === '') end--
  return end === q.columns.length ? q : withColumns(q, q.columns.slice(0, end))
}

/** What the Field dropdown lists: for each source `Table.*` then its fields. */
export function fieldChoices(q: QueryDef, model: DatabaseModel): { table: string; field: string }[] {
  return resolvedSources(q, model).flatMap((s) => [
    { table: s.name, field: `${s.name}.*` },
    ...s.fields.map((field) => ({ table: s.name, field })),
  ])
}
