// Work that earlier versions kept in this browser (IndexedDB "database-practice" for signed-out
// work, "database-practice-u-<person id>" per signed-in person). Nothing may be kept in the browser
// now (dino-ums docs/integration/06-rules.md, rule 7), so each is read once, handed over (to the
// person's school account, or into a guest's open tab to download), and the browser copy deleted.
import { DB_NAME, openIdbStore } from './idb'
import type { SavedProgress } from './schema'

/** The old per-person database name (only ever read, to move it, then deleted). */
export const legacyUserDbName = (sub: string) => `database-practice-u-${sub}`

/** Whether this browser has a database of this name (without creating it, where the browser can tell). */
async function exists(name: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined' || !indexedDB) return false
  if (typeof indexedDB.databases !== 'function') return true // can't tell: opening it is harmless, it is deleted after
  try {
    return (await indexedDB.databases()).some((d) => d.name === name)
  } catch {
    return true
  }
}

export function deleteLegacy(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.deleteDatabase(name)
      r.onsuccess = r.onerror = r.onblocked = () => resolve()
    } catch {
      resolve()
    }
  })
}

/** The work in an old browser database, or null. Does not delete it (call deleteLegacy once it is safe). */
export async function readLegacy(name: string): Promise<SavedProgress | null> {
  if (!(await exists(name))) return null
  try {
    const store = await openIdbStore(name)
    try {
      return await store.load()
    } finally {
      store.close()
    }
  } catch {
    return null
  }
}

export const LEGACY_GUEST_DB = DB_NAME

/** Sign-in state earlier versions kept in the browser (DINO sign-in, now removed): deleted on load. */
const LEGACY_KEYS = ['database-practice.dino.refresh', 'database-practice.dino.pending', 'database-practice.dino.scope-upgrade']
export function clearLegacyKeys(local: Pick<Storage, 'removeItem'> | null, session: Pick<Storage, 'removeItem'> | null) {
  for (const k of LEGACY_KEYS) {
    try {
      local?.removeItem(k)
      session?.removeItem(k)
    } catch {
      /* storage blocked: nothing to clear */
    }
  }
}
