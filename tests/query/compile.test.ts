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

// ---- Task 14b fix 1: parameter prompts print in brackets in the Access SQL view ----
const sqlOf = (columns: GridColumn[], extra: Partial<QueryDef> = {}) =>
  compileQuery(query(['tblBooks'], columns, extra), libraryModel).accessSql

test('access sql: a simple parameter prints in brackets', () => {
  expect(sqlOf([col('tblBooks', 'Title'), col('tblBooks', 'Genre', { criteria: ['=[G]'] })])).toBe(
    'SELECT tblBooks.Title, tblBooks.Genre\nFROM tblBooks\nWHERE (((tblBooks.Genre)=[G]));',
  )
})

test('access sql: a parameter named like a function is still bracketed', () => {
  expect(sqlOf([col('tblBooks', 'Price', { criteria: ['>[Min]'] })])).toContain('WHERE (((tblBooks.Price)>[Min]))')
})

test('access sql: a parameter with spaces stays bracketed', () => {
  expect(sqlOf([col('tblBooks', 'Genre', { criteria: ['[Enter genre]'] })])).toContain('=[Enter genre]')
})

test('access sql: the same parameter used twice is bracketed both times', () => {
  const sql = sqlOf([col('tblBooks', 'Genre', { criteria: ['[G]'] }), col('tblBooks', 'Author', { criteria: ['[g]'] })])
  expect(sql).toContain('WHERE (((tblBooks.Genre)=[G]) AND ((tblBooks.Author)=[g]))')
})

test('access sql: parameters inside Between, In and Like', () => {
  const sql = sqlOf([
    col('tblBooks', 'Price', { criteria: ['Between [Lo] And [Hi]'] }),
    col('tblBooks', 'Genre', { criteria: ['In ([A],[B])'] }),
    col('tblBooks', 'Title', { criteria: ['Like [Pattern] & "*"'] }),
  ])
  expect(sql).toContain('(tblBooks.Price) Between [Lo] And [Hi]')
  expect(sql).toContain('(tblBooks.Genre) In ([A],[B])')
  expect(sql).toContain('(tblBooks.Title) Like [Pattern] & "*"')
})

test('access sql: a calculated field using a parameter', () => {
  const sql = sqlOf([col('tblBooks', 'Title'), { field: 'Total: [Price]*[Qty]', show: true, criteria: [] }])
  expect(sql).toBe('SELECT tblBooks.Title, Price*[Qty] AS Total\nFROM tblBooks;')
})

test('access sql: a real field reference is not bracketed', () => {
  const sql = sqlOf([
    { field: 'Dbl: [Price]*2', show: true, criteria: [] },
    col('tblBooks', 'Genre', { criteria: ['[G]'] }),
    col('tblBooks', 'Title', { criteria: ['=Author'] }),
  ])
  expect(sql).toBe(
    'SELECT Price*2 AS Dbl, tblBooks.Genre, tblBooks.Title\nFROM tblBooks\nWHERE (((tblBooks.Genre)=[G]) AND ((tblBooks.Title)=Author));',
  )
})

test('access sql: parameters in the totals HAVING path are bracketed', () => {
  const sql = sqlOf(
    [col('tblBooks', 'Genre', { total: 'GroupBy' }), col('tblBooks', 'Price', { total: 'Sum', criteria: ['>[Floor]'] })],
    { totals: true },
  )
  expect(sql).toContain('HAVING (((Sum(tblBooks.Price))>[Floor]))')
})

// ---- Task 14b fix 2: columnTypes ----
const typesOf = (columns: GridColumn[], extra: Partial<QueryDef> = {}) =>
  compileQuery(query(['tblBooks'], columns, extra), libraryModel).columnTypes
const calc = (field: string, total?: GridColumn['total']): GridColumn => ({ field, show: true, criteria: [], ...(total ? { total } : {}) })

test('columnTypes: a plain field column carries its field type', () => {
  expect(typesOf([col('tblBooks', 'Title'), col('tblBooks', 'Price'), col('tblBooks', 'Published'), col('tblBooks', 'InStock')])).toEqual([
    'ShortText',
    'Currency',
    'DateTime',
    'YesNo',
  ])
})

test('columnTypes: calculated date, date arithmetic and Date()', () => {
  expect(typesOf([calc('A: [Published]+14'), calc('B: [Published]-1'), calc('C: Date()'), calc('D: [Published]-[Published]')])).toEqual([
    'DateTime',
    'DateTime',
    'DateTime',
    'Number',
  ])
})

test('columnTypes: Min and Max of a date are dates; Count and Sum are numbers', () => {
  const t = typesOf(
    [calc('Published', 'Min'), calc('Published', 'Max'), calc('BookID', 'Count'), calc('Price', 'Sum'), calc('Title', 'Max'), calc('Genre', 'GroupBy')],
    { totals: true },
  )
  expect(t).toEqual(['DateTime', 'DateTime', 'Number', 'Number', 'ShortText', 'ShortText'])
})

test('columnTypes: calculated boolean', () => {
  expect(typesOf([calc('Pricey: [Price]>5'), calc('Both: [Price]>5 And [InStock]'), calc('N: Not [InStock]')])).toEqual(['YesNo', 'YesNo', 'YesNo'])
})

test('columnTypes: calculated number is Number, never Currency', () => {
  expect(typesOf([calc('Dbl: [Price]*2'), calc('Y: Year([Published])'), calc('L: Len([Title])')])).toEqual(['Number', 'Number', 'Number'])
})

test('columnTypes: text concatenation', () => {
  expect(typesOf([calc('Who: [Title] & " by " & [Author]'), calc('U: UCase([Title])')])).toEqual(['ShortText', 'ShortText'])
})

test('columnTypes: unknown (a parameter) is null; aligned with columnNames', () => {
  const cq = compileQuery(query(['tblBooks'], [col('tblBooks', 'Title'), calc('Q: [Mystery]')]), libraryModel)
  expect(cq.columnTypes).toEqual(['ShortText', null])
  expect(cq.columnTypes).toHaveLength(cq.columnNames.length)
})
