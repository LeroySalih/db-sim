import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { ParseError } from '../../src/dialect/ast'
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

  test('date arithmetic counts in days', () => {
    const value = (text: string) => db.exec(`select ${emit(text).sql}`).rows[0][0]
    expect(value('#01/02/2026#-30')).toBe('2026-01-02')
    expect(value('#01/02/2026#+30')).toBe('2026-03-03')
    expect(value('30+#01/02/2026#')).toBe('2026-03-03')
    expect(value('#15/01/2026 14:30#+1')).toBe('2026-01-16 14:30:00')
    expect(value('#10/01/2026#-#01/01/2026#')).toBe(9)
    expect(value('Null+1')).toBeNull()
    // Criteria: 1 Feb 2026 - 30 is 2 Jan 2026, so no visible book was published after it.
    expect(countCriteria('tblBooks', 'Published', '>#01/02/2026#-30')).toBe(0)
    expect(countCriteria('tblLoans', 'LoanDate', '>#20/01/2026#-10')).toBe(7) // after 10 Jan 2026
    expect(countWhere('tblLoans', '[DueDate]-[LoanDate] = 14')).toBe(9) // LoanID 5 has a time part
    expect(countCriteria('tblLoans', 'DueDate', '<[LoanDate]+14')).toBe(1) // LoanID 5: 29 Jan before 29 Jan 14:30
    // A parameter compared with a date field is a date.
    expect(countCriteria('tblLoans', 'LoanDate', '>[Start]-10', ['2026-01-20'])).toBe(7)
  })

  test('Date()-30 is thirty days before today', () => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    const pad = (n: number) => String(n).padStart(2, '0')
    const expected = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    expect(db.exec(`select ${emit('Date()-30').sql}`).rows[0][0]).toBe(expected)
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

describe('emitSqlite review fixes', () => {
  const select = (table: string, text: string) => emitSqlite(parseExpression(text), scopeFor(table)).sql

  test('text compares case-insensitively on expressions, not just columns', () => {
    expect(countWhere('tblBooks', 'UCase([Genre]) = "mystery"')).toBe(3)
    expect(countWhere('tblBooks', 'Left([Title],3) = "the"')).toBe(3)
    expect(countWhere('tblMembers', '[FirstName] & " " & [Surname] = "BEN SMITH"')).toBe(1)
    expect(countWhere('tblBooks', 'IIf([Price]>10,"High","Low") = "high"')).toBe(4)
    expect(countWhere('tblBooks', 'UCase([Genre]) Between "m" And "n"')).toBe(3)
    expect(countWhere('tblBooks', 'UCase([Genre]) In ("mystery","travel")')).toBe(4)
    expect(countWhere('tblBooks', 'UCase([Genre]) Not In ("mystery","travel")')).toBe(6)
    const calc = { sql: select('tblMembers', 'UCase([Surname])'), type: 'Calculated' as const }
    const r = emitSqlite(parseCriteria('"smith"'), scopeFor('tblMembers'), calc)
    expect(db.exec(`select count(*) from "tblMembers" where ${r.sql}`).rows[0][0]).toBe(1)
  })

  test('boolean results are -1/0 and match True/Yes', () => {
    expect(countWhere('tblBooks', '([Price]>10) = True')).toBe(4)
    expect(countWhere('tblBooks', '([Price]>10) = Yes')).toBe(4)
    expect(countWhere('tblBooks', '([Price]>10) = False')).toBe(6)
    expect(countWhere('tblBooks', '(Not [Price]>10) = True')).toBe(6)
    expect(countWhere('tblBooks', '([Genre] Like "M*") = True')).toBe(3)
    expect(countWhere('tblBooks', '([Price] Between 7 And 9) = True')).toBe(3)
    expect(countWhere('tblBooks', '([Genre] In ("Mystery")) = True')).toBe(3)
    expect(countWhere('tblMembers', '([Email] Is Null) = True')).toBe(1)
    expect(countWhere('tblBooks', '([Price]>10 And [InStock]) = True')).toBe(3)
    expect(countWhere('tblBooks', '([Price]>10 Or [InStock]) = True')).toBe(8)
    expect(countWhere('tblBooks', '[InStock] = ([Price] < 10)')).toBe(5)
    const calc = { sql: select('tblBooks', '[Price]>10'), type: 'Calculated' as const }
    const r = emitSqlite(parseCriteria('True'), scopeFor('tblBooks'), calc)
    expect(db.exec(`select count(*) from "tblBooks" where ${r.sql}`).rows[0][0]).toBe(4)
    expect(db.exec(`select ${select('tblBooks', '[Price]>10')} from "tblBooks" where "BookID" in (1, 3) order by "BookID"`).rows).toEqual([[0], [-1]])
  })

  test('Null keeps three-valued logic', () => {
    const sql = ['Null > 1', 'Not (Null > 1)', 'Null And True', 'Null Or True', 'Null And False'].map((t) => select('tblBooks', t))
    expect(db.exec(`select ${sql.join(', ')}`).rows).toEqual([[null, null, null, -1, 0]])
    expect(countWhere('tblMembers', 'Not ([Email] Like "*school*")')).toBe(0)
  })

  test('& is Null only when both sides are Null', () => {
    const sql = ['Null & Null', '"a" & Null', 'Null & "b"'].map((t) => select('tblBooks', t))
    expect(db.exec(`select ${sql.join(', ')}`).rows).toEqual([[null, 'a', 'b']])
    expect(db.exec(`select ${select('tblMembers', '[Email] & [Email]')} from "tblMembers" where "MemberID" = 4`).rows).toEqual([[null]])
    expect(db.exec(`select ${select('tblMembers', '[Email] & [FirstName]')} from "tblMembers" where "MemberID" = 4`).rows).toEqual([['Priya']])
  })

  test('numeric strings must be plain decimals', () => {
    for (const bad of ['"0x10"', '"1e3"', '"Infinity"', '""', '"5."']) {
      expect(() => emitCriteria(bad, priceSubject)).toThrow('Data type mismatch in criteria expression.')
    }
    expect(countCriteria('tblBooks', 'Price', '" 12 "')).toBe(1)
    expect(countCriteria('tblBooks', 'Price', '>"-2.5"')).toBe(10)
  })

  test('wrong number of arguments', () => {
    expect(() => emit('Left([Title])')).toThrow("Wrong number of arguments used with function in query expression 'Left(Title)'.")
    expect(() => emit('iif([Price]>1,2)')).toThrow("Wrong number of arguments used with function in query expression 'IIf(Price>1,2)'.")
    expect(() => emit('Date(1)')).toThrow(AccessError)
  })
})

describe('aggregate functions (only with aggregates: true)', () => {
  const agg = (text: string) =>
    emitSqlite(parseExpression(text, { aggregates: true }), scopeFor('tblBooks'), undefined, undefined, { aggregates: true })
  const total = (text: string, table = 'tblBooks') => {
    const { sql } = emitSqlite(parseExpression(text, { aggregates: true }), scopeFor(table), undefined, undefined, { aggregates: true })
    return db.exec(`select ${sql} from "${table}"`).rows[0][0]
  }

  test('Count(*) parses only when aggregates are allowed', () => {
    expect(parseExpression('Count(*)', { aggregates: true })).toEqual({ k: 'call', name: 'Count', args: [{ k: 'star' }] })
    expect(() => parseExpression('Count(*)')).toThrow(ParseError)
    expect(() => parseExpression('Sum(*)', { aggregates: true })).toThrow(ParseError)
  })

  test('Sum, Avg, Count, Min and Max run as SQL aggregates', () => {
    expect(total('Count(*)')).toBe(10)
    expect(total('count([Price])')).toBe(10)
    expect(total('Sum([Price])')).toBe(db.exec('select sum("Price") from "tblBooks"').rows[0][0])
    expect(total('Avg([Price])')).toBe(db.exec('select avg("Price") from "tblBooks"').rows[0][0])
    expect(total('Min([Published])')).toBe('2012-05-05')
    expect(total('Max([Published])')).toBe('2024-04-18')
    expect(total('Count([Email])', 'tblMembers')).toBe(9)
    expect(total('Sum([Price]) * 2 & ""')).toBe(String((db.exec('select sum("Price") from "tblBooks"').rows[0][0] as number) * 2))
  })

  test('Max of a date is a date in date arithmetic', () => {
    expect(total('Max([Published]) + 1')).toBe('2024-04-19')
  })

  test('nested aggregates are refused', () => {
    expect(() => agg('Sum(Sum([Price]))')).toThrow('Cannot have aggregate function in expression (Sum(Sum(Price))).')
    expect(() => agg('Sum(Sum([Price]))')).toThrow(AccessError)
  })

  test('wrong number of arguments to an aggregate', () => {
    expect(() => agg('Sum([Price], 2)')).toThrow("Wrong number of arguments used with function in query expression 'Sum(Price,2)'.")
    expect(() => agg('Count()')).toThrow(AccessError)
  })

  test('without the option they stay undefined functions (existing message)', () => {
    for (const name of ['Sum', 'Avg', 'Count', 'Min', 'Max']) {
      expect(() => emit(`${name}([Price])`)).toThrow(`Undefined function '${name}' in expression.`)
    }
    expect(() => emitSqlite(parseExpression('Count(*)', { aggregates: true }), scopeFor('tblBooks'))).toThrow(
      "Undefined function 'Count' in expression.",
    )
  })
})
