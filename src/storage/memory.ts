import type { MetaRecord, SavedProgress, SavedTask, Store } from './schema'

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

/** In-memory store: the fallback when IndexedDB is unavailable, and used in tests. */
export function createMemoryStore(available = true): Store {
  let tasks: Record<string, SavedTask> = {}
  let meta: MetaRecord | null = null
  return {
    available,
    async load(): Promise<SavedProgress | null> {
      if (!meta && Object.keys(tasks).length === 0) return null
      const m = meta ?? { currentTaskId: null, events: [] }
      return clone({
        schemaVersion: 1 as const,
        taskSetId: m.taskSetId ?? m.events[0]?.taskSetId ?? '',
        taskSetVersion: m.taskSetVersion ?? m.events[0]?.taskSetVersion ?? 0,
        tasks, events: m.events, currentTaskId: m.currentTaskId,
      })
    },
    async saveTask(t) { tasks = { ...tasks, [t.taskId]: clone(t) } },
    async saveMeta(m) { meta = clone(m) },
    async clearTask(id) { const { [id]: _gone, ...rest } = tasks; void _gone; tasks = rest },
    async clearAll() { tasks = {}; meta = null },
  }
}
