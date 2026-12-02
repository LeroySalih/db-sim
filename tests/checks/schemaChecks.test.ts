import { expect, test } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { Check, CheckResult, PupilState } from '../../src/checks/types'
import type { CellValue, DatabaseModel } from '../../src/model/types'
import { libraryModel, visibleData } from '../fixtures/library'

const pupil = (model: DatabaseModel = libraryModel, data = visibleData): PupilState => ({
  model: structuredClone(model),
  data: structuredClone(data),
})

async function one(check: Check, state: PupilState = pupil()): Promise<CheckResult> {
  const [r] = await runChecks([check], state)
  return r
}

function withField(table: string, field: string, change: Record<string, unknown>): DatabaseModel {
  const m = structuredClone(libraryModel)
  const f = m.tables.find((t) => t.name === table)!.fields.find((x) => x.name === field)!
  Object.assign(f, change)
  return m
}

// tableExists

test('tableExists passes, matching names case-insensitively', async () => {
  const m = structuredClone(libraryModel)
  m.tables[1].name = 'TBLMEMBERS'
  m.relationships = []
  const r = await one({ id: 't', kind: 'tableExists', table: 'tblMembers' }, pupil(m, {}))
  expect(r).toEqual({ checkId: 't', status: 'pass', message: expect.any(String), misconceptions: [] })
})

test('tableExists fails for a missing table', async () => {
  const r = await one({ id: 't', kind: 'tableExists', table: 'tblStaff' })
  expect(r.status).toBe('fail')
  expect(r.message).toBe("There's no table called 'tblStaff'.")
})

test('failMessage replaces the message of a failing check', async () => {
  const r = await one({ id: 't', kind: 'tableExists', table: 'tblStaff', failMessage: 'Create tblStaff first.' })
  expect(r).toMatchObject({ status: 'fail', message: 'Create tblStaff first.' })
})

// field

test('field passes when the given properties match', async () => {
  const r = await one({ id: 'f', kind: 'field', table: 'tblmembers', field: 'email', expect: { type: 'ShortText', fieldSize: 80 } })
  expect(r.status).toBe('pass')
})

test('field size message names table, field, actual and expected', async () => {
  const r = await one({ id: 'f', kind: 'field', table: 'tblMembers', field: 'Email', expect: { fieldSize: 50 } }, pupil(withField('tblMembers', 'Email', { fieldSize: undefined })))
  expect(r.status).toBe('fail')
  expect(r.message).toBe('Field size of Email in tblMembers is 255; it should be 50.')
})

test('field type message uses human type names', async () => {
  const r = await one({ id: 'f', kind: 'field', table: 'tblMembers', field: 'Email', expect: { type: 'ShortText' } }, pupil(withField('tblMembers', 'Email', { type: 'Number', fieldSize: 'LongInteger' }), {}))
  expect(r.message).toBe('Email in tblMembers is a Number field; it should be Short Text.')
})

test('field lists every differing property in one message', async () => {
  const r = await one({ id: 'f', kind: 'field', table: 'tblBooks', field: 'Published', expect: { type: 'ShortText', required: true } })
  expect(r.status).toBe('fail')
  expect(r.message).toContain('Published in tblBooks is a Date/Time field; it should be Short Text.')
  expect(r.message).toContain('Required')
})

test('field fails for a missing field', async () => {
  const r = await one({ id: 'f', kind: 'field', table: 'tblMembers', field: 'Phone', expect: { type: 'ShortText' } })
  expect(r).toMatchObject({ status: 'fail', message: "tblMembers has no field called 'Phone'." })
})

test('field compares lookup values as an ordered, case-sensitive list', async () => {
  const m = withField('tblBooks', 'Genre', { lookupValues: ['Mystery', 'Sci-Fi'] })
  expect((await one({ id: 'f', kind: 'field', table: 'tblBooks', field: 'Genre', expect: { lookupValues: ['Mystery', 'Sci-Fi'] } }, pupil(m))).status).toBe('pass')
  expect((await one({ id: 'f', kind: 'field', table: 'tblBooks', field: 'Genre', expect: { lookupValues: ['mystery', 'Sci-Fi'] } }, pupil(m))).status).toBe('fail')
})

test('field compares format case-insensitively', async () => {
  const m = withField('tblBooks', 'Published', { format: 'short date' })
  expect((await one({ id: 'f', kind: 'field', table: 'tblBooks', field: 'Published', expect: { format: 'Short Date' } }, pupil(m))).status).toBe('pass')
  expect((await one({ id: 'f', kind: 'field', table: 'tblBooks', field: 'Published', expect: { format: 'Long Date' } }, pupil(m))).status).toBe('fail')
})

// primaryKey

test('primaryKey passes for the right field', async () => {
  expect((await one({ id: 'p', kind: 'primaryKey', table: 'tblLoans', fields: ['loanid'] })).status).toBe('pass')
})

test('primaryKey fails naming the actual key', async () => {
  const r = await one({ id: 'p', kind: 'primaryKey', table: 'tblLoans', fields: ['BookID', 'MemberID'] })
  expect(r.status).toBe('fail')
  expect(r.message).toContain('LoanID')
})

// validationRule

test('>0 and >=1 both satisfy the same validation-rule check', async () => {
  for (const rule of ['>0', '>=1']) {
    const r = await one(
      { id: 'v', kind: 'validationRule', table: 'tblMembers', field: 'Year', shouldPass: ['1', '5'], shouldFail: ['0', '-3'] },
      pupil(withField('tblMembers', 'Year', { validationRule: rule })),
    )
    expect(r.status, rule).toBe('pass')
  }
})

test('validationRule fails when a value that should be rejected is accepted', async () => {
  const r = await one(
    { id: 'v', kind: 'validationRule', table: 'tblMembers', field: 'Year', shouldPass: ['1', '5'], shouldFail: ['0', '-3'] },
    pupil(withField('tblMembers', 'Year', { validationRule: '>=0' })),
  )
  expect(r.status).toBe('fail')
  expect(r.message).toContain('0')
  expect(r.message).toContain('Year')
})

test('bare words joined by Or in a text rule are quoted, as Access does', async () => {
  const r = await one(
    { id: 'v', kind: 'validationRule', table: 'tblBooks', field: 'Genre', shouldPass: ['Fantasy', 'horror'], shouldFail: ['Travel'] },
    pupil(withField('tblBooks', 'Genre', { validationRule: 'Fantasy Or Horror' })),
  )
  expect(r.status).toBe('pass')
})

test('a validation rule that cannot be evaluated is unsure, not fail', async () => {
  const yearCheck: Check = { id: 'v', kind: 'validationRule', table: 'tblMembers', field: 'Year', shouldPass: ['1'], shouldFail: ['0'] }
  const param = await one(yearCheck, pupil(withField('tblMembers', 'Year', { validationRule: '>[Cost]' })))
  expect(param).toMatchObject({
    status: 'unsure',
    message: 'Couldn\'t check this rule: it uses [Cost], which Access can\'t work out. Check any text values are in "quotation marks".',
  })
  const syntax = await one(yearCheck, pupil(withField('tblMembers', 'Year', { validationRule: '>>0' })))
  expect(syntax.status).toBe('unsure')
  expect(syntax.message).toMatch(/^Couldn't check this rule: /)
})

// record

test('record passes when one row matches, comparing text case-insensitively', async () => {
  const r = await one({ id: 'r', kind: 'record', table: 'tblMembers', match: { FirstName: ' finn ', surname: 'MCDONALD', Year: 10 } })
  expect(r.status).toBe('pass')
})

test('record compares dates by ISO and Yes/No as boolean', async () => {
  expect((await one({ id: 'r', kind: 'record', table: 'tblBooks', match: { Title: 'River of Glass', Published: '05/05/2012', InStock: true } })).status).toBe('pass')
  expect((await one({ id: 'r', kind: 'record', table: 'tblBooks', match: { Title: 'River of Glass', InStock: false } })).status).toBe('fail')
})

test('record fails when no row matches', async () => {
  const r = await one({ id: 'r', kind: 'record', table: 'tblMembers', match: { FirstName: 'Zara' } })
  expect(r.status).toBe('fail')
  expect(r.message).toContain('tblMembers')
})

test('record with an unconvertible expected value is unsure, not fail', async () => {
  const matches: Record<string, CellValue>[] = [{ Published: '31/02/2012' }, { Price: '£10' }, { InStock: 'maybe' }]
  for (const match of matches) {
    const r = await one({ id: 'r', kind: 'record', table: 'tblbooks', match })
    expect(r.status, JSON.stringify(match)).toBe('unsure')
  }
  const r = await one({ id: 'r', kind: 'record', table: 'tblBooks', match: { price: '£10' } })
  expect(r.message).toBe("Couldn't check this: '£10' isn't a valid Currency value for Price.")
})

// recordCount

test('recordCount passes and fails with counts', async () => {
  expect((await one({ id: 'c', kind: 'recordCount', table: 'tblBooks', count: 10 })).status).toBe('pass')
  const r = await one({ id: 'c', kind: 'recordCount', table: 'tblBooks', count: 12 })
  expect(r.status).toBe('fail')
  expect(r.message).toBe('tblBooks has 10 records; it should have 12.')
})

// noInvalidData

test('noInvalidData passes on valid data', async () => {
  expect((await one({ id: 'n', kind: 'noInvalidData', table: 'tblMembers' })).status).toBe('pass')
})

test('noInvalidData fails when stored values break a validation rule', async () => {
  const r = await one({ id: 'n', kind: 'noInvalidData', table: 'tblMembers' }, pupil(withField('tblMembers', 'Year', { validationRule: '>=9' })))
  expect(r.status).toBe('fail')
  expect(r.message).toContain('Year')
})

// relationship

const rel = { id: 'rel', kind: 'relationship', oneTable: 'TBLBOOKS', oneField: 'bookid', manyTable: 'tblLoans', manyField: 'BookID', enforceIntegrity: true } as const

test('relationship passes when present with integrity', async () => {
  expect((await one(rel)).status).toBe('pass')
})

test('relationship fails when integrity setting differs', async () => {
  const m = structuredClone(libraryModel)
  m.relationships[0].enforceIntegrity = false
  const r = await one(rel, pupil(m))
  expect(r.status).toBe('fail')
  expect(r.message).toBe('The relationship between tblBooks.BookID and tblLoans.BookID should enforce referential integrity.')
})

test('relationship stored the wrong way round fails saying so', async () => {
  const m = structuredClone(libraryModel)
  Object.assign(m.relationships[0], { oneTable: 'tblLoans', manyTable: 'tblBooks', enforceIntegrity: false })
  const r = await one(rel, pupil(m, {}))
  expect(r.status).toBe('fail')
  expect(r.message).toContain('wrong way round')
  expect(r.message).toContain('tblBooks.BookID and tblLoans.BookID')
})

test('missing relationship fails', async () => {
  const m = structuredClone(libraryModel)
  m.relationships = []
  const r = await one(rel, pupil(m))
  expect(r).toMatchObject({ status: 'fail', message: "There's no relationship between tblBooks.BookID and tblLoans.BookID." })
})

// runner

test('data checks are unsure when the pupil database cannot be built; others still run in order', async () => {
  const data = structuredClone(visibleData)
  data.tblBooks[0].Published = 'not a date'
  const results = await runChecks(
    [
      { id: 'a', kind: 'recordCount', table: 'tblBooks', count: 10 },
      { id: 'b', kind: 'tableExists', table: 'tblBooks' },
    ],
    pupil(libraryModel, data),
  )
  expect(results.map((r) => r.checkId)).toEqual(['a', 'b'])
  expect(results[0].status).toBe('unsure')
  expect(results[0].message).toMatch(/^Couldn't check this: /)
  expect(results[1].status).toBe('pass')
})

test('an unexpected error inside one check gives unsure, not fail', async () => {
  const state = pupil()
  ;(state.model.tables[0] as { fields: unknown }).fields = null
  const results = await runChecks(
    [
      { id: 'a', kind: 'field', table: 'tblBooks', field: 'Title', expect: { type: 'ShortText' } },
      { id: 'b', kind: 'tableExists', table: 'tblMembers' },
    ],
    { model: state.model, data: {} },
  )
  expect(results[0].status).toBe('unsure')
  expect(results[1].status).toBe('pass')
})

test('checkNoInvalidData gives unsure for an unevaluable rule', async () => {
  const r = await one({ id: 'n', kind: 'noInvalidData', table: 'tblMembers' }, pupil(withField('tblMembers', 'Year', { validationRule: '>>>' })))
  expect(r.status).toBe('unsure')
  expect(r.message).toContain('Year')
})
