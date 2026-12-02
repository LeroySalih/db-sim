// Headless task session: pure, serialisable state and transitions. No React, no storage, no clock
// (callers pass `now` as an ISO string). Every function returns a new session; inputs are never mutated.
import { boundOrphanTasks, cleanSavedTask, MAX_ORPHAN_EVENTS, timeOf, type SavedProgress, type SavedTask } from '../storage/schema'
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
  /** Attempt events of tasks in the task set (shown and counted). */
  events: AttemptEvent[]
  /**
   * Progress for tasks that are not in the task set right now (an unpublished or deleted lesson):
   * never shown or counted, but saved, exported and imported unchanged, so nothing is lost if the
   * lesson comes back. Reset everything clears them.
   */
  orphanEvents: AttemptEvent[]
  /** For each orphan event, how many of `events` came before it (so saving restores the exact order). */
  orphanEventSlots: number[]
  orphanTasks: Record<string, SavedTask>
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
  const ids = new Set(taskSet.tasks.map((t) => t.id))
  const known = (id: string | null | undefined): id is string => typeof id === 'string' && ids.has(id)
  const events: AttemptEvent[] = []
  const orphanEvents: AttemptEvent[] = []
  const orphanEventSlots: number[] = []
  for (const e of structuredClone(saved?.events ?? [])) {
    if (ids.has(e.taskId)) events.push(e)
    else {
      orphanEvents.push(e)
      orphanEventSlots.push(events.length)
    }
  }
  const drop = Math.max(0, orphanEvents.length - MAX_ORPHAN_EVENTS)
  // Saved records of unknown tasks: from the store's load (in `tasks`) or from validateProgress (`orphanTasks`).
  const orphanEntries: [string, SavedTask][] = []
  for (const source of [saved?.tasks, saved?.orphanTasks]) {
    for (const [id, raw] of Object.entries(source ?? {})) {
      if (ids.has(id)) continue
      const t = cleanSavedTask(structuredClone(raw))
      if (t) orphanEntries.push([id, t])
    }
  }
  return {
    taskSetId: taskSet.id,
    currentTaskId: known(saved?.currentTaskId) ? saved.currentTaskId : taskSet.tasks[0].id,
    tasks,
    events,
    orphanEvents: orphanEvents.slice(drop),
    orphanEventSlots: orphanEventSlots.slice(drop),
    orphanTasks: boundOrphanTasks(orphanEntries),
  }
}

/** The task's state; never an inherited property such as "toString". */
const stateOf = (s: TaskSession, id: string): TaskState | undefined => (Object.hasOwn(s.tasks, id) ? s.tasks[id] : undefined)

function withTask(s: TaskSession, id: string, patch: Partial<TaskState>): TaskSession {
  const cur = stateOf(s, id)
  if (!cur) return s
  return { ...s, tasks: { ...s.tasks, [id]: { ...cur, ...patch } } }
}

export function selectTask(s: TaskSession, id: string): TaskSession {
  return stateOf(s, id) ? { ...s, currentTaskId: id } : s
}

export function updateWorkspace(s: TaskSession, id: string, ws: Workspace, now: string): TaskSession {
  return withTask(s, id, { workspace: ws, touched: true, lastModified: now })
}

/** Reveals one more hint, up to task.hints.length. */
export function showNextHint(s: TaskSession, id: string, task: TaskDef): TaskSession {
  const cur = stateOf(s, id)
  if (!cur || cur.hintsShown >= task.hints.length) return s
  return withTask(s, id, { hintsShown: cur.hintsShown + 1 })
}

/**
 * Ticks or unticks one of a lesson's self-check criteria. Anything else (a built-in task, a checked
 * criterion, an unknown id, no change) returns the session unchanged.
 */
export function setSelfCheck(s: TaskSession, id: string, criterionId: string, ticked: boolean, taskSet: TaskSet): TaskSession {
  const cur = stateOf(s, id)
  const task = taskSet.tasks.find((t) => t.id === id)
  if (!cur || !task || !selfCheckIds(task).has(criterionId)) return s
  const had = cur.selfChecks ?? []
  if (had.includes(criterionId) === ticked) return s
  return withTask(s, id, { selfChecks: ticked ? [...had, criterionId] : had.filter((c) => c !== criterionId) })
}

/** Appends the event. `passed` becomes true on the first passing attempt and stays true. */
export function recordAttempt(s: TaskSession, id: string, run: TaskRun, now: string): TaskSession {
  const cur = stateOf(s, id)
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

const eventKey = (e: AttemptEvent) => JSON.stringify([e.taskId, e.timestamp, e.passed, e.taskSetVersion, e.failedCheckIds, e.unsureCheckIds])

/**
 * `into` with the orphans of `from` added (Import keeps the progress of hidden lessons the pupil cannot
 * see to replace). For the same task the record changed LATER wins (a tie, or an unparsable time, keeps
 * `from`'s: the pupil's own session). Identical events are kept once; each source keeps its own order.
 */
export function mergeOrphans(into: TaskSession, from: TaskSession): TaskSession {
  const tasks = new Map(Object.entries(from.orphanTasks))
  for (const [id, t] of Object.entries(into.orphanTasks)) {
    const mine = tasks.get(id)
    if (!mine || timeOf(t.lastModified) > timeOf(mine.lastModified)) tasks.set(id, t)
  }
  for (const id of Object.keys(into.tasks)) tasks.delete(id)
  const seen = new Set(into.orphanEvents.map(eventKey))
  const pairs: [AttemptEvent, number][] = into.orphanEvents.map((e, i) => [e, into.orphanEventSlots?.[i] ?? 0])
  for (const e of from.orphanEvents) {
    if (Object.hasOwn(into.tasks, e.taskId) || seen.has(eventKey(e))) continue
    seen.add(eventKey(e))
    // Placed among `into`'s events by time when the times can be read, else after them.
    const t = timeOf(e.timestamp)
    const slot = t === -Infinity ? into.events.length : into.events.filter((k) => timeOf(k.timestamp) <= t).length
    pairs.push([e, slot])
  }
  const ordered = pairs.map((p, i) => ({ p, i })).sort((a, b) => a.p[1] - b.p[1] || a.i - b.i).map((x) => x.p)
  const kept = ordered.slice(Math.max(0, ordered.length - MAX_ORPHAN_EVENTS))
  return {
    ...into,
    orphanTasks: boundOrphanTasks(structuredClone([...tasks.entries()])),
    orphanEvents: structuredClone(kept.map((p) => p[0])),
    orphanEventSlots: kept.map((p) => p[1]),
  }
}

/** Everything back to a brand-new session, including passed status, events and hidden lessons' progress. */
export function resetAll(_s: TaskSession, taskSet: TaskSet): TaskSession {
  return newSession(taskSet, null)
}

export function progressOf(s: TaskSession, taskSet: TaskSet): { passed: number; total: number } {
  return { passed: taskSet.tasks.filter((t) => stateOf(s, t.id)?.passed).length, total: taskSet.tasks.length }
}

/** Saves tasks the pupil has worked on (touched, hinted, passed or ticked); untouched ones restart from the snapshot. */
export function toSavedProgress(s: TaskSession, taskSet: TaskSet): SavedProgress {
  const tasks: Record<string, SavedTask> = {}
  for (const task of taskSet.tasks) {
    const t = stateOf(s, task.id)
    const ticks = t?.selfChecks ?? []
    if (!t || !(t.touched || t.hintsShown > 0 || t.passed || ticks.length > 0)) continue
    const out: SavedTask = {
      taskId: task.id, workspace: structuredClone(t.workspace), hintsShown: t.hintsShown, passed: t.passed, lastModified: t.lastModified,
    }
    if (t.passedAt !== undefined) out.passedAt = t.passedAt
    if (ticks.length) out.selfChecks = [...ticks]
    tasks[task.id] = out
  }
  // Hidden lessons' records and events are saved unchanged (Object.fromEntries: own keys only).
  const known = new Set(taskSet.tasks.map((t) => t.id))
  const orphans = Object.entries(s.orphanTasks ?? {}).filter(([id]) => !known.has(id))
  const allTasks = orphans.length ? { ...Object.fromEntries(structuredClone(orphans)), ...tasks } : tasks
  // Each orphan event goes back where it was: after the same number of known events (new attempts follow).
  const orphanEvents = s.orphanEvents ?? []
  const events: AttemptEvent[] = []
  let j = 0
  for (let i = 0; i <= s.events.length; i++) {
    while (j < orphanEvents.length && (s.orphanEventSlots?.[j] ?? 0) <= i) events.push(structuredClone(orphanEvents[j++]))
    if (i < s.events.length) events.push(structuredClone(s.events[i]))
  }
  while (j < orphanEvents.length) events.push(structuredClone(orphanEvents[j++]))
  return {
    schemaVersion: 1,
    taskSetId: taskSet.id,
    taskSetVersion: taskSet.version,
    tasks: allTasks,
    events,
    currentTaskId: s.currentTaskId,
  }
}
