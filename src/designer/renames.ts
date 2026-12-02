// Following renames of tables and saved queries in a designer's unsaved draft. renameTable and
// renameQuery keep each object at its index, so between two models a rename shows up as a table
// (or query) at the same index with a different name, the old name being gone. Pure and headless.
import type { DatabaseModel } from '../model/types'

const lower = (s: string) => s.toLowerCase()

/** Old name (lower case) → new name, for the tables and saved queries renamed between `prev` and `next`. */
export function sourceRenames(prev: DatabaseModel, next: DatabaseModel): Map<string, string> {
  const out = new Map<string, string>()
  const scan = (a: { name: string }[], b: { name: string }[]) => {
    if (a === b || a.length !== b.length) return
    const now = new Set(b.map((o) => lower(o.name)))
    a.forEach((o, i) => {
      if (o.name !== b[i].name && !now.has(lower(o.name))) out.set(lower(o.name), b[i].name)
    })
  }
  scan(prev.tables, next.tables)
  scan(prev.queries, next.queries)
  return out
}

/** `def` with its `source` renamed through `renames` (the SAME object when it was not renamed). */
export function followRenames<D extends { source: string }>(def: D, renames: Map<string, string>): D {
  const to = renames.get(lower(def.source))
  return to === undefined || to === def.source ? def : { ...def, source: to }
}
