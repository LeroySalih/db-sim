import { describe, expect, it } from 'vitest'
import { libraryModel, visibleData } from '../fixtures/library'
import {
  checkObjectName,
  createTable,
  deleteQuery,
  deleteTable,
  newWorkspace,
  renameQuery,
  renameTable,
} from '../../src/workspace/workspace'
import { starterLibrary, starterLibraryNoRelationships } from '../../src/starter/library'
import { formsOf, reportsOf } from '../../src/model/types'
import type { DatabaseModel, QueryDef } from '../../src/model/types'
import { formDef, reportDef } from '../fixtures/formsReports'
import { saveForm } from '../../src/workspace/forms'
import { saveReport } from '../../src/workspace/reports'
import { saveQuery } from '../../src/workspace/queries'

const query = (over: Partial<QueryDef> = {}): QueryDef => ({
  name: 'qryBooks',
  sources: ['tblBooks'],
  joins: [],
  columns: [{ field: 'Title', table: 'tblBooks', show: true, criteria: [''] }],
  totals: false,
  ...over,
})

const noRels = (): DatabaseModel => ({ ...libraryModel, relationships: [] })

describe('newWorkspace', () => {
  it('sets AutoNumber counters from data', () => {
    const ws = newWorkspace(libraryModel, visibleData)
    expect(ws.autoCounters.tblBooks).toBe(10)
    expect(ws.autoCounters.tblMembers).toBe(10)
    expect(ws.layout).toEqual({ relationships: {} })
  })
  it('uses 0 when there is no AutoNumber data', () => {
    const ws = newWorkspace(libraryModel, {})
    expect(ws.autoCounters.tblBooks).toBe(0)
  })
})

describe('checkObjectName', () => {
  const ws = newWorkspace(libraryModel, visibleData)
  it('rejects blank, duplicate and over-long names', () => {
    expect(checkObjectName(ws, '')).not.toBeNull()
    expect(checkObjectName(ws, '  ')).not.toBeNull()
    expect(checkObjectName(ws, 'tblbooks')).toBe("The object 'tblbooks' already exists. Use a different name.")
    expect(checkObjectName(ws, 'a'.repeat(65))).not.toBeNull()
    expect(checkObjectName(ws, 'a.b')).not.toBeNull()
    expect(checkObjectName(ws, 'a[b')).not.toBeNull()
    expect(checkObjectName(ws, 'a!b')).not.toBeNull()
    expect(checkObjectName(ws, 'a]b')).not.toBeNull()
    expect(checkObjectName(ws, 'a`b')).not.toBeNull()
    expect(checkObjectName(ws, ' lead')).not.toBeNull()
    expect(checkObjectName(ws, 'trail ')).not.toBeNull()
  })
  it('accepts a good name and 64 characters', () => {
    expect(checkObjectName(ws, 'tblNew')).toBeNull()
    expect(checkObjectName(ws, 'a'.repeat(64))).toBeNull()
  })
  it('checks uniqueness against queries too', () => {
    const w = { ...ws, model: { ...ws.model, queries: [query()] } }
    expect(checkObjectName(w, 'QRYBOOKS')).not.toBeNull()
  })
  it('an existing name is allowed when it is the object being renamed to the same name with different case', () => {
    expect(checkObjectName(ws, 'TBLBOOKS', 'tblBooks')).toBeNull()
    expect(checkObjectName(ws, 'tblMembers', 'tblBooks')).not.toBeNull()
  })
})

describe('createTable', () => {
  it('adds an empty table', () => {
    const ws = newWorkspace(noRels(), visibleData)
    const t = { name: 'tblNew', fields: [{ name: 'ID', type: 'AutoNumber' as const }], primaryKey: ['ID'] }
    const r = createTable(ws, t)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.model.tables.map((x) => x.name)).toContain('tblNew')
    expect(r.value.data.tblNew).toEqual([])
    expect(r.value.autoCounters.tblNew).toBe(0)
    expect(ws.model.tables).toHaveLength(3)
    expect(ws.data.tblNew).toBeUndefined()
  })
  it('refuses a duplicate name', () => {
    const ws = newWorkspace(noRels(), visibleData)
    const r = createTable(ws, { name: 'TBLBOOKS', fields: [], primaryKey: [] })
    expect(r).toEqual({ ok: false, message: "The object 'TBLBOOKS' already exists. Use a different name." })
  })
})

describe('table box positions in the Relationships window', () => {
  const withLayout = () => {
    const ws = newWorkspace(starterLibraryNoRelationships.model, starterLibraryNoRelationships.data)
    return { ...ws, layout: { relationships: { tblMembers: { x: 30, y: 40 }, tblBooks: { x: 300, y: 20 } } } }
  }
  it('rename moves the position to the new name and removes the old key', () => {
    const ws = withLayout()
    const before = JSON.stringify(ws)
    const r = renameTable(ws, 'tblMembers', 'tblPeople')
    if (!r.ok) throw new Error(r.message)
    expect(r.value.layout.relationships).toEqual({ tblPeople: { x: 30, y: 40 }, tblBooks: { x: 300, y: 20 } })
    expect(r.value.layout.relationships.tblMembers).toBeUndefined()
    expect(JSON.stringify(ws)).toBe(before)
  })
  it('delete removes the position', () => {
    const ws = withLayout()
    const before = JSON.stringify(ws)
    const r = deleteTable(ws, 'tblMembers')
    if (!r.ok) throw new Error(r.message)
    expect(r.value.layout.relationships).toEqual({ tblBooks: { x: 300, y: 20 } })
    expect(JSON.stringify(ws)).toBe(before)
  })
})

describe('renameTable', () => {
  it('updates relationships and queries', () => {
    const q = query({
      sources: ['tblBooks', 'tblLoans'],
      joins: [
        { leftTable: 'tblBooks', leftField: 'BookID', rightTable: 'tblLoans', rightField: 'BookID' },
        { leftTable: 'tblLoans', leftField: 'BookID', rightTable: 'tblBooks', rightField: 'BookID' },
      ],
      columns: [
        { field: 'Title', table: 'tblBooks', show: true, criteria: [''] },
        { field: 'LoanID', table: 'tblLoans', show: true, criteria: [''] },
        { field: 'X: [tblBooks].[Price] * 2', show: true, criteria: [''] },
      ],
    })
    const ws0 = newWorkspace({ ...libraryModel, queries: [q] }, visibleData)
    const snapshot = JSON.stringify(ws0)
    const r = renameTable(ws0, 'tblBooks', 'tblTitles')
    expect(JSON.stringify(ws0)).toBe(snapshot)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const ws = r.value
    expect(ws.model.relationships.find((x) => x.id === 'books-loans')!.oneTable).toBe('tblTitles')
    expect(ws.model.relationships.find((x) => x.id === 'members-loans')!.oneTable).toBe('tblMembers')
    const nq = ws.model.queries[0]
    expect(nq.sources).toEqual(['tblTitles', 'tblLoans'])
    expect(nq.joins[0].leftTable).toBe('tblTitles')
    expect(nq.joins[1].rightTable).toBe('tblTitles')
    expect(nq.joins[1].leftTable).toBe('tblLoans')
    expect(nq.columns[0].table).toBe('tblTitles')
    expect(nq.columns[1].table).toBe('tblLoans')
    expect(ws.model.tables.find((t) => t.name === 'tblTitles')!.primaryKey).toEqual(['BookID'])
    expect(ws.data.tblTitles).toHaveLength(10)
    expect(ws.data.tblBooks).toBeUndefined()
    expect(ws.autoCounters.tblTitles).toBe(10)
    expect(ws.autoCounters.tblBooks).toBeUndefined()
  })
  it('rename does not touch expression text in calculated fields', () => {
    const q = query({ columns: [{ field: 'X: [tblBooks].[Price] * 2', show: true, criteria: ['>tblBooks'] }] })
    const ws0 = newWorkspace({ ...libraryModel, queries: [q] }, visibleData)
    const r = renameTable(ws0, 'tblBooks', 'tblTitles')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.model.queries[0].columns[0].field).toBe('X: [tblBooks].[Price] * 2')
    expect(r.value.model.queries[0].columns[0].criteria).toEqual(['>tblBooks'])
  })
  it('refuses a duplicate or invalid new name, and an unknown table', () => {
    const ws = newWorkspace(libraryModel, visibleData)
    expect(renameTable(ws, 'tblBooks', 'tblMembers').ok).toBe(false)
    expect(renameTable(ws, 'tblBooks', 'a.b').ok).toBe(false)
    expect(renameTable(ws, 'nope', 'tblX').ok).toBe(false)
  })
  it('allows a case-only rename', () => {
    const ws = newWorkspace(libraryModel, visibleData)
    const r = renameTable(ws, 'tblBooks', 'TblBooks')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.data.TblBooks).toHaveLength(10)
  })
})

describe('deleteTable', () => {
  it('delete refused while in a relationship', () => {
    const ws = newWorkspace(libraryModel, visibleData)
    const r = deleteTable(ws, 'tblBooks')
    expect(r).toEqual({
      ok: false,
      message:
        'To delete this table, you must first delete its relationships to other tables in the Relationships window.',
    })
  })
  it('delete removes data, counters and any query that is not a source of another', () => {
    const qOnly = query({ name: 'qryOnlyBooks', sources: ['tblBooks'] })
    const qOther = query({ name: 'qryMembers', sources: ['tblMembers'] })
    const model: DatabaseModel = { ...noRels(), queries: [qOnly, qOther] }
    const ws = newWorkspace(model, visibleData)
    const snapshot = JSON.stringify(ws)
    const r = deleteTable(ws, 'tblBooks')
    expect(JSON.stringify(ws)).toBe(snapshot)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.model.tables.map((t) => t.name)).toEqual(['tblMembers', 'tblLoans'])
    expect(r.value.data.tblBooks).toBeUndefined()
    expect(r.value.autoCounters.tblBooks).toBeUndefined()
    expect(r.value.model.queries.map((q) => q.name)).toEqual(['qryMembers'])
  })
  it('delete refused when another query uses the table as a source', () => {
    const base = query({ name: 'qryBase', sources: ['tblBooks'] })
    const derived = query({ name: 'qryDerived', sources: ['qryBase'] })
    const model: DatabaseModel = { ...noRels(), queries: [base, derived] }
    const ws = newWorkspace(model, visibleData)
    expect(deleteTable(ws, 'tblBooks')).toEqual({
      ok: false,
      message: "The table 'tblBooks' is used by the query 'qryBase'. Delete the query first.",
    })
    // a query that uses the table directly is named even when also checked first
    const other = query({ name: 'qryOther', sources: ['tblMembers', 'tblBooks'] })
    const ws2 = newWorkspace({ ...noRels(), queries: [other] }, visibleData)
    const r = deleteTable(ws2, 'tblBooks')
    expect(r.ok).toBe(true) // sole user of the table, not a source of another query: removed with it
  })
})

describe('starter library', () => {
  it('matches the fixture and has a relationship-free variant', () => {
    expect(starterLibrary.model).toEqual({ ...libraryModel, forms: [], reports: [] })
    expect(starterLibrary.data).toEqual(visibleData)
    expect(starterLibraryNoRelationships.model.relationships).toEqual([])
    expect(starterLibraryNoRelationships.model.tables).toEqual(libraryModel.tables)
    expect(starterLibraryNoRelationships.data).toEqual(visibleData)
  })
})

describe('renameQuery', () => {
  it('renames the query and every reference to it in other queries', () => {
    const base = query({ name: 'qryBase' })
    const derived = query({
      name: 'qryDerived',
      sources: ['qryBase'],
      joins: [{ leftTable: 'qryBase', leftField: 'Title', rightTable: 'qryBase', rightField: 'Title' }],
      columns: [{ field: 'Title', table: 'qryBase', show: true, criteria: [''] }],
    })
    const ws = newWorkspace({ ...noRels(), queries: [base, derived] }, visibleData)
    const snapshot = JSON.stringify(ws)
    const r = renameQuery(ws, 'qryBase', 'qryTitles')
    expect(JSON.stringify(ws)).toBe(snapshot)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const [a, b] = r.value.model.queries
    expect(a.name).toBe('qryTitles')
    expect(b.sources).toEqual(['qryTitles'])
    expect(b.joins[0]).toMatchObject({ leftTable: 'qryTitles', rightTable: 'qryTitles' })
    expect(b.columns[0].table).toBe('qryTitles')
  })
  it('refuses a duplicate name and an unknown query', () => {
    const ws = newWorkspace({ ...noRels(), queries: [query()] }, visibleData)
    expect(renameQuery(ws, 'qryBooks', 'tblBooks')).toEqual({
      ok: false,
      message: "The object 'tblBooks' already exists. Use a different name.",
    })
    expect(renameQuery(ws, 'nope', 'qryX')).toEqual({ ok: false, message: "The query 'nope' does not exist." })
  })
})

describe('deleteQuery', () => {
  it('removes the query', () => {
    const ws = newWorkspace({ ...noRels(), queries: [query()] }, visibleData)
    const r = deleteQuery(ws, 'qryBooks')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.model.queries).toEqual([])
    expect(ws.model.queries).toHaveLength(1)
  })
  it('is refused while another query uses it as a source', () => {
    const base = query({ name: 'qryBase' })
    const derived = query({ name: 'qryDerived', sources: ['qryBase'] })
    const ws = newWorkspace({ ...noRels(), queries: [base, derived] }, visibleData)
    expect(deleteQuery(ws, 'qryBase')).toEqual({
      ok: false,
      message: "The query 'qryBase' is used by the query 'qryDerived'. Delete that query first.",
    })
    expect(deleteQuery(ws, 'nope')).toEqual({ ok: false, message: "The query 'nope' does not exist." })
  })
})

describe('star columns follow a rename (M2)', () => {
  it('renameTable rewrites Old.* to New.*', () => {
    const ws = newWorkspace(noRels(), visibleData)
    const q = query({ columns: [{ field: 'tblBooks.*', table: 'tblBooks', show: true, criteria: [''] }] })
    const r = renameTable({ ...ws, model: { ...ws.model, queries: [q] } }, 'tblBooks', 'tblTitles')
    if (!r.ok) throw new Error(r.message)
    expect(r.value.model.queries[0].columns[0]).toMatchObject({ field: 'tblTitles.*', table: 'tblTitles' })
  })

  it('renameQuery rewrites Old.* in the queries that use it', () => {
    const ws = newWorkspace(noRels(), visibleData)
    const base = query({ name: 'qryBase' })
    const top = query({ name: 'qryTop', sources: ['qryBase'], columns: [{ field: 'qryBase.*', table: 'qryBase', show: true, criteria: [''] }] })
    const r = renameQuery({ ...ws, model: { ...ws.model, queries: [base, top] } }, 'qryBase', 'qryTitles')
    if (!r.ok) throw new Error(r.message)
    expect(r.value.model.queries[1].columns[0]).toMatchObject({ field: 'qryTitles.*', table: 'qryTitles' })
  })
})


describe('forms and reports in the workspace', () => {
  const base = () => newWorkspace(noRels(), visibleData)
  const withBoth = () => {
    let ws = base()
    const f = saveForm(ws, formDef())
    if (!f.ok) throw new Error(f.message)
    const r = saveReport(f.value, reportDef())
    if (!r.ok) throw new Error(r.message)
    return r.value
  }
  const qOver = () => {
    const r = saveQuery(withBoth(), query({ name: 'qryAll' }))
    if (!r.ok) throw new Error(r.message)
    return r.value
  }

  it('names are unique across all four object kinds (case-insensitive)', () => {
    const ws = withBoth()
    expect(checkObjectName(ws, 'FRMBOOKS')).toBe("The object 'FRMBOOKS' already exists. Use a different name.")
    expect(checkObjectName(ws, 'rptbooks')).toBe("The object 'rptbooks' already exists. Use a different name.")
    expect(checkObjectName(ws, 'TBLBOOKS')).not.toBeNull()
    expect(checkObjectName(ws, 'frmBooks', 'frmBooks')).toBeNull()
    expect(createTable(ws, { name: 'rptBooks', fields: [], primaryKey: [] }).ok).toBe(false)
    expect(renameTable(ws, 'tblMembers', 'frmBooks').ok).toBe(false)
    expect(saveQuery(ws, query({ name: 'RPTBOOKS' })).ok).toBe(false)
  })

  it('renameTable updates form and report sources', () => {
    const r = renameTable(withBoth(), 'tblBooks', 'tblTitles')
    if (!r.ok) throw new Error(r.message)
    expect(formsOf(r.value.model)[0].source).toBe('tblTitles')
    expect(reportsOf(r.value.model)[0].source).toBe('tblTitles')
    // unrelated tables leave sources alone
    const r2 = renameTable(withBoth(), 'tblMembers', 'tblPeople')
    if (!r2.ok) throw new Error(r2.message)
    expect(formsOf(r2.value.model)[0].source).toBe('tblBooks')
  })

  it('renameQuery updates form and report sources', () => {
    let ws = qOver()
    ws = { ...ws, model: { ...ws.model, forms: [formDef({ name: 'frmQ', source: 'qryAll' })], reports: [reportDef({ name: 'rptQ', source: 'qryAll' })] } }
    const r = renameQuery(ws, 'qryAll', 'qryEverything')
    if (!r.ok) throw new Error(r.message)
    expect(formsOf(r.value.model)[0].source).toBe('qryEverything')
    expect(reportsOf(r.value.model)[0].source).toBe('qryEverything')
  })

  it('deleteTable refused while a form uses it, message names the form', () => {
    expect(deleteTable(withBoth(), 'tblBooks')).toEqual({ ok: false, message: "The table 'tblBooks' is used by the form 'frmBooks'. Delete the form first." })
    const onlyReport = { ...withBoth(), model: { ...withBoth().model, forms: [] } }
    expect(deleteTable(onlyReport, 'tblBooks')).toEqual({ ok: false, message: "The table 'tblBooks' is used by the report 'rptBooks'. Delete the report first." })
    expect(deleteTable(withBoth(), 'tblMembers').ok).toBe(true)
  })

  it('a form saved with a differently cased source is stored canonical, so delete and rename follow it', () => {
    const f = saveForm(base(), formDef({ source: 'TBLBOOKS' }))
    if (!f.ok) throw new Error(f.message)
    expect(deleteTable(f.value, 'tblBooks')).toEqual({ ok: false, message: "The table 'tblBooks' is used by the form 'frmBooks'. Delete the form first." })
    const r = renameTable(f.value, 'tblBooks', 'tblTitles')
    if (!r.ok) throw new Error(r.message)
    expect(formsOf(r.value.model)[0].source).toBe('tblTitles')
    // hand-edited stored data with a different case is still honoured
    const stored = { ...base(), model: { ...base().model, reports: [reportDef({ source: 'TBLBOOKS' })] } }
    expect(deleteTable(stored, 'tblBooks').ok).toBe(false)
    const r2 = renameTable(stored, 'tblBooks', 'tblTitles')
    if (!r2.ok) throw new Error(r2.message)
    expect(reportsOf(r2.value.model)[0].source).toBe('tblTitles')
  })

  it('deleteTable is refused when a query it would delete is used by a form or report', () => {
    let ws = qOver()
    ws = { ...ws, model: { ...ws.model, forms: [], reports: [reportDef({ name: 'rptQ', source: 'qryAll' })] } }
    expect(deleteTable(ws, 'tblBooks')).toEqual({ ok: false, message: "The query 'qryAll' is used by the report 'rptQ'. Delete the report first." })
  })

  it('deleteQuery refused while a report uses it', () => {
    let ws = qOver()
    ws = { ...ws, model: { ...ws.model, forms: [], reports: [reportDef({ name: 'rptQ', source: 'qryAll' })] } }
    expect(deleteQuery(ws, 'qryAll')).toEqual({ ok: false, message: "The query 'qryAll' is used by the report 'rptQ'. Delete the report first." })
    ws = { ...ws, model: { ...ws.model, reports: [], forms: [formDef({ name: 'frmQ', source: 'qryAll' })] } }
    expect(deleteQuery(ws, 'qryAll')).toEqual({ ok: false, message: "The query 'qryAll' is used by the form 'frmQ'. Delete the form first." })
    ws = { ...ws, model: { ...ws.model, forms: [] } }
    expect(deleteQuery(ws, 'qryAll').ok).toBe(true)
  })

  it('rename and delete keep forms and reports that are unrelated, and tolerate a model without them', () => {
    const r = deleteTable(withBoth(), 'tblMembers')
    if (!r.ok) throw new Error(r.message)
    expect(formsOf(r.value.model)).toHaveLength(1)
    expect(reportsOf(r.value.model)).toHaveLength(1)
    const plain = newWorkspace(noRels(), visibleData)
    expect(plain.model.forms).toBeUndefined()
    expect(deleteTable(plain, 'tblMembers').ok).toBe(true)
  })
})
