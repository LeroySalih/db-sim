import { expect, test } from 'vitest'
import { compileQuery } from '../../src/query/compile'
import { AccessError } from '../../src/dialect/toSqlite'
import type { GridColumn, QueryDef } from '../../src/model/types'
import { libraryModel } from '../fixtures/library'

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

test('no shown fields error', () => {
  const q = query(['tblBooks'], [col('tblBooks', 'Title', { show: false })])
  expect(() => compileQuery(q, libraryModel)).toThrow(AccessError)
  expect(() => compileQuery(q, libraryModel)).toThrow('Query must have at least one destination field.')
})

test('access sql text', () => {
  const cq = compileQuery(
    query(['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Genre', { show: false, criteria: ['"Fantasy"'] })]),
    libraryModel,
  )
  expect(cq.accessSql).toBe('SELECT tblBooks.Title\nFROM tblBooks\nWHERE (((tblBooks.Genre)="Fantasy"));')
})

test('access sql text: AND, OR rows, ORDER BY', () => {
  const cq = compileQuery(
    query(
      ['tblBooks'],
      [
        col('tblBooks', 'Title', { sort: 'asc' }),
        col('tblBooks', 'Genre', { criteria: ['"Mystery"', '"Sci-Fi"'] }),
        col('tblBooks', 'Price', { sort: 'desc', criteria: ['>7'] }),
      ],
    ),
    libraryModel,
  )
  expect(cq.accessSql).toBe(
    'SELECT tblBooks.Title, tblBooks.Genre, tblBooks.Price\nFROM tblBooks\n' +
      'WHERE (((tblBooks.Genre)="Mystery") AND ((tblBooks.Price)>7)) OR (((tblBooks.Genre)="Sci-Fi"))\n' +
      'ORDER BY tblBooks.Title, tblBooks.Price DESC;',
  )
})

test('access sql text: joins and totals', () => {
  const cq = compileQuery(
    query(
      ['tblMembers', 'tblLoans', 'tblBooks'],
      [col('tblMembers', 'Surname', { total: 'GroupBy' }), col('tblBooks', 'Price', { total: 'Sum' })],
      {
        totals: true,
        joins: [
          { leftTable: 'tblMembers', leftField: 'MemberID', rightTable: 'tblLoans', rightField: 'MemberID' },
          { leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' },
        ],
      },
    ),
    libraryModel,
  )
  expect(cq.accessSql).toBe(
    'SELECT tblMembers.Surname, Sum(tblBooks.Price) AS SumOfPrice\n' +
      'FROM (tblMembers INNER JOIN tblLoans ON tblMembers.MemberID = tblLoans.MemberID) INNER JOIN tblBooks ON tblBooks.BookID = tblLoans.BookID\n' +
      'GROUP BY tblMembers.Surname;',
  )
})

test('parameters share one numbering across cells', () => {
  const cq = compileQuery(
    query(
      ['tblLoans'],
      [
        col('tblLoans', 'LoanID'),
        col('tblLoans', 'LoanDate', { criteria: ['>=[Start date]'] }),
        col('tblLoans', 'DueDate', { criteria: ['<=[End date] And >=[start DATE]'] }),
      ],
    ),
    libraryModel,
  )
  expect(cq.params).toEqual(['Start date', 'End date'])
  expect(cq.paramTypes).toEqual(['DateTime', 'DateTime'])
  expect(cq.sqlite).toContain('?1')
  expect(cq.sqlite).toContain('?2')
  expect(cq.sqlite).not.toContain('?3')
})

test('a field not in its table is treated as a parameter', () => {
  const cq = compileQuery(query(['tblBooks'], [col('tblBooks', 'Title'), col('tblBooks', 'Colour')]), libraryModel)
  expect(cq.params).toEqual(['Colour'])
  expect(cq.columnNames).toEqual(['Title', 'Expr1'])
})

test('a bracketed prompt containing a colon is not split as an alias', () => {
  const cq = compileQuery(query(['tblBooks'], [col('tblBooks', 'Title'), { field: '[Enter: genre]', show: true, criteria: [] }]), libraryModel)
  expect(cq.params).toEqual(['Enter: genre'])
  expect(cq.columnNames).toEqual(['Title', 'Expr1'])
})

test('an alias before a bracketed expression is still an alias', () => {
  const cq = compileQuery(query(['tblBooks'], [{ field: 'Double: [Price]*2', show: true, criteria: [] }]), libraryModel)
  expect(cq.columnNames).toEqual(['Double'])
})

test('date minus a prompt types the prompt as Number', () => {
  const cq = compileQuery(
    query(['tblLoans'], [col('tblLoans', 'LoanID'), col('tblLoans', 'LoanDate', { criteria: ['>Date()-[Days]'] })]),
    libraryModel,
  )
  expect(cq.params).toEqual(['Days'])
  expect(cq.paramTypes).toEqual(['Number'])
})

test('a prompt compared directly with a date stays DateTime', () => {
  const cq = compileQuery(
    query(['tblLoans'], [col('tblLoans', 'LoanID'), col('tblLoans', 'LoanDate', { criteria: ['>[Since]'] })]),
    libraryModel,
  )
  expect(cq.params).toEqual(['Since'])
  expect(cq.paramTypes).toEqual(['DateTime'])
})
