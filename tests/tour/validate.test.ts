// The walkthrough validator shared by the lesson loader and the authoring tools (src/tour/validate.ts).
import { describe, expect, it } from 'vitest'
import { TOUR_LIMITS, validateTourSteps } from '../../src/tour/validate'
import { validateLesson } from '../../src/content/validate'
import { compileLesson } from '../../src/content/compile'
import type { Lesson } from '../../src/content/types'

const ribbon = { role: 'region', name: 'Ribbon' }
const good = [
  { id: 'note', text: 'A note with **bold**.' },
  { id: 'tab', target: { role: 'tab', name: 'Create', within: ribbon }, text: 'Click **Create**.', skipIf: { target: { role: 'tab', name: 'Create', within: ribbon }, is: 'selected' } },
  { id: 'name', target: { role: 'textbox', name: 'Field Name', nth: 1 }, text: 'Type the name.', typed: 'Title', advance: { on: 'input', equals: 'Title' } },
  { id: 'type', target: { role: 'combobox', name: 'Data Type' }, text: 'Choose.', advance: { on: 'when', condition: { target: { role: 'combobox', name: 'Data Type' }, is: { value: 'Short Text' } } } },
  { id: 'new', target: { tour: 'new-record' }, text: 'Click the new record.', advance: { on: 'doubleClick' }, missing: 'Open the table first.' },
]

const paths = (x: unknown) => {
  const r = validateTourSteps(x, 'walkthrough')
  return r.ok ? [] : r.errors.map((e) => e.path)
}

describe('validateTourSteps', () => {
  it('accepts every kind of step and returns a trimmed copy', () => {
    const r = validateTourSteps([{ ...good[0], text: '  A note with **bold**.  ' }, ...good.slice(1)])
    expect(r).toEqual({ ok: true, value: good })
  })

  it('refuses what the engine could not use, with the path of each problem', () => {
    expect(paths({})).toEqual(['walkthrough'])
    expect(paths(Array.from({ length: TOUR_LIMITS.steps + 1 }, (_, i) => ({ id: `s${i}`, text: 'x' })))).toEqual(['walkthrough'])
    expect(paths([{ text: 'x' }])).toEqual(['walkthrough[0].id'])
    expect(paths([{ id: 'bad id', text: 'x' }])).toEqual(['walkthrough[0].id'])
    expect(paths([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }])).toEqual(['walkthrough[1].id'])
    expect(paths([{ id: 'a', text: '' }])).toEqual(['walkthrough[0].text'])
    expect(paths([{ id: 'a', text: 'x'.repeat(TOUR_LIMITS.text + 1) }])).toEqual(['walkthrough[0].text'])
    expect(paths([{ id: 'a', text: '<img src=x onerror=alert(1)>' }])).toEqual(['walkthrough[0].text'])
    expect(paths([{ id: 'a', text: 'two\nlines' }])).toEqual(['walkthrough[0].text'])
    expect(paths([{ id: 'a', text: 'x', colour: 'red' }])).toEqual(['walkthrough[0].colour'])
    expect(paths([{ id: 'a', text: 'x', target: { role: 'spinbutton' } }])).toEqual(['walkthrough[0].target.role'])
    expect(paths([{ id: 'a', text: 'x', target: { tour: 'nowhere' } }])).toEqual(['walkthrough[0].target.tour'])
    expect(paths([{ id: 'a', text: 'x', target: { tour: 'new-record', role: 'button' } }])).toEqual(['walkthrough[0].target'])
    expect(paths([{ id: 'a', text: 'x', target: { role: 'button', match: 'fuzzy', nth: -1 } }])).toEqual(['walkthrough[0].target.match', 'walkthrough[0].target.nth'])
    expect(paths([{ id: 'a', text: 'x', target: { role: 'button', within: { role: 'region', within: { role: 'region', within: { role: 'region', within: { role: 'region', within: { role: 'region' } } } } } } }]))
      .toEqual(['walkthrough[0].target.within.within.within.within.within'])
    expect(paths([{ id: 'a', text: 'x', advance: { on: 'click' } }])).toEqual(['walkthrough[0].target'])
    expect(paths([{ id: 'a', text: 'x', target: { role: 'button' }, advance: { on: 'hover' } }])).toEqual(['walkthrough[0].advance.on'])
    expect(paths([{ id: 'a', text: 'x', target: { role: 'button' }, advance: { on: 'when' } }])).toEqual(['walkthrough[0].advance.condition'])
    expect(paths([{ id: 'a', text: 'x', skipIf: { target: { role: 'tab' }, is: 'open' } }])).toEqual(['walkthrough[0].skipIf.is'])
    expect(paths([{ id: 'a', text: 'x', skipIf: { target: { role: 'tab' }, is: { value: 1 } } }])).toEqual(['walkthrough[0].skipIf.is'])
  })
})

describe('a lesson walkthrough', () => {
  const lesson = (walkthrough?: unknown): Lesson => ({
    id: 'w', unitId: 'u', title: 'W', order: 1, status: 'published', revision: 1, bodyHtml: '<p>x</p>', hints: [],
    exercise: { start: { scenario: 'library', relationships: true }, successCriteria: [{ id: 'k', text: 'Has a table.', checks: [{ id: 'c', kind: 'tableExists', table: 'tblNew' }] }] },
    ...(walkthrough === undefined ? {} : { walkthrough }),
  } as Lesson)

  it('is optional, validated with the lesson, and compiled to the task\'s tour', () => {
    expect(validateLesson(lesson()).ok).toBe(true)
    const bad = validateLesson(lesson([{ id: 'a' }]))
    expect(bad.ok ? [] : bad.errors.map((e) => e.path)).toEqual(['walkthrough[0].text'])

    const none = compileLesson(lesson())
    expect(none.ok && none.task.tour).toBeUndefined()
    const empty = compileLesson(lesson([]))
    expect(empty.ok && empty.task.tour).toBeUndefined()
    const withTour = compileLesson(lesson(good))
    expect(withTour.ok && withTour.task.tour).toEqual(good)
  })
})
