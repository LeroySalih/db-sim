// Table design, stored data and relationship checks. Each returns a status and
// a plain-English message; table and field names match case-insensitively.

import type { AccessDb } from '../engine/database'
import { parseUkDate } from '../model/dates'
import { fromStorage } from '../model/storage'
import type { CellValue, DataType, DatabaseModel, Field, Table } from '../model/types'
import { validateValue, validationRuleProblem } from '../validation/value'
import type { Check, CheckStatus } from './types'

export interface Outcome {
  status: CheckStatus
  message: string
}

type CheckOf<K extends Check['kind']> = Extract<Check, { kind: K }>
type FieldExpect = CheckOf<'field'>['expect']

const pass = (message: string): Outcome => ({ status: 'pass', message })
const fail = (message: string): Outcome => ({ status: 'fail', message })
const unsure = (message: string): Outcome => ({ status: 'unsure', message })

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const q = (name: string) => `"${name.replace(/"/g, '""')}"`

export const findTable = (model: DatabaseModel, name: string): Table | undefined => model.tables.find((t) => same(t.name, name))
const findField = (t: Table, name: string): Field | undefined => t.fields.find((f) => same(f.name, name))

const noTable = (name: string) => fail(`There's no table called '${name}'.`)
const noField = (t: Table, name: string) => fail(`${t.name} has no field called '${name}'.`)

const TYPE_NAMES: Record<DataType, string> = {
  ShortText: 'Short Text',
  LongText: 'Long Text',
  Number: 'Number',
  Currency: 'Currency',
  DateTime: 'Date/Time',
  YesNo: 'Yes/No',
  AutoNumber: 'AutoNumber',
}
const SIZE_NAMES: Record<string, string> = {
  Byte: 'Byte',
  Integer: 'Integer',
  LongInteger: 'Long Integer',
  Single: 'Single',
  Double: 'Double',
}
const INDEXED_NAMES: Record<string, string> = {
  No: 'No',
  YesDuplicates: 'Yes (Duplicates OK)',
  YesNoDuplicates: 'Yes (No Duplicates)',
}
const LABELS: Record<string, string> = {
  fieldSize: 'Field size',
  format: 'Format',
  inputMask: 'Input mask',
  defaultValue: 'Default value',
  validationText: 'Validation text',
  required: 'Required',
  indexed: 'Indexed',
  lookupValues: 'Lookup values',
}

export function checkTableExists(model: DatabaseModel, c: CheckOf<'tableExists'>): Outcome {
  const t = findTable(model, c.table)
  return t ? pass(`${t.name} exists.`) : noTable(c.table)
}

/** The property's effective value, with Access defaults filled in. */
function effective(f: Field, key: keyof FieldExpect): unknown {
  const v = f[key]
  if (v !== undefined) return v
  switch (key) {
    case 'fieldSize':
      return f.type === 'ShortText' ? 255 : f.type === 'Number' ? 'LongInteger' : undefined
    case 'required':
      return false
    case 'indexed':
      return 'No'
    case 'lookupValues':
      return []
    default:
      return ''
  }
}

function equalProp(key: keyof FieldExpect, actual: unknown, expected: unknown): boolean {
  if (key === 'lookupValues') {
    const a = actual as string[], e = (expected ?? []) as string[]
    return a.length === e.length && a.every((x, i) => x === e[i])
  }
  if (typeof actual === 'string' && typeof expected === 'string') {
    // Named formats (Short Date, Currency, Yes/No…) are case-insensitive in Access.
    return key === 'format' ? same(actual.trim(), expected.trim()) : actual.trim() === expected.trim()
  }
  return actual === expected
}

function show(key: keyof FieldExpect, v: unknown): string {
  if (key === 'required') return v ? 'Yes' : 'No'
  if (key === 'indexed') return INDEXED_NAMES[String(v)] ?? String(v)
  if (key === 'fieldSize') return typeof v === 'string' ? (SIZE_NAMES[v] ?? v) : v === undefined ? 'not set' : String(v)
  if (key === 'lookupValues') return (v as string[]).length ? (v as string[]).join('; ') : 'empty'
  return v === '' || v === undefined ? 'blank' : `'${String(v)}'`
}

export function checkField(model: DatabaseModel, c: CheckOf<'field'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  const f = findField(t, c.field)
  if (!f) return noField(t, c.field)

  const problems: string[] = []
  if (c.expect.type !== undefined && f.type !== c.expect.type) {
    problems.push(`${f.name} in ${t.name} is a ${TYPE_NAMES[f.type]} field; it should be ${TYPE_NAMES[c.expect.type]}.`)
  }
  for (const key of Object.keys(c.expect) as (keyof FieldExpect)[]) {
    if (key === 'type' || c.expect[key] === undefined) continue
    const actual = effective(f, key)
    if (equalProp(key, actual, c.expect[key])) continue
    problems.push(`${LABELS[key] ?? key} of ${f.name} in ${t.name} is ${show(key, actual)}; it should be ${show(key, c.expect[key])}.`)
  }
  return problems.length ? fail(problems.join(' ')) : pass(`${f.name} in ${t.name} is set up correctly.`)
}

export function checkPrimaryKey(model: DatabaseModel, c: CheckOf<'primaryKey'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  const actual = t.primaryKey.map((n) => n.toLowerCase()).sort()
  const expected = c.fields.map((n) => n.toLowerCase()).sort()
  if (actual.length === expected.length && actual.every((x, i) => x === expected[i])) return pass(`${t.name} has the right primary key.`)
  const want = c.fields.join(' and ')
  if (t.primaryKey.length === 0) return fail(`${t.name} has no primary key; it should be ${want}.`)
  return fail(`The primary key of ${t.name} is ${t.primaryKey.join(' and ')}; it should be ${want}.`)
}

export function checkValidationRule(model: DatabaseModel, db: AccessDb, c: CheckOf<'validationRule'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  const f = findField(t, c.field)
  if (!f) return noField(t, c.field)
  const where = `${f.name} in ${t.name}`
  const rule = f.validationRule?.trim()
  // A rule the simulator can't evaluate may still be valid Access; don't blame the pupil.
  const problem = validationRuleProblem(db, f)
  if (problem !== null) return unsure(`Couldn't check this rule: ${problem}`)
  const problems: string[] = []
  for (const input of c.shouldPass) {
    if (!validateValue(db, f, input).ok) problems.push(`${where} rejects ${input}, which should be allowed.`)
  }
  for (const input of c.shouldFail) {
    if (validateValue(db, f, input).ok) problems.push(`${where} accepts ${input}, which should be rejected.`)
  }
  if (problems.length === 0) return pass(`The validation rule on ${where} works.`)
  if (!rule) return fail(`${where} has no validation rule. ${problems.join(' ')}`)
  return fail(problems.join(' '))
}

/** All rows of `t` as app-level values keyed by the model's field names. */
function readRows(db: AccessDb, t: Table): Record<string, CellValue>[] {
  const rs = db.exec(`SELECT ${t.fields.map((f) => q(f.name)).join(', ')} FROM ${q(t.name)}`)
  return rs.rows.map((row) => Object.fromEntries(t.fields.map((f, i) => [f.name, fromStorage(f, row[i])])))
}

/** Expected value → comparable form for the field's type, or undefined if it can't be one. */
function normalise(f: Field, v: CellValue): CellValue | undefined {
  if (v === null) return null
  switch (f.type) {
    case 'ShortText':
    case 'LongText': {
      const s = String(v).trim().toLowerCase()
      return s === '' ? null : s
    }
    case 'DateTime':
      return typeof v === 'string' ? (parseUkDate(v) ?? undefined) : undefined
    case 'YesNo':
      if (typeof v === 'boolean') return v
      if (typeof v === 'number') return v !== 0
      return /^(yes|true|on|-1)$/i.test(v.trim()) ? true : /^(no|false|off|0)$/i.test(v.trim()) ? false : undefined
    default: {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
      return Number.isFinite(n) ? n : undefined
    }
  }
}

const shown = (v: CellValue) => (v === null ? 'blank' : String(v))

export function checkRecord(model: DatabaseModel, db: AccessDb, c: CheckOf<'record'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  const wanted: [Field, CellValue][] = []
  for (const [name, v] of Object.entries(c.match)) {
    const f = findField(t, name)
    if (!f) return noField(t, name)
    const want = normalise(f, v)
    // An unconvertible expected value is the check's fault, not the pupil's.
    if (want === undefined) return unsure(`Couldn't check this: '${shown(v)}' isn't a valid ${TYPE_NAMES[f.type]} value for ${f.name}.`)
    wanted.push([f, want])
  }
  const found = readRows(db, t).some((row) =>
    wanted.every(([f, want]) => {
      const got = normalise(f, row[f.name])
      if (typeof want === 'number' && typeof got === 'number') return Math.abs(want - got) <= 1e-9 * Math.max(1, Math.abs(want))
      return got === want
    }),
  )
  const desc = Object.entries(c.match).map(([k, v]) => `${k} ${shown(v)}`).join(', ')
  return found ? pass(`${t.name} has the record with ${desc}.`) : fail(`There's no record in ${t.name} with ${desc}.`)
}

export function checkRecordCount(model: DatabaseModel, db: AccessDb, c: CheckOf<'recordCount'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  const n = Number(db.exec(`SELECT COUNT(*) FROM ${q(t.name)}`).rows[0][0])
  const word = (k: number) => (k === 1 ? 'record' : 'records')
  return n === c.count ? pass(`${t.name} has ${n} ${word(n)}.`) : fail(`${t.name} has ${n} ${word(n)}; it should have ${c.count}.`)
}

/** Stored app value → the text a pupil would type for it. */
function asTyped(f: Field, v: CellValue): string {
  if (v === null) return ''
  if (f.type === 'YesNo') return v ? 'Yes' : 'No'
  return String(v)
}

export function checkNoInvalidData(model: DatabaseModel, db: AccessDb, c: CheckOf<'noInvalidData'>): Outcome {
  const t = findTable(model, c.table)
  if (!t) return noTable(c.table)
  // AutoNumbers are never typed in; input masks change the stored form, so they're not re-checked.
  const fields = t.fields.filter((f) => f.type !== 'AutoNumber').map((f) => ({ ...f, inputMask: undefined }))
  // A rule the simulator can't evaluate may still be valid Access; don't blame the pupil.
  for (const f of fields) {
    const problem = validationRuleProblem(db, f)
    if (problem !== null) return unsure(`Couldn't check the data in ${t.name}: the rule on ${f.name} can't be evaluated (${problem}).`)
  }
  const problems: string[] = []
  readRows(db, t).forEach((row, i) => {
    for (const f of fields) {
      const r = validateValue(db, f, asTyped(f, row[f.name]))
      if (!r.ok) problems.push(`Record ${i + 1}: ${f.name} is ${shown(row[f.name])}. ${r.message}`)
    }
  })
  if (problems.length === 0) return pass(`All the data in ${t.name} is valid.`)
  const head = problems.length === 1 ? `1 value in ${t.name} breaks its field's rules.` : `${problems.length} values in ${t.name} break their fields' rules.`
  return fail(`${head} ${problems[0]}`)
}

/** `table.field` spelt as in the model where it exists, else as the author wrote it. */
function realName(model: DatabaseModel, table: string, field: string): string {
  const t = findTable(model, table)
  const f = t && findField(t, field)
  return `${t?.name ?? table}.${f?.name ?? field}`
}

export function checkRelationship(model: DatabaseModel, c: CheckOf<'relationship'>): Outcome {
  const rels = model.relationships
  const forward = rels.find(
    (r) => same(r.oneTable, c.oneTable) && same(r.oneField, c.oneField) && same(r.manyTable, c.manyTable) && same(r.manyField, c.manyField),
  )
  if (!forward) {
    const reversed = rels.find(
      (r) => same(r.oneTable, c.manyTable) && same(r.oneField, c.manyField) && same(r.manyTable, c.oneTable) && same(r.manyField, c.oneField),
    )
    if (reversed) {
      const between = `${reversed.manyTable}.${reversed.manyField} and ${reversed.oneTable}.${reversed.oneField}`
      return fail(
        `The relationship between ${between} is the wrong way round: ${reversed.manyTable} should be on the "one" side and ${reversed.oneTable} on the "many" side.`,
      )
    }
    return fail(`There's no relationship between ${realName(model, c.oneTable, c.oneField)} and ${realName(model, c.manyTable, c.manyField)}.`)
  }
  const between = `${forward.oneTable}.${forward.oneField} and ${forward.manyTable}.${forward.manyField}`
  if (forward.enforceIntegrity !== c.enforceIntegrity) {
    return fail(
      c.enforceIntegrity
        ? `The relationship between ${between} should enforce referential integrity.`
        : `The relationship between ${between} should not enforce referential integrity.`,
    )
  }
  return pass(`The relationship between ${between} is set up correctly.`)
}
