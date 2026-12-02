// Runs a task's checks against the pupil's database. A check that can't be
// carried out reliably is 'unsure', never 'fail'.

import { AccessDb } from '../engine/database'
import {
  checkField,
  checkNoInvalidData,
  checkPrimaryKey,
  checkRecord,
  checkRecordCount,
  checkRelationship,
  checkTableExists,
  checkValidationRule,
  type Outcome,
} from './schemaChecks'
import { checkFormStructure, checkReport } from './formReportChecks'
import { checkQuery, checkQueryStructure, type QueryOutcome } from './queryChecks'
import type { Check, CheckResult, PupilState } from './types'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const unsure = (message: string): Outcome => ({ status: 'unsure', message })

/** Builds a database at most once, remembering a build failure. */
function lazyDb(build: () => Promise<AccessDb>) {
  let made: Promise<AccessDb> | undefined
  return {
    get: () => (made ??= build()),
    close: async () => {
      if (!made) return
      try {
        ;(await made).close()
      } catch {
        // build failed: nothing to close
      }
    },
  }
}

export async function runChecks(checks: Check[], pupil: PupilState): Promise<CheckResult[]> {
  const { model } = pupil
  const dataDb = lazyDb(() => AccessDb.create(model, pupil.data))
  // Validation rules don't depend on the pupil's data, so a bad row mustn't stop them being checked.
  const emptyDb = lazyDb(() => AccessDb.create(model, {}))

  async function withDb(db: ReturnType<typeof lazyDb>, run: (db: AccessDb) => Outcome): Promise<Outcome> {
    let adb: AccessDb
    try {
      adb = await db.get()
    } catch (e) {
      return unsure(`Couldn't check this: ${errorText(e)}`)
    }
    return run(adb)
  }

  async function runOne(c: Check): Promise<QueryOutcome> {
    switch (c.kind) {
      case 'tableExists':
        return checkTableExists(model, c)
      case 'field':
        return checkField(model, c)
      case 'primaryKey':
        return checkPrimaryKey(model, c)
      case 'relationship':
        return checkRelationship(model, c)
      case 'validationRule':
        return withDb(emptyDb, (db) => checkValidationRule(model, db, c))
      case 'record':
        return withDb(dataDb, (db) => checkRecord(model, db, c))
      case 'recordCount':
        return withDb(dataDb, (db) => checkRecordCount(model, db, c))
      case 'noInvalidData':
        return withDb(dataDb, (db) => checkNoInvalidData(model, db, c))
      case 'query':
        return checkQuery(model, c)
      case 'queryStructure':
        return checkQueryStructure(model, c)
      case 'form': {
        const structure = await checkFormStructure(model, c)
        if (structure.status !== 'pass' || !c.records) return structure
        const { table, match } = c.records
        return withDb(dataDb, (db) => checkRecord(model, db, { id: c.id, kind: 'record', table, match }))
      }
      case 'report':
        return checkReport(model, c)
    }
  }

  const results: CheckResult[] = []
  try {
    for (const c of checks) {
      let outcome: QueryOutcome
      try {
        outcome = await runOne(c)
      } catch (e) {
        outcome = unsure(`Couldn't check this: ${errorText(e)}`)
      }
      const message = outcome.status === 'fail' && c.failMessage ? c.failMessage : outcome.message
      results.push({ checkId: c.id, status: outcome.status, message, misconceptions: outcome.misconceptions ?? [] })
    }
  } finally {
    await dataDb.close()
    await emptyDb.close()
  }
  return results
}
