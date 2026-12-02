// Headless task session: pure, serialisable state and transitions. No React, no storage, no clock
// (callers pass `now` as an ISO string). Every function returns a new session; inputs are never mutated.
import type { SavedProgress, SavedTask } from '../storage/schema'
import type { Workspace } from '../workspace/types'
import type { TaskRun } from './run'
import { startWorkspace } from './snapshot'
import type { AttemptEvent, TaskDef, TaskSet } from './types'

export interface TaskState {
  workspace: Workspace
  hintsShown: number
  passed: boolean
  passedAt?: string
  lastModified: string
  touched: boolean
  /** A lesson's self-check criteria the pupil has ticked (not workspace changes; never counted for passing). */
  selfChecks?: string[]
}

export interface TaskSession {
  taskSetId: string
  currentTaskId: string
  tasks: Record<string, TaskState>
  events: AttemptEvent[]
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The ids of the task's self-check criteria (none for a built-in task). */
const selfCheckIds = (task: TaskDef): Set<string> => new Set((task.lesson?.criteria ?? []).filter((c) => c.selfCheck).map((c) => c.id))

function freshState(task: TaskDef): TaskState {
  return { workspace: startWorkspace(task), hintsShown: 0, passed: false, lastModified: '', touched: false }
}

/**
 * Every task is present. A task with a saved copy uses it (even if the task set version differs: pupil
 * work is never silently replaced); saved ids unknown to the task set are ignored.
 */
export function newSession(taskSet: TaskSet, saved?: SavedProgress | null): TaskSession {
  const tasks: Record<string, TaskState> = {}
  for (const task of taskSet.tasks) {
    const s = saved?.tasks?.[task.id]
    if (!s) { tasks[task.id] = freshState(task); continue }
    const ws = structuredClone(s.workspace)
    const st: TaskState = {
      workspace: ws,
      hintsShown: Math.max(0, Math.min(s.hintsShown, task.hints.length)),
      passed: s.passed,
      lastModified: s.lastModified,
      touched: !sameJson(ws, startWorkspace(task)),
    }
    if (s.passedAt !== undefined) st.passedAt = s.passedAt
    // Ticks for criteria the lesson no longer has (or that are no longer self-checks) are dropped.
    const own = selfCheckIds(task)
    const ticks = (s.selfChecks ?? []).filter((id) => own.has(id))
    if (ticks.length) st.selfChecks = ticks
    tasks[task.id] = st
  }
  const known = (id: string | null | undefined): id is string => !!id && id in tasks
  return {
    taskSetId: taskSet.id,
    currentTaskId: known(saved?.currentTaskId) ? saved.currentTaskId : taskSet.tasks[0].id,
    tasks,
    events: structuredClone(saved?.events ?? []).filter((e) => e.taskId in tasks),
  }
}

function withTask(s: TaskSession, id: string, patch: Partial<TaskState>): TaskSession {
  const cur = s.tasks[id]
  if (!cur) return s
  return { ...s, tasks: { ...s.tasks, [id]: { ...cur, ...patch } } }
}

export function selectTask(s: TaskSession, id: string): TaskSession {
  return id in s.tasks ? { ...s, currentTaskId: id } : s
}

export function updateWorkspace(s: TaskSession, id: string, ws: Workspace, now: string): TaskSession {
  return withTask(s, id, { workspace: ws, touched: true, lastModified: now })
}

/** Reveals one more hint, up to task.hints.length. */
export function showNextHint(s: TaskSession, id: string, task: TaskDef): TaskSession {
  const cur = s.tasks[id]
  if (!cur || cur.hintsShown >= task.hints.length) return s
  return withTask(s, id, { hintsShown: cur.hintsShown + 1 })
}

/**
 * Ticks or unticks one of a lesson's self-check criteria. Anything else (a built-in task, a checked
 * criterion, an unknown id, no change) returns the session unchanged.
 */
export function setSelfCheck(s: TaskSession, id: string, criterionId: string, ticked: boolean, taskSet: TaskSet): TaskSession {
  const cur = s.tasks[id]
  const task = taskSet.tasks.find((t) => t.id === id)
  if (!cur || !task || !selfCheckIds(task).has(criterionId)) return s
  const had = cur.selfChecks ?? []
  if (had.includes(criterionId) === ticked) return s
  return withTask(s, id, { selfChecks: ticked ? [...had, criterionId] : had.filter((c) => c !== criterionId) })
}

/** Appends the event. `passed` becomes true on the first passing attempt and stays true. */
export function recordAttempt(s: TaskSession, id: string, run: TaskRun, now: string): TaskSession {
  const cur = s.tasks[id]
  if (!cur) return s
  const next = { ...s, events: [...s.events, structuredClone(run.event)] }
  if (run.allPassed && !cur.passed) return withTask(next, id, { passed: true, passedAt: now })
  return next
}

/**
 * Restores the task's start snapshot and clears its hints and touched flag. Deliberate choice: it KEEPS
 * `passed`/`passedAt` and the attempt events, because resetting a workspace does not undo earned progress.
 * Use resetAll to clear everything.
 */
export function resetTask(s: TaskSession, task: TaskDef): TaskSession {
  return withTask(s, task.id, { workspace: startWorkspace(task), hintsShown: 0, touched: false })
}

/** Everything back to a brand-new session, including passed status and events. */
export function resetAll(_s: TaskSession, taskSet: TaskSet): TaskSession {
  return newSession(taskSet, null)
}

export function progressOf(s: TaskSession, taskSet: TaskSet): { passed: number; total: number } {
  return { passed: taskSet.tasks.filter((t) => s.tasks[t.id]?.passed).length, total: taskSet.tasks.length }
}

/** Saves tasks the pupil has worked on (touched, hinted, passed or ticked); untouched ones restart from the snapshot. */
export function toSavedProgress(s: TaskSession, taskSet: TaskSet): SavedProgress {
  const tasks: Record<string, SavedTask> = {}
  for (const task of taskSet.tasks) {
    const t = s.tasks[task.id]
    const ticks = t?.selfChecks ?? []
    if (!t || !(t.touched || t.hintsShown > 0 || t.passed || ticks.length > 0)) continue
    const out: SavedTask = {
      taskId: task.id, workspace: structuredClone(t.workspace), hintsShown: t.hintsShown, passed: t.passed, lastModified: t.lastModified,
    }
    if (t.passedAt !== undefined) out.passedAt = t.passedAt
    if (ticks.length) out.selfChecks = [...ticks]
    tasks[task.id] = out
  }
  return {
    schemaVersion: 1,
    taskSetId: taskSet.id,
    taskSetVersion: taskSet.version,
    tasks,
    events: structuredClone(s.events),
    currentTaskId: s.currentTaskId,
  }
}
