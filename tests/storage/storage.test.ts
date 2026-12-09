import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMemoryStore } from '../../src/storage/memory'
import { openIdbStore } from '../../src/storage/idb'
import { createServerStore, openWorkStore, ReadOnlyError } from '../../src/storage'
import { legacyUserDbName } from '../../src/storage/legacy'
import type { Store, SavedTask } from '../../src/storage/schema'

const ws = (n: number) => ({
  model: { tables: [{ name: 't' + n, fields: [], primaryKey: [] }], relationships: [], queries: [] },
  data: { ['t' + n]: [{ a: n }] },
  autoCounters: { ['t' + n]: n },
  layout: { relationships: {} },
})
const task = (id: string, n = 1): SavedTask => ({
  taskId: id, workspace: ws(n) as never, hintsShown: 1, passed: false, lastModified: '2026-01-01T00:00:00.000Z',
})
const ev = (id: string) => ({
  taskSetId: 'ts', taskSetVersion: 1, taskId: id, timestamp: 'x', passed: false,
  failedCheckIds: [], unsureCheckIds: [], misconceptionIds: [],
})

let dbCount = 0
const makers: [string, () => Promise<Store>][] = [
  ['memory', async () => createMemoryStore()],
  ['indexeddb', async () => openIdbStore('database-practice-test-' + dbCount++)],
  ['server', async () => createServerStore({ fetch: fakeWorkServer().fetch })],
]

describe.each(makers)('store contract: %s', (_name, make) => {
  let store: Store
  beforeEach(async () => { store = await make() })

  it('starts empty', async () => { expect(await store.load()).toBeNull() })

  it('save then load round-trips a task workspace', async () => {
    await store.saveTask(task('a', 1))
    const p = await store.load()
    expect(p!.tasks.a).toEqual(task('a', 1))
  })

  it('clearTask removes only that task', async () => {
    await store.saveTask(task('a')); await store.saveTask(task('b', 2))
    await store.clearTask('a')
    const p = await store.load()
    expect(Object.keys(p!.tasks)).toEqual(['b'])
  })

  it('clearAll empties everything', async () => {
    await store.saveTask(task('a'))
    await store.saveMeta({ currentTaskId: 'a', events: [ev('a')] })
    await store.clearAll()
    expect(await store.load()).toBeNull()
  })

  it('saveMeta stores events and current task', async () => {
    await store.saveMeta({ currentTaskId: 'b', events: [ev('b')] })
    const p = await store.load()
    expect(p!.currentTaskId).toBe('b')
    expect(p!.events).toEqual([ev('b')])
  })
})

describe('indexeddb specifics', () => {
  it('writes commit straight away (a page being left aborts transactions waiting to auto-commit)', async () => {
    const store = await openIdbStore('database-practice-test-' + dbCount++)
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit')
    try {
      await store.saveTask(task('a'))
      await store.saveMeta({ currentTaskId: 'a', events: [] })
      await store.clearTask('a')
      expect(commit).toHaveBeenCalledTimes(3)
    } finally {
      commit.mockRestore()
    }
  })

  it('a failing write rejects with a readable error and leaves older data intact', async () => {
    const name = 'database-practice-test-fail'
    const good = await openIdbStore(name)
    await good.saveTask(task('a', 1))
    const bad = await openIdbStore(name)
    bad.close()
    await expect(bad.saveTask(task('a', 9))).rejects.toThrow(/save|storage/i)
    const err = await bad.saveTask(task('b')).catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).not.toMatch(/^\[object/)
    const p = await good.load()
    expect(p!.tasks.a).toEqual(task('a', 1))
    expect(p!.tasks.b).toBeUndefined()
  })

  it('a corrupted record is skipped by load rather than failing the whole load', async () => {
    const name = 'database-practice-test-corrupt'
    const s = await openIdbStore(name)
    await s.saveTask(task('a'))
    await s.saveTask(task('c', 3))
    await s.putRawForTest('tasks', { taskId: 'b', workspace: 'junk' })
    await s.putRawForTest('tasks', 42)
    const p = await s.load()
    expect(Object.keys(p!.tasks).sort()).toEqual(['a', 'c'])
  })
})

/** A fake /bff/work: the db-sim server's work routes over a map (one signed-in person). */
export function fakeWorkServer(o: { readOnly?: boolean } = {}) {
  const tasks = new Map<string, unknown>()
  let meta: unknown = null
  const calls: string[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${path}`)
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 })
    if (method !== 'GET' && o.readOnly) return new Response(JSON.stringify({ error: 'school_read_only' }), { status: 403 })
    if (path === '/bff/work' && method === 'GET') return ok({ work: tasks.size || meta ? { tasks: Object.fromEntries(tasks), meta } : null })
    if (path === '/bff/work' && method === 'DELETE') {
      tasks.clear()
      meta = null
      return ok({ ok: true })
    }
    if (path === '/bff/work/meta') {
      meta = JSON.parse(String(init!.body))
      return ok({ ok: true })
    }
    const m = /^\/bff\/work\/tasks\/(.+)$/.exec(path)
    if (m && method === 'PUT') tasks.set(decodeURIComponent(m[1]), JSON.parse(String(init!.body)))
    else if (m && method === 'DELETE') tasks.delete(decodeURIComponent(m[1]))
    else return new Response('{}', { status: 404 })
    return ok({ ok: true })
  }) as typeof globalThis.fetch
  return { fetch, tasks, calls, meta: () => meta }
}

describe('openWorkStore: nothing is kept in the browser', () => {
  it('a guest gets a memory store, and nothing reaches IndexedDB', async () => {
    const s = await openWorkStore({})
    expect(s.kind).toBe('guest')
    await s.saveTask(task('a'))
    expect((await s.load())!.tasks.a.taskId).toBe('a')
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain('database-practice')
  })

  it("an older version's guest work opens in the tab once and is deleted from the browser", async () => {
    const old = await openIdbStore('database-practice')
    await old.saveTask(task('a', 7))
    old.close()
    const s = await openWorkStore({})
    expect((await s.load())!.tasks.a.workspace.data).toEqual({ t7: [{ a: 7 }] })
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain('database-practice')
    expect(await (await openWorkStore({})).load()).toBeNull()
  })

  it('signed in: work goes to the server; an older browser copy is moved there once, then deleted', async () => {
    const old = await openIdbStore(legacyUserDbName('p1'))
    await old.saveTask(task('a', 3))
    await old.saveMeta({ currentTaskId: 'a', events: [] })
    old.close()
    const srv = fakeWorkServer()
    const s = await openWorkStore({ sub: 'p1', deps: { fetch: srv.fetch } })
    expect(s.kind).toBe('server')
    expect((await s.load())!.tasks.a.workspace.data).toEqual({ t3: [{ a: 3 }] })
    expect(srv.tasks.has('a')).toBe(true)
    expect(srv.meta()).toMatchObject({ currentTaskId: 'a' })
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(legacyUserDbName('p1'))
    await s.saveTask(task('b'))
    expect(srv.tasks.has('b')).toBe(true)
  })

  it("signed in with work already on the server: the server's copy wins and the browser copy goes", async () => {
    const srv = fakeWorkServer()
    srv.tasks.set('a', task('a', 9))
    const old = await openIdbStore(legacyUserDbName('p2'))
    await old.saveTask(task('a', 1))
    old.close()
    const s = await openWorkStore({ sub: 'p2', deps: { fetch: srv.fetch } })
    expect((await s.load())!.tasks.a.workspace.data).toEqual({ t9: [{ a: 9 }] })
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(legacyUserDbName('p2'))
  })

  it("read-only school: the server's work is shown and nothing is sent", async () => {
    const srv = fakeWorkServer({ readOnly: true })
    srv.tasks.set('a', task('a', 2))
    const s = await openWorkStore({ sub: 'p3', readOnly: true, deps: { fetch: srv.fetch } })
    expect(s.kind).toBe('readOnly')
    expect((await s.load())!.tasks.a.taskId).toBe('a')
    await s.saveTask(task('a', 5))
    expect(srv.calls.filter((c) => !c.startsWith('GET'))).toEqual([])
  })

  it('the server store reports a read-only refusal as such', async () => {
    const srv = fakeWorkServer({ readOnly: true })
    await expect(createServerStore({ fetch: srv.fetch }).saveTask(task('a'))).rejects.toBeInstanceOf(ReadOnlyError)
  })

  it('the server unreachable: openWorkStore rejects (the provider then works unsaved, with the warning)', async () => {
    const down = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
    await expect(openWorkStore({ sub: 'p4', deps: { fetch: down } })).rejects.toThrow()
  })
})
