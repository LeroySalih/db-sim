import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import { batchB } from '../../src/tasks/batchB'
import { startWorkspace } from '../../src/tasks/snapshot'
import { fixtures } from './fixtures/batchB'

const byId = Object.fromEntries(batchB.map((t) => [t.id, t]))

describe('batch B shape', () => {
  it('has t06..t09 numbered 6..9', () => {
    expect(batchB.map((t) => t.id)).toEqual(['t06', 't07', 't08', 't09'])
    expect(batchB.map((t) => t.number)).toEqual([6, 7, 8, 9])
  })
  it.each(batchB.map((t) => [t.id, t] as const))('%s has 3 hints, instructions and >=1 check', (_id, t) => {
    expect(t.title).toBeTruthy()
    expect(t.skill).toBeTruthy()
    expect(t.hints).toHaveLength(3)
    expect(t.instructions.length).toBeGreaterThanOrEqual(1)
    expect(t.instructions.length).toBeLessThanOrEqual(3)
    expect(t.checks.length).toBeGreaterThanOrEqual(1)
    expect(t.reference).toBeTruthy()
  })
  it('check ids are unique within and across tasks, and no Microsoft names', () => {
    const ids = batchB.flatMap((t) => t.checks.map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(JSON.stringify(batchB)).not.toMatch(/microsoft/i)
  })
})

describe.each(Object.keys(fixtures))('%s fixtures', (id) => {
  const task = byId[id]
  const fx = fixtures[id]
  const run = (build: (ws: ReturnType<typeof startWorkspace>) => any) => runChecks(task.checks, build(startWorkspace(task)))

  it('correct passes every check', async () => {
    const rs = await run(fx.correct)
    expect(rs.map((r) => [r.checkId, r.status, r.message]).filter((r) => r[1] !== 'pass')).toEqual([])
  })
  for (const e of fx.equivalent ?? []) {
    it(`equivalent passes every check: ${e.name}`, async () => {
      const rs = await run(e.build)
      expect(rs.map((r) => [r.checkId, r.status, r.message]).filter((r) => r[1] !== 'pass')).toEqual([])
    })
  }
  it('has at least two wrong fixtures', () => expect(fx.wrong.length).toBeGreaterThanOrEqual(2))
  for (const w of fx.wrong) {
    it(`wrong fails with ${w.checkId}: ${w.name}`, async () => {
      const rs = await run(w.build)
      const r = rs.find((x) => x.checkId === w.checkId)!
      expect(r, `check ${w.checkId} exists`).toBeDefined()
      expect(r.status).toBe('fail')
      expect(r.message.toLowerCase()).toContain(w.fragment.toLowerCase())
    })
  }
  it('start snapshot does not already pass the task', async () => {
    const rs = await runChecks(task.checks, startWorkspace(task))
    expect(rs.every((r) => r.status === 'pass')).toBe(false)
  })
  it('start states are isolated', () => {
    const a = startWorkspace(task)
    const b = startWorkspace(task)
    a.model.tables[0].name = 'mutated'
    a.data[Object.keys(a.data)[0]].push({ X: 1 })
    expect(b.model.tables[0].name).not.toBe('mutated')
    expect(b.data[Object.keys(b.data)[0]].some((r) => 'X' in r)).toBe(false)
    expect(startWorkspace(task).model.tables[0].name).not.toBe('mutated')
    expect(task.start.model.tables[0].name).not.toBe('mutated')
  })
})
