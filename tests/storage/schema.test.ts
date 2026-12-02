import { describe, expect, it } from 'vitest'
import { isWorkspace } from '../../src/storage/schema'
import { libraryModel, visibleData } from '../fixtures/library'
import { formDef, reportDef } from '../fixtures/formsReports'
import { newWorkspace } from '../../src/workspace/workspace'

const base = () => structuredClone(newWorkspace(libraryModel, visibleData)) as unknown as Record<string, unknown> & { model: Record<string, unknown> }

describe('isWorkspace and forms/reports', () => {
  it('old saved workspace without forms still loads', () => {
    const w = base()
    expect('forms' in w.model).toBe(false)
    expect(isWorkspace(w)).toBe(true)
  })
  it('accepts valid forms and reports arrays, including empty', () => {
    const w = base()
    w.model.forms = [formDef()]
    w.model.reports = [reportDef()]
    expect(isWorkspace(w)).toBe(true)
    w.model.forms = []
    w.model.reports = []
    expect(isWorkspace(w)).toBe(true)
  })
  it('rejects forms that is not an array', () => {
    for (const bad of [{}, 'x', 3, null]) {
      const w = base()
      w.model.forms = bad
      expect(isWorkspace(w)).toBe(false)
    }
    const w = base()
    w.model.reports = {}
    expect(isWorkspace(w)).toBe(false)
  })
  it('rejects elements without a string name or that are not objects', () => {
    const w = base()
    w.model.forms = [{ name: 3 }]
    expect(isWorkspace(w)).toBe(false)
    w.model.forms = ['x']
    expect(isWorkspace(w)).toBe(false)
    const v = base()
    v.model.reports = [null]
    expect(isWorkspace(v)).toBe(false)
  })
})
