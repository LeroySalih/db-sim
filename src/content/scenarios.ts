// Scenario registry: the starting databases a lesson's exercise can use (version 1.2: variants of the
// task library), and resolution of an exercise's `start` into a snapshot. Pure and browser-safe.
import type { DatabaseModel, Dataset, FormDef, QueryDef, ReportDef } from '../model/types'
import { compileQuery } from '../query/compile'
import { taskHiddenData, taskVisibleData } from '../tasks/library'
import { baseSnapshot, onlyTables, withoutPrimaryKeys, withoutRelationships, type Snapshot } from '../tasks/snapshot'
import { formSourceProblem } from '../workspace/forms'
import { reportSourceProblem } from '../workspace/reports'
import { newWorkspace } from '../workspace/workspace'
import type { ContentError, ExerciseStart, Result } from './types'
import { validateFormDef, validateQueryDef, validateReportDef } from './validate'

export interface Scenario {
  id: string
  title: string
  /** For teachers and pupils: what the database holds and what it is for. */
  description: string
  tables: string[]
  /** Every scenario has a second, different dataset used to catch answers that only fit the visible data. */
  hasHiddenData: true
}

export interface ScenarioData {
  referenceModel: DatabaseModel
  visible: Dataset
  hidden: Dataset
}

const LIBRARY_TABLES = ['tblBooks', 'tblMembers', 'tblLoans']

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md).
const SCENARIOS: (Scenario & { model: () => DatabaseModel; noKeys?: true })[] = [
  {
    id: 'library',
    title: 'School library',
    description: 'A school library with 40 books (tblBooks), 40 members (tblMembers) and 50 loans (tblLoans). Every table has a primary key and the loans are linked to books and members by relationships that enforce referential integrity.',
    tables: LIBRARY_TABLES,
    hasHiddenData: true,
    model: () => baseSnapshot().model,
  },
  {
    id: 'library-no-keys',
    title: 'School library without keys',
    description: 'The same school library (tblBooks, tblMembers, tblLoans and their data) with no primary keys and no relationships, for lessons where pupils set primary keys and create relationships themselves.',
    tables: LIBRARY_TABLES,
    hasHiddenData: true,
    model: () => withoutRelationships(withoutPrimaryKeys(baseSnapshot())).model,
    noKeys: true,
  },
]

/** The scenarios a lesson can start from (for list_scenarios). */
export const scenarios: Scenario[] = SCENARIOS.map(({ model: _model, noKeys: _noKeys, ...s }) => ({ ...s, tables: [...s.tables] }))

/**
 * The scenario's model and both datasets, as fresh copies. Returns undefined for an unknown id, so
 * callers must check (resolveStart reports an unknown scenario as an error first).
 */
export function scenarioData(id: string): ScenarioData | undefined {
  const s = SCENARIOS.find((x) => x.id === id)
  if (!s) return undefined
  return { referenceModel: s.model(), visible: structuredClone(taskVisibleData), hidden: structuredClone(taskHiddenData) }
}

const MSG = {
  scenario: (id: string) => `Unknown scenario "${id}". Use one of: ${SCENARIOS.map((s) => s.id).join(', ')} (list_scenarios describes them).`,
  table: (name: string, tables: string[]) => `The scenario has no table called "${name}". Its tables are: ${tables.join(', ')}.`,
  duplicate: (name: string) => `There is already a saved query, form or report called "${name}" in the starting database: give each one a different name.`,
  query: (name: string, why: string) => `The saved query "${name}" does not work in the starting database: ${why}`,
  form: (name: string, why: string) => `The form "${name}" does not fit the starting database: ${why}`,
  report: (name: string, why: string) => `The report "${name}" does not fit the starting database: ${why}`,
  failed: (why: string) => `The starting database could not be made: ${why}`,
  relationshipNeedsKey: (one: string, oneField: string, many: string, manyField: string) =>
    `relationships is true, but the relationship ${one}.${oneField} – ${many}.${manyField} needs the primary key of ${one}, which this start removes, so the pupil starts without it.`,
  keyOutsideTables: (table: string) => `withoutKeys names "${table}", which is not in the start's tables list, so it has no effect.`,
  noKeysScenario: (id: string) => `relationships is true, but the scenario "${id}" has no relationships (its tables have no primary keys), so the pupil starts without any.`,
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Resolves an exercise's start against the scenario registry: the scenario's model with the visible
 * data; `relationships: false` removes the relationships; `tables` keeps only those tables; saved
 * queries are added in order and each must compile; forms and reports must fit their record source.
 * Error paths are relative to the start object (`tables[1]`, `savedQueries[0].name`). Never throws.
 */
export function resolveStart(start: ExerciseStart): Result<Snapshot> {
  const errors: ContentError[] = []
  try {
    if (!isObj(start)) return { ok: false, errors: [{ path: '', message: 'Expected an object ({ … }).' }] }
    const def = SCENARIOS.find((s) => s.id === start.scenario)
    if (!def) return { ok: false, errors: [{ path: 'scenario', message: MSG.scenario(String(start.scenario)) }] }
    if (typeof start.relationships !== 'boolean') errors.push({ path: 'relationships', message: 'Expected true or false.' })

    let s: Snapshot = { model: def.model(), data: structuredClone(taskVisibleData) }
    const known = s.model.tables.map((t) => t.name)
    if (start.withoutKeys !== undefined) {
      if (!Array.isArray(start.withoutKeys)) errors.push({ path: 'withoutKeys', message: 'Expected a list ([ … ]).' })
      else {
        start.withoutKeys.forEach((name, i) => { if (!known.includes(name)) errors.push({ path: `withoutKeys[${i}]`, message: MSG.table(String(name), known) }) })
        if (errors.length === 0) s = withoutPrimaryKeys(s, start.withoutKeys)
      }
    }
    if (start.relationships === false) s = withoutRelationships(s)
    if (start.tables !== undefined) {
      if (!Array.isArray(start.tables)) errors.push({ path: 'tables', message: 'Expected a list ([ … ]).' })
      else {
        start.tables.forEach((name, i) => { if (!known.includes(name)) errors.push({ path: `tables[${i}]`, message: MSG.table(String(name), known) }) })
        if (errors.length === 0) s = onlyTables(s, start.tables)
      }
    }
    if (errors.length) return { ok: false, errors }

    const taken = s.model.tables.map((t) => t.name)
    const claim = (path: string, name: string) => {
      if (taken.some((t) => same(t, name))) { errors.push({ path, message: MSG.duplicate(name) }); return false }
      taken.push(name)
      return true
    }
    const listOf = (key: 'savedQueries' | 'forms' | 'reports'): unknown[] => {
      const xs = start[key]
      if (xs === undefined) return []
      if (!Array.isArray(xs)) { errors.push({ path: key, message: 'Expected a list ([ … ]).' }); return [] }
      return xs
    }

    listOf('savedQueries').forEach((q, i) => {
      const path = `savedQueries[${i}]`
      const shapeErrors = validateQueryDef(q, path)
      if (shapeErrors.length) return errors.push(...shapeErrors)
      const def = structuredClone(q) as QueryDef
      if (!claim(`${path}.name`, def.name)) return
      try {
        compileQuery(def, s.model)
      } catch (e) {
        return errors.push({ path, message: MSG.query(def.name, errorText(e)) })
      }
      s.model.queries.push(def)
    })

    const forms: FormDef[] = []
    listOf('forms').forEach((f, i) => {
      const path = `forms[${i}]`
      const shapeErrors = validateFormDef(f, path)
      if (shapeErrors.length) return errors.push(...shapeErrors)
      const def = structuredClone(f) as FormDef
      if (!claim(`${path}.name`, def.name)) return
      const problem = formSourceProblem(newWorkspace(s.model, s.data), def)
      if (problem !== null) return errors.push({ path, message: MSG.form(def.name, problem) })
      forms.push(def)
    })
    const reports: ReportDef[] = []
    listOf('reports').forEach((r, i) => {
      const path = `reports[${i}]`
      const shapeErrors = validateReportDef(r, path)
      if (shapeErrors.length) return errors.push(...shapeErrors)
      const def = structuredClone(r) as ReportDef
      if (!claim(`${path}.name`, def.name)) return
      const problem = reportSourceProblem(newWorkspace(s.model, s.data), def)
      if (problem !== null) return errors.push({ path, message: MSG.report(def.name, problem) })
      reports.push(def)
    })
    if (errors.length) return { ok: false, errors }
    if (start.forms !== undefined) s.model.forms = forms
    if (start.reports !== undefined) s.model.reports = reports
    return { ok: true, value: s }
  } catch (e) {
    return { ok: false, errors: [...errors, { path: '', message: MSG.failed(errorText(e)) }] }
  }
}

/**
 * Warnings (not errors) about a start: `relationships: true` with a scenario or `withoutKeys` that
 * removed the primary keys the relationships need, so those relationships are not there at the start.
 * Paths are relative to the start object. Unknown scenarios and tables give no warnings (resolveStart
 * reports them). Also: a `withoutKeys` table that `tables` leaves out has no effect.
 */
export function startWarnings(start: ExerciseStart): ContentError[] {
  try {
    if (!isObj(start)) return []
    const unused = Array.isArray(start.withoutKeys) && Array.isArray(start.tables)
      ? start.withoutKeys.flatMap((t, i) => (start.tables!.includes(t) ? [] : [{ path: `withoutKeys[${i}]`, message: MSG.keyOutsideTables(String(t)) }]))
      : []
    return [...unused, ...relationshipWarnings(start)]
  } catch {
    return []
  }
}

function relationshipWarnings(start: ExerciseStart): ContentError[] {
  if (start.relationships !== true) return []
  const def = SCENARIOS.find((s) => s.id === start.scenario)
  if (!def) return []
  if (def.noKeys) return [{ path: 'relationships', message: MSG.noKeysScenario(def.id) }]
  const keys = Array.isArray(start.withoutKeys) ? start.withoutKeys.filter((t) => typeof t === 'string') : []
  if (keys.length === 0) return []
  const full = def.model()
  const kept = withoutPrimaryKeys({ model: def.model(), data: {} }, keys).model.relationships.map((r) => r.id)
  const gone = full.relationships.filter((r) => !kept.includes(r.id))
  const inStart = (t: string) => start.tables === undefined || (Array.isArray(start.tables) && start.tables.includes(t))
  return gone.filter((r) => inStart(r.oneTable) && inStart(r.manyTable))
    .map((r) => ({ path: 'relationships', message: MSG.relationshipNeedsKey(r.oneTable, r.oneField, r.manyTable, r.manyField) }))
}
