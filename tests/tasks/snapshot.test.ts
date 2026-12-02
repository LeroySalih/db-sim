import { describe, expect, it } from 'vitest'
import { AccessDb } from '../../src/engine/database'
import type { QueryDef } from '../../src/model/types'
import {
  baseSnapshot, onlyTables, startWorkspace, withFieldChanged, withRecordsRemoved, withSavedQuery,
  withoutField, withoutPrimaryKeys, withoutRelationships, withoutTable,
} from '../../src/tasks/snapshot'
import type { TaskDef } from '../../src/tasks/types'
import { formDef, reportDef } from '../fixtures/formsReports'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
const build = (s: { model: any; data: any }) => AccessDb.create(structuredClone(s.model), structuredClone(s.data))
const q: QueryDef = {
  name: 'qryA', sources: ['tblBooks'], joins: [], totals: false,
  columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [''] }],
}

describe('snapshot helpers', () => {
  it('baseSnapshot is a deep copy', () => {
    const a = baseSnapshot()
    a.data.tblBooks[0].Title = 'changed'
    a.model.tables[0].name = 'x'
    const b = baseSnapshot()
    expect(b.data.tblBooks[0].Title).not.toBe('changed')
    expect(b.model.tables[0].name).toBe('tblBooks')
    expect(b.model.relationships.every((r) => r.enforceIntegrity)).toBe(true)
  })

  it('helpers return new objects and never mutate their input', () => {
    const s = deepFreeze(baseSnapshot())
    const outs = [
      withoutRelationships(s), withoutPrimaryKeys(s), withoutPrimaryKeys(s, ['tblBooks']),
      withoutTable(s, 'tblLoans'), withoutField(s, 'tblBooks', 'Price'),
      withFieldChanged(s, 'tblBooks', 'Price', { type: 'Number' }),
      withRecordsRemoved(s, 'tblLoans', 5), withSavedQuery(s, q), onlyTables(s, ['tblBooks']),
    ]
    for (const o of outs) expect(o).not.toBe(s)
  })

  it('withoutRelationships clears relationships only', () => {
    const s = baseSnapshot()
    const o = withoutRelationships(s)
    expect(o.model.relationships).toEqual([])
    expect(o.model.tables).toEqual(s.model.tables)
    expect(o.data).toEqual(s.data)
  })

  it('withoutPrimaryKeys clears keys and drops relationships needing them', async () => {
    const all = withoutPrimaryKeys(baseSnapshot())
    expect(all.model.tables.every((t) => t.primaryKey.length === 0)).toBe(true)
    expect(all.model.relationships).toEqual([])
    await build(all)
    const some = withoutPrimaryKeys(baseSnapshot(), ['tblBooks'])
    expect(some.model.tables.find((t) => t.name === 'tblBooks')!.primaryKey).toEqual([])
    expect(some.model.tables.find((t) => t.name === 'tblMembers')!.primaryKey).toEqual(['MemberID'])
    expect(some.model.relationships.map((r) => r.id)).toEqual(['members-loans'])
    await build(some)
  })

  it('withoutTable removes table, data, relationships and queries', () => {
    const o = withoutTable(withSavedQuery(baseSnapshot(), q), 'tblBooks')
    expect(o.model.tables.map((t) => t.name)).toEqual(['tblMembers', 'tblLoans'])
    expect(o.data.tblBooks).toBeUndefined()
    expect(o.model.relationships.map((r) => r.id)).toEqual(['members-loans'])
    expect(o.model.queries).toEqual([])
  })

  it('withoutField removes field, data key, key entry, relationships and queries', async () => {
    const o = withoutField(withSavedQuery(baseSnapshot(), q), 'tblBooks', 'Title')
    expect(o.model.tables[0].fields.some((f) => f.name === 'Title')).toBe(false)
    expect('Title' in o.data.tblBooks[0]).toBe(false)
    expect(o.model.queries).toEqual([])
    const k = withoutField(baseSnapshot(), 'tblBooks', 'BookID')
    expect(k.model.tables[0].primaryKey).toEqual([])
    expect(k.model.relationships.map((r) => r.id)).toEqual(['members-loans'])
    await build(k)
  })

  it('onlyTables drops related relationships and data', async () => {
    const o = onlyTables(baseSnapshot(), ['tblBooks', 'tblLoans'])
    expect(o.model.tables.map((t) => t.name)).toEqual(['tblBooks', 'tblLoans'])
    expect(Object.keys(o.data)).toEqual(['tblBooks', 'tblLoans'])
    expect(o.model.relationships.map((r) => r.id)).toEqual(['books-loans'])
    await build(o)
  })

  it('withFieldChanged patches one field', () => {
    const s = baseSnapshot()
    const o = withFieldChanged(s, 'tblBooks', 'Price', { type: 'Number', fieldSize: 'Double' })
    const f = (x: typeof s) => x.model.tables[0].fields
    expect(f(o).find((x) => x.name === 'Price')).toMatchObject({ type: 'Number', fieldSize: 'Double' })
    expect(f(o).filter((x) => x.name !== 'Price')).toEqual(f(s).filter((x) => x.name !== 'Price'))
  })

  it('withRecordsRemoved(tblLoans, 5) leaves 5 fewer rows', async () => {
    const o = withRecordsRemoved(baseSnapshot(), 'tblLoans', 5)
    expect(o.data.tblLoans.length).toBe(45)
    expect(withRecordsRemoved(baseSnapshot(), 'tblLoans').data.tblLoans).toEqual([])
    await build(o)
  })

  it('withRecordsRemoved on a referenced table removes child rows first', async () => {
    const s = baseSnapshot()
    const o = withRecordsRemoved(s, 'tblBooks', 3)
    expect(o.data.tblBooks.length).toBe(37)
    const ids = new Set(o.data.tblBooks.map((r) => r.BookID))
    expect(o.data.tblLoans.every((r) => ids.has(r.BookID as number))).toBe(true)
    await build(o)
    await build(withRecordsRemoved(s, 'tblMembers'))
  })

  it('withSavedQuery appends a query', () => {
    expect(withSavedQuery(baseSnapshot(), q).model.queries).toEqual([q])
  })

  it('startWorkspace isolates two workspaces', () => {
    const task: TaskDef = {
      id: 't1', number: 1, title: 'T', skill: 's', instructions: [], hints: [], checks: [],
      start: baseSnapshot(),
    }
    const before = structuredClone(task.start)
    const a = startWorkspace(task)
    const b = startWorkspace(task)
    a.data.tblBooks[0].Title = 'edited'
    a.model.tables[0].name = 'zzz'
    expect(b.data.tblBooks[0].Title).not.toBe('edited')
    expect(b.model.tables[0].name).toBe('tblBooks')
    expect(task.start).toEqual(before)
    expect(a.autoCounters.tblBooks).toBe(40)
  })

  it('helpers share no nested objects with the input or a fresh baseSnapshot', () => {
    const s = baseSnapshot()
    const fresh = baseSnapshot()
    const o = withFieldChanged(s, 'tblBooks', 'Price', { type: 'Number' })
    for (const x of [s, fresh]) {
      expect(o.model.tables[0]).not.toBe(x.model.tables[0])
      expect(o.data.tblBooks[0]).not.toBe(x.data.tblBooks[0])
    }
    const patch = { lookupValues: ['a'] }
    const p = withFieldChanged(s, 'tblBooks', 'Genre', patch)
    patch.lookupValues.push('b')
    expect(p.model.tables[0].fields[3].lookupValues).toEqual(['a'])
  })

  it('withRecordsRemoved cascades through a 3-level chain', async () => {
    const s = baseSnapshot()
    s.model.tables.push({
      name: 'tblNotes',
      fields: [{ name: 'NoteID', type: 'AutoNumber' }, { name: 'LoanID', type: 'Number', fieldSize: 'LongInteger' }],
      primaryKey: ['NoteID'],
    })
    s.model.relationships.push({
      id: 'loans-notes', oneTable: 'tblLoans', oneField: 'LoanID', manyTable: 'tblNotes', manyField: 'LoanID',
      enforceIntegrity: true, cascadeUpdate: false, cascadeDelete: false,
    })
    s.data.tblNotes = s.data.tblLoans.map((l, i) => ({ NoteID: i + 1, LoanID: l.LoanID }))
    await build(s)
    const o = withRecordsRemoved(s, 'tblBooks', 5)
    const loanIds = new Set(o.data.tblLoans.map((r) => r.LoanID))
    expect(o.data.tblNotes.length).toBe(o.data.tblLoans.length)
    expect(o.data.tblNotes.every((r) => loanIds.has(r.LoanID))).toBe(true)
    expect(o.data.tblLoans.length).toBeLessThan(50)
    await build(o)
  })

  it('withRecordsRemoved ignores non-enforced relationships', () => {
    const s = baseSnapshot()
    s.model.relationships.forEach((r) => { r.enforceIntegrity = false })
    const o = withRecordsRemoved(s, 'tblBooks', 3)
    expect(o.data.tblLoans.length).toBe(50)
  })

  it('withRecordsRemoved edge cases and autoCounters', () => {
    const s = baseSnapshot()
    expect(withRecordsRemoved(s, 'tblBooks', 0).data).toEqual(s.data)
    expect(withRecordsRemoved(s, 'tblLoans', 999).data.tblLoans).toEqual([])
    const task = { id: 't', number: 1, title: '', skill: '', instructions: [], hints: [], checks: [],
      start: withRecordsRemoved(s, 'tblBooks', 3) } as TaskDef
    expect(startWorkspace(task).autoCounters.tblBooks).toBe(37)
  })

  it('unknown tables and fields throw', () => {
    const s = baseSnapshot()
    expect(() => withoutTable(s, 'nope')).toThrow(/nope/)
    expect(() => withoutField(s, 'nope', 'x')).toThrow(/nope/)
    expect(() => withoutField(s, 'tblBooks', 'Nope')).toThrow(/Nope/)
    expect(() => withFieldChanged(s, 'tblBooks', 'Nope', {})).toThrow(/Nope/)
    expect(() => withRecordsRemoved(s, 'nope')).toThrow(/nope/)
    expect(() => onlyTables(s, ['tblBooks', 'nope'])).toThrow(/nope/)
  })
})

describe('snapshot helpers and forms/reports', () => {
  const withFR = () => {
    const s = baseSnapshot()
    s.model.forms = [formDef(), formDef({ name: 'frmMembers', source: 'tblMembers', detail: { height: 40, controls: [] } })]
    s.model.reports = [reportDef(), reportDef({ name: 'rptMembers', source: 'tblMembers', groups: [], groupHeaders: [], groupFooters: [] })]
    return s
  }
  it('snapshot clone keeps forms and reports, as deep copies', () => {
    const s = withFR()
    const o = withoutRelationships(s)
    expect(o.model.forms).toEqual(s.model.forms)
    expect(o.model.reports).toEqual(s.model.reports)
    expect(o.model.forms).not.toBe(s.model.forms)
    const kept = withFieldChanged(s, 'tblBooks', 'Title', { required: true })
    expect(kept.model.forms).toHaveLength(2)
    expect(withRecordsRemoved(s, 'tblBooks', 1).model.reports).toHaveLength(2)
    expect(withoutPrimaryKeys(s).model.forms).toHaveLength(2)
  })
  it('withoutTable and onlyTables also drop forms and reports that use the table', () => {
    const o = withoutTable(withFR(), 'tblBooks')
    expect(o.model.forms?.map((f) => f.name)).toEqual(['frmMembers'])
    expect(o.model.reports?.map((r) => r.name)).toEqual(['rptMembers'])
    const only = onlyTables(withFR(), ['tblMembers'])
    expect(only.model.forms?.map((f) => f.name)).toEqual(['frmMembers'])
  })
  it('withoutTable and withoutField drop forms and reports on a removed query; case-insensitive sources', () => {
    const s = withFR()
    s.model.queries = [q]
    s.model.forms!.push(formDef({ name: 'frmQ', source: 'QRYA' }))
    s.model.reports!.push(reportDef({ name: 'rptQ', source: 'qryA' }))
    s.model.forms![0].source = 'TBLBOOKS'
    const t = withoutTable(s, 'tblBooks')
    expect(t.model.forms?.map((f) => f.name)).toEqual(['frmMembers'])
    expect(t.model.reports?.map((r) => r.name)).toEqual(['rptMembers'])
    const f = withoutField(s, 'tblBooks', 'Title')
    expect(f.model.queries).toEqual([])
    expect(f.model.forms?.map((x) => x.name)).toEqual(['frmBooks', 'frmMembers'])
    expect(f.model.reports?.map((x) => x.name)).toEqual(['rptBooks', 'rptMembers'])
  })
  it('does not mutate a frozen snapshot', () => {
    const s = deepFreeze(withFR())
    expect(withoutTable(s, 'tblBooks').model.forms).toHaveLength(1)
    expect(s.model.forms).toHaveLength(2)
  })
  it('startWorkspace keeps forms and reports and shares nothing', () => {
    const s = withFR()
    const task = { start: { model: s.model, data: s.data } } as unknown as TaskDef
    const a = startWorkspace(task)
    expect(a.model.forms).toHaveLength(2)
    a.model.forms![0].name = 'changed'
    expect(s.model.forms![0].name).toBe('frmBooks')
  })
})
