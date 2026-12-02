// The single-writer lock over navigator.locks (stubbed: Node has no Web Locks).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserWriterLock, WRITER_LOCK_NAME } from '../../src/storage/writerLock'

/** A minimal LockManager: `held` says whether another tab holds the lock. */
function stubLocks(held: boolean) {
  const calls: string[] = []
  const released = vi.fn()
  const locks = {
    request: (name: string, _opts: unknown, cb: (lock: { name: string } | null) => unknown) => {
      calls.push(name)
      const r = cb(held ? null : { name })
      return Promise.resolve(r).then((v) => {
        if (!held) released()
        return v
      })
    },
  }
  vi.stubGlobal('navigator', { locks })
  return { calls, released }
}

const tick = () => new Promise((r) => setTimeout(r, 5))

afterEach(() => vi.unstubAllGlobals())

describe('browserWriterLock', () => {
  it('gets the lock when no other tab holds it, and gives it up after release', async () => {
    const { calls, released } = stubLocks(false)
    const lock = browserWriterLock()
    expect(await lock.acquired).toBe(true)
    expect(calls).toEqual([WRITER_LOCK_NAME])
    await tick()
    expect(released).not.toHaveBeenCalled()
    lock.release()
    await tick()
    expect(released).toHaveBeenCalledTimes(1)
  })

  it('does not get the lock when another tab holds it', async () => {
    stubLocks(true)
    const lock = browserWriterLock()
    expect(await lock.acquired).toBe(false)
    lock.release()
    await tick()
  })

  it('a release followed at once by a new request (a remount) keeps the same lock', async () => {
    const { calls, released } = stubLocks(false)
    const first = browserWriterLock()
    expect(await first.acquired).toBe(true)
    first.release()
    const second = browserWriterLock()
    expect(await second.acquired).toBe(true)
    await tick()
    expect(calls).toHaveLength(1)
    expect(released).not.toHaveBeenCalled()
    second.release()
    await tick()
    expect(released).toHaveBeenCalledTimes(1)
  })
})
