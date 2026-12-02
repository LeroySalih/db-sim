import { describe, expect, it } from 'vitest'
import { runTaskChecks } from '../../src/tasks/run'
import { taskSet } from '../../src/tasks'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { TaskDef } from '../../src/tasks/types'
import type { Workspace } from '../../src/workspace/types'
import { batchA } from '../../src/tasks/batchA'
import { fixtures } from './fixtures/batchA'

const t02 = batchA.find((t) => t.id === 't02')!
const MSG = 'Something went wrong while checking this task. Your work is safe — try Check again.'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

describe('runTaskChecks', () => {
  it('returns results and an attempt event with failed ids', async () => {
    const run = await runTaskChecks(t02, startWorkspace(t02))
    expect(run.allPassed).toBe(false)
    expect(run.event.passed).toBe(false)
    expect(run.event.failedCheckIds).toContain('t02-pk')
    expect(run.event.taskId).toBe('t02')
    expect(run.event.taskSetId).toBe(taskSet.id)
    expect(run.event.taskSetVersion).toBe(taskSet.version)
    expect(run.results.length).toBe(t02.checks.length)
  })

  it('passed is true only when every check passes', async () => {
    const run = await runTaskChecks(t02, { ...startWorkspace(t02), ...fixtures.t02.correct(startWorkspace(t02)) })
    expect(run.results.map((r) => r.status)).toEqual(run.results.map(() => 'pass'))
    expect(run.allPassed).toBe(true)
    expect(run.hasUnsure).toBe(false)
    expect(run.event.passed).toBe(true)
    expect(run.event.failedCheckIds).toEqual([])
  })

  it('unsure counts as not passed and is listed in unsureCheckIds', async () => {
    const task: TaskDef = {
      ...t02,
      checks: [{ id: 'u1', kind: 'validationRule', table: 'tblMembers', field: 'Year', shouldPass: ['9'], shouldFail: ['3'] }],
    }
    const ws = startWorkspace(task)
    ws.model.tables.find((t) => t.name === 'tblMembers')!.fields.find((f) => f.name === 'Year')!.validationRule = '>>>'
    const run = await runTaskChecks(task, ws)
    expect(run.results[0].status).toBe('unsure')
    expect(run.hasUnsure).toBe(true)
    expect(run.allPassed).toBe(false)
    expect(run.event.passed).toBe(false)
    expect(run.event.unsureCheckIds).toEqual(['u1'])
    expect(run.event.failedCheckIds).toEqual([])
  })

  it('the pupil workspace is not mutated', async () => {
    const ws = deepFreeze(startWorkspace(t02)) as Workspace
    const run = await runTaskChecks(t02, ws)
    expect(run.results.length).toBeGreaterThan(0)
    expect(run.results.every((r) => r.message !== MSG)).toBe(true)
  })

  it('a thrown error becomes a single unsure result', async () => {
    const task = { ...t02, checks: null } as unknown as TaskDef
    const run = await runTaskChecks(task, startWorkspace(t02))
    expect(run.results).toHaveLength(1)
    expect(run.results[0]).toMatchObject({ status: 'unsure', message: MSG })
    expect(run.allPassed).toBe(false)
    expect(run.hasUnsure).toBe(true)
    expect(run.event.passed).toBe(false)
    expect(run.event.unsureCheckIds).toEqual([run.results[0].checkId])
  })

  it('a task with no checks is not passed (an empty results list is never a pass)', async () => {
    const run = await runTaskChecks({ ...t02, checks: [] }, startWorkspace(t02))
    expect(run.results).toEqual([])
    expect(run.allPassed).toBe(false)
    expect(run.event.passed).toBe(false)
  })

  it('event timestamp uses the injected now', async () => {
    const run = await runTaskChecks(t02, startWorkspace(t02), new Date('2026-03-04T05:06:07.000Z'))
    expect(run.event.timestamp).toBe('2026-03-04T05:06:07.000Z')
  })

  it('collects distinct misconception ids', async () => {
    const run = await runTaskChecks(t02, startWorkspace(t02))
    const ids = run.results.flatMap((r) => r.misconceptions.map((m) => m.id))
    expect(run.event.misconceptionIds).toEqual([...new Set(ids)])
  })
})
