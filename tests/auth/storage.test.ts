import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildExport, openStore, parseImport, userDbName, writerLockFor, WRITER_LOCK_NAME } from '../../src/storage'
import { cleanEvent, type SavedTask } from '../../src/storage/schema'
import { taskSet } from '../../src/tasks'

const ws = (n: number) => ({
  model: { tables: [{ name: 't' + n, fields: [], primaryKey: [] }], relationships: [], queries: [] },
  data: { ['t' + n]: [{ a: n }] }, autoCounters: { ['t' + n]: n }, layout: { relationships: {} },
})
const task = (id: string, n: number): SavedTask => ({ taskId: id, workspace: ws(n) as never, hintsShown: 0, passed: false, lastModified: '2026-01-01T00:00:00.000Z' })

describe('work is kept per DINO user', () => {
  it('each user has their own database and the signed-out workspace is untouched', async () => {
    const anon = await openStore()
    await anon.saveTask(task('a', 1))
    const alice = await openStore(userDbName('alice'))
    expect(await alice.load()).toBeNull() // signing in does not show anonymous work
    await alice.saveTask(task('a', 2))
    const bob = await openStore(userDbName('bob'))
    expect(await bob.load()).toBeNull() // a shared computer does not mix pupils
    // Reopened later: alice has hers, anonymous work is exactly as it was.
    expect((await (await openStore(userDbName('alice'))).load())!.tasks.a.workspace.data).toEqual({ t2: [{ a: 2 }] })
    expect((await (await openStore()).load())!.tasks.a.workspace.data).toEqual({ t1: [{ a: 1 }] })
  })
  it('userDbName never collides with the anonymous name', () => {
    expect(userDbName('x')).not.toBe('database-practice')
  })
  it('writer locks are per user, stable, and separate from the anonymous one', () => {
    expect(writerLockFor('u1')).toBe(writerLockFor('u1'))
    expect(writerLockFor('u1')).not.toBe(writerLockFor('u2'))
    expect(WRITER_LOCK_NAME).toBe('database-practice-writer')
  })
})

describe('attempt events and export carry the DINO ids', () => {
  const base = { taskSetId: 'x', taskSetVersion: 1, taskId: 't', timestamp: 'now', passed: true, failedCheckIds: [], unsureCheckIds: [], misconceptionIds: [] }
  it('cleanEvent keeps userId and groupIds, and an old event has neither', () => {
    expect(cleanEvent({ ...base, userId: 'u1', groupIds: ['10A', 3] })).toEqual({ ...base, userId: 'u1', groupIds: ['10A'] })
    expect(cleanEvent(base)).toEqual(base)
  })
  it('export names the user (id and class ids only) and import reports who made the file', () => {
    const progress = { schemaVersion: 1 as const, taskSetId: taskSet.id, taskSetVersion: taskSet.version, tasks: {}, events: [], currentTaskId: null }
    const file = JSON.parse(buildExport(progress, { sub: 'u1', groupIds: ['10A'] }))
    expect(file.user).toEqual({ sub: 'u1', groupIds: ['10A'] })
    expect(file.schemaVersion).toBe(1) // no version bump: additive optional fields
    expect(JSON.stringify(file)).not.toMatch(/@/) // no email
    const parsed = parseImport(buildExport(progress, { sub: 'u1', groupIds: [] }), taskSet)
    expect(parsed).toMatchObject({ ok: true, fromUser: 'u1' })
    const plain = parseImport(buildExport(progress), taskSet)
    expect(plain.ok && plain.fromUser).toBeFalsy()
    expect(JSON.parse(buildExport(progress)).user).toBeUndefined()
  })
})
