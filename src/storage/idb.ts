import { cleanEvent, cleanSavedTask } from './schema'
import type { AttemptEvent } from '../tasks/types'
import type { MetaRecord, SavedProgress, SavedTask, Store } from './schema'

export const DB_NAME = 'database-practice'
const TASKS = 'tasks'
const META = 'meta'
const META_KEY = 'meta'

export interface IdbStore extends Store {
  close(): void
  /** Test hook: write an arbitrary value (used to plant corrupted records). */
  putRawForTest(storeName: 'tasks' | 'meta', value: unknown, key?: string): Promise<void>
  /** Writes then deletes a scratch record; rejects if the browser refuses writes. */
  probe(): Promise<void>
}

function readable(action: string, cause: unknown): Error {
  const why = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  return new Error(`Couldn't ${action} in this browser's storage${why ? ` (${why})` : ''}.`)
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('request failed'))
  })
}

// Writes call `tx.commit()` straight after queueing their request: a page being reloaded or closed
// (the `pagehide` flush) aborts transactions that are still waiting to auto-commit, and loses the work.

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
  })
}

export function openIdbStore(name: string = DB_NAME): Promise<IdbStore> {
  return new Promise((resolve, reject) => {
    let open: IDBOpenDBRequest
    try {
      open = indexedDB.open(name, 1)
    } catch (e) {
      reject(readable('open storage', e))
      return
    }
    open.onupgradeneeded = () => {
      const db = open.result
      if (!db.objectStoreNames.contains(TASKS)) db.createObjectStore(TASKS)
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
    }
    open.onerror = () => reject(readable('open storage', open.error))
    open.onblocked = () => reject(readable('open storage', 'it is in use by another tab'))
    open.onsuccess = () => {
      const db = open.result
      const guard = async <T>(action: string, fn: () => Promise<T>): Promise<T> => {
        try {
          return await fn()
        } catch (e) {
          throw readable(action, e)
        }
      }
      const store: IdbStore = {
        available: true,
        close: () => db.close(),
        probe: () =>
          guard('write a test record', async () => {
            const tx = db.transaction(META, 'readwrite')
            tx.objectStore(META).put(1, '__probe__')
            tx.objectStore(META).delete('__probe__')
            await done(tx)
          }),
        putRawForTest: (storeName, value, key) =>
          guard('write', async () => {
            const tx = db.transaction(storeName, 'readwrite')
            const k = key ?? (typeof (value as { taskId?: unknown } | null)?.taskId === 'string' ? (value as { taskId: string }).taskId : String(Math.random()))
            tx.objectStore(storeName).put(value, k)
            await done(tx)
          }),
        load: () =>
          guard('load your saved work', async () => {
            const tx = db.transaction([TASKS, META], 'readonly')
            const keys = await req(tx.objectStore(TASKS).getAllKeys())
            const values = await req(tx.objectStore(TASKS).getAll())
            const metaRaw = (await req(tx.objectStore(META).get(META_KEY))) as unknown
            const tasks: Record<string, SavedTask> = {}
            keys.forEach((k, i) => {
              const t = cleanSavedTask(values[i])
              if (t && t.taskId === k) tasks[t.taskId] = t
            })
            let meta: MetaRecord = { currentTaskId: null, events: [] }
            if (typeof metaRaw === 'object' && metaRaw !== null) {
              const m = metaRaw as Record<string, unknown>
              const events = Array.isArray(m.events) ? m.events.map(cleanEvent).filter((e): e is AttemptEvent => e !== null) : []
              meta = {
                currentTaskId: typeof m.currentTaskId === 'string' ? m.currentTaskId : null,
                events,
                taskSetId: typeof m.taskSetId === 'string' ? m.taskSetId : undefined,
                taskSetVersion: typeof m.taskSetVersion === 'number' ? m.taskSetVersion : undefined,
              }
            } else if (Object.keys(tasks).length === 0) {
              return null
            }
            const progress: SavedProgress = {
              schemaVersion: 1,
              taskSetId: meta.taskSetId ?? meta.events[0]?.taskSetId ?? '',
              taskSetVersion: meta.taskSetVersion ?? meta.events[0]?.taskSetVersion ?? 0,
              tasks, events: meta.events, currentTaskId: meta.currentTaskId,
            }
            return progress
          }),
        saveTask: (t) =>
          guard('save your work', async () => {
            const tx = db.transaction(TASKS, 'readwrite')
            tx.objectStore(TASKS).put(JSON.parse(JSON.stringify(t)), t.taskId)
            tx.commit?.()
            await done(tx)
          }),
        saveMeta: (m) =>
          guard('save your progress', async () => {
            const tx = db.transaction(META, 'readwrite')
            tx.objectStore(META).put(JSON.parse(JSON.stringify(m)), META_KEY)
            tx.commit?.()
            await done(tx)
          }),
        clearTask: (id) =>
          guard('remove saved work', async () => {
            const tx = db.transaction(TASKS, 'readwrite')
            tx.objectStore(TASKS).delete(id)
            tx.commit?.()
            await done(tx)
          }),
        clearAll: () =>
          guard('remove saved work', async () => {
            const tx = db.transaction([TASKS, META], 'readwrite')
            tx.objectStore(TASKS).clear()
            tx.objectStore(META).clear()
            await done(tx)
          }),
      }
      resolve(store)
    }
  })
}
