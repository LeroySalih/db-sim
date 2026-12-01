// Query checks: run the pupil's saved query and the task author's reference SQL
// on the visible and hidden datasets and compare; or inspect the saved QueryDef.
// Only genuine Access errors fail; anything that may be a simulator problem is 'unsure'.

import { AccessError } from '../dialect/toSqlite'
import { AccessDb, type ResultSet } from '../engine/database'
import type { DatabaseModel, Dataset, GridColumn, QueryDef } from '../model/types'
import { ALIAS, compileQuery, type CompiledQuery } from '../query/compile'
import { runQuery } from '../query/run'
import { compareResults, type CompareResult } from './compare'
import { detectMisconceptions } from './misconceptions'
import type { Outcome } from './schemaChecks'
import type { QueryCheck, QueryStructureCheck } from './types'

export type Misconception = { id: string; message: string }
export interface QueryOutcome extends Outcome {
  misconceptions?: Misconception[]
}

const WORKS_ONLY_ON_VISIBLE =
  "Your query gives the right answer for this data, but not for other data. Check you haven't typed in values that only happen to match these records."

const MISSING_SOURCE = /^Cannot find the input table or query '(.*)'\.$/

const pass = (message: string): QueryOutcome => ({ status: 'pass', message })
const fail = (message: string, misconceptions?: Misconception[]): QueryOutcome => ({ status: 'fail', message, misconceptions })
const unsure = (message: string): QueryOutcome => ({ status: 'unsure', message })

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const noQuery = (name: string) => fail(`There's no saved query called '${name}'.`)
const findQuery = (model: DatabaseModel, name: string) => model.queries.find((x) => same(x.name, name))

/** An Access error is the pupil's mistake; anything else is most likely a simulator bug. */
function fromError(e: unknown): QueryOutcome {
  if (e instanceof AccessError) return fail(`When you run this query, Access says: "${e.message}"`)
  return unsure(`Couldn't check this query: ${errorText(e)}`)
}

/** The task's parameter runs; a query without prompts is compared once. */
const parameterRunsOf = (c: QueryCheck) => c.parameterRuns ?? [{ pupil: {}, reference: [] }]

/**
 * Why a compiled query can't be compared fairly: a prompt the task never answers
 * (most likely a field name the task's tables don't have) or a run missing an answer.
 */
export function promptProblem(cq: CompiledQuery, c: QueryCheck): string | null {
  const runs = parameterRunsOf(c)
  const answers = (r: (typeof runs)[number]) => new Set(Object.keys(r.pupil).map((k) => k.toLowerCase()))
  const answered = new Set((c.parameterRuns ?? []).flatMap((r) => [...answers(r)]))
  const unknown = cq.params.find((p) => !answered.has(p.toLowerCase()))
  if (unknown !== undefined) {
    return `Your query uses [${unknown}], but the table has no field with that name. Check your table design matches the task.`
  }
  // Every run must answer every prompt; a missing answer would silently bind Null.
  for (const run of runs) {
    const given = answers(run)
    const unanswered = cq.params.find((p) => !given.has(p.toLowerCase()))
    if (unanswered !== undefined) return `Couldn't check this query: the task gives no answer for [${unanswered}] in one of its runs.`
  }
  return null
}

export type DatabaseComparison =
  | { kind: 'equal' }
  | { kind: 'differs'; result: Exclude<CompareResult, { equal: true }> }
  | { kind: 'referenceError'; error: unknown }
  | { kind: 'queryError'; error: unknown }

/** Runs the reference SQL and the pupil's compiled query on one database for every parameter run. */
export function compareOnDatabase(db: AccessDb, cq: CompiledQuery, c: QueryCheck): DatabaseComparison {
  for (const run of parameterRunsOf(c)) {
    let ref: ResultSet
    try {
      ref = db.exec(c.referenceSql, run.reference)
    } catch (error) {
      return { kind: 'referenceError', error }
    }
    let mine: ResultSet
    try {
      mine = runQuery(db, cq, run.pupil)
    } catch (error) {
      return { kind: 'queryError', error }
    }
    const result = compareResults(mine, ref, c)
    if (!result.equal) return { kind: 'differs', result }
  }
  return { kind: 'equal' }
}

/** The model a pupil's query is compiled against: the task's tables with the pupil's saved queries. */
export const compileModel = (c: QueryCheck, pupilQueries: QueryDef[]): DatabaseModel => ({ ...c.referenceModel, queries: pupilQueries })

export async function checkQuery(pupilModel: DatabaseModel, c: QueryCheck): Promise<QueryOutcome> {
  const q = findQuery(pupilModel, c.query)
  if (!q) return noQuery(c.query)

  let cq: CompiledQuery
  try {
    cq = compileQuery(q, compileModel(c, pupilModel.queries))
  } catch (e) {
    // A table the task's database doesn't have may just be named differently in the pupil's design.
    const missing = e instanceof AccessError ? MISSING_SOURCE.exec(e.message) : null
    if (missing) {
      return unsure(`Your query uses the table '${missing[1]}', but the task's database has no table with that name. Check your table design matches the task.`)
    }
    return fromError(e)
  }

  // A name that doesn't resolve becomes a parameter; one the task doesn't answer is an unknown field.
  const problem = promptProblem(cq, c)
  if (problem !== null) return unsure(problem)

  const datasets: [Dataset, boolean][] = [
    [c.visible, true],
    [c.hidden, false],
  ]
  for (const [data, visible] of datasets) {
    let db: AccessDb
    try {
      db = await AccessDb.create(c.referenceModel, data)
    } catch (e) {
      return unsure(`Couldn't check this query: ${errorText(e)}`)
    }
    let outcome: DatabaseComparison
    try {
      outcome = compareOnDatabase(db, cq, c)
    } finally {
      db.close()
    }
    switch (outcome.kind) {
      case 'equal':
        continue
      case 'referenceError':
        return unsure(`Couldn't check this query: ${errorText(outcome.error)}`)
      case 'queryError':
        return fromError(outcome.error)
      case 'differs': {
        const { result } = outcome
        if (result.reason === 'unsure') return unsure(result.detail)
        if (visible) return fail(result.detail, await detectMisconceptions(q, c, pupilModel.queries))
        return fail(WORKS_ONLY_ON_VISIBLE, [{ id: 'works-only-on-visible-data', message: WORKS_ONLY_ON_VISIBLE }])
      }
    }
  }
  return pass(`${q.name} gives the right answer.`)
}

const unbracket = (s: string) => s.trim().replace(/^\[(.*)\]$/, '$1')

/** The name a grid column shows under: its alias, else the field name without brackets or table prefix. */
function columnName(col: GridColumn): string {
  const text = col.field.trim()
  const aliased = ALIAS.exec(text)
  if (aliased) return aliased[1].trim()
  const parts = text.split('.')
  return unbracket(parts[parts.length - 1])
}

/** Field names a column shows; a `*` column shows every field of its table. */
function shownNames(col: GridColumn, q: QueryDef, model: DatabaseModel): string[] {
  if (!col.show || col.total === 'Where') return []
  const text = col.field.trim()
  if (text === '*' || text.endsWith('.*')) {
    const tableName = col.table ?? (text === '*' ? (q.sources.length === 1 ? q.sources[0] : undefined) : unbracket(text.slice(0, -2)))
    const table = tableName === undefined ? undefined : model.tables.find((t) => same(t.name, tableName))
    return table ? table.fields.map((f) => f.name) : []
  }
  return [columnName(col)]
}

export function checkQueryStructure(pupilModel: DatabaseModel, c: QueryStructureCheck): QueryOutcome {
  const q = findQuery(pupilModel, c.query)
  if (!q) return noQuery(c.query)

  if (c.showsFields) {
    const shown = q.columns.flatMap((col) => shownNames(col, q, pupilModel))
    const missing = c.showsFields.find((f) => !shown.some((s) => same(s, f)))
    if (missing !== undefined) return fail(`${q.name} doesn't show the ${missing} field. Check the Field and Show rows.`)
  }

  if (c.sortedBy) {
    const sorts = q.columns.filter((col) => col.sort && col.total !== 'Where')
    const ok =
      sorts.length === c.sortedBy.length &&
      c.sortedBy.every((want, i) => same(columnName(sorts[i]), want.field) && sorts[i].sort === want.dir)
    if (!ok) {
      const wanted = c.sortedBy.map((s) => `${s.field} (${s.dir === 'asc' ? 'Ascending' : 'Descending'})`).join(', then ')
      return fail(`${q.name} should be sorted by ${wanted}. Check the Sort row.`)
    }
  }

  if (c.calcAlias !== undefined) {
    const alias = c.calcAlias
    const has = q.columns.some((col) => {
      const m = col.show ? ALIAS.exec(col.field.trim()) : null
      return m !== null && same(m[1].trim(), alias)
    })
    if (!has) return fail(`${q.name} has no calculated field called ${alias}. Type it in the Field row as ${alias}: followed by the calculation.`)
  }

  if (c.hasParameter) {
    let params: string[]
    try {
      params = compileQuery(q, pupilModel).params
    } catch (e) {
      return fromError(e)
    }
    if (params.length === 0) return fail(`${q.name} doesn't ask for a value. Put a prompt in [square brackets] in the Criteria row.`)
  }

  return pass(`${q.name} is set up correctly.`)
}
