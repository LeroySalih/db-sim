// Plan 5 Task 5 fix round 1: progress for a lesson that is not in the task set right now (unpublished
// or deleted) is never lost: its saved task record and its attempt events are kept verbatim by every
// save and by export/import, but never shown or counted. Reset everything clears them.
import { describe, expect, it } from 'vitest'
import { buildTaskSet, loadContent } from '../../src/content/load'
import { buildExport, parseImport, validateProgress, type SavedProgress, type SavedTask } from '../../src/storage'
import { MAX_ORPHAN_EVENTS, MAX_ORPHAN_TASKS } from '../../src/storage/schema'
import { builtInTaskSet } from '../../src/tasks'
import type { TaskRun } from '../../src/tasks/run'
import { mergeOrphans, newSession, progressOf, recordAttempt, resetAll, setSelfCheck, showNextHint, toSavedProgress, updateWorkspace } from '../../src/tasks/session'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { AttemptEvent, TaskSet } from '../../src/tasks/types'
import { pkLesson } from '../content/fixtures/lessons'

const NOW = '2026-12-02T10:00:00.000Z'
const LATER = '2026-12-02T11:00:00.000Z'
const ID = 'lesson:set-the-primary-key'

function withLesson(): TaskSet {
  return buildTaskSet(builtInTaskSet, loadContent({
    '/content/units/u/unit.json': { id: 'u', title: 'Unit', order: 1, status: 'published', revision: 1 },
    '/content/units/u/lessons/set-the-primary-key.json': { ...pkLesson(), unitId: 'u', status: 'published', revision: 1 },
  }))
}
const withoutLesson = (): TaskSet => buildTaskSet(builtInTaskSet, { units: [], lessons: [], problems: [] })

const event = (taskId: string, passed: boolean, timestamp = NOW): AttemptEvent => ({
  taskSetId: 'library-v1', taskSetVersion: 2, taskId, timestamp, passed, failedCheckIds: passed ? [] : ['x'], unsureCheckIds: [], misconceptionIds: [],
})
const run = (taskId: string, passed: boolean, timestamp = NOW): TaskRun => ({ results: [], allPassed: passed, hasUnsure: false, event: event(taskId, passed, timestamp) })

/** Progress of a pupil who worked on and passed the lesson, then did task 1. */
function pupilProgress(): SavedProgress {
  const ts = withLesson()
  const task = ts.tasks.find((t) => t.id === ID)!
  const ws = startWorkspace(task)
  ws.data.tblMembers[0].FirstName = 'Kept'
  let s = newSession(ts)
  s = updateWorkspace(s, ID, ws, NOW)
  s = setSelfCheck(s, ID, 'explain', true, ts)
  s = recordAttempt(s, ID, run(ID, true, NOW), NOW)
  s = recordAttempt(s, 't01', run('t01', false, LATER), LATER)
  return JSON.parse(JSON.stringify(toSavedProgress(s, ts)))
}

describe('progress for lessons not in the task set', () => {
  it('unpublish -> load -> save -> republish: events, workspace, passed and ticks are all intact', () => {
    const saved = pupilProgress()
    // The lesson is unpublished: the session shows only known tasks and events.
    const hidden = withoutLesson()
    let s = newSession(hidden, saved)
    expect(ID in s.tasks).toBe(false)
    expect(s.events.map((e) => e.taskId)).toEqual(['t01'])
    expect(progressOf(s, hidden)).toEqual({ passed: 0, total: 19 })
    // Something is saved while the lesson is hidden (a hint).
    s = showNextHint(s, 't01', hidden.tasks[0])
    const resaved: SavedProgress = JSON.parse(JSON.stringify(toSavedProgress(s, hidden)))
    expect(resaved.events.map((e) => e.taskId)).toEqual([ID, 't01']) // in time order
    expect(resaved.tasks[ID]).toEqual(saved.tasks[ID])
    // Republished: everything is back.
    const back = newSession(withLesson(), resaved)
    expect(back.tasks[ID].workspace.data.tblMembers[0].FirstName).toBe('Kept')
    expect(back.tasks[ID].passed).toBe(true)
    expect(back.tasks[ID].selfChecks).toEqual(['explain'])
    expect(back.events.map((e) => [e.taskId, e.passed])).toEqual([[ID, true], ['t01', false]])
    expect(back.orphanEvents).toEqual([])
    expect(back.orphanTasks).toEqual({})
  })

  it('an export made while the lesson is hidden contains it, and importing it restores it', () => {
    const hidden = withoutLesson()
    const s = newSession(hidden, pupilProgress())
    const text = buildExport(toSavedProgress(s, hidden))
    const file = JSON.parse(text)
    expect(Object.keys(file.tasks)).toContain(ID)
    expect(file.events.map((e: AttemptEvent) => e.taskId)).toContain(ID)
    // Import into the app with the lesson published again.
    const ts = withLesson()
    const r = parseImport(text, ts)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const back = newSession(ts, r.progress)
    expect(back.tasks[ID].passed).toBe(true)
    expect(back.events.filter((e) => e.taskId === ID)).toHaveLength(1)
    // Import while still hidden keeps them as orphans (and they are saved again).
    const r2 = parseImport(text, hidden)
    if (!r2.ok) throw new Error(r2.reason)
    expect(Object.keys(r2.progress.tasks)).not.toContain(ID) // validated tasks stay known-only
    const again = newSession(hidden, r2.progress)
    expect(Object.keys(again.orphanTasks)).toEqual([ID])
    expect(again.orphanEvents.map((e) => e.taskId)).toEqual([ID])
    expect(Object.keys(toSavedProgress(again, hidden).tasks)).toContain(ID)
  })

  it('importing a file keeps the orphans already in the session (the file wins for the same task)', () => {
    const hidden = withoutLesson()
    const current = newSession(hidden, pupilProgress())
    const imported = newSession(hidden, null)
    const merged = mergeOrphans(imported, current)
    expect(Object.keys(merged.orphanTasks)).toEqual([ID])
    expect(merged.orphanEvents).toHaveLength(1)
    // No duplicates when both have the same event.
    expect(mergeOrphans(current, current).orphanEvents).toHaveLength(1)
    const other: SavedTask = { ...current.orphanTasks[ID], hintsShown: 1 }
    const fromFile = { ...imported, orphanTasks: { [ID]: other } }
    expect(mergeOrphans(fromFile, current).orphanTasks[ID].hintsShown).toBe(1)
  })

  it('Reset everything clears them with the rest', () => {
    const hidden = withoutLesson()
    const s = resetAll(newSession(hidden, pupilProgress()), hidden)
    expect(s.orphanEvents).toEqual([])
    expect(s.orphanTasks).toEqual({})
    const out = toSavedProgress(s, hidden)
    expect(out.events).toEqual([])
    expect(out.tasks).toEqual({})
  })

  it('old saved data without orphans loads as before; with no orphans the saved events are unchanged', () => {
    const ts = withLesson()
    const saved = pupilProgress()
    const s = newSession(ts, saved)
    expect(s.orphanEvents).toEqual([])
    expect(toSavedProgress(s, ts).events).toEqual(saved.events)
  })

  it('a hostile file: orphan events and tasks are validated and bounded (oldest dropped)', () => {
    const hidden = withoutLesson()
    const base = pupilProgress()
    const lessonTask = base.tasks[ID]
    const tasks: Record<string, unknown> = { ...base.tasks }
    for (let i = 0; i < MAX_ORPHAN_TASKS + 20; i++) {
      const id = `lesson:x${i}`
      tasks[id] = { ...lessonTask, taskId: id, lastModified: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }
    }
    tasks['__proto__-x'] = { ...lessonTask, taskId: '__proto__-x' }
    tasks['lesson:bad'] = { taskId: 'lesson:bad', workspace: 'nope' }
    const events: unknown[] = []
    for (let i = 0; i < MAX_ORPHAN_EVENTS + 100; i++) events.push(event(`lesson:x${i % 7}`, false, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()))
    events.push({ taskId: 'lesson:evil', nope: true }, 7, null)
    const raw = JSON.parse(JSON.stringify({ ...base, tasks, events }))
    raw.tasks.__proto__ = { ...lessonTask, taskId: '__proto__' } // an own "__proto__" key after JSON.parse
    const v = validateProgress(raw, hidden)
    if (!v.ok) throw new Error(v.reason)
    const s = newSession(hidden, v.progress)
    expect(Object.keys(s.orphanTasks)).toHaveLength(MAX_ORPHAN_TASKS)
    expect(Object.getPrototypeOf(s.orphanTasks)).toBe(Object.prototype)
    expect(Object.keys(s.orphanTasks)).not.toContain('__proto__')
    expect(Object.keys(s.orphanTasks)).not.toContain('__proto__-x')
    expect(Object.keys(s.orphanTasks)).not.toContain('lesson:bad')
    expect(Object.keys(s.orphanTasks)).not.toContain('lesson:x0') // the oldest went first
    expect(Object.keys(s.orphanTasks)).toContain(`lesson:x${MAX_ORPHAN_TASKS + 19}`)
    expect(s.orphanEvents).toHaveLength(MAX_ORPHAN_EVENTS)
    expect(s.orphanEvents[0].timestamp).toBe(new Date(Date.UTC(2026, 0, 1, 0, 0, 100)).toISOString()) // the 100 oldest are dropped
    expect(s.orphanEvents.every((e) => typeof e.taskSetId === 'string' && Array.isArray(e.failedCheckIds))).toBe(true)
  })
})
