// Checks a relationship the way the Edit Relationships dialog does before
// creating it: matching data types, a unique one side, and no orphan rows.

import type { AccessDb } from '../engine/database'
import type { DatabaseModel, Field, Relationship, Table } from '../model/types'

export type RelationshipResult = { ok: true; kind: 'OneToOne' | 'OneToMany' } | { ok: false; message: string }

const MISMATCH = 'Relationship must be on the same number of fields with the same data types.'
const NO_UNIQUE = 'No unique index found for the referenced field of the primary table.'

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

/** Data type plus numeric size; AutoNumber is a Long Integer, as is a Number with no size. */
function typeKey(f: Field): string {
  if (f.type === 'AutoNumber') return 'Number:LongInteger'
  if (f.type === 'Number') return `Number:${f.fieldSize ?? 'LongInteger'}`
  return f.type
}

const isUnique = (t: Table, f: Field) =>
  (t.primaryKey.length === 1 && t.primaryKey[0] === f.name) || f.indexed === 'YesNoDuplicates'

function lookup(model: DatabaseModel, table: string, field: string): [Table, Field] {
  const t = model.tables.find((x) => x.name === table)
  const f = t?.fields.find((x) => x.name === field)
  if (!t || !f) throw new Error(`Unknown field '${table}.${field}'`)
  return [t, f]
}

export function validateRelationship(model: DatabaseModel, db: AccessDb, rel: Relationship): RelationshipResult {
  const [oneT, oneF] = lookup(model, rel.oneTable, rel.oneField)
  const [manyT, manyF] = lookup(model, rel.manyTable, rel.manyField)
  if (typeKey(oneF) !== typeKey(manyF)) return { ok: false, message: MISMATCH }

  const oneUnique = isUnique(oneT, oneF)
  const manyUnique = isUnique(manyT, manyF)
  const kind = oneUnique && manyUnique ? 'OneToOne' : 'OneToMany'
  if (!rel.enforceIntegrity) return { ok: true, kind }
  if (!oneUnique && !manyUnique) return { ok: false, message: NO_UNIQUE }

  // The unique side is the primary table, whichever way round it was dragged.
  const [parent, parentField, child, childField] = oneUnique
    ? [rel.oneTable, rel.oneField, rel.manyTable, rel.manyField]
    : [rel.manyTable, rel.manyField, rel.oneTable, rel.oneField]
  const orphans = db.exec(
    `SELECT 1 FROM ${q(child)} c WHERE c.${q(childField)} IS NOT NULL AND NOT EXISTS ` +
      `(SELECT 1 FROM ${q(parent)} p WHERE p.${q(parentField)} = c.${q(childField)}) LIMIT 1`,
  )
  if (orphans.rows.length > 0) return { ok: false, message: `Data in the table '${child}' violates referential integrity rules.` }
  return { ok: true, kind }
}
