import { openIdbStore } from './idb'
import { createMemoryStore } from './memory'
import type { Store } from './schema'

export * from './schema'
export { createMemoryStore } from './memory'
export { buildExport, MAX_IMPORT_CHARS, parseImport, REASON_TOO_LARGE } from './exportImport'
export { browserWriterLock, WRITER_LOCK_NAME, type AcquireWriterLock, type WriterLock } from './writerLock'

/** IndexedDB when it exists and a test write+delete succeeds; otherwise memory with available:false. */
export async function openStore(): Promise<Store> {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return createMemoryStore(false)
    const s = await openIdbStore()
    await s.probe()
    return s
  } catch {
    return createMemoryStore(false)
  }
}
