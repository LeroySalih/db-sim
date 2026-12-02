import { describe, expect, it } from 'vitest'
import {
  createOpQueue,
  formDoc,
  hasUnsavedDesign,
  initialState,
  newFormDoc,
  newQueryDoc,
  newReportDoc,
  newTableDoc,
  reducer,
  relationshipsDoc,
  reportDoc,
  tableDoc,
  type AppState,
} from '../../src/app/state'
import { formDef, reportDef } from '../fixtures/formsReports'
import { newWorkspace } from '../../src/workspace/workspace'
import { starterLibrary } from '../../src/starter/library'
import type { OpResult, Workspace } from '../../src/workspace/types'

const ws0 = () => newWorkspace(starterLibrary.model, starterLibrary.data)

function withDocs(...names: string[]): AppState {
  let s = initialState(ws0())
  for (const n of names) s = reducer(s, { type: 'openDoc', doc: tableDoc(n, 'datasheet') })
  return s
}

describe('reducer', () => {
  it('openDoc twice for the same object activates the existing tab', () => {
    let s = withDocs('tblBooks', 'tblMembers')
    expect(s.activeId).toBe(s.docs[1].id)
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblBooks', 'design') })
    expect(s.docs).toHaveLength(2)
    expect(s.activeId).toBe(s.docs[0].id)
    expect(s.docs[0]).toMatchObject({ kind: 'table', name: 'tblBooks', view: 'design' })
    s = reducer(s, { type: 'openDoc', doc: relationshipsDoc() })
    s = reducer(s, { type: 'openDoc', doc: relationshipsDoc() })
    expect(s.docs.filter((d) => d.kind === 'relationships')).toHaveLength(1)
  })

  it('closeDoc activates the neighbour', () => {
    let s = withDocs('tblBooks', 'tblMembers', 'tblLoans')
    const [a, b, c] = s.docs
    s = reducer(s, { type: 'activate', id: b.id })
    s = reducer(s, { type: 'closeDoc', id: b.id })
    expect(s.docs.map((d) => d.id)).toEqual([a.id, c.id])
    expect(s.activeId).toBe(c.id)
    s = reducer(s, { type: 'closeDoc', id: c.id })
    expect(s.activeId).toBe(a.id)
    s = reducer(s, { type: 'closeDoc', id: a.id })
    expect(s.activeId).toBeNull()
    expect(s.docs).toEqual([])
  })

  it('closing an inactive doc keeps the active one', () => {
    let s = withDocs('tblBooks', 'tblMembers')
    s = reducer(s, { type: 'closeDoc', id: s.docs[0].id })
    expect(s.activeId).toBe(s.docs[0].id)
  })

  it('renameDoc changes name in open docs', () => {
    let s = withDocs('tblBooks', 'tblMembers')
    s = reducer(s, { type: 'renameDoc', kind: 'table', oldName: 'tblMembers', newName: 'tblPeople' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.name))).toEqual(['tblBooks', 'tblPeople'])
    expect(s.activeId).toBe(s.docs[1].id)
    // reopening by the new name finds the same tab
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblPeople', 'datasheet') })
    expect(s.docs).toHaveLength(2)
  })

  it('dropDocs closes tabs of a deleted object', () => {
    let s = withDocs('tblBooks', 'tblMembers')
    s = reducer(s, { type: 'dropDocs', kind: 'table', name: 'tblMembers' })
    expect(s.docs).toHaveLength(1)
    expect(s.activeId).toBe(s.docs[0].id)
  })

  it('a new table draft is Table1, and its first save keeps the tab id', () => {
    let s = initialState(ws0())
    const doc = newTableDoc(s)
    expect(doc).toMatchObject({ kind: 'table', name: 'Table1', view: 'design', draft: { name: 'Table1' } })
    s = reducer(s, { type: 'openDoc', doc })
    expect(newTableDoc(s)).toMatchObject({ name: 'Table2' })
    s = reducer(s, { type: 'setDraft', id: doc.id, draft: undefined, name: 'tblNew' })
    expect(s.docs[0]).toMatchObject({ id: doc.id, name: 'tblNew' })
    expect(s.docs[0]).not.toHaveProperty('draft', expect.anything())
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblNew', 'design') })
    expect(s.docs).toHaveLength(1)
  })

  it('setView, setDraft and dialogs', () => {
    let s = withDocs('tblBooks')
    const id = s.docs[0].id
    s = reducer(s, { type: 'setView', id, view: 'design' })
    expect(s.docs[0]).toMatchObject({ view: 'design' })
    const draft = { name: 'tblBooks', fields: [], primaryKey: [] }
    s = reducer(s, { type: 'setDraft', id, draft })
    expect(s.docs[0]).toMatchObject({ draft })
    s = reducer(s, { type: 'showDialog', dialog: { title: 't', message: 'm', buttons: [{ label: 'OK', value: 'ok' }] } })
    expect(s.dialog?.message).toBe('m')
    s = reducer(s, { type: 'closeDialog' })
    expect(s.dialog).toBeNull()
  })
})

describe('op queue', () => {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const tag = (ws: Workspace, t: string): Workspace => ({ ...ws, autoCounters: { ...ws.autoCounters, [t]: 1 } })

  it('the op queue runs operations in order', async () => {
    let current = ws0()
    const commits: string[][] = []
    const run = createOpQueue({
      get: () => current,
      commit: (ws) => {
        current = ws
        commits.push(Object.keys(ws.autoCounters).filter((k) => k.startsWith('op')))
      },
      fail: () => {},
    })
    const slow = run(async (ws): Promise<OpResult> => {
      await delay(30)
      return { ok: true, value: tag(ws, 'op1') }
    })
    const fast = run(async (ws): Promise<OpResult> => {
      await delay(1)
      return { ok: true, value: tag(ws, 'op2') }
    })
    await Promise.all([slow, fast])
    expect(commits).toEqual([['op1'], ['op1', 'op2']])
  })

  it('drain waits for every queued operation, including ones queued while waiting', async () => {
    let current = ws0()
    const run = createOpQueue({ get: () => current, commit: (ws) => (current = ws), fail: () => {} })
    await run.drain() // nothing queued: resolves
    void run(async (ws): Promise<OpResult> => {
      await delay(20)
      void run(async (w): Promise<OpResult> => {
        await delay(5)
        return { ok: true, value: tag(w, 'op2') }
      })
      return { ok: true, value: tag(ws, 'op1') }
    })
    await run.drain()
    expect(Object.keys(current.autoCounters)).toEqual(expect.arrayContaining(['op1', 'op2']))
    // A failing op does not make drain reject.
    void run(() => ({ ok: false, message: 'nope' }))
    await expect(run.drain()).resolves.toBeUndefined()
  })

  it('a failed operation reports and leaves the workspace unchanged', async () => {
    const start = ws0()
    let current = start
    const failures: string[] = []
    const run = createOpQueue({ get: () => current, commit: (ws) => (current = ws), fail: (m) => failures.push(m) })
    const r = await run(() => ({ ok: false, message: 'nope' }))
    expect(r.ok).toBe(false)
    expect(failures).toEqual(['nope'])
    expect(current).toBe(start)
    // a thrown error does not block the queue
    await run(() => {
      throw new Error('boom')
    }).catch(() => {})
    const ok = await run((ws) => ({ ok: true, value: tag(ws, 'opX') }))
    expect(ok.ok).toBe(true)
  })
})

describe('new, unsaved documents (M4, M5)', () => {
  it('a saved object sharing a new draft’s placeholder name gets its own tab, and rename/drop leave the draft alone', () => {
    let s = initialState(ws0())
    const draft = newTableDoc(s) // Table1, not saved
    s = reducer(s, { type: 'openDoc', doc: draft })
    // Another table is saved as "Table1" (the draft's placeholder name is not taken in the model).
    s = reducer(s, { type: 'setWorkspace', ws: { ...s.ws, model: { ...s.ws.model, tables: [...s.ws.model.tables, { name: 'Table1', fields: [], primaryKey: [] }] } } })
    s = reducer(s, { type: 'openDoc', doc: tableDoc('Table1', 'datasheet') })
    expect(s.docs).toHaveLength(2)
    expect(s.activeId).toBe(s.docs[1].id)
    s = reducer(s, { type: 'renameDoc', kind: 'table', oldName: 'Table1', newName: 'tblNew' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.name))).toEqual(['Table1', 'tblNew'])
    s = reducer(s, { type: 'dropDocs', kind: 'table', name: 'tblNew' })
    expect(s.docs.map((d) => d.id)).toEqual([draft.id])
  })

  it('a new document saved for the first time is an ordinary document', () => {
    let s = initialState(ws0())
    const draft = newTableDoc(s)
    s = reducer(s, { type: 'openDoc', doc: draft })
    s = reducer(s, { type: 'setDraft', id: draft.id, draft: undefined, name: 'tblSaved' })
    expect(s.docs[0]).not.toHaveProperty('isNew')
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblSaved', 'datasheet') })
    expect(s.docs).toHaveLength(1)
  })

  it('an untouched new table or query has no unsaved design; any real change does', () => {
    const s = initialState(ws0())
    const t = newTableDoc(s)
    const q = newQueryDoc(s)
    expect(hasUnsavedDesign(t)).toBe(false)
    expect(hasUnsavedDesign(q)).toBe(false)
    if (t.kind !== 'table' || q.kind !== 'query') throw new Error('kinds')
    expect(hasUnsavedDesign({ ...t, draft: { ...t.draft!, fields: [{ name: 'A', type: 'ShortText' }] } })).toBe(true)
    expect(hasUnsavedDesign({ ...q, draft: { ...q.draft!, sources: ['tblBooks'] } })).toBe(true)
    expect(hasUnsavedDesign(tableDoc('tblBooks', 'design'))).toBe(false)
    expect(hasUnsavedDesign({ ...tableDoc('tblBooks', 'design'), draft: { name: 'tblBooks', fields: [], primaryKey: [] } } as never)).toBe(true)
  })
})


describe('forms and reports as documents (Plan 4 Task 3)', () => {
  const withForms = (): AppState => {
    const ws = ws0()
    return initialState({ ...ws, model: { ...ws.model, forms: [formDef()], reports: [reportDef()] } })
  }
  const names = (s: AppState) => s.docs.map((d) => (d.kind === 'relationships' ? '' : d.name))

  it('openDoc twice activates the existing form or report tab and takes the new view', () => {
    let s = withForms()
    s = reducer(s, { type: 'openDoc', doc: formDoc('frmBooks', 'form') })
    s = reducer(s, { type: 'openDoc', doc: reportDoc('rptBooks', 'preview') })
    expect(s.docs.map((d) => d.kind)).toEqual(['form', 'report'])
    s = reducer(s, { type: 'openDoc', doc: formDoc('FRMBOOKS', 'design') })
    expect(s.docs).toHaveLength(2)
    expect(s.activeId).toBe(s.docs[0].id)
    expect(s.docs[0]).toMatchObject({ kind: 'form', name: 'frmBooks', view: 'design' })
    // a form and a report with the same name are different objects
    s = reducer(s, { type: 'openDoc', doc: reportDoc('frmBooks', 'preview') })
    expect(s.docs).toHaveLength(3)
  })

  it('renameDoc and dropDocs act on forms and reports by kind; ids stay stable', () => {
    let s = withForms()
    s = reducer(s, { type: 'openDoc', doc: formDoc('frmBooks', 'form') })
    s = reducer(s, { type: 'openDoc', doc: reportDoc('rptBooks', 'preview') })
    const ids = s.docs.map((d) => d.id)
    s = reducer(s, { type: 'renameDoc', kind: 'form', oldName: 'rptBooks', newName: 'x' }) // wrong kind: nothing
    expect(names(s)).toEqual(['frmBooks', 'rptBooks'])
    s = reducer(s, { type: 'renameDoc', kind: 'form', oldName: 'frmBooks', newName: 'frmStock' })
    s = reducer(s, { type: 'renameDoc', kind: 'report', oldName: 'rptBooks', newName: 'rptStock' })
    expect(names(s)).toEqual(['frmStock', 'rptStock'])
    expect(s.docs.map((d) => d.id)).toEqual(ids)
    s = reducer(s, { type: 'dropDocs', kind: 'form', name: 'frmStock' })
    expect(names(s)).toEqual(['rptStock'])
    expect(s.activeId).toBe(ids[1])
    s = reducer(s, { type: 'dropDocs', kind: 'report', name: 'rptStock' })
    expect(s.docs).toEqual([])
  })

  it('setView keeps each kind to its own views', () => {
    let s = withForms()
    s = reducer(s, { type: 'openDoc', doc: formDoc('frmBooks', 'form') })
    s = reducer(s, { type: 'openDoc', doc: reportDoc('rptBooks', 'preview') })
    s = reducer(s, { type: 'openDoc', doc: tableDoc('tblBooks', 'datasheet') })
    const [f, r, t] = s.docs.map((d) => d.id)
    for (const view of ['datasheet', 'sql', 'preview'] as const) s = reducer(s, { type: 'setView', id: f, view })
    for (const view of ['datasheet', 'sql', 'form'] as const) s = reducer(s, { type: 'setView', id: r, view })
    for (const view of ['form', 'preview'] as const) s = reducer(s, { type: 'setView', id: t, view })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.view))).toEqual(['form', 'preview', 'datasheet'])
    s = reducer(s, { type: 'setView', id: f, view: 'design' })
    s = reducer(s, { type: 'setView', id: r, view: 'design' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.view))).toEqual(['design', 'design', 'datasheet'])
    s = reducer(s, { type: 'setView', id: f, view: 'form' })
    s = reducer(s, { type: 'setView', id: r, view: 'preview' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.view))).toEqual(['form', 'preview', 'datasheet'])
  })

  it('setView keeps a new, unsaved form or report in Design view until it is saved', () => {
    let s = withForms()
    s = reducer(s, { type: 'openDoc', doc: newFormDoc(s, 'tblBooks') })
    s = reducer(s, { type: 'openDoc', doc: newReportDoc(s, 'tblBooks') })
    const [f, r] = s.docs.map((d) => d.id)
    s = reducer(s, { type: 'setView', id: f, view: 'form' })
    s = reducer(s, { type: 'setView', id: r, view: 'preview' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.view))).toEqual(['design', 'design'])
    // once saved (setDraft with a name clears isNew) the other view is allowed
    s = reducer(s, { type: 'setDraft', id: f, draft: undefined, name: 'frmSaved' })
    s = reducer(s, { type: 'setView', id: f, view: 'form' })
    expect(s.docs.map((d) => (d.kind === 'relationships' ? '' : d.view))).toEqual(['form', 'design'])
  })

  it('a new form is Form1 and a new report Report1, as unsaved drafts with an empty design', () => {
    let s = withForms()
    const f = newFormDoc(s)
    const r = newReportDoc(s)
    expect(f).toMatchObject({ kind: 'form', name: 'Form1', view: 'design', isNew: true, draft: { name: 'Form1', source: '' } })
    expect(r).toMatchObject({ kind: 'report', name: 'Report1', view: 'design', isNew: true, draft: { name: 'Report1', source: '' } })
    expect(hasUnsavedDesign(f)).toBe(false)
    expect(hasUnsavedDesign(r)).toBe(false)
    s = reducer(s, { type: 'openDoc', doc: f })
    s = reducer(s, { type: 'openDoc', doc: r })
    expect(newFormDoc(s)).toMatchObject({ name: 'Form2' })
    expect(newReportDoc(s)).toMatchObject({ name: 'Report2' })
    // the first save names it and keeps the tab id; it is then an ordinary document
    s = reducer(s, { type: 'setDraft', id: f.id, draft: undefined, name: 'frmNew' })
    expect(s.docs[0]).toMatchObject({ id: f.id, name: 'frmNew' })
    expect(s.docs[0]).not.toHaveProperty('isNew')
    s = reducer(s, { type: 'openDoc', doc: formDoc('frmNew', 'form') })
    expect(s.docs).toHaveLength(2)
    // a new form draft can start from a record source
    expect(newFormDoc(s, 'tblBooks')).toMatchObject({ draft: { source: 'tblBooks' } })
    expect(newReportDoc(s, 'tblBooks')).toMatchObject({ draft: { source: 'tblBooks' } })
  })

  it('a changed new form or report has an unsaved design; a saved one with a draft always has', () => {
    const s = withForms()
    const f = newFormDoc(s)
    const r = newReportDoc(s)
    if (f.kind !== 'form' || r.kind !== 'report') throw new Error('kinds')
    const label = { id: 'x', kind: 'label' as const, name: 'lbl', caption: 'Hi', rect: { x: 0, y: 0, w: 10, h: 10 } }
    expect(hasUnsavedDesign({ ...f, draft: { ...f.draft!, detail: { ...f.draft!.detail, controls: [label] } } })).toBe(true)
    expect(hasUnsavedDesign({ ...f, draft: { ...f.draft!, source: 'tblBooks' } })).toBe(true)
    expect(hasUnsavedDesign({ ...f, draft: { ...f.draft!, detail: { ...f.draft!.detail, height: 999 } } })).toBe(true)
    expect(hasUnsavedDesign({ ...r, draft: { ...r.draft!, pageHeader: { ...r.draft!.pageHeader, controls: [label] } } })).toBe(true)
    expect(hasUnsavedDesign({ ...r, draft: { ...r.draft!, sort: [{ field: 'Title', dir: 'asc' }] } })).toBe(true)
    expect(hasUnsavedDesign({ ...r, draft: { ...r.draft!, page: { orientation: 'landscape' } } })).toBe(true)
    expect(hasUnsavedDesign(formDoc('frmBooks', 'design'))).toBe(false)
    expect(hasUnsavedDesign({ ...formDoc('frmBooks', 'design'), draft: formDef() } as never)).toBe(true)
    expect(hasUnsavedDesign({ ...reportDoc('rptBooks', 'design'), draft: reportDef() } as never)).toBe(true)
  })

  it('new names never clash with a saved object of any kind, nor with open drafts', () => {
    const ws = ws0()
    const model = {
      ...ws.model,
      tables: [...ws.model.tables, { name: 'Form1', fields: [], primaryKey: [] }],
      queries: [{ name: 'Report1', sources: [], joins: [], columns: [], totals: false }],
      forms: [formDef({ name: 'Query1' }), formDef({ name: 'Table2' })],
      reports: [reportDef({ name: 'Table1' }), reportDef({ name: 'form2' })],
    }
    let s = initialState({ ...ws, model })
    expect(newTableDoc(s)).toMatchObject({ name: 'Table3' })
    expect(newQueryDoc(s)).toMatchObject({ name: 'Query2' })
    expect(newFormDoc(s)).toMatchObject({ name: 'Form3' })
    expect(newReportDoc(s)).toMatchObject({ name: 'Report2' })
    s = reducer(s, { type: 'openDoc', doc: newReportDoc(s) })
    expect(newReportDoc(s)).toMatchObject({ name: 'Report3' })
  })

  it('a saved form sharing a new draft’s placeholder name gets its own tab', () => {
    let s = withForms()
    const draft = newFormDoc(s)
    s = reducer(s, { type: 'openDoc', doc: draft })
    s = reducer(s, { type: 'setWorkspace', ws: { ...s.ws, model: { ...s.ws.model, forms: [formDef(), formDef({ name: 'Form1' })] } } })
    s = reducer(s, { type: 'openDoc', doc: formDoc('Form1', 'form') })
    expect(s.docs).toHaveLength(2)
    s = reducer(s, { type: 'dropDocs', kind: 'form', name: 'Form1' })
    expect(s.docs.map((d) => d.id)).toEqual([draft.id])
  })

  it('the navigation pane selection follows renames and is cleared by deletes', () => {
    let s = withForms()
    expect(s.navSelection).toBeNull()
    s = reducer(s, { type: 'selectObject', object: { kind: 'form', name: 'frmBooks' } })
    expect(s.navSelection).toEqual({ kind: 'form', name: 'frmBooks' })
    s = reducer(s, { type: 'renameDoc', kind: 'report', oldName: 'frmBooks', newName: 'x' })
    expect(s.navSelection).toEqual({ kind: 'form', name: 'frmBooks' })
    s = reducer(s, { type: 'renameDoc', kind: 'form', oldName: 'frmBooks', newName: 'frmStock' })
    expect(s.navSelection).toEqual({ kind: 'form', name: 'frmStock' })
    s = reducer(s, { type: 'dropDocs', kind: 'form', name: 'frmStock' })
    expect(s.navSelection).toBeNull()
  })
})
