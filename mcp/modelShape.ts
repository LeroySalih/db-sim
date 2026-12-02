// Shape check of a model answer (set_example_solution) before it is stored, with path-bearing messages,
// so a malformed database is refused at once instead of failing later inside validation. Tables, fields
// and relationships are checked here; saved queries, forms and reports use the content validators the
// compiler uses (validateQueryDef, validateFormDef, validateReportDef).
import { validateFormDef, validateQueryDef, validateReportDef } from '../src/content/validate'
import type { ContentError } from '../src/content/types'

export const DATA_TYPES = ['ShortText', 'LongText', 'Number', 'Currency', 'DateTime', 'YesNo', 'AutoNumber'] as const

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const got = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'a list' : typeof x === 'string' ? 'a string' : typeof x === 'object' ? 'an object' : `a ${typeof x}`)

const SMSG = {
  notObject: (what: string, x: unknown) => `Expected ${what}, got ${got(x)}.`,
  field: (x: unknown) => `Expected an object with name and type, got ${got(x)}.`,
  type: (t: unknown) => `Unknown field type ${JSON.stringify(t)}: use one of ${DATA_TYPES.join(', ')}.`,
  keyList: 'Expected a list of field names.',
  keyField: (name: string, table: string) => `"${name}" is not a field of ${table}.`,
  duplicateTable: (name: string) => `There are two tables called "${name}": give each table a different name.`,
  relText: (k: string) => `${k} must be a table or field name (text).`,
  relBool: (k: string) => `${k} must be true or false.`,
  relTable: (name: string) => `"${name}" is not a table in the model.`,
  dataTable: (name: string) => `"${name}" has records but is not a table in the model: add the table or remove its records.`,
}

/** Problems with `model` and `data` as a database, with paths such as `model.tables[2].fields[0]`. */
export function exampleShapeErrors(model: unknown, data: unknown): ContentError[] {
  const errors: ContentError[] = []
  const add = (path: string, message: string) => errors.push({ path, message })
  if (!isObj(model)) { add('model', SMSG.notObject('an object ({ tables, relationships, queries })', model)); return errors }
  const names = new Set<string>()
  const tables = Array.isArray(model.tables) ? model.tables : []
  tables.forEach((t, i) => {
    const p = `model.tables[${i}]`
    if (!isObj(t)) { add(p, SMSG.notObject('an object with name, fields and primaryKey', t)); return }
    if (typeof t.name !== 'string' || t.name.trim() === '') add(`${p}.name`, SMSG.notObject('the table name (text)', t.name))
    else if (names.has(t.name.toLowerCase())) add(`${p}.name`, SMSG.duplicateTable(t.name))
    else names.add(t.name.toLowerCase())
    const fieldNames = new Set<string>()
    if (!Array.isArray(t.fields)) add(`${p}.fields`, SMSG.notObject('a list of fields', t.fields))
    else t.fields.forEach((f, j) => {
      if (!isObj(f) || typeof f.name !== 'string') { add(`${p}.fields[${j}]`, SMSG.field(f)); return }
      fieldNames.add(f.name.toLowerCase())
      if (!(DATA_TYPES as readonly unknown[]).includes(f.type)) add(`${p}.fields[${j}].type`, SMSG.type(f.type))
    })
    if (!Array.isArray(t.primaryKey) || !t.primaryKey.every(k => typeof k === 'string')) add(`${p}.primaryKey`, SMSG.keyList)
    else t.primaryKey.forEach((k, j) => { if (Array.isArray(t.fields) && !fieldNames.has(String(k).toLowerCase())) add(`${p}.primaryKey[${j}]`, SMSG.keyField(String(k), String(t.name))) })
  })
  const rels = Array.isArray(model.relationships) ? model.relationships : []
  rels.forEach((r, i) => {
    const p = `model.relationships[${i}]`
    if (!isObj(r)) { add(p, SMSG.notObject('an object (oneTable, oneField, manyTable, manyField, enforceIntegrity, …)', r)); return }
    for (const k of ['oneTable', 'oneField', 'manyTable', 'manyField']) if (typeof r[k] !== 'string') add(`${p}.${k}`, SMSG.relText(k))
    for (const k of ['enforceIntegrity', 'cascadeUpdate', 'cascadeDelete']) if (typeof r[k] !== 'boolean') add(`${p}.${k}`, SMSG.relBool(k))
    for (const k of ['oneTable', 'manyTable']) if (typeof r[k] === 'string' && !names.has((r[k] as string).toLowerCase())) add(`${p}.${k}`, SMSG.relTable(r[k] as string))
  })
  const queries = Array.isArray(model.queries) ? model.queries : []
  queries.forEach((q, i) => errors.push(...validateQueryDef(q, `model.queries[${i}]`)))
  if (Array.isArray(model.forms)) model.forms.forEach((f, i) => errors.push(...validateFormDef(f, `model.forms[${i}]`)))
  if (Array.isArray(model.reports)) model.reports.forEach((r, i) => errors.push(...validateReportDef(r, `model.reports[${i}]`)))
  if (isObj(data)) for (const name of Object.keys(data)) if (!names.has(name.toLowerCase())) add(`data.${name}`, SMSG.dataTable(name))
  return errors
}

export const SHAPE_MESSAGES = SMSG
