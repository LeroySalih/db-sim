// Authoring lint over the whole task set: catches content mistakes a fixture might not.
import { describe, expect, it } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { Check, QueryCheck } from '../../src/checks/types'
import { AccessDb } from '../../src/engine/database'
import type { DatabaseModel } from '../../src/model/types'
import { startWorkspace } from '../../src/tasks/snapshot'
import { taskById, taskSet } from '../../src/tasks/index'
import type { TaskDef } from '../../src/tasks/types'

const tasks = taskSet.tasks
const each = tasks.map((t) => [t.id, t] as const)
const queryChecks = (t: TaskDef) => t.checks.filter((c): c is Check & QueryCheck => c.kind === 'query')
const lower = (s: string) => s.toLowerCase()

/**
 * Bold words in instructions and hints that are not table, field or query names: property names and
 * the like. Anything bold that is not here must name something in the task's models or
 * something the task asks the pupil to create.
 */
const BOLD_ALLOW = new Set(['field size', 'required', 'validation rule', 'validation text'])

/** Every name the task may mention: its models' tables and fields, and objects its checks create. */
function knownNames(t: TaskDef): Set<string> {
  const models: DatabaseModel[] = [t.start.model, ...queryChecks(t).map((c) => c.referenceModel)]
  const names = new Set<string>()
  for (const m of models) {
    for (const tb of m.tables) {
      names.add(lower(tb.name))
      for (const f of tb.fields) names.add(lower(f.name))
    }
    for (const q of m.queries) names.add(lower(q.name))
  }
  for (const c of t.checks) {
    if (c.kind === 'tableExists') names.add(lower(c.table))
    if (c.kind === 'field') names.add(lower(c.table)).add(lower(c.field))
    if (c.kind === 'query' || c.kind === 'queryStructure') names.add(lower(c.query))
    if (c.kind === 'queryStructure' && c.calcAlias) names.add(lower(c.calcAlias))
    if (c.kind === 'query') for (const r of c.parameterRuns ?? []) for (const p of Object.keys(r.pupil)) names.add(lower(p))
  }
  return names
}

describe('task set', () => {
  it('is library-v1 version 1 with 15 tasks', () => {
    expect(taskSet.id).toBe('library-v1')
    expect(taskSet.version).toBe(1)
    expect(taskSet.title).toBeTruthy()
    expect(tasks).toHaveLength(15)
  })
  it('ids and numbers are unique and ordered 1-15', () => {
    expect(tasks.map((t) => t.number)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
    expect(new Set(tasks.map((t) => t.id)).size).toBe(15)
    expect(tasks.map((t) => t.id)).toEqual(tasks.map((t) => `t${String(t.number).padStart(2, '0')}`))
  })
  it('taskById finds each task and returns undefined for an unknown id', () => {
    for (const t of tasks) expect(taskById(t.id)).toBe(t)
    expect(taskById('nope')).toBeUndefined()
  })
  it('no text mentions Microsoft', () => {
    expect(JSON.stringify(taskSet)).not.toMatch(/microsoft/i)
  })
})

describe.each(each)('%s lint', (_id, t) => {
  it('has a title, instructions, exactly 3 hints and at least one check', () => {
    expect(t.title.trim()).not.toBe('')
    expect(t.instructions.length).toBeGreaterThanOrEqual(1)
    expect(t.instructions.every((p) => p.trim() !== '')).toBe(true)
    expect(t.hints).toHaveLength(3)
    expect(t.hints.every((h) => h.trim() !== '')).toBe(true)
    expect(t.checks.length).toBeGreaterThanOrEqual(1)
  })
  it('check ids are unique within the task', () => {
    const ids = t.checks.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('start builds into a database', async () => {
    const db = await AccessDb.create(t.start.model, t.start.data)
    db.close()
  })
  it('the untouched start does not satisfy every check', async () => {
    const rs = await runChecks(t.checks, startWorkspace(t))
    expect(rs.every((r) => r.status === 'pass')).toBe(false)
  })
  it('instructions and hints mention only tables and fields the task has or creates', () => {
    const known = knownNames(t)
    const text = [...t.instructions, ...t.hints].join('\n')
    const tbl = [...text.matchAll(/\b(tbl[A-Za-z0-9_]+|qry[A-Za-z0-9_]+)\b/g)].map((m) => m[1])
    const bold = [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]).filter((b) => !BOLD_ALLOW.has(lower(b)))
    const bracketed = [...text.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1])
    const unknown = [...tbl, ...bold, ...bracketed].filter((n) => !known.has(lower(n)))
    expect(unknown).toEqual([])
  })
  it('reference SQL follows the authoring contract', () => {
    for (const c of queryChecks(t)) {
      expect(c.referenceSql, c.id).not.toMatch(/(?<!ACC_)\bROUND\s*\(/i)
      expect(c.referenceSql, c.id).not.toMatch(/date\s*\(\s*'now'/i)
      expect(c.referenceSql, c.id).not.toMatch(/datetime\s*\(\s*'now'/i)
    }
  })
  it('every ordered query check has sortKeys that are columns of the reference result', async () => {
    for (const c of queryChecks(t)) {
      if (c.orderMatters) expect(c.sortKeys?.length, `${c.id} sortKeys`).toBeGreaterThan(0)
      if (!c.sortKeys) continue
      const db = await AccessDb.create(c.referenceModel, c.visible)
      try {
        const cols = db.exec(c.referenceSql, c.parameterRuns?.[0]?.reference ?? []).columns.map(lower)
        for (const k of c.sortKeys) expect(cols, `${c.id} sort key ${k}`).toContain(lower(k))
      } finally {
        db.close()
      }
    }
  })
  it('every query check reference SQL runs on both datasets for every parameter run', async () => {
    for (const c of queryChecks(t)) {
      for (const [label, data] of [['visible', c.visible], ['hidden', c.hidden]] as const) {
        const db = await AccessDb.create(c.referenceModel, data)
        try {
          for (const run of c.parameterRuns ?? [{ pupil: {}, reference: [] }]) {
            const rs = db.exec(c.referenceSql, run.reference)
            expect(rs.columns.length, `${c.id} ${label}`).toBeGreaterThan(0)
          }
        } finally {
          db.close()
        }
      }
    }
  })
})
