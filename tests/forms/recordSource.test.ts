// Records behind a form (Plan 4 Task 5): table rows by reference, saved-query rows converted like a
// query run, record lookup by reference, and how a control's source is read.
import { describe, expect, it } from 'vitest'
import {
  columnIndex,
  formRecordSource,
  isAggregateExpr,
  queryRecords,
  storedIndex,
  tableRecords,
} from '../../src/forms/recordSource'
import type { QueryDef } from '../../src/model/types'
import { starterLibraryNoRelationships } from '../../src/starter/library'
import { deleteRecord } from '../../src/workspace/records'
import type { Workspace } from '../../src/workspace/types'
import { newWorkspace } from '../../src/workspace/workspace'
import { formDef } from '../fixtures/formsReports'

const qryCheap: QueryDef = {
  name: 'qryCheap',
  sources: ['tblBooks'],
  joins: [],
  columns: [
    { field: 'Title', table: 'tblBooks', show: true, criteria: [] },
    { field: 'Price', table: 'tblBooks', show: true, criteria: ['<8'] },
    { field: 'Published', table: 'tblBooks', show: true, criteria: [] },
    { field: 'InStock', table: 'tblBooks', show: true, criteria: [] },
  ],
  totals: false,
}

function ws(): Workspace {
  const w = newWorkspace(starterLibraryNoRelationships.model, starterLibraryNoRelationships.data)
  return { ...w, model: { ...w.model, queries: [qryCheap] } }
}

describe('form record source', () => {
  it('a table source gives the stored rows themselves (same objects) and the table fields', () => {
    const w = ws()
    const src = formRecordSource(w, formDef())
    expect(src).toMatchObject({ ok: true, kind: 'table', readOnly: false })
    if (!src.ok || src.kind !== 'table') throw new Error('expected a table')
    const recs = tableRecords(w, src.table)
    expect(recs.rows).toHaveLength(10)
    expect(recs.rows[0]).toBe(w.data.tblBooks[0])
    expect(recs.columns).toEqual(['BookID', 'Title', 'Author', 'Genre', 'Price', 'Published', 'InStock'])
    expect(recs.fields[4]?.type).toBe('Currency')
  })

  it('the source name is matched ignoring case; a saved query is read-only', () => {
    const w = ws()
    expect(formRecordSource(w, formDef({ source: 'TBLBOOKS' }))).toMatchObject({ ok: true, kind: 'table' })
    expect(formRecordSource(w, formDef({ source: 'qrycheap', detail: { height: 40, controls: [] } }))).toMatchObject({
      ok: true,
      kind: 'query',
      readOnly: true,
    })
  })

  it('a missing source or bound field gives the form problem message', () => {
    const w = ws()
    expect(formRecordSource(w, formDef({ source: 'tblGone' }))).toEqual({
      ok: false,
      message: "Cannot find the input table or query 'tblGone'.",
    })
    const bad = formDef({
      detail: { height: 40, controls: [{ id: 'x', kind: 'textbox', name: 'txtISBN', source: 'ISBN', rect: { x: 0, y: 0, w: 10, h: 10 } }] },
    })
    expect(formRecordSource(w, bad)).toEqual({ ok: false, message: "The field 'ISBN' used by the control 'txtISBN' is not in 'tblBooks'." })
  })

  it('query rows are converted like a query run (Yes/No as booleans, dates as stored)', async () => {
    const w = ws()
    const r = await queryRecords(w, qryCheap, {})
    if (!r.ok) throw new Error(r.message)
    expect(r.records.columns).toEqual(['Title', 'Price', 'Published', 'InStock'])
    expect(r.records.rows.map((x) => x.Title)).toEqual(['The Silent Harbour', 'River of Glass', 'Midnight Library Cat', 'The Quiet Detective'])
    expect(r.records.rows[0]).toEqual({ Title: 'The Silent Harbour', Price: 7.99, Published: '2015-03-12', InStock: true })
    expect(r.records.fields[1]?.type).toBe('Currency')
  })

  it('a broken query gives its message', async () => {
    const w = ws()
    const broken: QueryDef = { ...qryCheap, sources: ['tblNothing'] }
    const r = await queryRecords(w, broken, {})
    expect(r.ok).toBe(false)
  })

  it('a stored record is found by reference, not by its old index', async () => {
    const w = ws()
    const third = w.data.tblBooks[2]
    const del = await deleteRecord(w, 'tblBooks', 0)
    if (!del.ok) throw new Error(del.message)
    expect(storedIndex(del.value.data.tblBooks, third)).toBe(1)
    expect(storedIndex(del.value.data.tblBooks, w.data.tblBooks[0])).toBe(-1)
    // the workspace it came from is unchanged
    expect(w.data.tblBooks).toHaveLength(10)
  })

  it('columns are matched ignoring case; aggregate expressions are recognised', () => {
    expect(columnIndex(['BookID', 'Title'], 'title')).toBe(1)
    expect(columnIndex(['BookID', 'Title'], 'ISBN')).toBe(-1)
    expect(isAggregateExpr('=Sum([Price])')).toBe(true)
    expect(isAggregateExpr('= count(*)')).toBe(true)
    expect(isAggregateExpr('=[Price]*2')).toBe(false)
    expect(isAggregateExpr('=[Summary]')).toBe(false)
  })
})
