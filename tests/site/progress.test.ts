// The progress page's data (src/site/progress.ts): each lesson's status from the saved work.
import { describe, expect, it } from 'vitest'
import { contentUnits, taskSet } from '../../src/tasks'
import { outlineLessons } from '../../src/site/lessons'
import { progressOf } from '../../src/site/progress'
import { routeFor } from '../../src/site/route'
import type { SavedProgress, SavedTask } from '../../src/storage'

const units = outlineLessons(taskSet, contentUnits)
const [first, second, third] = taskSet.tasks
const saved = (tasks: Record<string, Partial<SavedTask>>, taskSetId = taskSet.id): SavedProgress =>
  ({ schemaVersion: 1, taskSetId, taskSetVersion: 1, events: [], currentTaskId: null, tasks: Object.fromEntries(Object.entries(tasks).map(([id, t]) => [id, { taskId: id, workspace: {}, hintsShown: 0, passed: false, lastModified: '', ...t }])) }) as unknown as SavedProgress

describe('progressOf', () => {
  it('nothing saved: every lesson is not started, in the lessons page order', () => {
    const p = progressOf(units, taskSet, null)
    expect(p.done).toBe(0)
    expect(p.total).toBe(taskSet.tasks.length)
    expect(p.units.flatMap((u) => u.lessons.map((l) => l.id))).toEqual(units.flatMap((u) => u.lessons.map((l) => l.id)))
    expect(p.units.every((u) => u.lessons.every((l) => l.status === 'notStarted'))).toBe(true)
  })

  it('passed is completed, saved but not passed is started, and counts follow', () => {
    const p = progressOf(units, taskSet, saved({ [first.id]: { passed: true, passedAt: '2026-12-01T09:00:00Z' }, [second.id]: { hintsShown: 1 } }))
    const all = p.units.flatMap((u) => u.lessons)
    expect(all.find((l) => l.id === first.id)).toMatchObject({ status: 'done', passedAt: '2026-12-01T09:00:00Z', href: `/app?task=${encodeURIComponent(first.id)}` })
    expect(all.find((l) => l.id === second.id)?.status).toBe('started')
    expect(all.find((l) => l.id === third.id)?.status).toBe('notStarted')
    expect(p.done).toBe(1)
    expect(p.units[0].done).toBe(1)
  })

  it('ignores work saved for another task set', () => {
    expect(progressOf(units, taskSet, saved({ [first.id]: { passed: true } }, 'other-set')).done).toBe(0)
  })
})

describe('the progress address', () => {
  it('has its own route', () => {
    expect(routeFor('/progress')).toBe('progress')
    expect(routeFor('/progress/')).toBe('progress')
  })
})
