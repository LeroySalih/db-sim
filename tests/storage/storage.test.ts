import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMemoryStore } from '../../src/storage/memory'
import { openIdbStore } from '../../src/storage/idb'
import { openStore } from '../../src/storage'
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

describe('openStore', () => {
  it('uses IndexedDB when available', async () => {
    const s = await openStore()
    expect(s.available).toBe(true)
  })
  it('falls back to memory with available:false when indexedDB is missing', async () => {
    const saved = (globalThis as { indexedDB?: unknown }).indexedDB
    delete (globalThis as { indexedDB?: unknown }).indexedDB
    try {
      const s = await openStore()
      expect(s.available).toBe(false)
      await s.saveTask(task('a'))
      expect((await s.load())!.tasks.a.taskId).toBe('a')
    } finally {
      ;(globalThis as { indexedDB?: unknown }).indexedDB = saved
    }
  })
  it('falls back to memory when indexedDB.open throws', async () => {
    const saved = globalThis.indexedDB
    ;(globalThis as { indexedDB?: unknown }).indexedDB = { open() { throw new Error('denied') } }
    try {
      expect((await openStore()).available).toBe(false)
    } finally {
      ;(globalThis as { indexedDB?: unknown }).indexedDB = saved
    }
  })
})
