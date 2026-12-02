import { openIdbStore } from './idb'
import { createMemoryStore } from './memory'
import type { Store } from './schema'

export * from './schema'
export { createMemoryStore } from './memory'
export { buildExport, MAX_IMPORT_CHARS, parseImport, REASON_TOO_LARGE } from './exportImport'
export { browserWriterLock, writerLockFor, WRITER_LOCK_NAME, type AcquireWriterLock, type WriterLock } from './writerLock'

/** The IndexedDB database of a signed-in DINO user; the signed-out workspace keeps the original name (idb.ts DB_NAME). */
export const userDbName = (sub: string) => `database-practice-u-${sub}`

/** IndexedDB when it exists and a test write+delete succeeds; otherwise memory with available:false. */
export async function openStore(dbName?: string): Promise<Store> {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return createMemoryStore(false)
    const s = await openIdbStore(dbName)
    await s.probe()
    return s
  } catch {
    return createMemoryStore(false)
  }
}
