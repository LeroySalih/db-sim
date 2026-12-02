// One writer per browser: two tabs saving into the same IndexedDB would overwrite each other's task
// records and attempt events. The first tab holds a lock for as long as it is open; a later tab gets
// no lock and works without saving (the sidebar tells the pupil to use the other tab).

export interface WriterLock {
  /** True when this tab may save (it holds the lock, or the browser offers no way to tell). */
  acquired: Promise<boolean>
  /** Gives the lock up (safe to call more than once). */
  release: () => void
}

/** How the task layer gets the lock (injectable so tests can act as a second tab). */
export type AcquireWriterLock = () => WriterLock

export const WRITER_LOCK_NAME = 'database-practice-writer'

/** How long the BroadcastChannel fallback waits for another tab to say it is the writer. */
const CHANNEL_WAIT_MS = 200

function requestWithLocks(locks: LockManager, name: string): WriterLock {
  let released = false
  let letGo: () => void = () => {}
  const acquired = new Promise<boolean>((resolve) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false)
          return undefined
        }
        resolve(true)
        // Held until release() (or until the tab goes away).
        return released ? undefined : new Promise<void>((done) => (letGo = done))
      })
      .catch(() => resolve(true)) // a browser that refuses the request: behave as a single tab
  })
  return {
    acquired,
    release: () => {
      released = true
      letGo()
    },
  }
}

function requestWithChannel(name: string): WriterLock {
  const channel = new BroadcastChannel(name)
  let holder = false
  let closed = false
  let taken = false
  channel.onmessage = (e: MessageEvent) => {
    if (e.data === 'taken') taken = true
    else if (e.data === 'who' && holder) channel.postMessage('taken')
  }
  channel.postMessage('who')
  const acquired = new Promise<boolean>((resolve) => {
    setTimeout(() => {
      holder = !closed && !taken
      resolve(holder)
    }, CHANNEL_WAIT_MS)
  })
  return {
    acquired,
    release: () => {
      if (closed) return
      closed = true
      holder = false
      channel.close()
    },
  }
}

function request(name: string): WriterLock {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks && typeof locks.request === 'function') return requestWithLocks(locks, name)
  if (typeof BroadcastChannel !== 'undefined') return requestWithChannel(name)
  return { acquired: Promise.resolve(true), release: () => {} }
}

// Shared within the tab: a remount (React StrictMode runs effects twice in development) reuses the
// lock instead of giving it up and asking again, which another tab could win in between.
type Shared = WriterLock & { users: number; timer: ReturnType<typeof setTimeout> | null }
const sharedLocks = new Map<string, Shared>()

function acquireNamed(name: string): WriterLock {
  let s = sharedLocks.get(name)
  if (!s) {
    s = { ...request(name), users: 0, timer: null }
    sharedLocks.set(name, s)
  }
  const mine = s
  mine.users++
  if (mine.timer !== null) {
    clearTimeout(mine.timer)
    mine.timer = null
  }
  let done = false
  return {
    acquired: mine.acquired,
    release: () => {
      if (done) return
      done = true
      mine.users--
      if (mine.users > 0) return
      mine.timer = setTimeout(() => {
        mine.timer = null
        if (mine.users === 0 && sharedLocks.get(name) === mine) {
          sharedLocks.delete(name)
          mine.release()
        }
      }, 0)
    },
  }
}

/** The real lock: navigator.locks, or a BroadcastChannel handshake where locks are missing. */
export const browserWriterLock: AcquireWriterLock = () => acquireNamed(WRITER_LOCK_NAME)

const perUser = new Map<string, AcquireWriterLock>()
/** The writer lock of one signed-in DINO user (a separate database, so a separate lock); the same function each time. */
export function writerLockFor(sub: string): AcquireWriterLock {
  let f = perUser.get(sub)
  if (!f) {
    const name = `${WRITER_LOCK_NAME}-u-${sub}`
    f = () => acquireNamed(name)
    perUser.set(sub, f)
  }
  return f
}
