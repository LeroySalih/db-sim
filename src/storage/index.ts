import { createMemoryStore } from './memory'
import { deleteLegacy, LEGACY_GUEST_DB, legacyUserDbName, readLegacy } from './legacy'
import { createServerStore, type ServerStoreDeps } from './server'
import type { SavedProgress, Store } from './schema'

export * from './schema'
export { createMemoryStore } from './memory'
export { createServerStore, ReadOnlyError, type ServerStoreDeps } from './server'
export { buildExport, MAX_IMPORT_CHARS, parseImport, REASON_TOO_LARGE } from './exportImport'
export { browserWriterLock, writerLockFor, WRITER_LOCK_NAME, type AcquireWriterLock, type WriterLock } from './writerLock'

/** A memory store that starts with `saved` and keeps nothing anywhere else. */
function seeded(saved: SavedProgress | null, kind: Store['kind'], available = true): Store {
  const m = createMemoryStore(available)
  let first: SavedProgress | null = saved
  return {
    ...m,
    kind,
    async load() {
      // The seed once; after that, whatever this tab has done.
      if (first) {
        const s = first
        first = null
        return s
      }
      return m.load()
    },
  }
}

/**
 * Where this person's work lives (dino-ums docs/integration/06-rules.md, rule 7: nothing in the
 * browser):
 * - signed in: the db-sim server, keyed on their UMS person_id. Work an older version kept in this
 *   browser for them is moved there once (when the server has none), then deleted here.
 * - signed in, school read-only: the server's copy, shown but never saved.
 * - guest: this tab's memory only. Work an older version kept in this browser for guests opens in
 *   the tab (to carry on and download) and is deleted from the browser.
 */
export async function openWorkStore(o: { sub?: string; readOnly?: boolean; deps?: ServerStoreDeps }): Promise<Store> {
  if (!o.sub) {
    const old = await readLegacy(LEGACY_GUEST_DB)
    if (old) await deleteLegacy(LEGACY_GUEST_DB)
    return seeded(old, 'guest')
  }
  const server = createServerStore(o.deps)
  const saved = await server.load()
  const legacyName = legacyUserDbName(o.sub)
  const old = await readLegacy(legacyName)
  if (o.readOnly) return seeded(saved, 'readOnly')
  if (old && !saved) {
    // Move it: every task, then the meta record. If any save fails, the browser copy stays for next time.
    await Promise.all(Object.values(old.tasks).map((t) => server.saveTask(t)))
    await server.saveMeta({ currentTaskId: old.currentTaskId, events: old.events, taskSetId: old.taskSetId || undefined, taskSetVersion: old.taskSetVersion || undefined })
    await deleteLegacy(legacyName)
    return withFirst(server, old)
  }
  if (old) await deleteLegacy(legacyName) // the server already has this person's work: it wins
  return withFirst(server, saved)
}

/** The server store, whose first load() answers with what was already read. */
function withFirst(store: Store, first: SavedProgress | null): Store {
  let pending = true
  return {
    ...store,
    async load() {
      if (pending) {
        pending = false
        return first
      }
      return store.load()
    },
  }
}
