// Planning and applying a table design change, migrating the existing data.
// Pure: inputs are never mutated and data rows are always copied when changed.

import { AccessDb } from '../engine/database'
import type { CellValue, DataType, Field, NumberSize, QueryDef, Relationship, Table } from '../model/types'
import { validateValue } from '../validation/value'
import type { OpResult, Workspace } from './types'

export const DUPLICATE_KEY_MESSAGE =
  'The changes you requested to the table were not successful because they would create duplicate values in the index, primary key, or relationship. Change the data in the field or fields that contain duplicate data, remove the index, or redefine the index to permit duplicate entries and try again.'

export interface DesignEdit {
  table: string
  edited: Table
  /** Old field name → new name in `edited`. */
  renames: Record<string, string>
}

export interface DesignPlan {
  warnings: string[]
  blockers: string[]
}

type Row = Record<string, CellValue>

const TYPE_NAMES: Record<DataType, string> = {
  ShortText: 'Short Text',
  LongText: 'Long Text',
  Number: 'Number',
  Currency: 'Currency',
  DateTime: 'Date/Time',
  YesNo: 'Yes/No',
  AutoNumber: 'AutoNumber',
}
const RANGES: Partial<Record<NumberSize, [number, number]>> = {
  Byte: [0, 255],
  Integer: [-32768, 32767],
  LongInteger: [-2147483647, 2147483647],
}

const isText = (f: Field) => f.type === 'ShortText' || f.type === 'LongText'
const textSize = (f: Field): number => (f.type === 'ShortText' ? (typeof f.fieldSize === 'number' ? f.fieldSize : 255) : Infinity)
const numberSize = (f: Field): NumberSize => (typeof f.fieldSize === 'string' ? f.fieldSize : 'LongInteger')

function roundHalfEven(n: number): number {
  const r = Math.round(n)
  return Math.abs(n % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r
}

/** The value as the text a user would see and type: dd/mm/yyyy dates, Yes/No. */
function toText(field: Field, v: CellValue): string {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (field.type === 'DateTime' && typeof v === 'string') {
    const [date, time] = v.split(' ')
    const [y, m, d] = date.split('-')
    if (y && m && d) return `${d}/${m}/${y}${time ? ` ${time}` : ''}`
  }
  return String(v)
}

/** Plan and migrated workspace for an edit. `next` is undefined only for a missing table. */
async function compute(ws: Workspace, edit: DesignEdit): Promise<{ plan: DesignPlan; next?: Workspace }> {
  const warnings: string[] = []
  const blockers: string[] = []
  const old = ws.model.tables.find((t) => t.name === edit.table)
  if (!old) return { plan: { warnings, blockers: [`The table '${edit.table}' does not exist.`] } }

  const rows: Row[] = ws.data[edit.table] ?? []
  const oldByName = new Map(old.fields.map((f) => [f.name, f]))
  const edited = edit.edited.fields

  // Pair each edited field with its old counterpart (if any).
  // Own keys only: a field may be called e.g. "constructor", which every object has.
  const renameOf = (n: string): string | undefined => (Object.hasOwn(edit.renames, n) ? edit.renames[n] : undefined)
  const renamedFrom = (name: string): string | undefined => Object.keys(edit.renames).find((o) => edit.renames[o] === name && oldByName.has(o))
  const oldOf = (f: Field): Field | undefined => {
    const from = renamedFrom(f.name)
    if (from !== undefined) return oldByName.get(from)
    return oldByName.has(f.name) && !(renameOf(f.name) !== undefined && renameOf(f.name) !== f.name) ? oldByName.get(f.name) : undefined
  }
  const pairs = edited.map((f) => ({ field: f, prev: oldOf(f) }))
  const kept = new Set(pairs.flatMap((p) => (p.prev ? [p.prev.name] : [])))

  // Deleted fields.
  for (const f of old.fields) {
    if (kept.has(f.name)) continue
    const used = ws.model.relationships.some(
      (r) => (r.oneTable === edit.table && r.oneField === f.name) || (r.manyTable === edit.table && r.manyField === f.name),
    )
    if (used) blockers.push(`The field '${f.name}' is part of a relationship. Delete the relationship first.`)
    else if (rows.some((r) => r[f.name] !== null && r[f.name] !== undefined)) {
      warnings.push(`You are about to permanently delete the field '${f.name}' and all the data in it.`)
    }
  }

  // Column values for the new table, one array per edited field.
  const columns = new Map<string, CellValue[]>()
  const touched = new Set<string>()
  const db = await AccessDb.create(ws.model, {})
  let newAutoMax: number | undefined
  try {
    const plain = (f: Field): Field => ({ ...f, validationRule: undefined, inputMask: undefined, validationText: undefined, required: false })
    for (const { field: f, prev } of pairs) {
      if (!prev) {
        touched.add(f.name)
        if (f.type === 'AutoNumber') {
          columns.set(f.name, rows.map((_, i) => i + 1))
          newAutoMax = rows.length
        } else {
          const def = f.defaultValue?.trim()
          // A Yes/No is never Null: existing rows get No unless a valid default says otherwise.
          let value: CellValue = f.type === 'YesNo' ? false : null
          if (def) {
            const res = validateValue(db, plain(f), def)
            if (res.ok) value = res.value
          }
          columns.set(f.name, rows.map(() => value))
        }
        continue
      }
      const before = rows.map((r) => r[prev.name] ?? null)
      if ((prev.type === 'AutoNumber') !== (f.type === 'AutoNumber')) {
        if (rows.length > 0) {
          blockers.push(`The field '${f.name}' can't be changed to or from AutoNumber while the table has records.`)
          columns.set(f.name, before.map(() => null))
          continue
        }
      }
      if (f.type === 'AutoNumber' || (prev.type === f.type && !sizeChanged(prev, f))) {
        columns.set(f.name, before)
        continue
      }
      // Size or type change.
      const after: CellValue[] = []
      let cut = 0
      let failed = 0
      // A Yes/No is never Null: blanks and values that won't convert become No.
      const empty: CellValue = f.type === 'YesNo' ? false : null
      for (const v of before) {
        if (v === null) {
          after.push(empty)
        } else if (isText(f)) {
          const text = toText(prev, v)
          if (text.length > textSize(f)) {
            after.push(text.slice(0, textSize(f)))
            cut++
          } else after.push(text)
        } else if (f.type === 'Number' && prev.type === 'Number') {
          const range = RANGES[numberSize(f)]
          const n = Number(v)
          const r = range ? roundHalfEven(n) : n
          if (range && (r < range[0] || r > range[1])) {
            after.push(null)
            cut++
          } else after.push(r)
        } else {
          const res = validateValue(db, plain(f), toText(prev, v))
          after.push(res.ok ? res.value : empty)
          if (!res.ok) failed++
        }
      }
      touched.add(f.name)
      columns.set(f.name, after)
      if (cut > 0) {
        warnings.push(`Some data may be lost. The size of the field '${f.name}' is smaller than before, so ${cut} value(s) will be cut off or removed.`)
      }
      if (failed > 0) {
        warnings.push(`Some data may be lost. ${failed} value(s) in '${f.name}' can't be converted to ${TYPE_NAMES[f.type]} and will be deleted.`)
      }
    }
  } finally {
    db.close()
  }

  // Rebuild rows (always fresh objects).
  const newRows: Row[] = rows.map((_, i) => {
    const row: Row = {}
    for (const { field } of pairs) row[field.name] = columns.get(field.name)![i]
    return row
  })

  // Primary key and unique index checks.
  const mappedOldKey = old.primaryKey.map((n) => renameOf(n) ?? n)
  // A key still named by an old (renamed) field follows the rename.
  const names = new Set(edited.map((f) => f.name))
  const key = edit.edited.primaryKey.map((n) => (names.has(n) ? n : (renameOf(n) ?? n)))
  const keyChanged = key.length !== mappedOldKey.length || key.some((k, i) => k !== mappedOldKey[i])
  const dupes = (names: string[], allowNull: boolean): boolean => {
    const seen = new Set<string>()
    for (const r of newRows) {
      const vals = names.map((n) => r[n] ?? null)
      if (vals.some((v) => v === null)) {
        if (allowNull) continue
        return true
      }
      const id = JSON.stringify(vals.map((v) => (typeof v === 'string' ? v.toLowerCase() : v)))
      if (seen.has(id)) return true
      seen.add(id)
    }
    return false
  }
  let duplicate = false
  if (key.length > 0 && newRows.length > 0 && (keyChanged || key.some((k) => touched.has(k))) && dupes(key, false)) duplicate = true
  for (const { field: f, prev } of pairs) {
    if (f.indexed !== 'YesNoDuplicates' || newRows.length === 0) continue
    if ((prev?.indexed !== 'YesNoDuplicates' || touched.has(f.name)) && dupes([f.name], true)) duplicate = true
  }
  if (duplicate) blockers.push(DUPLICATE_KEY_MESSAGE)

  // Dependent model changes for renames.
  const rn = (n: string) => renameOf(n) ?? n
  const isRenamed = (n: string) => renameOf(n) !== undefined && renameOf(n) !== n && oldByName.has(n)
  const rels: Relationship[] = ws.model.relationships.map((r) => ({
    ...r,
    oneField: r.oneTable === edit.table && isRenamed(r.oneField) ? rn(r.oneField) : r.oneField,
    manyField: r.manyTable === edit.table && isRenamed(r.manyField) ? rn(r.manyField) : r.manyField,
  }))
  const queries: QueryDef[] = ws.model.queries.map((q) => ({
    ...q,
    joins: q.joins.map((j) => ({
      ...j,
      leftField: j.leftTable === edit.table && isRenamed(j.leftField) ? rn(j.leftField) : j.leftField,
      rightField: j.rightTable === edit.table && isRenamed(j.rightField) ? rn(j.rightField) : j.rightField,
    })),
    columns: q.columns.map((c) => {
      const onTable = c.table === edit.table || (c.table === undefined && q.sources.includes(edit.table))
      return onTable && isRenamed(c.field) ? { ...c, field: rn(c.field) } : c
    }),
  }))

  // Forms and reports on this table follow a field rename (field-name sources only, not [Field] inside expressions).
  const rnSrc = (src: string | undefined) => (src !== undefined && isRenamed(src) ? rn(src) : src)
  const onThis = (source: string) => source.toLowerCase() === edit.table.toLowerCase()
  const fixCtl = <C extends { source?: string }>(c: C): C => {
    const source = rnSrc(c.source)
    return source === c.source ? c : { ...c, source }
  }
  const fixSection = <S extends { controls: { source?: string }[] }>(sec: S): S => ({ ...sec, controls: sec.controls.map(fixCtl) })
  const fixBand = <B extends { controls: { source?: string }[] }>(b: B | null): B | null => (b === null ? b : fixSection(b))
  const forms = ws.model.forms?.map((f) =>
    !onThis(f.source) ? f : { ...f, header: fixSection(f.header), detail: fixSection(f.detail), footer: fixSection(f.footer) })
  const reports = ws.model.reports?.map((r) =>
    !onThis(r.source) ? r : {
      ...r,
      groups: r.groups.map((g) => ({ ...g, field: isRenamed(g.field) ? rn(g.field) : g.field })),
      sort: r.sort.map((x) => ({ ...x, field: isRenamed(x.field) ? rn(x.field) : x.field })),
      reportHeader: fixSection(r.reportHeader), pageHeader: fixSection(r.pageHeader),
      groupHeaders: r.groupHeaders.map(fixBand), detail: fixSection(r.detail), groupFooters: r.groupFooters.map(fixBand),
      pageFooter: fixSection(r.pageFooter), reportFooter: fixSection(r.reportFooter),
    })

  const hasAuto = edited.some((f) => f.type === 'AutoNumber')
  const counters = { ...ws.autoCounters }
  if (newAutoMax !== undefined) counters[edit.table] = Math.max(counters[edit.table] ?? 0, newAutoMax)
  else if (!hasAuto && counters[edit.table] === undefined) counters[edit.table] = 0

  const next: Workspace = {
    ...ws,
    model: {
      ...ws.model,
      tables: ws.model.tables.map((t) => (t.name === edit.table ? { ...edit.edited, name: edit.table, primaryKey: key } : t)),
      relationships: rels,
      queries,
      ...(forms ? { forms } : {}),
      ...(reports ? { reports } : {}),
    },
    data: { ...ws.data, [edit.table]: newRows },
    autoCounters: counters,
  }
  return { plan: { warnings, blockers }, next }
}

function sizeChanged(a: Field, b: Field): boolean {
  if (isText(a)) return textSize(a) !== textSize(b)
  if (a.type === 'Number') return numberSize(a) !== numberSize(b)
  return false
}

export async function planDesign(ws: Workspace, edit: DesignEdit): Promise<DesignPlan> {
  return (await compute(ws, edit)).plan
}

export async function applyDesign(ws: Workspace, edit: DesignEdit): Promise<OpResult> {
  const { plan, next } = await compute(ws, edit)
  if (plan.blockers.length > 0 || !next) return { ok: false, message: plan.blockers[0] ?? `The table '${edit.table}' does not exist.` }
  return { ok: true, value: next }
}
