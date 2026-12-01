import { describe, expect, test } from 'vitest'
import { autocorrectCriteria } from '../../src/dialect/autocorrect'

describe('autocorrectCriteria', () => {
  test('bare word on a text field is quoted', () => {
    expect(autocorrectCriteria('smith', 'ShortText')).toBe('"smith"')
    expect(autocorrectCriteria('  Smith  ', 'LongText')).toBe('"Smith"')
    expect(autocorrectCriteria('Sci-Fi', 'ShortText')).toBe('"Sci-Fi"')
    expect(autocorrectCriteria("O'Neill", 'ShortText')).toBe('"O\'Neill"')
    expect(autocorrectCriteria('Ellis Grant', 'ShortText')).toBe('"Ellis Grant"')
  })

  test('wildcards without an operator become Like', () => {
    expect(autocorrectCriteria('S*', 'ShortText')).toBe('Like "S*"')
    expect(autocorrectCriteria('"S*"', 'ShortText')).toBe('Like "S*"')
    expect(autocorrectCriteria('Sm?th', 'ShortText')).toBe('Like "Sm?th"')
    expect(autocorrectCriteria('*son', null)).toBe('Like "*son"')
  })

  test('explicit = with a wildcard is left alone', () => {
    expect(autocorrectCriteria('="S*"', 'ShortText')).toBe('="S*"')
  })

  test('date-shaped value on a DateTime field gets # delimiters', () => {
    expect(autocorrectCriteria('01/02/2026', 'DateTime')).toBe('#01/02/2026#')
    expect(autocorrectCriteria('#01/02/2026#', 'DateTime')).toBe('#01/02/2026#')
  })

  test('date-shaped operands after operators, in Between and In get # delimiters on DateTime', () => {
    expect(autocorrectCriteria('<=15/01/2026', 'DateTime')).toBe('<=#15/01/2026#')
    expect(autocorrectCriteria('>1/2/2026', 'DateTime')).toBe('>#1/2/2026#')
    expect(autocorrectCriteria('Between 01/01/2026 And 31/01/2026', 'DateTime')).toBe('Between #01/01/2026# And #31/01/2026#')
    expect(autocorrectCriteria('>=01/02/2026 And <01/03/2026', 'DateTime')).toBe('>=#01/02/2026# And <#01/03/2026#')
    expect(autocorrectCriteria('In (01/02/2026, 03/02/2026)', 'DateTime')).toBe('In (#01/02/2026#, #03/02/2026#)')
  })

  test('date operand wrapping leaves invalid dates, delimited text and other types alone', () => {
    expect(autocorrectCriteria('<=31/02/2026', 'DateTime')).toBe('<=31/02/2026')
    expect(autocorrectCriteria('<=#15/01/2026#', 'DateTime')).toBe('<=#15/01/2026#')
    expect(autocorrectCriteria('<="15/01/2026"', 'DateTime')).toBe('<="15/01/2026"')
    expect(autocorrectCriteria('<=15/01/2026', 'Number')).toBe('<=15/01/2026')
    expect(autocorrectCriteria('<=15/01/2026', null)).toBe('<=15/01/2026')
  })

  test('Not with a bare word quotes the word', () => {
    expect(autocorrectCriteria('Not smith', 'ShortText')).toBe('Not "smith"')
    expect(autocorrectCriteria('not Smith', 'ShortText')).toBe('not "Smith"')
  })

  test('anything else is unchanged', () => {
    expect(autocorrectCriteria('>5', 'Number')).toBe('>5')
    expect(autocorrectCriteria('', 'ShortText')).toBe('')
    expect(autocorrectCriteria('smith', 'Number')).toBe('smith') // not a text field
    expect(autocorrectCriteria('smith', null)).toBe('smith')
    expect(autocorrectCriteria('Smith Or Jones', 'ShortText')).toBe('Smith Or Jones')
    expect(autocorrectCriteria('Null', 'ShortText')).toBe('Null')
    expect(autocorrectCriteria('Is Null', 'ShortText')).toBe('Is Null')
    expect(autocorrectCriteria('Yes', 'YesNo')).toBe('Yes')
    expect(autocorrectCriteria('[Enter surname]', 'ShortText')).toBe('[Enter surname]')
    expect(autocorrectCriteria('Like "S*"', 'ShortText')).toBe('Like "S*"')
    expect(autocorrectCriteria('5*2', 'Number')).toBe('5*2')
    expect(autocorrectCriteria('01/02/2026', 'ShortText')).toBe('01/02/2026')
    expect(autocorrectCriteria('Date()', 'DateTime')).toBe('Date()')
    expect(autocorrectCriteria('"Smith"', 'ShortText')).toBe('"Smith"')
  })
})
