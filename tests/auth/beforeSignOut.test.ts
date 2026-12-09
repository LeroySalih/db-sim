import { describe, expect, it } from 'vitest'
import { beforeSignOut, runBeforeSignOut } from '../../src/auth/beforeSignOut'

describe('before sign-out', () => {
  it('waits for each registered save, carries on past a failed one, and stops after removal', async () => {
    const done: string[] = []
    const offA = beforeSignOut(async () => { await new Promise((r) => setTimeout(r, 20)); done.push('a') })
    const offB = beforeSignOut(async () => { throw new Error('offline') })
    await runBeforeSignOut()
    expect(done).toEqual(['a'])
    offA()
    offB()
    await runBeforeSignOut()
    expect(done).toEqual(['a'])
  })

  it('does not wait past its limit', async () => {
    const off = beforeSignOut(() => new Promise(() => {}))
    const t = Date.now()
    await runBeforeSignOut(30)
    expect(Date.now() - t).toBeLessThan(1000)
    off()
  })
})
