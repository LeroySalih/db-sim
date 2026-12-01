import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { parseCriteria, parseExpression } from '../../src/dialect/parser'
import { AccessError, emitSqlite, type Scope } from '../../src/dialect/toSqlite'
import { AccessDb } from '../../src/engine/database'
import type { DataType } from '../../src/model/types'
import { libraryModel, visibleData } from '../fixtures/library'

let db: AccessDb
beforeAll(async () => {
  db = await AccessDb.create(libraryModel, visibleData)
})
afterAll(() => db.close())

/** Resolves fields of one table (case-insensitive), as a single-source query would. */
const scopeFor = (table: string): Scope => ({
  resolve(ref) {
    if (ref.table && ref.table.toLowerCase() !== table.toLowerCase()) return null
    const t = libraryModel.tables.find((x) => x.name === table)!
    const f = t.fields.find((x) => x.name.toLowerCase() === ref.name.toLowerCase())
    return f ? { sql: `"${table}"."${f.name}"`, type: f.type } : null
  },
})

const subjectOf = (table: string, field: string): { sql: string; type: DataType } => {
  const f = libraryModel.tables.find((x) => x.name === table)!.fields.find((x) => x.name === field)!
  return { sql: `"${table}"."${field}"`, type: f.type }
}

const priceSubject = subjectOf('tblBooks', 'Price')

/** Counts rows of `table` matching a criteria cell on `field`. */
const countCriteria = (table: string, field: string, cell: string, params: (string | number)[] = []) => {
  const { sql } = emitSqlite(parseCriteria(cell), scopeFor(table), subjectOf(table, field))
  return db.exec(`select count(*) from "${table}" where ${sql}`, params).rows[0][0]
}

/** Counts rows of `table` where an expression is true. */
const countWhere = (table: string, text: string) => {
  const { sql } = emitSqlite(parseExpression(text), scopeFor(table))
  return db.exec(`select count(*) from "${table}" where ${sql}`).rows[0][0]
}

const emit = (text: string) => emitSqlite(parseExpression(text), scopeFor('tblBooks'))
const emitCriteria = (cell: string, subject: { sql: string; type: DataType | 'Calculated' }) =>
  emitSqlite(parseCriteria(cell), scopeFor('tblBooks'), subject)

describe('emitSqlite against the library database', () => {
  test('like is case-insensitive', () => {
    expect(countCriteria('tblMembers', 'Surname', 'Like "s*"')).toBe(2) // Smith, Shah
    expect(countCriteria('tblMembers', 'Surname', 'Not Like "s*"')).toBe(8)
  })

  test('numeric comparisons and Between', () => {
    expect(countCriteria('tblBooks', 'Price', '>10')).toBe(4)
    expect(countCriteria('tblBooks', 'Price', 'Between 7 And 9')).toBe(3)
    expect(countCriteria('tblBooks', 'Price', 'Not Between 7 And 9')).toBe(7)
    expect(countCriteria('tblBooks', 'Price', '>5 And <8')).toBe(4) // 7.99 6.99 5.99 7.5
  })

  test('text equality, In, Or, Not', () => {
    expect(countCriteria('tblMembers', 'Surname', '"smith"')).toBe(1)
    expect(countCriteria('tblMembers', 'Surname', 'Not "Smith"')).toBe(9)
    expect(countCriteria('tblBooks', 'Genre', 'In ("Mystery","Travel")')).toBe(4)
    expect(countCriteria('tblBooks', 'Genre', 'Not In ("Mystery","Travel")')).toBe(6)
    expect(countCriteria('tblBooks', 'Genre', '"Mystery" Or "Sci-Fi"')).toBe(5)
  })

  test('dates are UK order and compared as ISO text', () => {
    expect(countCriteria('tblLoans', 'LoanDate', '#10/01/2026#')).toBe(1)
    expect(countCriteria('tblLoans', 'LoanDate', '>=#01/02/2026#')).toBe(4)
    expect(countCriteria('tblLoans', 'LoanDate', '>="01/02/2026"')).toBe(4) // date-looking string converted
  })

  test('Is Null and Yes/No', () => {
    expect(countCriteria('tblMembers', 'Email', 'Is Null')).toBe(1)
    expect(countCriteria('tblMembers', 'Email', 'Is Not Null')).toBe(9)
    expect(countCriteria('tblBooks', 'InStock', 'Yes')).toBe(7)
    expect(countCriteria('tblBooks', 'InStock', 'False')).toBe(3)
  })

  test('functions map to ACC_* UDFs', () => {
    expect(countWhere('tblBooks', 'Year([Published]) > 2020')).toBe(4)
    expect(countWhere('tblBooks', 'Left([Title],3) = "The"')).toBe(3)
    expect(countWhere('tblBooks', 'Len([Genre]) = 6')).toBe(3)
    expect(countWhere('tblBooks', 'Round([Price],0) = 8')).toBe(3)
    expect(countWhere('tblBooks', 'Round([Price]) = 8')).toBe(3)
    expect(countWhere('tblBooks', 'UCase([Genre]) = "MYSTERY"')).toBe(3)
    expect(countWhere('tblMembers', 'Right(LCase([Surname]),3) = "ith"')).toBe(1)
    expect(countWhere('tblLoans', 'Month([LoanDate]) = 2 And Day([LoanDate]) < 3')).toBe(2)
    expect(countWhere('tblLoans', '[LoanDate] < Date()')).toBe(10)
    expect(countWhere('tblLoans', '[LoanDate] < Now()')).toBe(10)
  })

  test('IIf, concatenation and division', () => {
    expect(countWhere('tblBooks', 'IIf([Price]>10,"High","Low") = "High"')).toBe(4)
    expect(countWhere('tblMembers', '[FirstName] & " " & [Surname] Like "*Shah"')).toBe(1)
    expect(countWhere('tblBooks', '[Price]/2 > 6')).toBe(2)
    expect(countWhere('tblBooks', '-[Price] < -13')).toBe(2)
    expect(db.exec(`select ${emit('5/2').sql}, ${emit('Null & "x"').sql}`).rows).toEqual([[2.5, 'x']])
  })

  test('parameter becomes ?', () => {
    const r = emitSqlite(parseCriteria('[Enter surname] Or [enter SURNAME] Or [Second]'), scopeFor('tblMembers'), subjectOf('tblMembers', 'Surname'))
    expect(r.params).toEqual(['Enter surname', 'Second'])
    expect(r.sql.match(/\?1/g)).toHaveLength(2)
    expect(r.sql).toContain('?2')
    expect(db.exec(`select count(*) from "tblMembers" where ${r.sql}`, ['smith', 'Jones']).rows[0][0]).toBe(2)
    expect(countCriteria('tblMembers', 'Surname', '[Enter surname]', ['shah'])).toBe(1)
  })

  test('undefined function', () => {
    expect(() => emit('Foo([Price])')).toThrow("Undefined function 'Foo' in expression.")
    expect(() => emit('Foo([Price])')).toThrow(AccessError)
  })

  test('type mismatch', () => {
    expect(() => emitCriteria('"abc"', priceSubject)).toThrow('Data type mismatch in criteria expression.')
    expect(() => emitCriteria('"abc"', subjectOf('tblBooks', 'BookID'))).toThrow(AccessError)
    expect(() => emitCriteria('Between "a" And 5', priceSubject)).toThrow('Data type mismatch in criteria expression.')
    expect(() => emitCriteria('In (1,"x")', priceSubject)).toThrow('Data type mismatch in criteria expression.')
    expect(() => emitCriteria('"next week"', subjectOf('tblBooks', 'Published'))).toThrow('Data type mismatch in criteria expression.')
    expect(() => emit('[Price] = "abc"')).toThrow('Data type mismatch in criteria expression.')
  })

  test('numeric string on number field ok', () => {
    expect(() => emitCriteria('"5"', priceSubject)).not.toThrow()
    expect(countCriteria('tblBooks', 'Price', '"12"')).toBe(1)
    expect(countCriteria('tblBooks', 'Price', '>"10"')).toBe(4)
  })

  test('calculated subjects and text fields are not type checked', () => {
    expect(() => emitCriteria('"abc"', { sql: '1', type: 'Calculated' })).not.toThrow()
    expect(() => emitCriteria('5', subjectOf('tblBooks', 'Title'))).not.toThrow()
  })

  test('subject is inserted verbatim; missing subject throws', () => {
    expect(emitCriteria('>5', { sql: '$subject', type: 'Number' }).sql).toContain('$subject')
    expect(() => emitSqlite(parseCriteria('>5'), scopeFor('tblBooks'))).toThrow()
  })

  test('the shared subject node is not mutated', () => {
    const e = parseCriteria('>"5" And <"10"')
    const before = JSON.stringify(e)
    emitSqlite(e, scopeFor('tblBooks'), priceSubject)
    expect(JSON.stringify(e)).toBe(before)
  })
})
