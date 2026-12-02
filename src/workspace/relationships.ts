// Relationship operations (add/edit/delete), automatic query joins and the
// relationship-window table positions. Pure: inputs are never mutated.

import type { DatabaseModel, QueryDef, Relationship, Table } from '../model/types'
import { validateRelationship } from '../validation/relationship'
import { openDb } from './records'
import type { OpResult, Workspace } from './types'

type Kind = 'OneToOne' | 'OneToMany'

const find = (model: DatabaseModel, table: string, field: string) =>
  model.tables.find((t) => t.name === table)?.fields.find((f) => f.name === field)

const isUnique = (t: Table, field: string) =>
  (t.primaryKey.length === 1 && t.primaryKey[0] === field) || t.fields.find((f) => f.name === field)?.indexed === 'YesNoDuplicates'

const uniqueField = (model: DatabaseModel, table: string, field: string) => {
  const t = model.tables.find((x) => x.name === table)
  return t !== undefined && isUnique(t, field)
}

/**
 * One-to-One when BOTH fields are a single-field primary key or have a unique index, otherwise
 * One-to-Many. This is Plan 1's rule (validateRelationship), so the type shown before Create
 * matches the kind addRelationship returns.
 */
export function relationshipKind(
  model: DatabaseModel,
  rel: Pick<Relationship, 'oneTable' | 'oneField' | 'manyTable' | 'manyField'>,
): Kind {
  return uniqueField(model, rel.oneTable, rel.oneField) && uniqueField(model, rel.manyTable, rel.manyField) ? 'OneToOne' : 'OneToMany'
}

/** True when the field is a single-field primary key or has a unique index. */
export const isUniqueField = uniqueField

async function check(ws: Workspace, rel: Relationship): Promise<OpResult<Kind>> {
  try {
    for (const [t, f] of [[rel.oneTable, rel.oneField], [rel.manyTable, rel.manyField]]) {
      if (!ws.model.tables.some((x) => x.name === t)) return { ok: false, message: `The table '${t}' does not exist.` }
      if (!find(ws.model, t, f)) return { ok: false, message: `The field '${f}' does not exist in '${t}'.` }
    }
    const db = await openDb(ws)
    try {
      const r = validateRelationship(ws.model, db, rel)
      return r.ok ? { ok: true, value: r.kind } : { ok: false, message: r.message }
    } finally {
      db.close()
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

const samePair = (a: Relationship, b: Omit<Relationship, 'id'>) =>
  (a.oneTable === b.oneTable && a.oneField === b.oneField && a.manyTable === b.manyTable && a.manyField === b.manyField) ||
  (a.oneTable === b.manyTable && a.oneField === b.manyField && a.manyTable === b.oneTable && a.manyField === b.oneField)

export async function addRelationship(
  ws: Workspace,
  rel: Omit<Relationship, 'id'>,
): Promise<OpResult<{ ws: Workspace; kind: Kind }>> {
  if (ws.model.relationships.some((r) => samePair(r, rel)))
    return { ok: false, message: 'A relationship between these fields already exists.' }
  // Ids are built from names, which renames change, so a new id must not repeat an existing one.
  const base = `${rel.oneTable}.${rel.oneField}-${rel.manyTable}.${rel.manyField}`
  let id = base
  for (let n = 2; ws.model.relationships.some((r) => r.id === id); n++) id = `${base}-${n}`
  const full: Relationship = {
    ...rel,
    id,
    cascadeUpdate: rel.enforceIntegrity && rel.cascadeUpdate,
    cascadeDelete: rel.enforceIntegrity && rel.cascadeDelete,
  }
  const r = await check(ws, full)
  if (!r.ok) return r
  return {
    ok: true,
    value: { ws: { ...ws, model: { ...ws.model, relationships: [...ws.model.relationships, full] } }, kind: r.value },
  }
}

export async function editRelationship(
  ws: Workspace,
  id: string,
  changes: Pick<Relationship, 'enforceIntegrity' | 'cascadeUpdate' | 'cascadeDelete'>,
): Promise<OpResult> {
  const cur = ws.model.relationships.find((r) => r.id === id)
  if (!cur) return { ok: false, message: `The relationship '${id}' does not exist.` }
  const next: Relationship = {
    ...cur,
    enforceIntegrity: changes.enforceIntegrity,
    cascadeUpdate: changes.enforceIntegrity && changes.cascadeUpdate,
    cascadeDelete: changes.enforceIntegrity && changes.cascadeDelete,
  }
  if (next.enforceIntegrity) {
    const r = await check(ws, next)
    if (!r.ok) return r
  }
  return { ok: true, value: { ...ws, model: { ...ws.model, relationships: ws.model.relationships.map((r) => (r.id === id ? next : r)) } } }
}

export function deleteRelationship(ws: Workspace, id: string): OpResult {
  if (!ws.model.relationships.some((r) => r.id === id)) return { ok: false, message: `The relationship '${id}' does not exist.` }
  return { ok: true, value: { ...ws, model: { ...ws.model, relationships: ws.model.relationships.filter((r) => r.id !== id) } } }
}

/** One join per relationship whose two tables are both sources (model order). Saved queries get none. */
export function autoJoins(model: DatabaseModel, sources: string[]): QueryDef['joins'] {
  return model.relationships
    .filter((r) => sources.includes(r.oneTable) && sources.includes(r.manyTable))
    .map((r) => ({ leftTable: r.oneTable, leftField: r.oneField, rightTable: r.manyTable, rightField: r.manyField }))
}

export function moveTableBox(ws: Workspace, table: string, pos: { x: number; y: number }): Workspace {
  return { ...ws, layout: { ...ws.layout, relationships: { ...ws.layout.relationships, [table]: { x: pos.x, y: pos.y } } } }
}
