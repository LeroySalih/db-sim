import { afterEach, expect, test } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import type { DatabaseModel, Relationship } from '../../src/model/types'
import { validateRelationship } from '../../src/validation/relationship'
import { libraryModel, visibleData } from '../fixtures/library'

let db: AccessDb | undefined
afterEach(() => db?.close())

const rel = (over: Partial<Relationship>): Relationship => ({
  id: 'r',
  oneTable: 'tblBooks',
  oneField: 'BookID',
  manyTable: 'tblLoans',
  manyField: 'BookID',
  enforceIntegrity: true,
  cascadeUpdate: false,
  cascadeDelete: false,
  ...over,
})

const MISMATCH = 'Relationship must be on the same number of fields with the same data types.'
const NO_UNIQUE = 'No unique index found for the referenced field of the primary table.'

test('Books.BookID to Loans.BookID is one-to-many', async () => {
  db = await AccessDb.create(libraryModel, visibleData)
  expect(validateRelationship(libraryModel, db, rel({}))).toEqual({ ok: true, kind: 'OneToMany' })
})

test('Title to BookID is a type mismatch', async () => {
  db = await AccessDb.create(libraryModel, visibleData)
  expect(validateRelationship(libraryModel, db, rel({ oneField: 'Title' }))).toEqual({ ok: false, message: MISMATCH })
})

test('Number sizes must match AutoNumber as LongInteger', async () => {
  const model: DatabaseModel = structuredClone(libraryModel)
  model.tables[2].fields[1].fieldSize = 'Integer'
  db = await AccessDb.create({ ...model, relationships: [] }, visibleData)
  expect(validateRelationship(model, db, rel({}))).toEqual({ ok: false, message: MISMATCH })
  model.tables[2].fields[1].fieldSize = undefined
  expect(validateRelationship(model, db, rel({}))).toEqual({ ok: true, kind: 'OneToMany' })
})

test('no unique index on either side', async () => {
  db = await AccessDb.create(libraryModel, visibleData)
  // Year is Integer and MemberID LongInteger, so that pair mismatches before uniqueness is checked.
  const r = rel({ oneTable: 'tblLoans', oneField: 'MemberID', manyTable: 'tblMembers', manyField: 'Year' })
  const r2 = rel({ oneTable: 'tblLoans', oneField: 'MemberID', manyTable: 'tblLoans', manyField: 'BookID' })
  expect(validateRelationship(libraryModel, db, r)).toEqual({ ok: false, message: MISMATCH })
  expect(validateRelationship(libraryModel, db, r2)).toEqual({ ok: false, message: NO_UNIQUE })
  expect(validateRelationship(libraryModel, db, { ...r2, enforceIntegrity: false })).toEqual({ ok: true, kind: 'OneToMany' })
})

test('both sides unique is one-to-one', async () => {
  const model: DatabaseModel = structuredClone(libraryModel)
  model.tables[2].fields[1].indexed = 'YesNoDuplicates'
  const data = { ...visibleData, tblLoans: visibleData.tblLoans.filter((l) => [1, 2, 3, 4].includes(l.LoanID as number)) }
  db = await AccessDb.create({ ...model, relationships: [] }, data)
  expect(validateRelationship(model, db, rel({}))).toEqual({ ok: true, kind: 'OneToOne' })
  db.exec('insert into "tblLoans" ("LoanID", "BookID") values (50, 99)')
  expect(validateRelationship(model, db, rel({}))).toEqual({
    ok: false,
    message: "Data in the table 'tblLoans' violates referential integrity rules.",
  })
})

test('the unique side is the primary table when dragged the other way', async () => {
  db = await AccessDb.create(libraryModel, visibleData)
  const reversed = rel({ oneTable: 'tblLoans', oneField: 'BookID', manyTable: 'tblBooks', manyField: 'BookID' })
  expect(validateRelationship(libraryModel, db, reversed)).toEqual({ ok: true, kind: 'OneToMany' })
})

test('orphans violate referential integrity only when enforcing', async () => {
  const data = { ...visibleData, tblLoans: [...visibleData.tblLoans, { LoanID: 11, BookID: 99, MemberID: 1, LoanDate: '2026-03-01', DueDate: '2026-03-15', Returned: false }] }
  db = await AccessDb.create({ ...libraryModel, relationships: [] }, data)
  expect(validateRelationship(libraryModel, db, rel({}))).toEqual({
    ok: false,
    message: "Data in the table 'tblLoans' violates referential integrity rules.",
  })
  expect(validateRelationship(libraryModel, db, rel({ enforceIntegrity: false }))).toEqual({ ok: true, kind: 'OneToMany' })
})
