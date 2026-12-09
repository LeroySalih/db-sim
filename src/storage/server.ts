// The signed-in person's work on the db-sim server (server/store.ts, through /bff/work). Nothing is
// written to the browser. The sign-in cookie (HttpOnly, path /bff) says whose work it is.
import { progressFrom, type MetaRecord, type SavedProgress, type SavedTask, type Store } from './schema'

/** A write the server refused because the school's agreement has ended (403 school_read_only). */
export class ReadOnlyError extends Error {}

/** keepalive lets a save finish while the page is being left, but browsers cap such bodies at 64 KB. */
const KEEPALIVE_MAX = 60_000

export interface ServerStoreDeps {
  fetch: typeof fetch
}

export function createServerStore(deps: ServerStoreDeps = { fetch: (...a) => fetch(...a) }): Store {
  const call = async (method: string, path: string, body?: unknown) => {
    const text = body === undefined ? undefined : JSON.stringify(body)
    const res = await deps.fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { accept: 'application/json', ...(text === undefined ? {} : { 'content-type': 'application/json' }) },
      body: text,
      keepalive: text !== undefined && text.length < KEEPALIVE_MAX,
    })
    if (res.status === 403) {
      const err = ((await res.json().catch(() => ({}))) as { error?: unknown }).error
      if (err === 'school_read_only') throw new ReadOnlyError("Your school's agreement has ended, so work can't be saved.")
    }
    if (!res.ok) throw new Error(`Couldn't reach your school account (${res.status}).`)
    return res
  }
  return {
    available: true,
    kind: 'server',
    async load(): Promise<SavedProgress | null> {
      const body = (await (await call('GET', '/bff/work')).json()) as { work?: { tasks?: Record<string, unknown>; meta?: unknown } | null }
      const w = body.work
      if (!w) return null
      return progressFrom(w.tasks ?? {}, w.meta ?? null)
    },
    async saveTask(t: SavedTask) {
      await call('PUT', `/bff/work/tasks/${encodeURIComponent(t.taskId)}`, t)
    },
    async saveMeta(m: MetaRecord) {
      await call('PUT', '/bff/work/meta', m)
    },
    async clearTask(id: string) {
      await call('DELETE', `/bff/work/tasks/${encodeURIComponent(id)}`)
    },
    async clearAll() {
      await call('DELETE', '/bff/work')
    },
  }
}
