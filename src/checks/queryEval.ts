// Runs a pupil's compiled query against the task's reference SQL. Shared by the
// query checks and the misconception detectors.

import type { AccessDb, ResultSet } from '../engine/database'
import type { DatabaseModel, QueryDef } from '../model/types'
import type { CompiledQuery } from '../query/compile'
import { runQuery } from '../query/run'
import { compareResults, type CompareResult } from './compare'
import type { QueryCheck } from './types'

/** The task's parameter runs; a query without prompts is compared once. */
export const parameterRunsOf = (c: QueryCheck) => c.parameterRuns ?? [{ pupil: {}, reference: [] }]

/**
 * Why a compiled query can't be compared fairly: a prompt the task never answers (a
 * reworded prompt in a parameter query, else most likely a field name the task's tables
 * don't have) or a run missing an answer.
 */
export function promptProblem(cq: CompiledQuery, c: QueryCheck): string | null {
  const runs = parameterRunsOf(c)
  const answers = (r: (typeof runs)[number]) => new Set(Object.keys(r.pupil).map((k) => k.toLowerCase()))
  const answered = new Set((c.parameterRuns ?? []).flatMap((r) => [...answers(r)]))
  const unknown = cq.params.find((p) => !answered.has(p.toLowerCase()))
  if (unknown !== undefined) {
    // In a parameter query the unanswered name is most likely a reworded prompt.
    if (c.parameterRuns && c.parameterRuns.length > 0) {
      return `Your query asks for [${unknown}], but the task expects a different prompt. Check the wording in the brackets matches the task.`
    }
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
