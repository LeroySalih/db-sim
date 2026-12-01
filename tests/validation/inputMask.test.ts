import { expect, test } from 'vitest'
import { matchInputMask } from '../../src/validation/inputMask'

test('00000 accepts five digits and rejects a letter', () => {
  expect(matchInputMask('00000', '12345')).toEqual({ ok: true, stored: '12345' })
  expect(matchInputMask('00000', '12a45')).toEqual({ ok: false })
  expect(matchInputMask('00000', '1234')).toEqual({ ok: false })
  expect(matchInputMask('00000', '123456')).toEqual({ ok: false })
})

test('> and < change the case of following characters', () => {
  expect(matchInputMask('>L<??????', 'smith')).toEqual({ ok: true, stored: 'Smith' })
  expect(matchInputMask('>L<??????', 'SMITH')).toEqual({ ok: true, stored: 'Smith' })
  expect(matchInputMask('>L<??????', '5mith')).toEqual({ ok: false })
})

test('optional positions may be left out only at the end', () => {
  expect(matchInputMask('LL99', 'AB')).toEqual({ ok: true, stored: 'AB' })
  expect(matchInputMask('LL99', 'AB1')).toEqual({ ok: true, stored: 'AB1' })
  expect(matchInputMask('99LL', 'AB')).toEqual({ ok: false })
})

test('A/a letter or digit, &/C any character', () => {
  expect(matchInputMask('AAa', 'a1')).toEqual({ ok: true, stored: 'a1' })
  expect(matchInputMask('AA', 'a-')).toEqual({ ok: false })
  expect(matchInputMask('&C', '-')).toEqual({ ok: true, stored: '-' })
  expect(matchInputMask('&', '')).toEqual({ ok: false })
})

test('literals are not stored; typed literals are accepted', () => {
  expect(matchInputMask('00/00', '1234')).toEqual({ ok: true, stored: '1234' })
  expect(matchInputMask('00/00', '12/34')).toEqual({ ok: true, stored: '1234' })
  expect(matchInputMask('\\A00', 'A12')).toEqual({ ok: true, stored: '12' })
  expect(matchInputMask('00-00;0;_', '12-34')).toEqual({ ok: true, stored: '12-34' })
})
