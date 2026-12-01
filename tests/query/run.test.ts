import { afterEach, beforeEach, expect, test } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import { compileQuery } from '../../src/query/compile'
import { runQuery } from '../../src/query/run'
import type { DatabaseModel, GridColumn, QueryDef } from '../../src/model/types'
import { libraryModel, visibleData } from '../fixtures/library'

let db: AccessDb
beforeEach(async () => {
  db = await AccessDb.create(libraryModel, visibleData)
})
afterEach(() => db.close())

const col = (table: string, field: string, extra: Partial<GridColumn> = {}): GridColumn => ({
  table,
  field,
  show: true,
  criteria: [],
  ...extra,
})
const query = (sources: string[], columns: GridColumn[], extra: Partial<QueryDef> = {}): QueryDef => ({
  name: 'q',
  sources,
  joins: [],
  columns,
  totals: false,
  ...extra,
})
const run = (q: QueryDef, params: Record<string, string> = {}, model: DatabaseModel = libraryModel) =>
  runQuery(db, compileQuery(q, model), params)

test('single criterion', () => {
  // Mystery: BookIDs 1, 4, 10
  const r = run(query(['tblBooks'], [col('tblBooks', 'BookID', { sort: 'asc' }), col('tblBooks', 'Genre', { criteria: ['"Mystery"'] })]))
  expect(r.rows.length).toBe(3)
  expect(r.rows.map((x) => x[0])).toEqual([1, 4, 10])
})

test('criteria are autocorrected (bare word) and case-insensitive', () => {
  // mystery → "mystery": BookIDs 1, 4, 10
  const r = run(query(['tblBooks'], [col('tblBooks', 'Genre', { criteria: ['mystery'] })]))
  expect(r.rows.length).toBe(3)
})

test('AND on one row', () => {
  // Mystery and Price > 7: BookIDs 1 (7.99), 10 (7.50); 4 (6.99) excluded
  const r = run(
    query(['tblBooks'], [
      col('tblBooks', 'BookID', { sort: 'asc' }),
      col('tblBooks', 'Genre', { criteria: ['"Mystery"'] }),
      col('tblBooks', 'Price', { criteria: ['>7'] }),
    ]),
  )
  expect(r.rows.map((x) => x[0])).toEqual([1, 10])
})

test('OR across rows', () => {
  // row 1: Mystery (1, 4, 10); row 2: Price > 13 (3 at 14.99, 9 at 13.75) → 5 rows
  const r = run(
    query(['tblBooks'], [
      col('tblBooks', 'BookID', { sort: 'asc' }),
      col('tblBooks', 'Genre', { criteria: ['"Mystery"'] }),
      col('tblBooks', 'Price', { criteria: ['', '>13'] }),
    ]),
  )
  expect(r.rows.length).toBe(5)
  expect(r.rows.map((x) => x[0])).toEqual([1, 3, 4, 9, 10])
})

test('sort desc then asc, hidden sort column', () => {
  // Genre desc: Travel, Science, Sci-Fi, Mystery, Cookery, Computing, Children; Title asc within genre
  const r = run(query(['tblBooks'], [col('tblBooks', 'Genre', { show: false, sort: 'desc' }), col('tblBooks', 'Title', { sort: 'asc' })]))
  expect(r.columns).toEqual(['Title'])
  expect(r.rows.map((x) => x[0])).toEqual([
    'Highland Walks',
    'Fossils and Bones',
    'Stars Over Leeds',
    'The Last Orbit',
    'River of Glass',
    'The Quiet Detective',
    'The Silent Harbour',
    'A Year of Baking',
    'Coding for Beginners',
    'Midnight Library Cat',
  ])
})

test('nulls sort first ascending', () => {
  // MemberID 4 (Priya) has a null Email
  const r = run(query(['tblMembers'], [col('tblMembers', 'FirstName'), col('tblMembers', 'Email', { sort: 'asc' })]))
  expect(r.rows[0]).toEqual(['Priya', null])
})

test('datetime with time excluded by <= date literal', () => {
  // <= #15/01/2026#: LoanIDs 1-4; LoanID 5 at '2026-01-15 14:30:00' is later than midnight
  const r = run(query(['tblLoans'], [col('tblLoans', 'LoanID', { sort: 'asc' }), col('tblLoans', 'LoanDate', { show: false, criteria: ['<=#15/01/2026#'] })]))
  expect(r.rows.map((x) => x[0])).toEqual([1, 2, 3, 4])
})

test('unwrapped date after an operator is autocorrected to a date literal', () => {
  // <=15/01/2026 → <=#15/01/2026#: LoanIDs 1-4, same as the # form; LoanID 5 has a time part
  const r = run(query(['tblLoans'], [col('tblLoans', 'LoanID', { sort: 'asc' }), col('tblLoans', 'LoanDate', { show: false, criteria: ['<=15/01/2026'] })]))
  expect(r.rows.map((x) => x[0])).toEqual([1, 2, 3, 4])
})

test('result values are typed via fromStorage', () => {
  // BookID 3: Price 14.99, Published 2021-10-20, InStock false
  const r = run(
    query(['tblBooks'], [
      col('tblBooks', 'Published'),
      col('tblBooks', 'InStock'),
      col('tblBooks', 'Price'),
      col('tblBooks', 'BookID', { show: false, criteria: ['3'] }),
    ]),
  )
  expect(r.rows).toEqual([['2021-10-20', false, 14.99]])
})

test('calculated field alias and Expr1 naming', () => {
  // BookID 5: Price 12 → Double 24, Expr1 13
  const r = run(
    query(['tblBooks'], [
      col('tblBooks', 'Title'),
      { field: 'Double: [Price]*2', show: true, criteria: [] },
      { field: '[Price]+1', show: true, criteria: [] },
      col('tblBooks', 'BookID', { show: false, criteria: ['5'] }),
    ]),
  )
  expect(r.columns).toEqual(['Title', 'Double', 'Expr1'])
  expect(r.rows).toEqual([['Coding for Beginners', 24, 13]])
})

test('criteria on a calculated field', () => {
  // Price*2 > 25: 3 (29.98), 9 (27.50)
  const r = run(
    query(['tblBooks'], [col('tblBooks', 'BookID', { sort: 'asc' }), { field: 'Double: [Price]*2', show: false, criteria: ['>25'] }]),
  )
  expect(r.rows.map((x) => x[0])).toEqual([3, 9])
})

test('star expands to every field of the table', () => {
  const r = run(query(['tblMembers'], [col('tblMembers', '*'), col('tblMembers', 'MemberID', { show: false, criteria: ['4'] })]))
  expect(r.columns).toEqual(['MemberID', 'FirstName', 'Surname', 'Year', 'Email'])
  expect(r.rows).toEqual([[4, 'Priya', 'Shah', 10, null]])
})

test('totals: Count by Genre → CountOfBookID column', () => {
  // Mystery 1,4,10; Sci-Fi 2,6; every other genre one book
  const r = run(
    query(['tblBooks'], [col('tblBooks', 'Genre', { total: 'GroupBy', sort: 'asc' }), col('tblBooks', 'BookID', { total: 'Count' })], {
      totals: true,
    }),
  )
  expect(r.columns).toEqual(['Genre', 'CountOfBookID'])
  expect(r.rows).toEqual([
    ['Children', 1],
    ['Computing', 1],
    ['Cookery', 1],
    ['Mystery', 3],
    ['Sci-Fi', 2],
    ['Science', 1],
    ['Travel', 1],
  ])
})

test('totals: Where column filters before grouping, aggregate criteria go to HAVING', () => {
  // InStock books: 1,2,4,5,7,8,9 → Mystery 2 (1,4), Sci-Fi 1 (2), Computing, Travel, Children, Science 1 each; HAVING count > 1 → Mystery
  const r = run(
    query(
      ['tblBooks'],
      [
        col('tblBooks', 'Genre', { total: 'GroupBy' }),
        col('tblBooks', 'BookID', { total: 'Count', criteria: ['>1'] }),
        col('tblBooks', 'InStock', { total: 'Where', show: true, criteria: ['Yes'] }),
      ],
      { totals: true },
    ),
  )
  expect(r.columns).toEqual(['Genre', 'CountOfBookID'])
  expect(r.rows).toEqual([['Mystery', 2]])
})

test('join from relationships returns member surnames with loans', () => {
  // Loans' MemberIDs 2,3,1,5,7,4,6,9,10,2 → 10 rows; Smith (2) twice; mcDonald sorts case-insensitively
  const joins = libraryModel.relationships.map((r) => ({
    leftTable: r.oneTable,
    leftField: r.oneField,
    rightTable: r.manyTable,
    rightField: r.manyField,
  }))
  const r = run(
    query(['tblMembers', 'tblLoans'], [col('tblMembers', 'Surname', { sort: 'asc' })], {
      joins: joins.filter((j) => j.leftTable === 'tblMembers'),
    }),
  )
  expect(r.rows.map((x) => x[0])).toEqual([
    'Brown',
    'Jones',
    'mcDonald',
    'Roberts',
    'Shah',
    'Smith',
    'Smith',
    'Taylor',
    'Thomas',
    'Wilson',
  ])
})

test('same field name from two tables is named Table.Field', () => {
  // LoanID 1 is BookID 1
  const r = run(
    query(['tblBooks', 'tblLoans'], [col('tblBooks', 'BookID'), col('tblLoans', 'BookID'), col('tblLoans', 'LoanID', { show: false, criteria: ['1'] })], {
      joins: [{ leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' }],
    }),
  )
  expect(r.columns).toEqual(['tblBooks.BookID', 'tblLoans.BookID'])
  expect(r.rows).toEqual([[1, 1]])
})

test('no join gives cross product', () => {
  // 10 books × 10 members
  const r = run(query(['tblBooks', 'tblMembers'], [col('tblBooks', 'Title'), col('tblMembers', 'Surname')]))
  expect(r.rows.length).toBe(100)
})

test('saved query as source', () => {
  // qryMystery: 1 (7.99), 4 (6.99), 10 (7.50); outer Price > 7 → 1, 10
  const qryMystery = query(['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Genre', { show: false, criteria: ['"Mystery"'] })], {
    name: 'qryMystery',
  })
  const model = { ...libraryModel, queries: [qryMystery] }
  const r = run(
    query(['qryMystery'], [col('qryMystery', 'Title', { sort: 'asc' }), col('qryMystery', 'Price', { criteria: ['>7'] })]),
    {},
    model,
  )
  expect(r.columns).toEqual(['Title', 'Price'])
  expect(r.rows).toEqual([
    ['The Quiet Detective', 7.5],
    ['The Silent Harbour', 7.99],
  ])
})

test('parameter query', () => {
  // Mystery: 1, 4, 10; no Fantasy books
  const q = query(['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Genre', { criteria: ['[Enter genre]'] })])
  const cq = compileQuery(q, libraryModel)
  expect(cq.params).toEqual(['Enter genre'])
  expect(runQuery(db, cq, { 'Enter genre': 'Fantasy' }).rows.length).toBe(0)
  expect(runQuery(db, cq, { 'Enter genre': 'Mystery' }).rows.length).toBe(3)
})

test('date parameter is read as a UK date; invalid input is a type mismatch', () => {
  // <= 15/01/2026: LoanIDs 1-4
  const cq = compileQuery(query(['tblLoans'], [col('tblLoans', 'LoanID', { sort: 'asc' }), col('tblLoans', 'LoanDate', { criteria: ['<=[Up to]'] })]), libraryModel)
  expect(runQuery(db, cq, { 'Up to': '15/01/2026' }).rows.map((x) => x[0])).toEqual([1, 2, 3, 4])
  expect(() => runQuery(db, cq, { 'Up to': 'soon' })).toThrow('Data type mismatch in criteria expression.')
})

test('number parameter must be a decimal', () => {
  // Year >= 10: MemberIDs 4 (10), 5 (11), 7 (10), 9 (11)
  const cq = compileQuery(query(['tblMembers'], [col('tblMembers', 'MemberID', { sort: 'asc' }), col('tblMembers', 'Year', { criteria: ['>=[Min year]'] })]), libraryModel)
  expect(runQuery(db, cq, { 'Min year': ' 10 ' }).rows.map((x) => x[0])).toEqual([4, 5, 7, 9])
  expect(() => runQuery(db, cq, { 'Min year': 'ten' })).toThrow('Data type mismatch in criteria expression.')
})

test('a date plus a number is a date that many days later', () => {
  const r = run(
    query(['tblBooks'], [col('tblBooks', 'BookID', { sort: 'asc', criteria: ['<3'] }), { field: 'Due: [Published]+14', show: true, criteria: [] }]),
  )
  expect(r.rows).toEqual([
    [1, '2015-03-26'],
    [2, '2019-07-15'],
  ])
})

const isoDaysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 00:00:00`
}

async function loansDb() {
  const loan = (LoanID: number, ago: number) => ({
    LoanID,
    BookID: 1,
    MemberID: 1,
    LoanDate: isoDaysAgo(ago),
    DueDate: isoDaysAgo(ago - 14),
    Returned: false,
  })
  return AccessDb.create(libraryModel, {
    tblBooks: visibleData.tblBooks.slice(0, 1),
    tblMembers: visibleData.tblMembers.slice(0, 1),
    tblLoans: [loan(1, 3), loan(2, 30)],
  })
}
const loansByAge = query(['tblLoans'], [col('tblLoans', 'LoanID'), col('tblLoans', 'LoanDate', { criteria: ['>Date()-[Days]'] })])

test('Days parameter filters loans by age', async () => {
  const own = await loansDb()
  try {
    const r = runQuery(own, compileQuery(loansByAge, libraryModel), { Days: '7' })
    expect(r.rows.map((x) => x[0])).toEqual([1])
  } finally {
    own.close()
  }
})

test('Days of "abc" gives the Access type-mismatch error', async () => {
  const own = await loansDb()
  try {
    expect(() => runQuery(own, compileQuery(loansByAge, libraryModel), { Days: 'abc' })).toThrow(
      'Data type mismatch in criteria expression.',
    )
  } finally {
    own.close()
  }
})
