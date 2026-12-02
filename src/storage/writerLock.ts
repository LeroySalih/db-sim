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

function requestWithLocks(locks: LockManager): WriterLock {
  let released = false
  let letGo: () => void = () => {}
  const acquired = new Promise<boolean>((resolve) => {
    locks
      .request(WRITER_LOCK_NAME, { ifAvailable: true }, (lock) => {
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

function requestWithChannel(): WriterLock {
  const channel = new BroadcastChannel(WRITER_LOCK_NAME)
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

function request(): WriterLock {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks && typeof locks.request === 'function') return requestWithLocks(locks)
  if (typeof BroadcastChannel !== 'undefined') return requestWithChannel()
  return { acquired: Promise.resolve(true), release: () => {} }
}

// Shared within the tab: a remount (React StrictMode runs effects twice in development) reuses the
// lock instead of giving it up and asking again, which another tab could win in between.
let shared: (WriterLock & { users: number; timer: ReturnType<typeof setTimeout> | null }) | null = null

/** The real lock: navigator.locks, or a BroadcastChannel handshake where locks are missing. */
export const browserWriterLock: AcquireWriterLock = () => {
  if (!shared) shared = { ...request(), users: 0, timer: null }
  const s = shared
  s.users++
  if (s.timer !== null) {
    clearTimeout(s.timer)
    s.timer = null
  }
  let done = false
  return {
    acquired: s.acquired,
    release: () => {
      if (done) return
      done = true
      s.users--
      if (s.users > 0) return
      s.timer = setTimeout(() => {
        s.timer = null
        if (s.users === 0 && shared === s) {
          shared = null
          s.release()
        }
      }, 0)
    },
  }
}
