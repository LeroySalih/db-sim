// Check-kind validators and their documentation (Plan 5 Task 2).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { describeCheckKinds } from '../../src/content/describe'
import type { ContentError, Result } from '../../src/content/types'
import { CHECK_KINDS, checkKindFields, validateCheckDetails, validateFormDef, validateQueryDef, validateReportDef } from '../../src/content/validate'

const errorsOf = <T,>(r: Result<T>): ContentError[] => (r.ok ? [] : r.errors)
const expectError = (r: Result<unknown>, path: string, text?: RegExp) => {
  expect(r.ok, JSON.stringify(r)).toBe(false)
  const found = errorsOf(r).filter((e) => e.path === path)
  expect(found, `no error at ${path}; got ${JSON.stringify(errorsOf(r))}`).not.toHaveLength(0)
  if (text) expect(found.map((e) => e.message).join(' | ')).toMatch(text)
}
function deepFreeze<X>(o: X): X {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

type Obj = Record<string, unknown>
/** A valid check of each kind, and at least three broken copies: [what, the broken check, path, message]. */
const CASES: Record<string, { ok: Obj; bad: [string, Obj, string, RegExp?][] }> = {
  tableExists: {
    ok: { id: 'a', kind: 'tableExists', table: 'tblBooks' },
    bad: [
      ['missing table', { id: 'a', kind: 'tableExists' }, 'table', /missing/],
      ['table is a number', { id: 'a', kind: 'tableExists', table: 3 }, 'table', /text/],
      ['table is blank', { id: 'a', kind: 'tableExists', table: '  ' }, 'table', /empty/],
      ['unknown field', { id: 'a', kind: 'tableExists', table: 'x', fields: [] }, 'fields', /Unknown field/],
    ],
  },
  field: {
    ok: { id: 'a', kind: 'field', table: 'tblMembers', field: 'Email', expect: { type: 'ShortText', fieldSize: 50, required: false, indexed: 'No', lookupValues: ['a'] } },
    bad: [
      ['missing expect', { id: 'a', kind: 'field', table: 't', field: 'f' }, 'expect', /missing/],
      ['wrong type enum', { id: 'a', kind: 'field', table: 't', field: 'f', expect: { type: 'Text' } }, 'expect.type', /ShortText/],
      ['required not boolean', { id: 'a', kind: 'field', table: 't', field: 'f', expect: { required: 'no' } }, 'expect.required', /true or false/],
      ['bad field size', { id: 'a', kind: 'field', table: 't', field: 'f', expect: { fieldSize: 'Huge' } }, 'expect.fieldSize', /LongInteger/],
      ['validationRule not allowed in expect', { id: 'a', kind: 'field', table: 't', field: 'f', expect: { validationRule: '>0' } }, 'expect.validationRule', /Unknown field/],
      ['bad indexed', { id: 'a', kind: 'field', table: 't', field: 'f', expect: { indexed: 'Yes' } }, 'expect.indexed', /YesNoDuplicates/],
    ],
  },
  primaryKey: {
    ok: { id: 'a', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] },
    bad: [
      ['missing fields', { id: 'a', kind: 'primaryKey', table: 't' }, 'fields', /missing/],
      ['empty fields', { id: 'a', kind: 'primaryKey', table: 't', fields: [] }, 'fields', /at least one/],
      ['fields not a list', { id: 'a', kind: 'primaryKey', table: 't', fields: 'LoanID' }, 'fields', /list/],
      ['field not text', { id: 'a', kind: 'primaryKey', table: 't', fields: [1] }, 'fields[0]', /text/],
    ],
  },
  validationRule: {
    ok: { id: 'a', kind: 'validationRule', table: 'tblBooks', field: 'Price', shouldPass: ['0'], shouldFail: ['-1'] },
    bad: [
      ['missing shouldFail', { id: 'a', kind: 'validationRule', table: 't', field: 'f', shouldPass: ['1'] }, 'shouldFail', /missing/],
      ['shouldPass not a list', { id: 'a', kind: 'validationRule', table: 't', field: 'f', shouldPass: '1', shouldFail: [] }, 'shouldPass', /list/],
      ['sample not text', { id: 'a', kind: 'validationRule', table: 't', field: 'f', shouldPass: [1], shouldFail: [] }, 'shouldPass[0]', /text/],
      ['no samples', { id: 'a', kind: 'validationRule', table: 't', field: 'f', shouldPass: [], shouldFail: [] }, 'shouldPass', /at least one value/],
    ],
  },
  record: {
    ok: { id: 'a', kind: 'record', table: 'tblMembers', match: { FirstName: 'Priya', Year: 9, Active: true, Email: null } },
    bad: [
      ['missing match', { id: 'a', kind: 'record', table: 't' }, 'match', /missing/],
      ['empty match', { id: 'a', kind: 'record', table: 't', match: {} }, 'match', /at least one field/],
      ['match value is an object', { id: 'a', kind: 'record', table: 't', match: { x: { y: 1 } } }, 'match.x', /null/],
      ['match is a list', { id: 'a', kind: 'record', table: 't', match: [] }, 'match', /object/],
    ],
  },
  recordCount: {
    ok: { id: 'a', kind: 'recordCount', table: 'tblMembers', count: 42 },
    bad: [
      ['missing count', { id: 'a', kind: 'recordCount', table: 't' }, 'count', /missing/],
      ['count is text', { id: 'a', kind: 'recordCount', table: 't', count: '3' }, 'count', /whole number/],
      ['count is negative', { id: 'a', kind: 'recordCount', table: 't', count: -1 }, 'count', /whole number/],
      ['count is fractional', { id: 'a', kind: 'recordCount', table: 't', count: 1.5 }, 'count', /whole number/],
    ],
  },
  noInvalidData: {
    ok: { id: 'a', kind: 'noInvalidData', table: 'tblBooks' },
    bad: [
      ['missing table', { id: 'a', kind: 'noInvalidData' }, 'table', /missing/],
      ['table is a list', { id: 'a', kind: 'noInvalidData', table: ['x'] }, 'table', /text/],
      ['unknown field', { id: 'a', kind: 'noInvalidData', table: 'x', count: 1 }, 'count', /Unknown field/],
    ],
  },
  relationship: {
    ok: { id: 'a', kind: 'relationship', oneTable: 'tblBooks', oneField: 'BookID', manyTable: 'tblLoans', manyField: 'BookID', enforceIntegrity: true },
    bad: [
      ['missing enforceIntegrity', { id: 'a', kind: 'relationship', oneTable: 'a', oneField: 'b', manyTable: 'c', manyField: 'd' }, 'enforceIntegrity', /missing/],
      ['enforceIntegrity is text', { id: 'a', kind: 'relationship', oneTable: 'a', oneField: 'b', manyTable: 'c', manyField: 'd', enforceIntegrity: 'yes' }, 'enforceIntegrity', /true or false/],
      ['manyField is a number', { id: 'a', kind: 'relationship', oneTable: 'a', oneField: 'b', manyTable: 'c', manyField: 4, enforceIntegrity: true }, 'manyField', /text/],
    ],
  },
  query: {
    ok: { id: 'a', kind: 'query', query: 'qryX', referenceSql: 'SELECT Title FROM tblBooks WHERE Genre = ? COLLATE NOCASE', orderMatters: true, columnOrderMatters: false,
      sortKeys: ['Title'], parameterRuns: [{ pupil: { 'Enter genre': 'Poetry' }, reference: ['Poetry'] }] },
    bad: [
      ['missing referenceSql', { id: 'a', kind: 'query', query: 'q', orderMatters: false, columnOrderMatters: false }, 'referenceSql', /missing/],
      ['orderMatters is text', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: 'no', columnOrderMatters: false }, 'orderMatters', /true or false/],
      ['referenceModel supplied by the author', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: false, columnOrderMatters: false, referenceModel: {} }, 'referenceModel', /filled in from the lesson's scenario/],
      ['hidden supplied by the author', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: false, columnOrderMatters: false, hidden: {} }, 'hidden', /filled in/],
      ['sortKeys empty', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: true, columnOrderMatters: false, sortKeys: [] }, 'sortKeys', /at least one/],
      ['parameter run value not text', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: false, columnOrderMatters: false, parameterRuns: [{ pupil: { p: 3 }, reference: [] }] }, 'parameterRuns[0].pupil.p', /text/],
      ['parameter run reference value is boolean', { id: 'a', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: false, columnOrderMatters: false, parameterRuns: [{ pupil: {}, reference: [true] }] }, 'parameterRuns[0].reference[0]', /text or a number/],
      ['blank referenceSql', { id: 'a', kind: 'query', query: 'q', referenceSql: ' ', orderMatters: false, columnOrderMatters: false }, 'referenceSql', /empty/],
    ],
  },
  queryStructure: {
    ok: { id: 'a', kind: 'queryStructure', query: 'qryX', showsFields: ['Title'], sortedBy: [{ field: 'Title', dir: 'asc' }], calcAlias: 'Total', hasParameter: true },
    bad: [
      ['missing query', { id: 'a', kind: 'queryStructure', showsFields: ['x'] }, 'query', /missing/],
      ['wrong sort direction', { id: 'a', kind: 'queryStructure', query: 'q', sortedBy: [{ field: 'Title', dir: 'up' }] }, 'sortedBy[0].dir', /"asc", "desc"/],
      ['hasParameter is text', { id: 'a', kind: 'queryStructure', query: 'q', hasParameter: 'yes' }, 'hasParameter', /true or false/],
      ['showsFields not a list', { id: 'a', kind: 'queryStructure', query: 'q', showsFields: 'Title' }, 'showsFields', /list/],
    ],
  },
  form: {
    ok: { id: 'a', kind: 'form', source: 'tblMembers', form: 'frmMembers', fields: ['FirstName'], controlKinds: { Genre: 'combobox' },
      captions: [{ text: 'Member details', section: 'header' }], defaultView: 'single',
      style: [{ field: 'Member details', bold: true, minFontSize: 14, align: 'center' }], records: { table: 'tblMembers', match: { FirstName: 'Priya' } } },
    bad: [
      ['missing source', { id: 'a', kind: 'form' }, 'source', /missing/],
      ['wrong default view', { id: 'a', kind: 'form', source: 's', defaultView: 'datasheet' }, 'defaultView', /"single", "continuous"/],
      ['wrong control kind', { id: 'a', kind: 'form', source: 's', controlKinds: { Genre: 'dropdown' } }, 'controlKinds.Genre', /combobox/],
      ['caption section wrong', { id: 'a', kind: 'form', source: 's', captions: [{ text: 'x', section: 'top' }] }, 'captions[0].section', /header/],
      ['style font size not a number', { id: 'a', kind: 'form', source: 's', style: [{ field: 'x', minFontSize: '12' }] }, 'style[0].minFontSize', /greater than 0/],
      ['records without match', { id: 'a', kind: 'form', source: 's', records: { table: 't' } }, 'records.match', /missing/],
    ],
  },
  report: {
    ok: { id: 'a', kind: 'report', source: 'tblBooks', report: 'rptBooks', groupBy: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
      sortedBy: [{ field: 'Title', dir: 'asc' }], titleText: 'Books', aggregates: [{ band: { groupFooter: 0 }, fn: 'Count' }, { band: 'reportFooter', fn: 'Sum', field: 'Price' }],
      orientation: 'landscape', fitsPage: true, calculated: [{ expression: '[Price]*1.2', label: 'Price inc VAT' }],
      result: { totals: [{ band: 'reportFooter', fn: 'Sum', field: 'Price', referenceSql: 'SELECT SUM(Price) FROM tblBooks' },
        { band: { groupFooter: 0 }, fn: 'Count', referenceSql: "SELECT COUNT(*) FROM tblBooks WHERE Genre = 'Sci-Fi'", groupKey: 'Sci-Fi' }] } },
    bad: [
      ['missing source', { id: 'a', kind: 'report' }, 'source', /missing/],
      ['wrong orientation', { id: 'a', kind: 'report', source: 's', orientation: 'wide' }, 'orientation', /portrait/],
      ['fitsPage false', { id: 'a', kind: 'report', source: 's', fitsPage: false }, 'fitsPage', /only be true/],
      ['wrong aggregate fn', { id: 'a', kind: 'report', source: 's', aggregates: [{ band: 'reportFooter', fn: 'Total' }] }, 'aggregates[0].fn', /Sum/],
      ['wrong band', { id: 'a', kind: 'report', source: 's', aggregates: [{ band: 'footer', fn: 'Sum' }] }, 'aggregates[0].band', /reportFooter/],
      ['group footer total without groupKey', { id: 'a', kind: 'report', source: 's', result: { totals: [{ band: { groupFooter: 0 }, fn: 'Count', referenceSql: 'SELECT 1' }] } }, 'result.totals[0].groupKey', /groupKey/],
      ['result with referenceModel', { id: 'a', kind: 'report', source: 's', result: { totals: [], visible: {} } }, 'result.visible', /filled in/],
      ['calculated without result', { id: 'a', kind: 'report', source: 's', calculated: [{ expression: '[Price]', label: 'x' }] }, 'calculated', /needs "result"/],
      ['totals missing', { id: 'a', kind: 'report', source: 's', result: {} }, 'result.totals', /missing/],
    ],
  },
}

describe('check-kind validators', () => {
  it('there is a case for every kind', () => {
    expect(Object.keys(CASES).sort()).toEqual([...CHECK_KINDS].sort())
  })
  for (const [kind, { ok, bad }] of Object.entries(CASES)) {
    describe(kind, () => {
      it('accepts a complete check and returns an equal copy', () => {
        const input = deepFreeze(structuredClone(ok))
        const r = validateCheckDetails(input)
        expect(errorsOf(r)).toEqual([])
        expect(r.ok && r.value).toEqual(ok)
        expect(r.ok && r.value).not.toBe(input)
      })
      it('has at least three rejects', () => expect(bad.length).toBeGreaterThanOrEqual(3))
      for (const [what, x, path, text] of bad) {
        it(`rejects: ${what}`, () => expectError(validateCheckDetails(deepFreeze(x)), path, text))
      }
    })
  }
  it('prefixes paths', () => {
    expectError(validateCheckDetails({ id: 'a', kind: 'tableExists' }, 'exercise.successCriteria[0].checks[1]'), 'exercise.successCriteria[0].checks[1].table', /missing/)
  })
  it('rejects an unknown kind, a missing kind, a non-object and a bad failMessage', () => {
    expectError(validateCheckDetails({ id: 'a', kind: 'sql', sql: 'x' }), 'kind', /Unknown check kind "sql".*tableExists/)
    expectError(validateCheckDetails({ id: 'a' }), 'kind', /missing/)
    expectError(validateCheckDetails('x'), '', /object/)
    expectError(validateCheckDetails({ id: 'a', kind: 'tableExists', table: 't', failMessage: 4 }), 'failMessage', /text/)
    expectError(validateCheckDetails({ kind: 'tableExists', table: 't' }), 'id', /missing/)
  })
  it('never throws on odd input', () => {
    for (const x of [null, undefined, 1, [], { kind: null }, { id: 'a', kind: 'report', source: 's', result: [] }, { id: 'a', kind: 'form', source: 's', records: 'x' }]) {
      expect(() => validateCheckDetails(x)).not.toThrow()
      expect(validateCheckDetails(x).ok).toBe(false)
    }
  })
})

describe('start object validators', () => {
  const qd = { name: 'qryA', sources: ['tblBooks'], joins: [], totals: false, columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [] }] }
  it('accepts a QueryDef and rejects broken ones', () => {
    expect(validateQueryDef(qd)).toEqual([])
    expect(validateQueryDef({ ...qd, columns: [{ field: 'Title', show: 'yes', criteria: [] }] }, 'q')).toEqual([expect.objectContaining({ path: 'q.columns[0].show' })])
    expect(validateQueryDef({ ...qd, columns: [{ field: 'Title', show: true, criteria: [], total: 'Total' }] })[0].path).toBe('columns[0].total')
    expect(validateQueryDef({ ...qd, sources: [] })[0].path).toBe('sources')
    expect(validateQueryDef({ ...qd, extra: 1 })[0].path).toBe('extra')
  })
  const section = { height: 100, controls: [{ id: 'c1', kind: 'textbox', name: 'Title', source: 'Title', rect: { x: 0, y: 0, w: 100, h: 20 } }] }
  const fd = { name: 'frmA', source: 'tblBooks', defaultView: 'single', width: 400, header: { height: 0, controls: [] }, detail: section, footer: { height: 0, controls: [] } }
  it('accepts a FormDef and rejects broken ones', () => {
    expect(validateFormDef(fd)).toEqual([])
    expect(validateFormDef({ ...fd, defaultView: 'grid' })[0].path).toBe('defaultView')
    expect(validateFormDef({ ...fd, detail: { height: 1, controls: [{ ...section.controls[0], kind: 'button' }] } })[0].path).toBe('detail.controls[0].kind')
    expect(validateFormDef({ ...fd, detail: { height: 1, controls: [{ ...section.controls[0], rect: { x: 0 } }] } }).map((e) => e.path)).toContain('detail.controls[0].rect.y')
  })
  const band = { height: 20, controls: [] }
  const rd = { name: 'rptA', source: 'tblBooks', groups: [{ field: 'Genre', dir: 'asc', header: true, footer: false }], sort: [], page: { orientation: 'portrait' },
    reportHeader: band, pageHeader: band, groupHeaders: [band], detail: band, groupFooters: [null], pageFooter: band, reportFooter: band }
  it('accepts a ReportDef and rejects broken ones', () => {
    expect(validateReportDef(rd)).toEqual([])
    expect(validateReportDef({ ...rd, groupFooters: [] })[0].path).toBe('groupFooters')
    expect(validateReportDef({ ...rd, page: { orientation: 'up' } })[0].path).toBe('page.orientation')
    expect(validateReportDef({ ...rd, detail: { height: 1, controls: [{ id: 'x', kind: 'combobox', name: 'n', rect: { x: 0, y: 0, w: 1, h: 1 } }] } })[0].path).toBe('detail.controls[0].kind')
  })
})

describe('describeCheckKinds', () => {
  const docs = describeCheckKinds()
  it('documents every kind the validators know, in the same order', () => {
    expect(docs.map((d) => d.kind)).toEqual([...CHECK_KINDS])
  })
  it('documents every kind declared in src/checks/types.ts (fails when a kind is added without docs)', () => {
    const src = readFileSync(new URL('../../src/checks/types.ts', import.meta.url), 'utf8')
    const declared = [...new Set([...src.matchAll(/kind: '(\w+)'/g)].map((m) => m[1]))].sort()
    expect(declared.length).toBeGreaterThanOrEqual(12)
    expect(docs.map((d) => d.kind).sort()).toEqual(declared)
  })
  it.each(docs.map((d) => [d.kind, d] as const))('%s: purpose, every field documented, example valid', (kind, d) => {
    expect(d.purpose.length).toBeGreaterThan(20)
    expect(Object.keys(d.fields).sort()).toEqual(checkKindFields(kind).sort())
    for (const text of Object.values(d.fields)) expect(text.length).toBeGreaterThan(5)
    const r = validateCheckDetails(d.example)
    expect(errorsOf(r)).toEqual([])
    expect((d.example as { kind: string }).kind).toBe(kind)
  })
  it('returns fresh copies and no Microsoft names', () => {
    const a = describeCheckKinds()
    ;(a[0].fields as Record<string, string>).x = 'y'
    expect(describeCheckKinds()[0].fields).not.toHaveProperty('x')
    expect(JSON.stringify(docs)).not.toMatch(/microsoft/i)
  })
})
