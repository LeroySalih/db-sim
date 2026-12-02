// Runtime validators for units and lessons written by the authoring client (Plan 5 Task 1).
import { describe, expect, it } from 'vitest'
import { LIMITS, SLUG_RE, slugify, validateLesson, validateUnit } from '../../src/content/validate'
import type { ContentError, Result } from '../../src/content/types'

const unit = () => ({ id: 'queries-1', title: 'Queries', summary: 'Select queries', order: 1, status: 'draft', revision: 0 })

const lesson = (): Record<string, unknown> => ({
  id: 'sort-a-query', unitId: 'queries-1', title: 'Sort a query', order: 2, status: 'published', revision: 3,
  bodyHtml: '<p>Sort the books by <strong>price</strong>.</p>',
  hints: ['Open the query in Design View.', 'Use the Sort row.'],
  exercise: {
    start: { scenario: 'library', relationships: true, tables: ['tblBooks'], savedQueries: [], forms: [], reports: [] },
    successCriteria: [
      { id: 'sorted', text: 'The query lists books by price.', checks: [{ id: 'c1', kind: 'queryStructure', query: 'qryBooks' }] },
      { id: 'tidy', text: 'I named my query sensibly.', selfCheck: true },
    ],
    example: { model: { tables: [], relationships: [], queries: [] }, data: {} },
  },
})

const errorsOf = <T,>(r: Result<T>): ContentError[] => (r.ok ? [] : r.errors)
const at = (r: Result<unknown>, path: string) => errorsOf(r).filter(e => e.path === path)
const expectError = (r: Result<unknown>, path: string, text?: RegExp) => {
  expect(r.ok, JSON.stringify(r)).toBe(false)
  const found = at(r, path)
  expect(found, `no error at ${path}; got ${JSON.stringify(errorsOf(r))}`).not.toHaveLength(0)
  if (text) expect(found.map(e => e.message).join(' | ')).toMatch(text)
}

describe('validateUnit', () => {
  it('accepts a valid unit and trims strings', () => {
    const r = validateUnit({ ...unit(), title: '  Queries  ', summary: ' Select queries ' })
    expect(r).toEqual({ ok: true, value: unit() })
  })
  it('accepts a unit without a summary', () => {
    const { summary: _summary, ...rest } = unit()
    const r = validateUnit(rest)
    expect(r.ok).toBe(true)
    if (r.ok) expect('summary' in r.value).toBe(false)
  })
  it('does not mutate its input', () => {
    const u = { ...unit(), title: '  Q  ' }
    validateUnit(u)
    expect(u.title).toBe('  Q  ')
  })
  it('rejects a non-object', () => {
    for (const x of [null, 3, 'unit', [], undefined]) expectError(validateUnit(x), '', /object/)
  })
  it('rejects unknown keys', () => expectError(validateUnit({ ...unit(), colour: 'red' }), 'colour', /Unknown field "colour"/))
  it('rejects missing fields', () => {
    for (const k of ['id', 'title', 'order', 'status', 'revision']) {
      const u: Record<string, unknown> = unit(); delete u[k]
      expectError(validateUnit(u), k, /missing/i)
    }
  })
  it('rejects path-like and badly formed ids', () => {
    for (const id of ['../x', 'a/b', 'A B', 'Queries', '-x', '', 'x'.repeat(65), 'a\\b', 'a.b', 'é']) {
      expectError(validateUnit({ ...unit(), id }), 'id', /slug/)
    }
  })
  it('rejects bad titles', () => {
    expectError(validateUnit({ ...unit(), title: '   ' }), 'title', /1–120 characters/)
    expectError(validateUnit({ ...unit(), title: 'x'.repeat(121) }), 'title', /1–120 characters/)
    expectError(validateUnit({ ...unit(), title: 7 }), 'title', /text/)
  })
  it('rejects bad numbers and status', () => {
    expectError(validateUnit({ ...unit(), order: Infinity }), 'order', /finite number/)
    expectError(validateUnit({ ...unit(), order: '1' }), 'order', /finite number/)
    expectError(validateUnit({ ...unit(), order: NaN }), 'order', /finite number/)
    expectError(validateUnit({ ...unit(), revision: -1 }), 'revision', /whole number/)
    expectError(validateUnit({ ...unit(), revision: 1.5 }), 'revision', /whole number/)
    expectError(validateUnit({ ...unit(), status: 'live' }), 'status', /"draft" or "published"/)
  })
  it('rejects an over-long summary', () => {
    expectError(validateUnit({ ...unit(), summary: 'x'.repeat(LIMITS.summary + 1) }), 'summary', /characters/)
  })
  it('reports every problem, not just the first', () => {
    const r = validateUnit({ id: 'A', title: '', order: 'x', status: 'nope', revision: -2, extra: 1 })
    expect(errorsOf(r).map(e => e.path).sort()).toEqual(['extra', 'id', 'order', 'revision', 'status', 'title'])
  })
})

describe('validateLesson', () => {
  it('accepts a full valid lesson', () => {
    const r = validateLesson(lesson())
    expect(r).toEqual({ ok: true, value: lesson() })
  })
  it('trims strings', () => {
    const l = lesson()
    l.title = '  Sort a query '
    l.hints = ['  Use the Sort row.  ']
    const r = validateLesson(l)
    expect(r.ok).toBe(true)
    if (r.ok) { expect(r.value.title).toBe('Sort a query'); expect(r.value.hints).toEqual(['Use the Sort row.']) }
  })
  it('accepts a draft lesson with no criteria, hints or body', () => {
    const l = lesson()
    l.bodyHtml = ''; l.hints = []; l.exercise = { start: { scenario: 'library', relationships: false }, successCriteria: [] }
    expect(validateLesson(l).ok).toBe(true)
  })
  it('rejects unknown keys at every level', () => {
    const l = lesson() as any
    l.extra = 1
    l.exercise.bonus = 2
    l.exercise.start.colour = 3
    l.exercise.successCriteria[0].weight = 4
    l.exercise.example.notes = 5
    const r = validateLesson(l)
    for (const p of ['extra', 'exercise.bonus', 'exercise.start.colour', 'exercise.successCriteria[0].weight', 'exercise.example.notes']) {
      expectError(r, p, /Unknown field/)
    }
  })
  it('rejects path-like ids and unit ids', () => {
    for (const id of ['../x', 'a/b', 'A B']) {
      expectError(validateLesson({ ...lesson(), id }), 'id', /slug/)
      expectError(validateLesson({ ...lesson(), unitId: id }), 'unitId', /slug/)
    }
  })
  it('checks the expected ids when given', () => {
    expect(validateLesson(lesson(), { expectId: 'sort-a-query', expectUnitId: 'queries-1' }).ok).toBe(true)
    expectError(validateLesson(lesson(), { expectId: 'other' }), 'id', /"other"/)
    expectError(validateLesson(lesson(), { expectUnitId: 'other' }), 'unitId', /"other"/)
  })
  it('rejects bad titles', () => {
    expectError(validateLesson({ ...lesson(), title: '' }), 'title', /1–120/)
    expectError(validateLesson({ ...lesson(), title: 'x'.repeat(121) }), 'title', /1–120/)
  })
  it('limits hints', () => {
    expectError(validateLesson({ ...lesson(), hints: Array(21).fill('h') }), 'hints', /At most 20/)
    expectError(validateLesson({ ...lesson(), hints: ['ok', 'x'.repeat(501)] }), 'hints[1]', /1–500/)
    expectError(validateLesson({ ...lesson(), hints: ['ok', '  '] }), 'hints[1]', /1–500/)
    expectError(validateLesson({ ...lesson(), hints: ['ok', 3] }), 'hints[1]', /text/)
    expectError(validateLesson({ ...lesson(), hints: 'one hint' }), 'hints', /list/)
  })
  it('limits the body', () => {
    expectError(validateLesson({ ...lesson(), bodyHtml: 'x'.repeat(LIMITS.bodyHtml + 1) }), 'bodyHtml', /at most 102400/)
    expectError(validateLesson({ ...lesson(), bodyHtml: null }), 'bodyHtml', /text/)
  })
  it('rejects bad numbers and status', () => {
    expectError(validateLesson({ ...lesson(), order: Infinity }), 'order', /finite/)
    expectError(validateLesson({ ...lesson(), revision: 0.5 }), 'revision', /whole number/)
    expectError(validateLesson({ ...lesson(), status: 'Published' }), 'status', /"draft" or "published"/)
  })

  const withCriteria = (criteria: unknown) => {
    const l = lesson() as any
    l.exercise.successCriteria = criteria
    return validateLesson(l)
  }
  const crit = (i: number) => ({ id: `c${i}`, text: `Criterion ${i}`, checks: [{ id: `k${i}`, kind: 'tableExists', table: 'tblX' }] })

  it('limits criteria to 12', () => {
    expect(withCriteria(Array.from({ length: 12 }, (_, i) => crit(i))).ok).toBe(true)
    expectError(withCriteria(Array.from({ length: 13 }, (_, i) => crit(i))), 'exercise.successCriteria', /At most 12/)
  })
  it('rejects duplicate criterion ids', () => {
    expectError(withCriteria([crit(1), { ...crit(2), id: 'c1' }]), 'exercise.successCriteria[1].id', /Duplicate id "c1"/)
  })
  it('rejects duplicate check ids across criteria', () => {
    const second = { ...crit(2), checks: [{ id: 'k1', kind: 'tableExists', table: 'tblY' }] }
    expectError(withCriteria([crit(1), second]), 'exercise.successCriteria[1].checks[0].id', /Duplicate id "k1"/)
  })
  it('rejects bad criterion text and ids', () => {
    expectError(withCriteria([crit(1), crit(2), { ...crit(3), text: '' }]), 'exercise.successCriteria[2].text', /1–300/)
    expectError(withCriteria([{ ...crit(1), text: 'x'.repeat(301) }]), 'exercise.successCriteria[0].text', /1–300/)
    expectError(withCriteria([{ ...crit(1), id: '../c' }]), 'exercise.successCriteria[0].id', /slug/)
  })
  it('requires checks for non-self criteria', () => {
    expectError(withCriteria([{ id: 'a', text: 'A', checks: [] }]), 'exercise.successCriteria[0].checks', /at least one check/)
    expectError(withCriteria([{ id: 'a', text: 'A' }]), 'exercise.successCriteria[0].checks', /at least one check/)
  })
  it('validates self-check criteria', () => {
    expectError(withCriteria([{ id: 'a', text: 'A', selfCheck: false }]), 'exercise.successCriteria[0].selfCheck', /must be true/)
    expectError(withCriteria([{ id: 'a', text: 'A', selfCheck: true, checks: [crit(1).checks[0]] }]), 'exercise.successCriteria[0].checks', /self-check/)
  })
  it('validates checks structurally', () => {
    expectError(withCriteria([{ id: 'a', text: 'A', checks: ['tableExists'] }]), 'exercise.successCriteria[0].checks[0]', /object/)
    expectError(withCriteria([{ id: 'a', text: 'A', checks: [{ id: 'k', table: 't' }] }]), 'exercise.successCriteria[0].checks[0].kind', /missing/i)
    expectError(withCriteria([{ id: 'a', text: 'A', checks: [{ id: 'k', kind: 3 }] }]), 'exercise.successCriteria[0].checks[0].kind', /text/)
    expectError(withCriteria([{ id: 'a', text: 'A', checks: [{ kind: 'tableExists' }] }]), 'exercise.successCriteria[0].checks[0].id', /missing/i)
    expectError(withCriteria([{ id: 'a', text: 'A', checks: [{ id: '', kind: 'tableExists' }] }]), 'exercise.successCriteria[0].checks[0].id', /1–64/)
    expectError(withCriteria('none'), 'exercise.successCriteria', /list/)
  })
  it('validates the start', () => {
    const bad = (start: unknown) => { const l = lesson() as any; l.exercise.start = start; return validateLesson(l) }
    expectError(bad({ relationships: true }), 'exercise.start.scenario', /missing/i)
    expectError(bad({ scenario: '../lib', relationships: true }), 'exercise.start.scenario', /slug/)
    expectError(bad({ scenario: 'library', relationships: 'yes' }), 'exercise.start.relationships', /true or false/)
    expectError(bad({ scenario: 'library', relationships: true, tables: ['tblBooks', ''] }), 'exercise.start.tables[1]', /characters/)
    expectError(bad({ scenario: 'library', relationships: true, tables: 'tblBooks' }), 'exercise.start.tables', /list/)
    expectError(bad({ scenario: 'library', relationships: true, savedQueries: [3] }), 'exercise.start.savedQueries[0]', /object/)
    expectError(bad({ scenario: 'library', relationships: true, forms: {} }), 'exercise.start.forms', /list/)
    expectError(bad({ scenario: 'library', relationships: true, reports: [null] }), 'exercise.start.reports[0]', /object/)
    expectError(bad(undefined), 'exercise.start', /missing/i)
  })
  it('validates the example structurally', () => {
    const bad = (example: unknown) => { const l = lesson() as any; l.exercise.example = example; return validateLesson(l) }
    expectError(bad({ data: {} }), 'exercise.example.model', /missing/i)
    expectError(bad({ model: [], data: {} }), 'exercise.example.model', /object/)
    expectError(bad({ model: { tables: [], relationships: [], queries: [] }, data: [] }), 'exercise.example.data', /object/)
  })
  it('does not mutate its input', () => {
    const l = lesson(); l.title = '  T  '
    const copy = JSON.parse(JSON.stringify(l))
    validateLesson(l)
    expect(l).toEqual(copy)
  })
  it('rejects a non-object', () => expectError(validateLesson('lesson'), '', /object/))
})

describe('slugify', () => {
  const none = new Set<string>()
  it('lowercases and hyphenates', () => {
    expect(slugify('Sort a Query!', none)).toBe('sort-a-query')
    expect(slugify('  --Hello,   World--  ', none)).toBe('hello-world')
    expect(slugify('Task 2: Primary keys', none)).toBe('task-2-primary-keys')
  })
  it('folds unicode to ASCII', () => {
    expect(slugify('Café crème', none)).toBe('cafe-creme')
    expect(slugify('Ñandú über Straße', none)).toBe('nandu-uber-strasse')
    expect(slugify('ﬁle ①', none)).toBe('file-1')
  })
  it('never returns an empty slug', () => {
    expect(slugify('', none)).toBe('untitled')
    expect(slugify('!!!', none)).toBe('untitled')
    expect(slugify('日本語', none)).toBe('untitled')
  })
  it('is at most 64 characters and still a slug', () => {
    const s = slugify('word '.repeat(40), none)
    expect(s.length).toBeLessThanOrEqual(64)
    expect(s).toMatch(SLUG_RE)
    expect(s.endsWith('-')).toBe(false)
  })
  it('adds -2, -3 … for collisions', () => {
    expect(slugify('Queries', new Set(['queries']))).toBe('queries-2')
    expect(slugify('Queries', new Set(['queries', 'queries-2']))).toBe('queries-3')
    expect(slugify('', new Set(['untitled']))).toBe('untitled-2')
  })
  it('keeps the suffix within 64 characters', () => {
    const long = 'a'.repeat(64)
    const s = slugify(long, new Set([long]))
    expect(s).toBe('a'.repeat(62) + '-2')
    expect(s).toMatch(SLUG_RE)
  })
  it('does not mutate the taken set', () => {
    const taken = new Set(['x'])
    slugify('x', taken)
    expect([...taken]).toEqual(['x'])
  })
  it('always produces a valid slug', () => {
    for (const t of ['../etc/passwd', 'a/b', 'A B', 'Ⅻ', '-', '0', 'ÆØÅ œ Þ ł đ']) expect(slugify(t, none)).toMatch(SLUG_RE)
    expect(slugify('ÆØÅ œ Þ ł đ', none)).toBe('aeoa-oe-th-l-d')
  })
})

describe('review fixes: JSON data, reserved keys and ids, body size', () => {
  const withCheck = (check: unknown) => {
    const l = lesson() as any
    l.exercise.successCriteria = [{ id: 'a', text: 'A', checks: [check] }]
    return validateLesson(l)
  }
  it('reports non-JSON values with a path instead of throwing', () => {
    expect(() => withCheck({ id: 'k', kind: 'tableExists', table: () => 1 })).not.toThrow()
    expectError(withCheck({ id: 'k', kind: 'tableExists', table: () => 1 }), 'exercise.successCriteria[0].checks[0].table', /plain JSON/)
    expectError(withCheck({ id: 'k', kind: 'x', when: new Date(0) }), 'exercise.successCriteria[0].checks[0].when', /plain JSON/)
    expectError(withCheck({ id: 'k', kind: 'x', n: NaN }), 'exercise.successCriteria[0].checks[0].n', /plain JSON/)
    expectError(withCheck({ id: 'k', kind: 'x', s: Symbol('s') }), 'exercise.successCriteria[0].checks[0].s', /plain JSON/)
    const l = lesson() as any
    l.exercise.start.savedQueries = [{ name: 'q', sources: new Map() }]
    expectError(validateLesson(l), 'exercise.start.savedQueries[0].sources', /plain JSON/)
  })
  it('reports cycles instead of overflowing the stack', () => {
    const cyclic: any = { id: 'k', kind: 'x' }
    cyclic.self = cyclic
    const r = withCheck(cyclic)
    expect(r.ok).toBe(false)
    expect(errorsOf(r).some(e => e.path.startsWith('exercise.successCriteria[0].checks[0].self') && /Nested more than 64/.test(e.message))).toBe(true)
  })
  it('rejects __proto__, constructor and prototype keys deep inside checks, start objects and the example', () => {
    const evil = JSON.parse('{"id":"k","kind":"record","match":{"__proto__":{"polluted":1}}}')
    expectError(withCheck(evil), 'exercise.successCriteria[0].checks[0].match.__proto__', /"__proto__" is not allowed/)
    expectError(withCheck({ id: 'k', kind: 'x', a: [{ constructor: 1 }] }), 'exercise.successCriteria[0].checks[0].a[0].constructor', /not allowed/)
    const l = lesson() as any
    l.exercise.start.forms = [{ name: 'f', detail: { prototype: {} } }]
    l.exercise.example = JSON.parse('{"model":{"tables":[],"relationships":[],"queries":[]},"data":{"tblX":[{"__proto__":{"x":1}}]}}')
    const r = validateLesson(l)
    expectError(r, 'exercise.start.forms[0].detail.prototype', /not allowed/)
    expectError(r, 'exercise.example.data.tblX[0].__proto__', /not allowed/)
    expect(({} as any).polluted).toBeUndefined()
  })
  it('keeps JSON values exactly (no trimming inside checks)', () => {
    const check = { id: 'k', kind: 'record', table: 'tblX', match: { Name: '  spaced  ', n: 1, b: false, z: null }, list: [1, 'a'] }
    const r = withCheck(check)
    expect(r.ok).toBe(true)
    if (r.ok) expect((r.value.exercise.successCriteria[0] as any).checks[0]).toEqual(check)
  })
  it('measures the body before trimming', () => {
    const padded = ' '.repeat(10) + 'x'.repeat(LIMITS.bodyHtml - 5)
    expectError(validateLesson({ ...lesson(), bodyHtml: padded }), 'bodyHtml', /at most 102400 characters \(it has 102405\)/)
    expect(validateLesson({ ...lesson(), bodyHtml: 'x'.repeat(LIMITS.bodyHtml) }).ok).toBe(true)
    expect(LIMITS.bodyHtml).toBe(102400) // = SANITIZE_LIMITS.maxChars
  })
  it('rejects reserved ids', () => {
    for (const id of ['constructor', 'prototype']) {
      expectError(validateUnit({ ...unit(), id }), 'id', new RegExp(`"${id}" is a reserved word`))
      expectError(validateLesson({ ...lesson(), id }), 'id', /reserved word/)
      expectError(validateLesson({ ...lesson(), unitId: id }), 'unitId', /reserved word/)
    }
    const l = lesson() as any
    l.exercise.successCriteria[0].id = 'constructor'
    expectError(validateLesson(l), 'exercise.successCriteria[0].id', /reserved word/)
    for (const id of ['__proto__', 'toString', 'valueOf', 'hasOwnProperty']) expectError(validateUnit({ ...unit(), id }), 'id', /slug|reserved/)
  })
  it('slugify never returns a reserved id', () => {
    expect(slugify('Constructor', new Set())).toBe('constructor-2')
    expect(slugify('prototype', new Set(['prototype-2']))).toBe('prototype-3')
    expect(slugify('__proto__', new Set())).toBe('proto')
  })
})
