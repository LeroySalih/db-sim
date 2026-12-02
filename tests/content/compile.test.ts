// Lesson -> TaskDef compiler (Plan 5 Task 2).
import { describe, expect, it } from 'vitest'
import { compileLesson } from '../../src/content/compile'
import type { QueryCheck, ReportCheck } from '../../src/checks/types'
import { taskHiddenData, taskVisibleData } from '../../src/tasks/library'
import { baseSnapshot, withoutRelationships } from '../../src/tasks/snapshot'
import { pkLesson, queryLesson, ruleLesson } from './fixtures/lessons'

function deepFreeze<X>(o: X): X {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
const compiled = (x: unknown, opts?: Parameters<typeof compileLesson>[1]) => {
  const r = compileLesson(x as never, opts)
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r
}
type Obj = Record<string, any>

describe('compileLesson', () => {
  it('makes a TaskDef keyed lesson:<id>, numbered by order, with the hints and the start snapshot', () => {
    const lesson = deepFreeze(ruleLesson())
    const { task } = compiled(lesson, { unitTitle: 'Table design' })
    expect(task.id).toBe('lesson:validate-book-prices')
    expect(task.number).toBe(2)
    expect(task.title).toBe('Validate book prices')
    expect(task.skill).toBe('Table design')
    expect(task.instructions).toEqual([])
    expect(task.hints).toEqual(lesson.hints)
    expect(task.start).toEqual(baseSnapshot())
  })
  it('skill falls back to the unit id', () => {
    expect(compiled(ruleLesson()).task.skill).toBe('guided-again')
  })
  it('flattens the checks with ids <criterionId>/<n> and maps them back to criteria', () => {
    const r = compiled(ruleLesson(), { unitTitle: 'Table design' })
    expect(r.task.checks.map((c) => c.id)).toEqual(['rule/1', 'text/1'])
    expect(r.criterionOf).toEqual({ 'rule/1': 'rule', 'text/1': 'text' })
    expect(r.task.checks[1]).toMatchObject({ kind: 'field', failMessage: expect.stringMatching(/Validation Text/) })
    expect(r.task.lesson).toEqual({
      unitId: 'guided-again', unitTitle: 'Table design', bodyHtml: '<p>Validate book prices</p>',
      criteria: [
        { id: 'rule', text: 'Only prices from £0 to £50 can be entered.', checkIds: ['rule/1'] },
        { id: 'text', text: 'The validation text says what is allowed.', checkIds: ['text/1'] },
      ],
    })
  })
  it('numbers several checks of one criterion and keeps self-check criteria with no checks', () => {
    const l: Obj = pkLesson()
    l.exercise.successCriteria[0].checks.push({ id: 'exists', kind: 'tableExists', table: 'tblLoans' })
    const r = compiled(l)
    expect(r.task.checks.map((c) => c.id)).toEqual(['loan-key/1', 'loan-key/2'])
    expect(r.task.lesson!.criteria[1]).toEqual({ id: 'explain', text: 'I can explain why LoanID is a good key.', selfCheck: true, checkIds: [] })
  })
  it('fills in the reference model and both datasets for query checks', () => {
    const l: Obj = queryLesson()
    l.exercise.start.relationships = false
    const c = compiled(l).task.checks[0] as QueryCheck
    expect(c.referenceModel).toEqual(withoutRelationships(baseSnapshot()).model)
    expect(c.visible).toEqual(taskVisibleData)
    expect(c.hidden).toEqual(taskHiddenData)
    expect(c.referenceSql).toMatch(/Sci-Fi/)
  })
  it('fills in the report result from the scenario', () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria[0].checks = [{ id: 'r', kind: 'report', source: 'tblBooks', result: { totals: [{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblBooks' }] } }]
    const c = compiled(l).task.checks[0] as ReportCheck
    expect(c.result).toEqual({ referenceModel: baseSnapshot().model, visible: taskVisibleData, hidden: taskHiddenData,
      totals: [{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblBooks' }] })
  })
  it('reports structural errors (Task 1 validator) with their paths', () => {
    const l: Obj = ruleLesson()
    l.title = ''
    const r = compileLesson(l as never)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.errors.map((e) => e.path)).toContain('title')
  })
  it('reports check-kind errors and start errors with full paths', () => {
    const l: Obj = ruleLesson()
    l.exercise.start.tables = ['tblBooks', 'tblNope']
    l.exercise.successCriteria[1].checks[0].expect = { type: 'Words' }
    l.exercise.successCriteria[0].checks.push({ id: 'q', kind: 'query', query: 'q', referenceSql: 'SELECT 1', orderMatters: false, columnOrderMatters: false, visible: {} })
    const r = compileLesson(l as never)
    expect(r.ok).toBe(false)
    const paths = r.ok ? [] : r.errors.map((e) => e.path)
    expect(paths).toEqual(expect.arrayContaining([
      'exercise.start.tables[1]',
      'exercise.successCriteria[1].checks[0].expect.type',
      'exercise.successCriteria[0].checks[1].visible',
    ]))
  })
  it('warns (does not fail) when a check names a table or field the start does not have', () => {
    const l: Obj = ruleLesson()
    l.exercise.start.tables = ['tblBooks']
    l.exercise.successCriteria[0].checks.push({ id: 'new', kind: 'field', table: 'tblAuthors', field: 'Name', expect: { type: 'ShortText' } })
    l.exercise.successCriteria[0].checks.push({ id: 'nf', kind: 'field', table: 'tblbooks', field: 'ISBN', expect: { type: 'ShortText' } })
    l.exercise.successCriteria[0].checks.push({ id: 'rel', kind: 'relationship', oneTable: 'tblMembers', oneField: 'MemberID', manyTable: 'tblBooks', manyField: 'BookID', enforceIntegrity: true })
    const r = compiled(l)
    const paths = r.warnings.map((w) => w.path)
    expect(paths).toEqual(expect.arrayContaining([
      'exercise.successCriteria[0].checks[1].table',
      'exercise.successCriteria[0].checks[2].field',
      'exercise.successCriteria[0].checks[3].oneTable',
    ]))
    expect(paths).not.toContain('exercise.successCriteria[0].checks[3].manyTable')
    expect(r.warnings[0].message).toMatch(/tblAuthors.*not in the starting database/)
    expect(compiled(ruleLesson()).warnings).toEqual([])
  })
  it('no name warnings for tableExists, nor for checks on a table the lesson creates with tableExists', () => {
    const l: Obj = ruleLesson()
    l.exercise.successCriteria[0].checks.push(
      { id: 'te', kind: 'tableExists', table: 'tblFines' },
      { id: 'f', kind: 'field', table: 'tblfines', field: 'Amount', expect: { type: 'Currency' } },
      { id: 'pk', kind: 'primaryKey', table: 'tblFines', fields: ['FineID'] },
      { id: 'pk2', kind: 'primaryKey', table: 'tblAwards', fields: ['AwardID'] },
    )
    expect(compiled(l).warnings.map((w) => w.path)).toEqual(['exercise.successCriteria[0].checks[4].table'])
  })
  it('never mutates the lesson and shares no objects with it', () => {
    const lesson = deepFreeze(queryLesson())
    const before = JSON.stringify(lesson)
    const r = compiled(lesson)
    expect(JSON.stringify(lesson)).toBe(before)
    r.task.hints.push('x')
    expect(lesson.hints).toHaveLength(1)
  })
  it('never throws', () => {
    for (const x of [null, 1, 'x', {}, { exercise: null }]) {
      expect(() => compileLesson(x as never)).not.toThrow()
      expect(compileLesson(x as never).ok).toBe(false)
    }
  })
})
