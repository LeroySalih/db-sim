import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildExport, parseImport, writerLockFor, WRITER_LOCK_NAME } from '../../src/storage'
import { cleanEvent } from '../../src/storage/schema'
import { taskSet } from '../../src/tasks'

describe('writer locks', () => {
  it('are per person, stable, and separate from the old shared one', () => {
    expect(writerLockFor('u1')).toBe(writerLockFor('u1'))
    expect(writerLockFor('u1')).not.toBe(writerLockFor('u2'))
    expect(WRITER_LOCK_NAME).toBe('database-practice-writer')
  })
})

describe('attempt events and export carry the UMS ids', () => {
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
