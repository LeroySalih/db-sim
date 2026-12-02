import { describe, expect, it } from 'vitest'
import { taskSet } from '../../src/tasks'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { TaskRun } from '../../src/tasks/run'
import {
  newSession, progressOf, recordAttempt, resetAll, resetTask, selectTask, showNextHint, toSavedProgress, updateWorkspace,
  type TaskSession,
} from '../../src/tasks/session'
import type { Workspace } from '../../src/workspace/types'

const T = (id: string) => taskSet.tasks.find((t) => t.id === id)!
const NOW = '2026-12-02T10:00:00.000Z'
const LATER = '2026-12-02T10:05:00.000Z'

function edited(id: string): Workspace {
  const w = startWorkspace(T(id))
  w.model.tables[0].name = 'tblEdited'
  return w
}
function run(id: string, passed: boolean, timestamp = NOW): TaskRun {
  return {
    results: [], allPassed: passed, hasUnsure: false,
    event: {
      taskSetId: taskSet.id, taskSetVersion: taskSet.version, taskId: id, timestamp, passed,
      failedCheckIds: passed ? [] : ['x'], unsureCheckIds: [], misconceptionIds: [],
    },
  }
}
function deepFreeze<X>(o: X): X {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

describe('task session', () => {
  it('newSession starts every task from its snapshot', () => {
    const s = newSession(taskSet)
    expect(Object.keys(s.tasks)).toEqual(taskSet.tasks.map((t) => t.id))
    for (const t of taskSet.tasks) {
      expect(s.tasks[t.id].workspace).toEqual(startWorkspace(t))
      expect(s.tasks[t.id].workspace.model).not.toBe(t.start.model)
      expect(s.tasks[t.id]).toMatchObject({ hintsShown: 0, passed: false, touched: false })
    }
    expect(s.currentTaskId).toBe(taskSet.tasks[0].id)
    expect(s.events).toEqual([])
  })

  it('saved task copies are used and the rest start fresh', () => {
    let s = newSession(taskSet)
    s = updateWorkspace(s, 't04', edited('t04'), NOW)
    s = selectTask(s, 't04')
    const s2 = newSession(taskSet, toSavedProgress(s, taskSet))
    expect(s2.tasks.t04.workspace.model.tables[0].name).toBe('tblEdited')
    expect(s2.tasks.t04.touched).toBe(true)
    expect(s2.tasks.t05.workspace).toEqual(startWorkspace(T('t05')))
    expect(s2.currentTaskId).toBe('t04')
    expect(Object.keys(s2.tasks)).toHaveLength(taskSet.tasks.length)
  })

  it("editing task 4 leaves task 7's workspace deep-equal to its snapshot", () => {
    const s = updateWorkspace(newSession(taskSet), 't04', edited('t04'), NOW)
    expect(s.tasks.t07.workspace).toEqual(startWorkspace(T('t07')))
    expect(s.tasks.t07.workspace).not.toBe(s.tasks.t04.workspace)
    expect(s.tasks.t04.touched).toBe(true)
    expect(s.tasks.t04.lastModified).toBe(NOW)
  })

  it('reset restores the snapshot only for that task', () => {
    let s = newSession(taskSet)
    s = updateWorkspace(s, 't04', edited('t04'), NOW)
    s = updateWorkspace(s, 't05', edited('t05'), NOW)
    s = showNextHint(s, 't04', T('t04'))
    s = resetTask(s, T('t04'))
    expect(s.tasks.t04.workspace).toEqual(startWorkspace(T('t04')))
    expect(s.tasks.t04).toMatchObject({ hintsShown: 0, touched: false })
    expect(s.tasks.t05.workspace.model.tables[0].name).toBe('tblEdited')
    expect(s.tasks.t05.touched).toBe(true)
  })

  it('reset keeps passed status and events', () => {
    let s = newSession(taskSet)
    s = recordAttempt(s, 't04', run('t04', true), NOW)
    s = resetTask(s, T('t04'))
    expect(s.tasks.t04.passed).toBe(true)
    expect(s.tasks.t04.passedAt).toBe(NOW)
    expect(s.events).toHaveLength(1)
  })

  it('resetAll clears passed and events', () => {
    let s = newSession(taskSet)
    s = updateWorkspace(s, 't04', edited('t04'), NOW)
    s = recordAttempt(s, 't04', run('t04', true), NOW)
    s = selectTask(s, 't09')
    s = resetAll(s, taskSet)
    expect(s.events).toEqual([])
    expect(progressOf(s, taskSet).passed).toBe(0)
    expect(s.tasks.t04.workspace).toEqual(startWorkspace(T('t04')))
    expect(s.tasks.t04.passedAt).toBeUndefined()
    expect(s.currentTaskId).toBe(taskSet.tasks[0].id)
  })

  it('hints reveal one at a time up to the limit and the count persists through toSavedProgress/newSession', () => {
    const task = T('t04')
    let s = newSession(taskSet)
    for (let i = 1; i <= task.hints.length; i++) {
      s = showNextHint(s, 't04', task)
      expect(s.tasks.t04.hintsShown).toBe(i)
    }
    s = showNextHint(s, 't04', task)
    expect(s.tasks.t04.hintsShown).toBe(task.hints.length)
    const s2 = newSession(taskSet, toSavedProgress(s, taskSet))
    expect(s2.tasks.t04.hintsShown).toBe(task.hints.length)
    expect(s2.tasks.t04.touched).toBe(false)
  })

  it('a task passed once stays passed after a later failing attempt', () => {
    let s = newSession(taskSet)
    s = recordAttempt(s, 't04', run('t04', false), NOW)
    expect(s.tasks.t04.passed).toBe(false)
    s = recordAttempt(s, 't04', run('t04', true, NOW), NOW)
    s = recordAttempt(s, 't04', run('t04', false, LATER), LATER)
    expect(s.tasks.t04.passed).toBe(true)
    expect(s.tasks.t04.passedAt).toBe(NOW)
    expect(s.events.map((e) => e.passed)).toEqual([false, true, false])
  })

  it('progressOf counts passed tasks', () => {
    let s = newSession(taskSet)
    expect(progressOf(s, taskSet)).toEqual({ passed: 0, total: taskSet.tasks.length })
    s = recordAttempt(s, 't01', run('t01', true), NOW)
    s = recordAttempt(s, 't02', run('t02', false), NOW)
    s = recordAttempt(s, 't03', run('t03', true), NOW)
    expect(progressOf(s, taskSet)).toEqual({ passed: 2, total: taskSet.tasks.length })
  })

  it('a saved task unknown to the task set is ignored', () => {
    const saved = toSavedProgress(updateWorkspace(newSession(taskSet), 't04', edited('t04'), NOW), taskSet)
    saved.tasks.zzz = { taskId: 'zzz', workspace: edited('t04'), hintsShown: 1, passed: true, lastModified: NOW }
    saved.currentTaskId = 'zzz'
    const s = newSession(taskSet, saved)
    expect(s.tasks.zzz).toBeUndefined()
    expect(Object.keys(s.tasks)).toHaveLength(taskSet.tasks.length)
    expect(s.currentTaskId).toBe(taskSet.tasks[0].id)
  })

  it("saved data for a changed task set version still loads the pupil's saved copy", () => {
    const saved = toSavedProgress(updateWorkspace(newSession(taskSet), 't04', edited('t04'), NOW), taskSet)
    saved.taskSetVersion = taskSet.version + 1
    const s = newSession(taskSet, saved)
    expect(s.tasks.t04.workspace.model.tables[0].name).toBe('tblEdited')
  })

  it('JSON round-trips through toSavedProgress and newSession', () => {
    let s = newSession(taskSet)
    s = updateWorkspace(s, 't04', edited('t04'), NOW)
    s = showNextHint(s, 't04', T('t04'))
    s = recordAttempt(s, 't04', run('t04', true), NOW)
    s = selectTask(s, 't05')
    const saved = toSavedProgress(s, taskSet)
    const back = JSON.parse(JSON.stringify(saved))
    expect(back).toEqual(saved)
    const s2 = newSession(taskSet, back)
    expect(s2).toEqual(s)
    expect(toSavedProgress(s2, taskSet)).toEqual(saved)
    expect(saved).toMatchObject({ schemaVersion: 1, taskSetId: taskSet.id, taskSetVersion: taskSet.version })
  })

  it('functions do not mutate their input session', () => {
    const s: TaskSession = deepFreeze(newSession(taskSet))
    const ws = edited('t04')
    expect(() => {
      selectTask(s, 't04')
      updateWorkspace(s, 't04', ws, NOW)
      showNextHint(s, 't04', T('t04'))
      recordAttempt(s, 't04', run('t04', true), NOW)
      resetTask(s, T('t04'))
      resetAll(s, taskSet)
      progressOf(s, taskSet)
      toSavedProgress(s, taskSet)
    }).not.toThrow()
  })
})
