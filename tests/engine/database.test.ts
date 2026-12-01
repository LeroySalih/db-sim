import { afterEach, beforeEach, expect, test } from 'vitest'
import { AccessDb, SqlError } from '../../src/engine/database'
import { libraryModel, visibleData } from '../fixtures/library'

let db: AccessDb
beforeEach(async () => {
  db = await AccessDb.create(libraryModel, visibleData)
})
afterEach(() => db.close())

const errorOf = (fn: () => void): unknown => {
  try {
    fn()
  } catch (e) {
    return e
  }
  throw new Error('expected an error')
}

test('builds library db and counts rows', () => {
  for (const t of ['tblBooks', 'tblMembers', 'tblLoans']) {
    expect(db.exec(`select count(*) from "${t}"`).rows).toEqual([[visibleData[t].length]])
  }
})

test('exec returns column names and raw storage values', () => {
  const r = db.exec('select "BookID", "Published", "InStock", "Price" from "tblBooks" where "BookID" = ?', [3])
  expect(r.columns).toEqual(['BookID', 'Published', 'InStock', 'Price'])
  expect(r.rows).toEqual([[3, '2021-10-20', 0, 14.99]])
})

test('stores null and time-part values', () => {
  expect(db.exec('select "Email" from "tblMembers" where "MemberID" = 4').rows).toEqual([[null]])
  expect(db.exec('select "LoanDate" from "tblLoans" where "LoanID" = 5').rows).toEqual([['2026-01-15 14:30:00']])
})

test('text comparison is case-insensitive', () => {
  expect(db.exec(`select "FirstName" from "tblMembers" where "Surname" = 'smith'`).rows).toEqual([['Ben']])
  expect(db.exec(`select "FirstName" from "tblMembers" where "Surname" = 'MCDONALD'`).rows).toEqual([['Finn']])
})

test('enforced relationship blocks orphan loan', () => {
  const e = errorOf(() =>
    db.insert('tblLoans', { LoanID: 99, BookID: 1, MemberID: 999, LoanDate: '2026-03-01', DueDate: '2026-03-15', Returned: false }),
  )
  expect(e).toBeInstanceOf(SqlError)
  expect((e as SqlError).code).toBe('constraint_fk')
})

test('insert converts app values to storage', () => {
  db.insert('tblLoans', { BookID: 3, MemberID: 1, LoanDate: '01/03/2026', DueDate: '2026-03-15', Returned: true })
  expect(db.exec('select "LoanID", "LoanDate", "Returned" from "tblLoans" where "LoanID" = 11').rows).toEqual([
    [11, '2026-03-01', -1],
  ])
})

test('duplicate primary key is constraint_unique', () => {
  const e = errorOf(() => db.insert('tblMembers', { MemberID: 1, FirstName: 'X', Surname: 'Y', Year: 7, Email: null }))
  expect((e as SqlError).code).toBe('constraint_unique')
})

test('syntax error is mapped', () => {
  const e = errorOf(() => db.exec('selec 1'))
  expect(e).toBeInstanceOf(SqlError)
  expect((e as SqlError).code).toBe('syntax')
})

test('other errors are mapped to other', () => {
  expect((errorOf(() => db.exec('select nope from "tblBooks"')) as SqlError).code).toBe('other')
  expect((errorOf(() => db.insert('tblBooks', { Nope: 1 })) as SqlError).code).toBe('other')
})

test('tables are created in FK order regardless of model order', async () => {
  const reversed = { ...libraryModel, tables: [...libraryModel.tables].reverse() }
  const db2 = await AccessDb.create(reversed, visibleData)
  expect(db2.exec('select count(*) from "tblLoans"').rows).toEqual([[10]])
  db2.close()
})

test('exec binds named parameters from an object', () => {
  const r = db.exec('select "Title" from "tblBooks" where "BookID" = $id', { $id: 2 })
  expect(r.rows).toEqual([['Stars Over Leeds']])
})
