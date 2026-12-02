import { describe, expect, it } from 'vitest'
import { createOpQueue, hasUnsavedDesign, initialState, newQueryDoc, newTableDoc, reducer, relationshipsDoc, tableDoc, type AppState } from '../../src/app/state'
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

