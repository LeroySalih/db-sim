// Plan 5 Task 5 fix round 1: progress for a lesson that is not in the task set right now (unpublished
// or deleted) is never lost: its saved task record and its attempt events are kept verbatim by every
// save and by export/import, but never shown or counted. Reset everything clears them.
import { describe, expect, it, vi } from 'vitest'
import { buildTaskSet, loadContent } from '../../src/content/load'
import { buildExport, parseImport, validateProgress, type SavedProgress, type SavedTask } from '../../src/storage'
import { MAX_ORPHAN_EVENTS, MAX_ORPHAN_TASK_CHARS, MAX_ORPHAN_TASKS } from '../../src/storage/schema'
import { MAX_IMPORT_CHARS, REASON_TOO_LARGE } from '../../src/storage/exportImport'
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

  it('importing a file keeps the orphans already in the session (a later record from the file wins)', () => {
    const hidden = withoutLesson()
    const current = newSession(hidden, pupilProgress())
    const imported = newSession(hidden, null)
    const merged = mergeOrphans(imported, current)
    expect(Object.keys(merged.orphanTasks)).toEqual([ID])
    expect(merged.orphanEvents).toHaveLength(1)
    // No duplicates when both have the same event.
    expect(mergeOrphans(current, current).orphanEvents).toHaveLength(1)
    const other: SavedTask = { ...current.orphanTasks[ID], hintsShown: 1, lastModified: '2027-01-01T00:00:00.000Z' }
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

describe('hidden lessons: review round 2', () => {
  const hidden = withoutLesson
  const sessionWith = (lastModified: string, hintsShown: number) => {
    const s = newSession(hidden(), pupilProgress())
    return { ...s, orphanTasks: { [ID]: { ...s.orphanTasks[ID], lastModified, hintsShown } } }
  }

  it('import of an OLDER backup does not replace newer hidden work; a NEWER one does; a tie keeps the session\'s', () => {
    const current = sessionWith('2026-12-02T12:00:00.000Z', 3)
    const older = sessionWith('2026-11-01T12:00:00.000Z', 1)
    const newer = sessionWith('2026-12-03T12:00:00.000Z', 2)
    const tie = sessionWith('2026-12-02T12:00:00.000Z', 9)
    const junk = sessionWith('not a date', 7)
    expect(mergeOrphans(older, current).orphanTasks[ID].hintsShown).toBe(3)
    expect(mergeOrphans(newer, current).orphanTasks[ID].hintsShown).toBe(2)
    expect(mergeOrphans(tie, current).orphanTasks[ID].hintsShown).toBe(3)
    expect(mergeOrphans(junk, current).orphanTasks[ID].hintsShown).toBe(3) // unparsable = oldest
    expect(mergeOrphans(current, junk).orphanTasks[ID].hintsShown).toBe(3)
  })

  it('ids such as toString and hasOwnProperty: no inherited-property surprises', () => {
    const ts = hidden()
    const saved = pupilProgress()
    const ws = saved.tasks[ID].workspace
    saved.currentTaskId = 'toString'
    saved.tasks.toString = { taskId: 'toString', workspace: ws, hintsShown: 0, passed: true, lastModified: NOW } as never
    saved.tasks.hasOwnProperty = { taskId: 'hasOwnProperty', workspace: ws, hintsShown: 0, passed: true, lastModified: NOW } as never
    saved.events.push(event('toString', true, LATER), event('hasOwnProperty', false, LATER))
    const s = newSession(ts, JSON.parse(JSON.stringify(saved)))
    expect(s.currentTaskId).toBe('t01') // a corrupt currentTaskId is not accepted
    expect(Object.keys(s.orphanTasks).sort()).toEqual([ID, 'hasOwnProperty', 'toString'].sort())
    expect(s.orphanEvents.map((e) => e.taskId)).toEqual([ID, 'toString', 'hasOwnProperty'])
    const m = mergeOrphans(newSession(ts, null), s)
    expect(m.orphanEvents.map((e) => e.taskId)).toEqual([ID, 'toString', 'hasOwnProperty'])
    const out = toSavedProgress(s, ts)
    expect(Object.hasOwn(out.tasks, 'toString')).toBe(true)
    expect(out.events.map((e) => e.taskId)).toEqual([ID, 't01', 'toString', 'hasOwnProperty'])
    // Session transitions do not treat inherited names as tasks.
    expect(showNextHint(s, 'toString', ts.tasks[0])).toBe(s)
  })

  it('event order is kept: equal or unparsable timestamps are not reordered', () => {
    const ts = hidden()
    const saved = pupilProgress()
    saved.events = [event('t01', false, 'zzz'), event(ID, true, 'aaa'), event('t02', false, 'mmm'), event(ID, false, 'bbb')]
    const s = newSession(ts, saved)
    expect(toSavedProgress(s, ts).events.map((e) => e.timestamp)).toEqual(['zzz', 'aaa', 'mmm', 'bbb'])
    const same = pupilProgress()
    same.events = [event(ID, true, NOW), event('t01', false, NOW), event(ID, false, NOW), event('t02', true, NOW)]
    const s2 = newSession(ts, same)
    expect(toSavedProgress(s2, ts).events.map((e) => [e.taskId, e.passed])).toEqual([[ID, true], ['t01', false], [ID, false], ['t02', true]])
    // Valid times interleave by time, each source keeping its own order.
    const mixed = pupilProgress()
    mixed.events = [event('t01', false, '2026-01-01T00:00:01.000Z'), event(ID, true, '2026-01-01T00:00:02.000Z'), event('t01', true, '2026-01-01T00:00:03.000Z')]
    const v = validateProgress(JSON.parse(JSON.stringify(mixed)), ts)
    if (!v.ok) throw new Error(v.reason)
    expect(toSavedProgress(newSession(ts, v.progress), ts).events.map((e) => e.timestamp.slice(-6))).toEqual(['1.000Z', '2.000Z', '3.000Z'])
  })

  it('an orphan record over 2 MB is dropped with a development warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const saved = pupilProgress()
    const big = structuredClone(saved.tasks[ID])
    big.workspace.data.tblMembers[0].FirstName = 'x'.repeat(MAX_ORPHAN_TASK_CHARS + 1)
    saved.tasks[ID] = big
    const s = newSession(hidden(), saved)
    expect(s.orphanTasks).toEqual({})
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(ID))
    warn.mockRestore()
  })

  it('a progress file over 25 MB is refused', () => {
    const text = ' '.repeat(MAX_IMPORT_CHARS + 1)
    expect(parseImport(text, hidden())).toEqual({ ok: false, reason: REASON_TOO_LARGE })
  })
})
