import { describe, expect, it } from 'vitest'
import { libraryModel, visibleData } from '../fixtures/library'
import { newWorkspace } from '../../src/workspace/workspace'
import { applyDesign, DUPLICATE_KEY_MESSAGE, planDesign, type DesignEdit } from '../../src/workspace/design'
import type { CellValue, DatabaseModel, Field, Table } from '../../src/model/types'
import type { Workspace } from '../../src/workspace/types'
import { executeQuery, prepareQuery } from '../../src/workspace/queryRun'
import { formDef, reportDef } from '../fixtures/formsReports'

const withQuery = (): DatabaseModel => ({
  ...libraryModel,
  queries: [
    {
      name: 'qryLoans',
      sources: ['tblMembers', 'tblLoans'],
      joins: [{ leftTable: 'tblMembers', leftField: 'MemberID', rightTable: 'tblLoans', rightField: 'MemberID' }],
      columns: [
        { field: 'Surname', table: 'tblMembers', show: true, criteria: [''] },
        { field: 'MemberID', table: 'tblLoans', show: true, criteria: [''] },
      ],
      totals: false,
    },
  ],
})

const wsOf = (model: DatabaseModel = libraryModel) => newWorkspace(model, visibleData)
const table = (ws: Workspace, name: string): Table => ws.model.tables.find((t) => t.name === name)!
const edit = (ws: Workspace, name: string, change: (fields: Field[]) => Field[], over: Partial<DesignEdit> = {}): DesignEdit => {
  const t = table(ws, name)
  return { table: name, edited: { ...t, fields: change(t.fields.map((f) => ({ ...f }))) }, renames: {}, ...over }
}
const tableWs = (fields: Field[], rows: Record<string, CellValue>[], primaryKey: string[] = []): Workspace =>
  newWorkspace({ tables: [{ name: 't', fields, primaryKey }], relationships: [], queries: [] }, { t: rows })
const apply = async (ws: Workspace, e: DesignEdit) => {
  const r = await applyDesign(ws, e)
  if (!r.ok) throw new Error(r.message)
  return r.value
}

describe('planDesign / applyDesign', () => {
  it('new field gets null for existing rows', async () => {
    const ws = wsOf()
    const out = await apply(ws, edit(ws, 'tblMembers', (f) => [...f, { name: 'Notes', type: 'ShortText' }]))
    expect(out.data.tblMembers).toHaveLength(10)
    expect(out.data.tblMembers.every((r) => r.Notes === null)).toBe(true)
    expect(out.data.tblMembers[0].Surname).toBe(visibleData.tblMembers[0].Surname)
  })

  it('new field takes its default value, converted', async () => {
    const ws = wsOf()
    const out = await apply(ws, edit(ws, 'tblMembers', (f) => [...f, { name: 'Active', type: 'YesNo', defaultValue: 'Yes' }]))
    expect(out.data.tblMembers.every((r) => r.Active === true)).toBe(true)
  })

  it('new AutoNumber field numbers existing rows', async () => {
    const ws = tableWs([{ name: 'Name', type: 'ShortText' }], [{ Name: 'a' }, { Name: 'b' }, { Name: 'c' }])
    const out = await apply(ws, {
      table: 't',
      edited: { name: 't', fields: [{ name: 'ID', type: 'AutoNumber' }, { name: 'Name', type: 'ShortText' }], primaryKey: ['ID'] },
      renames: {},
    })
    expect(out.data.t.map((r) => r.ID)).toEqual([1, 2, 3])
    expect(out.autoCounters.t).toBe(3)
  })

  it('field rename carries data and relationships', async () => {
    const ws = wsOf(withQuery())
    const e1 = edit(ws, 'tblMembers', (f) => f.map((x) => (x.name === 'Surname' ? { ...x, name: 'LastName' } : x)), {
      renames: { Surname: 'LastName' },
    })
    const w1 = await apply(ws, e1)
    expect(w1.data.tblMembers[0].LastName).toBe(visibleData.tblMembers[0].Surname)
    expect('Surname' in w1.data.tblMembers[0]).toBe(false)
    expect(w1.model.queries[0].columns[0].field).toBe('LastName')

    const e2 = edit(w1, 'tblMembers', (f) => f.map((x) => (x.name === 'MemberID' ? { ...x, name: 'MemNo' } : x)), {
      renames: { MemberID: 'MemNo' },
    })
    const w2 = await apply(w1, e2)
    expect(table(w2, 'tblMembers').primaryKey).toEqual(['MemNo'])
    expect(w2.model.relationships.find((r) => r.id === 'members-loans')!.oneField).toBe('MemNo')
    expect(w2.model.queries[0].joins[0].leftField).toBe('MemNo')
    expect(w2.model.queries[0].joins[0].rightField).toBe('MemberID')
    expect(w2.model.queries[0].columns[1].field).toBe('MemberID')

    const e3 = edit(w2, 'tblLoans', (f) => f.map((x) => (x.name === 'MemberID' ? { ...x, name: 'MemNo' } : x)), {
      renames: { MemberID: 'MemNo' },
    })
    const w3 = await apply(w2, e3)
    expect(w3.model.relationships.find((r) => r.id === 'members-loans')!.manyField).toBe('MemNo')
    expect(w3.model.queries[0].joins[0].rightField).toBe('MemNo')
    expect(w3.model.queries[0].columns[1].field).toBe('MemNo')
    expect(w3.data.tblLoans[0].MemNo).toBe(visibleData.tblLoans[0].MemberID)
  })

  it('deleting a field warns and removes its data', async () => {
    const ws = wsOf()
    const e = edit(ws, 'tblMembers', (f) => f.filter((x) => x.name !== 'Email'))
    const plan = await planDesign(ws, e)
    expect(plan.blockers).toEqual([])
    expect(plan.warnings).toEqual(["You are about to permanently delete the field 'Email' and all the data in it."])
    const out = await apply(ws, e)
    expect('Email' in out.data.tblMembers[0]).toBe(false)
    expect(out.data.tblMembers[0].Surname).toBeDefined()
  })

  it('deleting a relationship field is a blocker', async () => {
    const ws = wsOf()
    const e = edit(ws, 'tblLoans', (f) => f.filter((x) => x.name !== 'BookID'))
    const plan = await planDesign(ws, e)
    expect(plan.blockers).toEqual(["The field 'BookID' is part of a relationship. Delete the relationship first."])
  })

  it('shrinking text size truncates and warns with the count', async () => {
    const ws = wsOf()
    const longer = visibleData.tblMembers.filter((r) => String(r.Surname).length > 4).length
    const e = edit(ws, 'tblMembers', (f) => f.map((x) => (x.name === 'Surname' ? { ...x, fieldSize: 4 } : x)))
    const plan = await planDesign(ws, e)
    expect(longer).toBeGreaterThan(0)
    expect(plan.warnings).toEqual([
      `Some data may be lost. The size of the field 'Surname' is smaller than before, so ${longer} value(s) will be cut off or removed.`,
    ])
    const out = await apply(ws, e)
    expect(out.data.tblMembers.every((r) => String(r.Surname).length <= 4)).toBe(true)
    expect(out.data.tblMembers[0].Surname).toBe(String(visibleData.tblMembers[0].Surname).slice(0, 4))
  })

  it('lowering Integer to Byte nulls out-of-range values', async () => {
    const ws = tableWs([{ name: 'N', type: 'Number', fieldSize: 'Integer' }], [{ N: 5 }, { N: 300 }, { N: -1 }, { N: null }])
    const e: DesignEdit = {
      table: 't',
      edited: { name: 't', fields: [{ name: 'N', type: 'Number', fieldSize: 'Byte' }], primaryKey: [] },
      renames: {},
    }
    const plan = await planDesign(ws, e)
    expect(plan.warnings).toEqual([
      "Some data may be lost. The size of the field 'N' is smaller than before, so 2 value(s) will be cut off or removed.",
    ])
    expect((await apply(ws, e)).data.t.map((r) => r.N)).toEqual([5, null, null, null])
  })

  it('type change Text→Number keeps convertible values, nulls the rest, warning counts them', async () => {
    const ws = tableWs([{ name: 'V', type: 'ShortText' }], [{ V: '12' }, { V: 'abc' }, { V: '' }])
    const e: DesignEdit = {
      table: 't',
      edited: { name: 't', fields: [{ name: 'V', type: 'Number', fieldSize: 'LongInteger' }], primaryKey: [] },
      renames: {},
    }
    const plan = await planDesign(ws, e)
    expect(plan.warnings).toEqual(["Some data may be lost. 1 value(s) in 'V' can't be converted to Number and will be deleted."])
    expect((await apply(ws, e)).data.t.map((r) => r.V)).toEqual([12, null, null])
  })

  it('type change to Date/Time converts dd/mm/yyyy text', async () => {
    const ws = tableWs([{ name: 'D', type: 'ShortText' }], [{ D: '25/12/2026' }, { D: 'nope' }])
    const e: DesignEdit = {
      table: 't',
      edited: { name: 't', fields: [{ name: 'D', type: 'DateTime', validationRule: '>#2030-01-01#', required: true }], primaryKey: [] },
      renames: {},
    }
    const out = await apply(ws, e)
    expect(out.data.t.map((r) => r.D)).toEqual(['2026-12-25', null])
  })

  it('type change from Date/Time to text gives dd/mm/yyyy', async () => {
    const ws = tableWs([{ name: 'D', type: 'DateTime' }], [{ D: '2026-12-25' }])
    const e: DesignEdit = {
      table: 't',
      edited: { name: 't', fields: [{ name: 'D', type: 'ShortText' }], primaryKey: [] },
      renames: {},
    }
    expect((await apply(ws, e)).data.t[0].D).toBe('25/12/2026')
  })

  it('change to/from AutoNumber with data is a blocker', async () => {
    const ws = wsOf()
    const toAuto = edit(ws, 'tblMembers', (f) => f.map((x) => (x.name === 'Year' ? { name: 'Year', type: 'AutoNumber' } : x)))
    expect((await planDesign(ws, toAuto)).blockers).toEqual([
      "The field 'Year' can't be changed to or from AutoNumber while the table has records.",
    ])
    const ws2 = tableWs([{ name: 'ID', type: 'AutoNumber' }], [{ ID: 1 }])
    const fromAuto: DesignEdit = { table: 't', edited: { name: 't', fields: [{ name: 'ID', type: 'Number' }], primaryKey: [] }, renames: {} }
    expect((await planDesign(ws2, fromAuto)).blockers).toHaveLength(1)
    const empty = tableWs([{ name: 'ID', type: 'AutoNumber' }], [])
    expect((await planDesign(empty, fromAuto)).blockers).toEqual([])
  })

  it('primary key with duplicates is a blocker with the exact message', async () => {
    const ws = wsOf()
    const e = edit(ws, 'tblMembers', (f) => f, { edited: { ...table(ws, 'tblMembers'), primaryKey: ['Year'] } })
    expect((await planDesign(ws, e)).blockers).toEqual([DUPLICATE_KEY_MESSAGE])
    expect(DUPLICATE_KEY_MESSAGE).toBe(
      'The changes you requested to the table were not successful because they would create duplicate values in the index, primary key, or relationship. Change the data in the field or fields that contain duplicate data, remove the index, or redefine the index to permit duplicate entries and try again.',
    )
    const nulls = tableWs([{ name: 'K', type: 'ShortText' }], [{ K: 'a' }, { K: null }])
    const e2: DesignEdit = { table: 't', edited: { ...table(nulls, 't'), primaryKey: ['K'] }, renames: {} }
    expect((await planDesign(nulls, e2)).blockers).toEqual([DUPLICATE_KEY_MESSAGE])
  })

  it('cancel leaves workspace unchanged', async () => {
    const ws = wsOf(withQuery())
    const snapshot = structuredClone(ws)
    const e = edit(ws, 'tblMembers', (f) => f.filter((x) => x.name !== 'Email').map((x) => (x.name === 'Surname' ? { ...x, name: 'LastName', fieldSize: 3 } : x)), {
      renames: { Surname: 'LastName' },
    })
    await planDesign(ws, e)
    expect(ws).toEqual(snapshot)
  })

  it('applyDesign never mutates the input workspace or shared rows', async () => {
    const ws = wsOf()
    const snapshot = structuredClone(ws)
    await apply(ws, edit(ws, 'tblMembers', (f) => f.map((x) => (x.name === 'Surname' ? { ...x, fieldSize: 3 } : x))))
    expect(ws).toEqual(snapshot)
  })

  it('applyDesign refuses when there are blockers', async () => {
    const ws = wsOf()
    const e = edit(ws, 'tblLoans', (f) => f.filter((x) => x.name !== 'BookID'))
    const r = await applyDesign(ws, e)
    expect(r).toEqual({ ok: false, message: "The field 'BookID' is part of a relationship. Delete the relationship first." })
  })

  it('changing a validation rule or default leaves data alone', async () => {
    const ws = wsOf()
    const out = await apply(ws, edit(ws, 'tblMembers', (f) => f.map((x) => (x.name === 'Year' ? { ...x, validationRule: '>100', defaultValue: '7' } : x))))
    expect(out.data.tblMembers).toEqual(visibleData.tblMembers)
  })
})

describe('C3: Yes/No values are never Null after a design change', () => {
  it('a new Yes/No field fills existing rows with No (or its valid default)', async () => {
    const ws = wsOf()
    const out = await apply(ws, edit(ws, 'tblMembers', (f) => [...f, { name: 'Paid', type: 'YesNo' }]))
    expect(out.data.tblMembers.every((r) => r.Paid === false)).toBe(true)
    const bad = await apply(ws, edit(ws, 'tblMembers', (f) => [...f, { name: 'Paid', type: 'YesNo', defaultValue: 'maybe' }]))
    expect(bad.data.tblMembers.every((r) => r.Paid === false)).toBe(true)
  })

  it('a new Yes/No field on existing rows matches the criteria No', async () => {
    const ws = await apply(wsOf(), edit(wsOf(), 'tblMembers', (f) => [...f, { name: 'Paid', type: 'YesNo' }]))
    const p = prepareQuery(ws, {
      name: 'q',
      sources: ['tblMembers'],
      joins: [],
      columns: [{ field: 'Paid', table: 'tblMembers', show: true, criteria: ['No'] }],
      totals: false,
    })
    if (!p.ok) throw new Error(p.message)
    const r = await executeQuery(ws, p.cq, {})
    if (!r.ok) throw new Error(r.message)
    expect(r.result.rows).toHaveLength(ws.data.tblMembers.length)
  })

  it('a type change to Yes/No turns values that will not convert (and blanks) into No, counted in the warning', async () => {
    const ws = tableWs([{ name: 'V', type: 'ShortText' }], [{ V: 'Yes' }, { V: 'maybe' }, { V: null }, { V: 'no' }])
    const e = edit(ws, 't', () => [{ name: 'V', type: 'YesNo' }])
    expect((await planDesign(ws, e)).warnings).toEqual([
      "Some data may be lost. 1 value(s) in 'V' can't be converted to Yes/No and will be deleted.",
    ])
    expect((await apply(ws, e)).data.t.map((r) => r.V)).toEqual([true, false, false, false])
  })
})

describe('field names that are also object keys', () => {
  it('a field called constructor keeps its data when another field is renamed', async () => {
    const ws = tableWs([{ name: 'ID', type: 'Number' }, { name: 'constructor', type: 'ShortText' }], [{ ID: 1, constructor: 'a' }], ['ID'])
    const e = edit(ws, 't', (f) => f.map((x) => (x.name === 'ID' ? { ...x, name: 'Key' } : x)), { renames: { ID: 'Key' } })
    expect((await planDesign(ws, e)).warnings).toEqual([])
    expect((await apply(ws, e)).data.t).toEqual([{ Key: 1, constructor: 'a' }])
  })
})


describe('field rename follows forms and reports', () => {
  const membersForm = (source: string) => ({
    ...formDef({ name: 'frmM', source }),
    header: { height: 10, controls: [{ id: 'h', kind: 'textbox' as const, name: 'hs', source: 'Surname', rect: { x: 0, y: 0, w: 1, h: 1 } }] },
    detail: {
      height: 10,
      controls: [
        { id: 'a', kind: 'textbox' as const, name: 'Surname', source: 'Surname', rect: { x: 0, y: 0, w: 1, h: 1 } },
        { id: 'b', kind: 'textbox' as const, name: 'Calc', source: '=[Surname]', rect: { x: 0, y: 0, w: 1, h: 1 } },
        { id: 'c', kind: 'label' as const, name: 'lbl', caption: 'Surname', rect: { x: 0, y: 0, w: 1, h: 1 } },
      ],
    },
    footer: { height: 10, controls: [] },
  })
  const membersReport = (source: string) => {
    const r = reportDef({ name: 'rptM', source, groups: [{ field: 'Surname', dir: 'asc', header: true, footer: false }], sort: [{ field: 'Surname', dir: 'desc' }], groupHeaders: [{ height: 10, controls: [{ id: 'g', kind: 'textbox', name: 'g', source: 'Surname', rect: { x: 0, y: 0, w: 1, h: 1 } }] }], groupFooters: [null] })
    r.detail = { height: 10, controls: [{ id: 'd', kind: 'textbox', name: 'd', source: 'Surname', rect: { x: 0, y: 0, w: 1, h: 1 } }] }
    r.reportFooter = { height: 10, controls: [{ id: 'rf', kind: 'textbox', name: 'rf', source: '=Count([Surname])', rect: { x: 0, y: 0, w: 1, h: 1 } }] }
    return r
  }
  const rename = async (ws: Workspace, tableName: string) =>
    apply(ws, edit(ws, tableName, (f) => f.map((x) => (x.name === 'Surname' ? { ...x, name: 'LastName' } : x)), { renames: { Surname: 'LastName' } }))

  it('rewrites control sources, group and sort fields of forms and reports on that table', async () => {
    const ws0 = wsOf()
    const ws: Workspace = { ...ws0, model: { ...ws0.model, forms: [membersForm('tblMembers')], reports: [membersReport('tblMembers')] } }
    const out = await rename(ws, 'tblMembers')
    const f = out.model.forms![0]
    expect(f.header.controls[0].source).toBe('LastName')
    expect(f.detail.controls[0].source).toBe('LastName')
    expect(f.detail.controls[1].source).toBe('=[Surname]') // expressions are not rewritten
    expect(f.detail.controls[2].caption).toBe('Surname')
    const r = out.model.reports![0]
    expect(r.groups[0].field).toBe('LastName')
    expect(r.sort[0].field).toBe('LastName')
    expect(r.groupHeaders[0]!.controls[0].source).toBe('LastName')
    expect(r.groupFooters[0]).toBeNull()
    expect(r.detail.controls[0].source).toBe('LastName')
    expect(r.reportFooter.controls[0].source).toBe('=Count([Surname])')
  })
  it('leaves forms and reports on another table, and absent arrays, alone', async () => {
    const ws0 = wsOf()
    const ws: Workspace = { ...ws0, model: { ...ws0.model, forms: [membersForm('tblBooks')], reports: [membersReport('tblBooks')] } }
    const out = await rename(ws, 'tblMembers')
    expect(out.model.forms).toEqual(ws.model.forms)
    expect(out.model.reports).toEqual(ws.model.reports)
    const plain = await rename(wsOf(), 'tblMembers')
    expect(plain.model.forms).toBeUndefined()
  })
})
