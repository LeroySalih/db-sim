import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { CheckResult } from '../../src/checks/types'
import { batchD } from '../../src/tasks/batchD'
import { startWorkspace } from '../../src/tasks/snapshot'
import type { TaskDef } from '../../src/tasks/types'
import type { Build } from './fixtures/batchA'
import { fixtures } from './fixtures/batchD'

const byId = Object.fromEntries(batchD.map((t) => [t.id, t]))
const run = (task: TaskDef, build: Build): Promise<CheckResult[]> => runChecks(task.checks, build(startWorkspace(task)))
const notPassing = (rs: CheckResult[]) => rs.filter((r) => r.status !== 'pass').map((r) => [r.checkId, r.status, r.message])

describe('batch D shape', () => {
  it('has t16..t19 numbered 16..19', () => {
    expect(batchD.map((t) => t.id)).toEqual(['t16', 't17', 't18', 't19'])
    expect(batchD.map((t) => t.number)).toEqual([16, 17, 18, 19])
  })
  it.each(batchD.map((t) => [t.id, t] as const))('%s has 3 hints, instructions, a reference and form or report checks', (_id, t) => {
    expect(t.title).toBeTruthy()
    expect(t.skill).toBeTruthy()
    expect(t.hints).toHaveLength(3)
    expect(t.instructions.length).toBeGreaterThanOrEqual(1)
    expect(t.instructions.length).toBeLessThanOrEqual(3)
    expect(t.checks.some((c) => c.kind === 'form' || c.kind === 'report')).toBe(true)
    expect(t.reference).toBeTruthy()
  })
  it('check ids are unique across the batch, and no Microsoft names', () => {
    const ids = batchD.flatMap((t) => t.checks.map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(JSON.stringify(batchD)).not.toMatch(/microsoft/i)
  })
  it('task 17 starts with a value list on Genre; task 19 starts with qryExpensive', () => {
    expect(byId.t17.start.model.tables.find((t) => t.name === 'tblBooks')!.fields.find((f) => f.name === 'Genre')!.lookupValues?.length).toBeGreaterThan(0)
    expect(byId.t19.start.model.queries.map((q) => q.name)).toContain('qryExpensive')
  })
  it('the report result checks really have different totals on the hidden data', () => {
    const t18 = byId.t18.checks.find((c) => c.id === 't18-totals')!
    expect(t18.kind === 'report' && t18.result).toBeTruthy()
    if (t18.kind === 'report' && t18.result) expect(t18.result.hidden.tblBooks.length).not.toBe(t18.result.visible.tblBooks.length)
  })
})

describe.each(Object.keys(fixtures))('%s fixtures', (id) => {
  const task = byId[id]
  const fx = fixtures[id]

  it('correct passes every check', async () => {
    expect(notPassing(await run(task, fx.correct))).toEqual([])
  })
  for (const e of fx.equivalent ?? []) {
    it(`equivalent passes every check: ${e.name}`, async () => {
      expect(notPassing(await run(task, e.build))).toEqual([])
    })
  }
  it('has at least three wrong fixtures', () => expect(fx.wrong.length).toBeGreaterThanOrEqual(3))
  for (const w of fx.wrong) {
    it(`wrong fails ${w.checkId}: ${w.name}`, async () => {
      const r = (await run(task, w.build)).find((x) => x.checkId === w.checkId)
      expect(r, `check ${w.checkId} exists`).toBeDefined()
      expect([r!.status, r!.message]).toEqual(['fail', w.fragment])
      if (w.misconception) expect(r!.misconceptions.map((m) => m.id)).toContain(w.misconception)
      if (w.noMisconceptions) expect(r!.misconceptions).toEqual([])
    })
  }
  it('start snapshot does not already pass the task', async () => {
    const rs = await runChecks(task.checks, startWorkspace(task))
    expect(rs.every((r) => r.status === 'pass')).toBe(false)
  })
})

describe('task 19 needs one report that does everything', () => {
  it('a landscape report without the VAT box plus a portrait report with it does not complete the task', async () => {
    const w = fixtures.t19.wrong.find((x) => x.name.startsWith('two reports, neither complete'))!
    const rs = await run(byId.t19, w.build)
    expect(rs.every((r) => r.status === 'pass')).toBe(false)
  })
})

describe('batch D coverage', () => {
  it('the wrong fixtures exercise the four report misconceptions', () => {
    const ids = new Set(Object.values(fixtures).flatMap((f) => f.wrong.flatMap((w) => (w.misconception ? [w.misconception] : []))))
    for (const m of ['typed-total', 'total-in-wrong-band', 'group-without-header', 'no-sort-after-group']) expect(ids, m).toContain(m)
  })
})
