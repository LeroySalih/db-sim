import { afterEach, beforeEach, expect, test } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import type { Field } from '../../src/model/types'
import { validateValue } from '../../src/validation/value'
import { libraryModel, visibleData } from '../fixtures/library'

let db: AccessDb
beforeEach(async () => {
  db = await AccessDb.create(libraryModel, visibleData)
})
afterEach(() => db.close())

const INVALID = "The value you entered isn't valid for this field."
const price: Field = { name: 'Price', type: 'Currency', validationRule: '>0', validationText: 'Price must be positive' }

test('validation rule with validation text', () => {
  expect(validateValue(db, price, '-1')).toEqual({ ok: false, message: 'Price must be positive' })
  expect(validateValue(db, price, '5')).toEqual({ ok: true, value: 5 })
  expect(validateValue(db, price, '')).toEqual({ ok: true, value: null })
})

test('rule >=1 rejects 0', () => {
  const f: Field = { ...price, validationRule: '>=1' }
  expect(validateValue(db, f, '0')).toEqual({ ok: false, message: 'Price must be positive' })
  expect(validateValue(db, f, '1')).toEqual({ ok: true, value: 1 })
})

test('rule without validation text uses the Access default message', () => {
  const f: Field = { name: 'Genre', type: 'ShortText', validationRule: 'In ("Mystery","Sci-Fi")' }
  expect(validateValue(db, f, 'mystery')).toEqual({ ok: true, value: 'mystery' })
  expect(validateValue(db, f, 'Travel')).toEqual({
    ok: false,
    message:
      `One or more values are prohibited by the validation rule 'In ("Mystery","Sci-Fi")' set for 'Genre'. Enter a value that the expression for this field can accept.`,
  })
})

test('rule referring to another field or not parsing fails with the default message', () => {
  const other: Field = { name: 'Price', type: 'Currency', validationRule: '>[Cost]' }
  expect(validateValue(db, other, '5')).toMatchObject({ ok: false, message: expect.stringContaining("validation rule '>[Cost]'") })
  const broken: Field = { name: 'Price', type: 'Currency', validationRule: '>>' }
  expect(validateValue(db, broken, '5')).toMatchObject({ ok: false, message: expect.stringContaining("validation rule '>>'") })
})

test('date rule and invalid dates', () => {
  const f: Field = { name: 'Published', type: 'DateTime', validationRule: '>=#01/01/2000#' }
  expect(validateValue(db, f, '31/02/2026')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, f, '05/03/2026')).toEqual({ ok: true, value: '2026-03-05' })
  expect(validateValue(db, f, '31/12/1999')).toMatchObject({ ok: false })
})

test('required field', () => {
  const f: Field = { name: 'Surname', type: 'ShortText', required: true }
  expect(validateValue(db, f, '')).toEqual({ ok: false, message: "You must enter a value in the 'Surname' field." })
  expect(validateValue(db, f, '   ')).toEqual({ ok: false, message: "You must enter a value in the 'Surname' field." })
})

test('yes/no conversion', () => {
  const f: Field = { name: 'InStock', type: 'YesNo' }
  for (const t of ['Yes', 'true', 'ON', '-1']) expect(validateValue(db, f, t)).toEqual({ ok: true, value: true })
  for (const t of ['No', 'False', 'off', '0']) expect(validateValue(db, f, t)).toEqual({ ok: true, value: false })
  expect(validateValue(db, f, 'maybe')).toEqual({ ok: false, message: INVALID })
})

test('a blank Yes/No is No, never Null (Access stores 0 for an untouched box)', () => {
  expect(validateValue(db, { name: 'InStock', type: 'YesNo' }, '')).toEqual({ ok: true, value: false })
  expect(validateValue(db, { name: 'InStock', type: 'YesNo', required: true }, '  ')).toEqual({ ok: true, value: false })
})

test('a blank Yes/No is checked against the validation rule as No', () => {
  const f: Field = { name: 'Agreed', type: 'YesNo', validationRule: '=Yes', validationText: 'Tick the box.' }
  expect(validateValue(db, f, '')).toEqual({ ok: false, message: 'Tick the box.' })
  expect(validateValue(db, { ...f, validationRule: '=No' }, '')).toEqual({ ok: true, value: false })
})

test('number sizes round and range-check', () => {
  const byte: Field = { name: 'B', type: 'Number', fieldSize: 'Byte' }
  expect(validateValue(db, byte, '256')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, byte, '-1')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, byte, '2.5')).toEqual({ ok: true, value: 2 })
  expect(validateValue(db, byte, '3.5')).toEqual({ ok: true, value: 4 })
  const int: Field = { name: 'I', type: 'Number', fieldSize: 'Integer' }
  expect(validateValue(db, int, '32768')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, int, '-32768')).toEqual({ ok: true, value: -32768 })
  const long: Field = { name: 'L', type: 'Number' }
  expect(validateValue(db, long, '2147483648')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, long, ' 12 ')).toEqual({ ok: true, value: 12 })
  expect(validateValue(db, long, '1e3')).toEqual({ ok: false, message: INVALID })
  expect(validateValue(db, long, 'abc')).toEqual({ ok: false, message: INVALID })
  const dbl: Field = { name: 'D', type: 'Number', fieldSize: 'Double' }
  expect(validateValue(db, dbl, '2.75')).toEqual({ ok: true, value: 2.75 })
  const cur: Field = { name: 'C', type: 'Currency' }
  expect(validateValue(db, cur, '1.234567')).toEqual({ ok: true, value: 1.2346 })
})

test('AutoNumber cannot be typed into', () => {
  expect(validateValue(db, { name: 'BookID', type: 'AutoNumber' }, '5')).toEqual({ ok: false, message: INVALID })
})

test('text over field size is invalid', () => {
  const f: Field = { name: 'Genre', type: 'ShortText', fieldSize: 5 }
  expect(validateValue(db, f, 'abcde')).toEqual({ ok: true, value: 'abcde' })
  expect(validateValue(db, f, 'abcdef')).toEqual({ ok: false, message: INVALID })
})

test('input mask', () => {
  const f: Field = { name: 'Surname', type: 'ShortText', inputMask: '>L<??????' }
  expect(validateValue(db, f, 'smith')).toEqual({ ok: true, value: 'Smith' })
  expect(validateValue(db, f, '5mith')).toEqual({
    ok: false,
    message: "The value you entered isn't appropriate for the input mask '>L<??????' specified for this field.",
  })
})

test('field size is checked on the stored value, after the input mask strips its literals', () => {
  const f: Field = { name: 'Code', type: 'ShortText', fieldSize: 4, inputMask: '00/00' }
  expect(validateValue(db, f, '12/34')).toEqual({ ok: true, value: '1234' })
  const tooBig: Field = { ...f, inputMask: '00/00;0' } // literals stored: 5 characters
  expect(validateValue(db, tooBig, '12/34')).toEqual({ ok: false, message: INVALID })
})
