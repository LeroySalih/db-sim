// Conversion between app-level CellValues and SQLite storage, and table DDL.
// Storage: Date/Time → ISO text, Yes/No → -1/0, Currency → REAL.

import { parseUkDate } from './dates'
import type { CellValue, Field, Relationship, Table } from './types'

const isText = (f: Field) => f.type === 'ShortText' || f.type === 'LongText'

export function toStorage(field: Field, v: CellValue): string | number | null {
  if (v === null) return null
  if (isText(field)) return String(v)
  if (v === '') return null
  switch (field.type) {
    case 'YesNo':
      return typeof v === 'string' ? (/^(yes|true|on|-1)$/i.test(v.trim()) ? -1 : 0) : v ? -1 : 0
    case 'DateTime': {
      const iso = typeof v === 'string' ? parseUkDate(v) : null
      if (iso === null) throw new Error(`"${String(v)}" is not a valid date for ${field.name}`)
      return iso
    }
    default: {
      const n = typeof v === 'boolean' ? (v ? -1 : 0) : typeof v === 'number' ? v : Number(v.trim())
      if (!Number.isFinite(n)) throw new Error(`"${String(v)}" is not a valid number for ${field.name}`)
      return n
    }
  }
}

export function fromStorage(field: Field, v: unknown): CellValue {
  if (v === null || v === undefined) return null
  if (isText(field) || field.type === 'DateTime') return String(v)
  if (field.type === 'YesNo') return Number(v) !== 0
  return Number(v)
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

function sqliteType(f: Field): string {
  switch (f.type) {
    case 'ShortText':
    case 'LongText':
      return 'TEXT COLLATE NOCASE'
    case 'Currency':
      return 'REAL'
    case 'DateTime':
      return 'TEXT'
    case 'YesNo':
      return 'INTEGER'
    case 'Number':
    case 'AutoNumber':
      return f.fieldSize === 'Single' || f.fieldSize === 'Double' ? 'REAL' : 'INTEGER'
  }
}

/** CREATE TABLE statement for `t`, with foreign keys for its enforced relationships. */
export function tableDdl(t: Table, rels: Relationship[]): string {
  const soleAuto =
    t.primaryKey.length === 1 &&
    t.fields.find((f) => f.name === t.primaryKey[0])?.type === 'AutoNumber'
      ? t.primaryKey[0]
      : undefined

  const parts = t.fields.map((f) =>
    f.name === soleAuto ? `${q(f.name)} INTEGER PRIMARY KEY AUTOINCREMENT` : `${q(f.name)} ${sqliteType(f)}`,
  )
  if (!soleAuto && t.primaryKey.length > 0) parts.push(`PRIMARY KEY(${t.primaryKey.map(q).join(', ')})`)
  for (const f of t.fields) {
    if (f.indexed === 'YesNoDuplicates' && f.name !== soleAuto) parts.push(`UNIQUE(${q(f.name)})`)
  }
  for (const r of rels) {
    if (r.manyTable !== t.name || !r.enforceIntegrity) continue
    let fk = `FOREIGN KEY(${q(r.manyField)}) REFERENCES ${q(r.oneTable)}(${q(r.oneField)})`
    if (r.cascadeUpdate) fk += ' ON UPDATE CASCADE'
    if (r.cascadeDelete) fk += ' ON DELETE CASCADE'
    parts.push(fk)
  }
  return `CREATE TABLE ${q(t.name)} (\n  ${parts.join(',\n  ')}\n)`
}
