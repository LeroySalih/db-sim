import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { CheckResult } from '../../src/checks/types'
import type { QueryDef } from '../../src/model/types'
import { batchC } from '../../src/tasks/batchC'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { TaskDef } from '../../src/tasks/types'
import { fixtures } from './fixtures/batchC'

const byId = Object.fromEntries(batchC.map((t) => [t.id, t]))

/** Runs the task's checks on its start workspace with the given queries saved. */
async function runWith(task: TaskDef, queries: QueryDef[]): Promise<CheckResult[]> {
  const ws = startWorkspace(task)
  ws.model.queries.push(...structuredClone(queries))
  return runChecks(task.checks, ws)
}
const notPassing = (rs: CheckResult[]) => rs.filter((r) => r.status !== 'pass').map((r) => [r.checkId, r.status, r.message])

describe('batch C shape', () => {
  it('has t10..t15 numbered 10..15', () => {
    expect(batchC.map((t) => t.id)).toEqual(['t10', 't11', 't12', 't13', 't14', 't15'])
    expect(batchC.map((t) => t.number)).toEqual([10, 11, 12, 13, 14, 15])
  })
  it.each(batchC.map((t) => [t.id, t] as const))('%s has 3 hints, instructions, a reference and query checks', (_id, t) => {
    expect(t.title).toBeTruthy()
    expect(t.skill).toBeTruthy()
    expect(t.hints).toHaveLength(3)
    expect(t.instructions.length).toBeGreaterThanOrEqual(1)
    expect(t.instructions.length).toBeLessThanOrEqual(3)
    expect(t.checks.some((c) => c.kind === 'query')).toBe(true)
    expect(t.checks.some((c) => c.kind === 'queryStructure')).toBe(true)
    expect(t.reference).toBeTruthy()
  })
  it('check ids are unique across the batch, and no Microsoft names', () => {
    const ids = batchC.flatMap((t) => t.checks.map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(JSON.stringify(batchC)).not.toMatch(/microsoft/i)
  })
  it('every query is named in the instructions', () => {
    for (const t of batchC) {
      const names = new Set(t.checks.flatMap((c) => (c.kind === 'query' || c.kind === 'queryStructure' ? [c.query] : [])))
      for (const n of names) expect(t.instructions.join(' '), `${t.id} names ${n}`).toContain(n)
    }
  })
  it('t15 asks for the parameter prompt exactly as its parameter runs answer it', () => {
    const t = byId.t15
    const runs = t.checks.flatMap((c) => (c.kind === 'query' && c.parameterRuns ? c.parameterRuns : []))
    expect(runs.length).toBeGreaterThanOrEqual(2)
    const prompts = new Set(runs.flatMap((r) => Object.keys(r.pupil)))
    for (const p of prompts) expect(t.instructions.join(' ')).toContain(`[${p}]`)
  })
})

describe.each(Object.keys(fixtures))('%s fixtures', (id) => {
  const task = byId[id]
  const fx = fixtures[id]

  it('correct passes every check', async () => {
    expect(notPassing(await runWith(task, fx.correct))).toEqual([])
  })
  for (const e of fx.equivalent ?? []) {
    it(`a differently written but equivalent correct query passes: ${e.name}`, async () => {
      expect(notPassing(await runWith(task, e.queries))).toEqual([])
    })
  }
  it('has at least two wrong fixtures', () => expect(fx.wrong.length).toBeGreaterThanOrEqual(2))
  for (const w of fx.wrong) {
    it(`wrong fails ${w.checkId}: ${w.name}`, async () => {
      const r = (await runWith(task, w.queries)).find((x) => x.checkId === w.checkId)
      expect(r, `check ${w.checkId} exists`).toBeDefined()
      expect([r!.status, r!.message]).toEqual(['fail', r!.message])
      if (w.misconception) expect(r!.misconceptions.map((m) => m.id)).toContain(w.misconception)
      if (w.fragment) expect(r!.message.toLowerCase()).toContain(w.fragment.toLowerCase())
    })
  }
  it('start snapshot does not already pass the task', async () => {
    const rs = await runChecks(task.checks, startWorkspace(task))
    expect(rs.every((r) => r.status === 'pass')).toBe(false)
  })
})

describe('batch C coverage', () => {
  it('tasks 11 and 13 have an equivalent correct query', () => {
    expect(fixtures.t11.equivalent?.length).toBeGreaterThan(0)
    expect(fixtures.t13.equivalent?.length).toBeGreaterThan(0)
  })
  it('the wrong fixtures exercise the required misconceptions', () => {
    const ids = new Set(Object.values(fixtures).flatMap((f) => f.wrong.flatMap((w) => (w.misconception ? [w.misconception] : []))))
    for (const m of [
      'criteria-split-across-rows',
      'criteria-should-be-or',
      'like-without-wildcard',
      'missing-join',
      'quoted-number',
      'sort-wrong',
      'boundary',
      'works-only-on-visible-data',
    ]) {
      expect(ids, m).toContain(m)
    }
  })
})
