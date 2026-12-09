// The progress page's data (/progress): the lessons page's outline (units in order, each lesson with
// its simulator link) plus, for each lesson, whether the signed-in pupil has completed it.
//
// "Completed" is the task's own `passed` flag: it turns true the first time every check passes and
// stays true (src/tasks/session.ts), so resetting a task's work never takes a completion away.
// It is read from the same saved work the simulator writes, so this page needs no store of its own.
import { createServerStore, type SavedProgress, type ServerStoreDeps } from '../storage'
import type { TaskSet } from '../tasks/types'
import type { LessonOutline, UnitOutline } from './lessons'

/** done: passed. started: worked on (saved work, hints or ticks) but not passed yet. */
export type LessonStatus = 'done' | 'started' | 'notStarted'

export interface LessonProgress extends LessonOutline {
  status: LessonStatus
  /** When it was first passed (ISO time), if known. */
  passedAt?: string
}

export interface UnitProgress extends Omit<UnitOutline, 'lessons'> {
  lessons: LessonProgress[]
  done: number
}

export interface Progress {
  units: UnitProgress[]
  done: number
  total: number
}

/** Each lesson's status from the saved work (none, or work saved for another task set, counts as not started). */
export function progressOf(units: UnitOutline[], taskSet: Pick<TaskSet, 'id'>, saved: SavedProgress | null): Progress {
  const tasks = saved && (saved.taskSetId === '' || saved.taskSetId === taskSet.id) ? saved.tasks : {}
  const withStatus = units.map((u): UnitProgress => {
    const lessons = u.lessons.map((l): LessonProgress => {
      const t = tasks[l.id]
      if (!t) return { ...l, status: 'notStarted' }
      if (t.passed) return t.passedAt ? { ...l, status: 'done', passedAt: t.passedAt } : { ...l, status: 'done' }
      return { ...l, status: 'started' }
    })
    return { ...u, lessons, done: lessons.filter((l) => l.status === 'done').length }
  })
  return {
    units: withStatus,
    done: withStatus.reduce((n, u) => n + u.done, 0),
    total: withStatus.reduce((n, u) => n + u.lessons.length, 0),
  }
}

/**
 * The signed-in person's saved work, from their school account on the db-sim server (the store the
 * simulator saves to). Guests have none: nothing is kept for them anywhere.
 * `available: false` when the server can't be reached.
 */
export async function loadSavedProgress(deps?: ServerStoreDeps): Promise<{ available: boolean; saved: SavedProgress | null }> {
  try {
    return { available: true, saved: await createServerStore(deps).load() }
  } catch {
    return { available: false, saved: null }
  }
}
