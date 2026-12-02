import { describe, expect, it } from 'vitest'
import { isWorkspace } from '../../src/storage/schema'
import { libraryModel, visibleData } from '../fixtures/library'
import { formDef, reportDef } from '../fixtures/formsReports'
import { newWorkspace } from '../../src/workspace/workspace'

const base = () => structuredClone(newWorkspace(libraryModel, visibleData)) as unknown as Record<string, unknown> & { model: Record<string, unknown> }

describe('isWorkspace and forms/reports', () => {
  it('old saved workspace without forms still loads', () => {
    const w = base()
    expect('forms' in w.model).toBe(false)
    expect(isWorkspace(w)).toBe(true)
  })
  it('accepts valid forms and reports arrays, including empty', () => {
    const w = base()
    w.model.forms = [formDef()]
    w.model.reports = [reportDef()]
    expect(isWorkspace(w)).toBe(true)
    w.model.forms = []
    w.model.reports = []
    expect(isWorkspace(w)).toBe(true)
  })
  it('rejects forms that is not an array', () => {
    for (const bad of [{}, 'x', 3, null]) {
      const w = base()
      w.model.forms = bad
      expect(isWorkspace(w)).toBe(false)
    }
    const w = base()
    w.model.reports = {}
    expect(isWorkspace(w)).toBe(false)
  })
  it('rejects elements without a string name or that are not objects', () => {
    const w = base()
    w.model.forms = [{ name: 3 }]
    expect(isWorkspace(w)).toBe(false)
    w.model.forms = ['x']
    expect(isWorkspace(w)).toBe(false)
    const v = base()
    v.model.reports = [null]
    expect(isWorkspace(v)).toBe(false)
  })
})

describe('progress saved for task-set version 1 (tasks 1-15) still loads after the version bump', () => {
  it('keeps every task 1-15 workspace, the events and the current task', async () => {
    const { builtInTaskSet, taskSet } = await import('../../src/tasks/index')
    const { startWorkspace } = await import('../../src/tasks/snapshot')
    const { validateProgress } = await import('../../src/storage/schema')
    // The built-in set is version 2; the app's set adds a hash of the published lessons to it.
    expect(builtInTaskSet.version).toBe(2)
    expect(taskSet.version).toBeGreaterThanOrEqual(2)
    const old = taskSet.tasks.filter((t) => t.number <= 15)
    expect(old).toHaveLength(15)
    const saved = {
      schemaVersion: 1,
      taskSetId: 'library-v1',
      taskSetVersion: 1,
      tasks: Object.fromEntries(
        old.map((t) => [t.id, { taskId: t.id, workspace: startWorkspace(t), hintsShown: 1, passed: t.number === 3, passedAt: t.number === 3 ? '2026-11-30T10:00:00.000Z' : undefined, lastModified: '2026-11-30T10:00:00.000Z' }]),
      ),
      events: [{ taskSetId: 'library-v1', taskSetVersion: 1, taskId: 't03', timestamp: '2026-11-30T10:00:00.000Z', passed: true, failedCheckIds: [], unsureCheckIds: [], misconceptionIds: [] }],
      currentTaskId: 't15',
    }
    const r = validateProgress(JSON.parse(JSON.stringify(saved)), taskSet)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Object.keys(r.progress.tasks).sort()).toEqual(old.map((t) => t.id).sort())
    expect(r.progress.tasks.t03.passed).toBe(true)
    expect(r.progress.events).toHaveLength(1)
    expect(r.progress.currentTaskId).toBe('t15')
  })
})
