import type { AttemptEvent, TaskSet } from '../tasks/types'
import type { Workspace } from '../workspace/types'

export interface SavedTask {
  taskId: string
  workspace: Workspace
  hintsShown: number
  passed: boolean
  passedAt?: string
  lastModified: string
  /** Ids of the lesson's self-check criteria the pupil has ticked (Plan 5; absent when none). */
  selfChecks?: string[]
}

export interface SavedProgress {
  schemaVersion: 1
  taskSetId: string
  taskSetVersion: number
  tasks: Record<string, SavedTask>
  events: AttemptEvent[]
  currentTaskId: string | null
  /**
   * Saved tasks whose id is not in the task set right now (an unpublished or deleted lesson), set by
   * validateProgress. They are kept, not shown: they come back if the lesson is published again.
   * Saved data itself keeps them in `tasks` (see toSavedProgress).
   */
  orphanTasks?: Record<string, SavedTask>
}

export interface MetaRecord {
  currentTaskId: string | null
  events: AttemptEvent[]
  /** Optional; lets load() report which task set the saved work belongs to. */
  taskSetId?: string
  taskSetVersion?: number
}

export interface Store {
  /** false = the work could not be loaded or can't be saved right now (nothing survives a reload). */
  available: boolean
  /**
   * Where the work goes: `server` = the signed-in person's school account (the db-sim server);
   * `guest` = this tab's memory only (nothing is kept in the browser); `readOnly` = the school's
   * agreement has ended (shown, never saved). Absent = a test or memory store.
   */
  kind?: 'server' | 'guest' | 'readOnly'
  load(): Promise<SavedProgress | null>
  saveTask(t: SavedTask): Promise<void>
  saveMeta(m: MetaRecord): Promise<void>
  clearTask(id: string): Promise<void>
  clearAll(): Promise<void>
}

export const SCHEMA_VERSION = 1

/** At most this many attempt events of tasks not in the task set are kept (the oldest go first). */
export const MAX_ORPHAN_EVENTS = 5000
/** At most this many saved tasks not in the task set are kept (the least recently changed go first). */
export const MAX_ORPHAN_TASKS = 500

/** An id that may name a kept task record that is not in the task set (never "__proto__" and the like). */
export const isOrphanTaskId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$/.test(id) && id !== 'constructor' && id !== 'prototype'

/** A kept record of a task not in the set may be at most this long as JSON (2 MB); a larger one is dropped. */
export const MAX_ORPHAN_TASK_CHARS = 2 * 1024 * 1024

/** An ISO time as a number; anything unparsable counts as the oldest. */
export const timeOf = (iso: unknown): number => {
  const n = typeof iso === 'string' ? Date.parse(iso) : NaN
  return Number.isFinite(n) ? n : -Infinity
}

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md, "Lessons in the app"; development console only).
const orphanTooLarge = (id: string) => `Saved work for ${id} (a lesson not in this build) was too large to keep (over 2 MB) and was dropped.`

/**
 * At most MAX_ORPHAN_TASKS records with safe ids and at most MAX_ORPHAN_TASK_CHARS of JSON each, the
 * most recently changed; a plain object of own keys.
 */
export function boundOrphanTasks(tasks: Iterable<[string, SavedTask]>): Record<string, SavedTask> {
  const list = [...tasks].filter(([id, t]) => {
    if (!isOrphanTaskId(id) || t.taskId !== id) return false
    let size = Infinity
    try {
      size = JSON.stringify(t).length
    } catch {
      /* not JSON: dropped */
    }
    if (size <= MAX_ORPHAN_TASK_CHARS) return true
    if (import.meta.env?.DEV) console.warn(orphanTooLarge(id))
    return false
  })
  // Stable: equal or unparsable times keep their order.
  list.sort((a, b) => {
    const d = timeOf(a[1].lastModified) - timeOf(b[1].lastModified)
    return Number.isNaN(d) ? 0 : d
  })
  return Object.fromEntries(list.slice(-MAX_ORPHAN_TASKS))
}

/** At most this many self-check ticks are kept per saved task (a lesson has at most 12 criteria). */
export const MAX_SELF_CHECKS = 50

export type ProgressResult = { ok: true; progress: SavedProgress; /** UMS person_id the file was exported by, when it says. */ fromUser?: string } | { ok: false; reason: string }

export const REASON_SHAPE = "That file is damaged or incomplete, so it can't be used."
export const REASON_NEWER = 'That progress was saved by a newer version of this app. Update the app, then try again.'
export const REASON_SET = 'That progress is for a different set of tasks, so it cannot be used here.'

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function isWorkspace(w: unknown): w is Workspace {
  if (!isObj(w)) return false
  const { model, data, autoCounters, layout } = w
  if (!isObj(model)) return false
  for (const key of ['tables', 'relationships', 'queries']) {
    const arr = model[key]
    if (!Array.isArray(arr)) return false
    if (!arr.every((o) => isObj(o) && (key === 'relationships' || isStr(o.name)))) return false
  }
  for (const key of ['forms', 'reports']) {
    const arr = model[key]
    if (arr === undefined) continue
    if (!Array.isArray(arr) || !arr.every((o) => isObj(o) && isStr(o.name))) return false
  }
  if (!(model.tables as Record<string, unknown>[]).every((t) => Array.isArray(t.fields) && Array.isArray(t.primaryKey))) return false
  if (!isObj(data)) return false
  for (const rows of Object.values(data)) {
    if (!Array.isArray(rows) || !rows.every(isObj)) return false
  }
  if (!isObj(autoCounters) || !Object.values(autoCounters).every(isNum)) return false
  if (!isObj(layout)) return false
  if (layout.relationships !== undefined && !isObj(layout.relationships)) return false
  return true
}

/** A saved task record in the right shape, or null. */
export function cleanSavedTask(t: unknown): SavedTask | null {
  if (!isObj(t) || !isStr(t.taskId) || !isWorkspace(t.workspace)) return null
  if (!isNum(t.hintsShown) || typeof t.passed !== 'boolean' || !isStr(t.lastModified)) return null
  const out: SavedTask = {
    taskId: t.taskId, workspace: t.workspace, hintsShown: t.hintsShown, passed: t.passed, lastModified: t.lastModified,
  }
  if (isStr(t.passedAt)) out.passedAt = t.passedAt
  // Optional (Plan 5): kept only as a list of short strings, without repeats; anything else is dropped.
  if (Array.isArray(t.selfChecks)) {
    const ids = [...new Set(t.selfChecks.filter((x): x is string => isStr(x) && x.length > 0 && x.length <= 64))].slice(0, MAX_SELF_CHECKS)
    if (ids.length) out.selfChecks = ids
  }
  return out
}

export function cleanEvent(e: unknown): AttemptEvent | null {
  if (!isObj(e)) return null
  const strArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)
  if (!isStr(e.taskSetId) || !isNum(e.taskSetVersion) || !isStr(e.taskId) || !isStr(e.timestamp)) return null
  if (typeof e.passed !== 'boolean' || !strArr(e.failedCheckIds) || !strArr(e.unsureCheckIds) || !strArr(e.misconceptionIds)) return null
  const out: AttemptEvent = {
    taskSetId: e.taskSetId, taskSetVersion: e.taskSetVersion, taskId: e.taskId, timestamp: e.timestamp, passed: e.passed,
    failedCheckIds: e.failedCheckIds, unsureCheckIds: e.unsureCheckIds, misconceptionIds: e.misconceptionIds,
  }
  // Optional (signed in): who made the attempt and in which classes. Short strings only.
  if (isStr(e.userId) && e.userId.length > 0 && e.userId.length <= 128) out.userId = e.userId
  if (Array.isArray(e.groupIds)) {
    const ids = e.groupIds.filter((g): g is string => isStr(g) && g.length > 0 && g.length <= 128).slice(0, 50)
    if (ids.length) out.groupIds = ids
  }
  return out
}

/** Never throws. Drops what is unusable; rejects only when the whole thing is wrong. */
export function validateProgress(x: unknown, taskSet: TaskSet): ProgressResult {
  try {
    if (!isObj(x)) return { ok: false, reason: REASON_SHAPE }
    if (isNum(x.schemaVersion) && x.schemaVersion > SCHEMA_VERSION) return { ok: false, reason: REASON_NEWER }
    if (x.schemaVersion !== SCHEMA_VERSION) return { ok: false, reason: REASON_SHAPE }
    if (!isStr(x.taskSetId) || !isNum(x.taskSetVersion) || !isObj(x.tasks) || !Array.isArray(x.events)) {
      return { ok: false, reason: REASON_SHAPE }
    }
    if (x.taskSetId !== taskSet.id) return { ok: false, reason: REASON_SET }
    const known = new Set(taskSet.tasks.map((t) => t.id))
    const tasks: Record<string, SavedTask> = {}
    const orphans: [string, SavedTask][] = []
    for (const [id, raw] of Object.entries(x.tasks)) {
      if (!known.has(id) && !isOrphanTaskId(id)) continue
      const t = cleanSavedTask(raw)
      if (!t || t.taskId !== id) continue
      if (known.has(id)) tasks[id] = t
      else orphans.push([id, t])
    }
    const all = x.events.map(cleanEvent).filter((e): e is AttemptEvent => e !== null)
    // Events of tasks not in the set are kept too (bounded): they belong to a lesson that may come back.
    // Order is kept; beyond MAX_ORPHAN_EVENTS the oldest (first) events of unknown tasks are dropped.
    let drop = Math.max(0, all.filter((e) => !known.has(e.taskId)).length - MAX_ORPHAN_EVENTS)
    const events = all.filter((e) => known.has(e.taskId) || drop-- <= 0)
    const cur = isStr(x.currentTaskId) && known.has(x.currentTaskId) ? x.currentTaskId : null
    const progress: SavedProgress = { schemaVersion: 1, taskSetId: x.taskSetId, taskSetVersion: x.taskSetVersion, tasks, events, currentTaskId: cur }
    if (orphans.length) progress.orphanTasks = boundOrphanTasks(orphans)
    return { ok: true, progress }
  } catch {
    return { ok: false, reason: REASON_SHAPE }
  }
}

/** Saved tasks and a meta record (as the server or an old browser store holds them) as SavedProgress, or null. */
export function progressFrom(rawTasks: Record<string, unknown>, metaRaw: unknown): SavedProgress | null {
  const tasks: Record<string, SavedTask> = {}
  for (const [k, v] of Object.entries(rawTasks)) {
    const t = cleanSavedTask(v)
    if (t && t.taskId === k && isOrphanTaskId(k)) tasks[k] = t
  }
  let meta: MetaRecord = { currentTaskId: null, events: [] }
  if (isObj(metaRaw)) {
    const m = metaRaw
    meta = {
      currentTaskId: isStr(m.currentTaskId) ? m.currentTaskId : null,
      events: Array.isArray(m.events) ? m.events.map(cleanEvent).filter((e): e is AttemptEvent => e !== null) : [],
      taskSetId: isStr(m.taskSetId) ? m.taskSetId : undefined,
      taskSetVersion: isNum(m.taskSetVersion) ? m.taskSetVersion : undefined,
    }
  } else if (Object.keys(tasks).length === 0) {
    return null
  }
  return {
    schemaVersion: 1,
    taskSetId: meta.taskSetId ?? meta.events[0]?.taskSetId ?? '',
    taskSetVersion: meta.taskSetVersion ?? meta.events[0]?.taskSetVersion ?? 0,
    tasks, events: meta.events, currentTaskId: meta.currentTaskId,
  }
}
