import { describe, expect, test } from 'vitest'
import { parseCriteria, parseExpression } from '../../src/dialect/parser'
import { emitAccessSql } from '../../src/dialect/toAccessSql'

const crit = (cell: string, subject = 'tblBooks.Price') => emitAccessSql(parseCriteria(cell), subject)
const expr = (text: string) => emitAccessSql(parseExpression(text))

describe('emitAccessSql', () => {
  test('dates show in US order', () => {
    expect(emitAccessSql(parseCriteria('#01/02/2026#'), '[tblLoans].[LoanDate]')).toBe('[tblLoans].[LoanDate]=#2/1/2026#')
  })

  test('comparisons, And/Or, Between, Like, In, Is Null', () => {
    expect(crit('>5 And <10')).toBe('tblBooks.Price>5 And tblBooks.Price<10')
    expect(crit('Between 10 And 20')).toBe('tblBooks.Price Between 10 And 20')
    expect(crit('like "s*"', 'tblMembers.Surname')).toBe('tblMembers.Surname Like "s*"')
    expect(crit('Not Like "s*"', 'tblMembers.Surname')).toBe('tblMembers.Surname Not Like "s*"')
    expect(crit('"Mystery" Or "Travel"', 'Genre')).toBe('Genre="Mystery" Or Genre="Travel"')
    expect(crit('In ("a","b")', 'Genre')).toBe('Genre In ("a","b")')
    expect(crit('is null', 'Email')).toBe('Email Is Null')
    expect(crit('is not null', 'Email')).toBe('Email Is Not Null')
    expect(crit('Not "Smith"', 'Surname')).toBe('Not Surname="Smith"')
    expect(crit('yes', 'InStock')).toBe('InStock=True')
  })

  test('names are bracketed only when needed', () => {
    expect(expr('[tblBooks].[Price]*2')).toBe('tblBooks.Price*2')
    expect(expr('[Enter surname]')).toBe('[Enter surname]')
    expect(expr('[My Table].[Due Date]')).toBe('[My Table].[Due Date]')
  })

  test('strings escape quotes; concatenation and functions', () => {
    expect(expr('[FirstName] & " " & [Surname]')).toBe('FirstName & " " & Surname')
    expect(expr('"say ""hi"""')).toBe('"say ""hi"""')
    expect(expr('year([Published])')).toBe('Year(Published)')
    expect(expr('iif([Price]>10,"High","Low")')).toBe('IIf(Price>10,"High","Low")')
  })

  test('parentheses preserve precedence', () => {
    expect(expr('([Price]+1)*2')).toBe('(Price+1)*2')
    expect(expr('[Price]+1*2')).toBe('Price+1*2')
    expect(expr('10-(3-2)')).toBe('10-(3-2)')
    expect(expr('-[Price]')).toBe('-Price')
    expect(expr('([A]>1 Or [B]>1) And [C]=1')).toBe('(A>1 Or B>1) And C=1')
  })

  test('subject without subjectText is a programming error', () => {
    expect(() => emitAccessSql(parseCriteria('>5'))).toThrow()
  })
})
