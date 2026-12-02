import { describe, it, expect } from 'vitest'
import { validateProgress } from '../../src/storage/schema'
import { buildExport, parseImport } from '../../src/storage/exportImport'
import type { SavedProgress } from '../../src/storage/schema'
import type { TaskSet } from '../../src/tasks/types'

const taskSet = { id: 'ts', version: 1, title: 'T', tasks: [{ id: 'a' }, { id: 'b' }] } as unknown as TaskSet
const ws = () => ({
  model: { tables: [{ name: 't', fields: [], primaryKey: [] }], relationships: [], queries: [] },
  data: { t: [{ a: 1 }] }, autoCounters: { t: 1 }, layout: { relationships: {} },
})
const progress = (): SavedProgress => ({
  schemaVersion: 1, taskSetId: 'ts', taskSetVersion: 1,
  tasks: {
    a: { taskId: 'a', workspace: ws() as never, hintsShown: 2, passed: true, passedAt: '2026-01-02T00:00:00.000Z', lastModified: '2026-01-02T00:00:00.000Z' },
  },
  events: [{ taskSetId: 'ts', taskSetVersion: 1, taskId: 'a', timestamp: 't', passed: true, failedCheckIds: [], unsureCheckIds: [], misconceptionIds: [] }],
  currentTaskId: 'a',
})

describe('validateProgress', () => {
  it('accepts a good progress object', () => {
    const r = validateProgress(progress(), taskSet)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.progress).toEqual(progress())
  })
  it('never throws on garbage', () => {
    for (const g of [null, undefined, 5, 'x', [], {}, { schemaVersion: 1 }, () => 1, NaN]) {
      const r = validateProgress(g, taskSet)
      expect(r.ok).toBe(false)
    }
  })
  it('drops unknown task ids', () => {
    const p = progress()
    p.tasks.zzz = { ...p.tasks.a, taskId: 'zzz' }
    const r = validateProgress(p, taskSet)
    expect(r.ok && Object.keys(r.progress.tasks)).toEqual(['a'])
  })
  it('drops a task whose key and taskId disagree', () => {
    const p = progress()
    p.tasks.b = { ...p.tasks.a, taskId: 'a' }
    const r = validateProgress(p, taskSet)
    expect(r.ok && Object.keys(r.progress.tasks)).toEqual(['a'])
  })
  it('rejects wrong schemaVersion and wrong task set', () => {
    expect(validateProgress({ ...progress(), schemaVersion: 2 }, taskSet).ok).toBe(false)
    expect(validateProgress({ ...progress(), taskSetId: 'other' }, taskSet).ok).toBe(false)
  })
  it('drops tasks with malformed workspaces', () => {
    const bad = [
      { ...ws(), model: null },
      { ...ws(), model: { tables: 'x', relationships: [], queries: [] } },
      { ...ws(), model: { tables: [{ nom: 1 }], relationships: [], queries: [] } },
      { ...ws(), data: [] },
      { ...ws(), data: { t: 'x' } },
      { ...ws(), autoCounters: { t: 'x' } },
      { ...ws(), layout: null },
    ]
    for (const w of bad) {
      const p = progress()
      p.tasks.a = { ...p.tasks.a, workspace: w as never }
      const r = validateProgress(p, taskSet)
      expect(r.ok && Object.keys(r.progress.tasks)).toEqual([])
    }
  })
  it('drops malformed events and keeps good ones', () => {
    const p = progress() as unknown as { events: unknown[] }
    p.events.push({ nope: 1 }, 7)
    const r = validateProgress(p, taskSet)
    expect(r.ok && r.progress.events.length).toBe(1)
  })
  it('an unknown currentTaskId becomes null', () => {
    const r = validateProgress({ ...progress(), currentTaskId: 'zzz' }, taskSet)
    expect(r.ok && r.progress.currentTaskId).toBe(null)
  })
})

describe('export and import', () => {
  it('round-trips', () => {
    const text = buildExport(progress())
    const r = parseImport(text, taskSet)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.progress).toEqual(progress())
  })
  it('export is pretty JSON naming the app and a date', () => {
    const text = buildExport(progress())
    expect(text).toContain('\n  ')
    const o = JSON.parse(text)
    expect(o.app).toBe('database-practice')
    expect(o.schemaVersion).toBe(1)
    expect(new Date(o.exportedAt).toISOString()).toBe(o.exportedAt)
  })
  it('invalid JSON gives a plain reason', () => {
    const r = parseImport('{nope', taskSet)
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/isn't a progress file|not a progress file|couldn't read/i) })
  })
  it('another app gives a plain reason', () => {
    const o = { ...JSON.parse(buildExport(progress())), app: 'something-else' }
    const r = parseImport(JSON.stringify(o), taskSet)
    expect(!r.ok && r.reason).toMatch(/another app|different app|not from/i)
  })
  it('a newer schemaVersion gives a plain reason', () => {
    const o = { ...JSON.parse(buildExport(progress())), schemaVersion: 99 }
    const r = parseImport(JSON.stringify(o), taskSet)
    expect(!r.ok && r.reason).toMatch(/newer/i)
  })
  it('a different task set gives a plain reason', () => {
    const o = { ...JSON.parse(buildExport(progress())), taskSetId: 'other' }
    const r = parseImport(JSON.stringify(o), taskSet)
    expect(!r.ok && r.reason).toMatch(/different set of tasks|different task/i)
  })
  it('bad shape and non-object JSON give reasons, never throw', () => {
    for (const t of ['null', '5', '[]', '"x"', JSON.stringify({ app: 'database-practice', schemaVersion: 1, taskSetId: 'ts', tasks: 3 })]) {
      const r = parseImport(t, taskSet)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(10)
    }
  })
})
