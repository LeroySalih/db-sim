import { describe, expect, test } from 'vitest'
import { ParseError, type Expr } from '../../src/dialect/ast'
import { parseCriteria, parseExpression } from '../../src/dialect/parser'

const subject: Expr = { k: 'subject' }
const num = (v: number): Expr => ({ k: 'num', v })
const str = (v: string): Expr => ({ k: 'str', v })
const ref = (name: string, table?: string): Expr => (table ? { k: 'ref', table, name } : { k: 'ref', name })
const bin = (op: Extract<Expr, { k: 'bin' }>['op'], l: Expr, r: Expr): Expr => ({ k: 'bin', op, l, r })

describe('parseCriteria', () => {
  test('leading comparison applies to the subject', () => {
    expect(parseCriteria('>5')).toEqual(bin('>', subject, num(5)))
  })

  test('And between clauses gives each its own subject', () => {
    expect(parseCriteria('>5 And <10')).toEqual(bin('And', bin('>', subject, num(5)), bin('<', subject, num(10))))
  })

  test('Between', () => {
    expect(parseCriteria('Between 10 And 20')).toEqual({ k: 'between', e: subject, lo: num(10), hi: num(20), not: false })
  })

  test('Like', () => {
    expect(parseCriteria('Like "S*"')).toEqual({ k: 'like', e: subject, pattern: str('S*'), not: false })
  })

  test('Not with a value implies =', () => {
    expect(parseCriteria('Not "Smith"')).toEqual({ k: 'unary', op: 'Not', e: bin('=', subject, str('Smith')) })
  })

  test('In', () => {
    expect(parseCriteria('In ("A","B")')).toEqual({ k: 'in', e: subject, list: [str('A'), str('B')], not: false })
  })

  test('Is Not Null', () => {
    expect(parseCriteria('Is Not Null')).toEqual({ k: 'isnull', e: subject, not: true })
    expect(parseCriteria('is null')).toEqual({ k: 'isnull', e: subject, not: false })
  })

  test('bare date literal implies =', () => {
    expect(parseCriteria('#01/02/2026#')).toEqual(bin('=', subject, { k: 'date', iso: '2026-02-01' }))
  })

  test('bare values joined by Or each imply =', () => {
    expect(parseCriteria('"A" Or "B"')).toEqual(bin('Or', bin('=', subject, str('A')), bin('=', subject, str('B'))))
  })

  test('Like clauses joined by Or', () => {
    expect(parseCriteria('Like "S*" Or Like "T*"')).toEqual(
      bin('Or', { k: 'like', e: subject, pattern: str('S*'), not: false }, { k: 'like', e: subject, pattern: str('T*'), not: false }),
    )
  })

  test('the And inside Between belongs to Between', () => {
    expect(parseCriteria('Between 1 And 5 Or >10')).toEqual(
      bin('Or', { k: 'between', e: subject, lo: num(1), hi: num(5), not: false }, bin('>', subject, num(10))),
    )
  })

  test('Not Like, Not In, Not Between', () => {
    expect(parseCriteria('Not Like "S*"')).toEqual({ k: 'like', e: subject, pattern: str('S*'), not: true })
    expect(parseCriteria('NOT IN (1, 2)')).toEqual({ k: 'in', e: subject, list: [num(1), num(2)], not: true })
    expect(parseCriteria('Not Between 1 And 2')).toEqual({ k: 'between', e: subject, lo: num(1), hi: num(2), not: true })
  })

  test('bare expression implies =', () => {
    expect(parseCriteria('[Price]*2')).toEqual(bin('=', subject, bin('*', ref('Price'), num(2))))
  })

  test('keywords are case-insensitive and Yes/No are booleans', () => {
    expect(parseCriteria('yes')).toEqual(bin('=', subject, { k: 'bool', v: true }))
    expect(parseCriteria('>=5 AND <>7')).toEqual(bin('And', bin('>=', subject, num(5)), bin('<>', subject, num(7))))
  })

  test('invalid date throws ParseError', () => {
    expect(() => parseCriteria('#31/02/2026#')).toThrow(ParseError)
  })

  test('missing operand throws ParseError', () => {
    expect(() => parseCriteria('>')).toThrow(ParseError)
  })
})

describe('parseExpression', () => {
  test('multiplication of fields', () => {
    expect(parseExpression('[Price]*[Qty]')).toEqual(bin('*', ref('Price'), ref('Qty')))
  })

  test('string concatenation with a table-qualified field', () => {
    expect(parseExpression('[tblBooks].[Title] & " (" & [Author] & ")"')).toEqual(
      bin('&', bin('&', bin('&', ref('Title', 'tblBooks'), str(' (')), ref('Author')), str(')')),
    )
  })

  test('function call', () => {
    expect(parseExpression('IIf([Price]>10,"High","Low")')).toEqual({
      k: 'call',
      name: 'IIf',
      args: [bin('>', ref('Price'), num(10)), str('High'), str('Low')],
    })
  })

  test('precedence: * over +, + over &, & over comparison, unary minus', () => {
    expect(parseExpression('1+2*3')).toEqual(bin('+', num(1), bin('*', num(2), num(3))))
    expect(parseExpression('-[A]+1 & "x" = "y"')).toEqual(
      bin('=', bin('&', bin('+', { k: 'unary', op: '-', e: ref('A') }, num(1)), str('x')), str('y')),
    )
    expect(parseExpression('Not [A] Or [B] And [C]')).toEqual(
      bin('Or', { k: 'unary', op: 'Not', e: ref('A') }, bin('And', ref('B'), ref('C'))),
    )
  })

  test('literals: escaped quotes, decimals, null, bare identifiers', () => {
    expect(parseExpression('"say ""hi"""')).toEqual(str('say "hi"'))
    expect(parseExpression("'it''s'")).toEqual(str("it's"))
    expect(parseExpression('3.5')).toEqual(num(3.5))
    expect(parseExpression('Null')).toEqual({ k: 'null' })
    expect(parseExpression('Price_2')).toEqual(ref('Price_2'))
    expect(parseExpression('Date()')).toEqual({ k: 'call', name: 'Date', args: [] })
  })

  test('postfix Is / Like / Between / In on an expression', () => {
    expect(parseExpression('[A] Is Null')).toEqual({ k: 'isnull', e: ref('A'), not: false })
    expect(parseExpression('[A] Not Like "x*"')).toEqual({ k: 'like', e: ref('A'), pattern: str('x*'), not: true })
    expect(parseExpression('[A] Between 1 And 2 And [B]')).toEqual(
      bin('And', { k: 'between', e: ref('A'), lo: num(1), hi: num(2), not: false }, ref('B')),
    )
  })

  test('errors carry a position', () => {
    try {
      parseExpression('[A] + ')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError)
      expect((e as ParseError).pos).toBe(6)
    }
    expect(() => parseExpression('"unterminated')).toThrow(ParseError)
    expect(() => parseExpression('[A] [B]')).toThrow(ParseError)
    expect(() => parseExpression('(1')).toThrow(ParseError)
  })
})
