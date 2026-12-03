// The lessons page outline (src/site/lessons.ts): units in order, summaries, and simulator links.
import { describe, expect, it } from 'vitest'
import { GUIDED_PRACTICE } from '../../src/content/load'
import { contentUnits, taskSet } from '../../src/tasks'
import { GUIDED_PRACTICE_SUMMARY, outlineLessons, requestedTaskId, taskHref } from '../../src/site/lessons'

describe('outlineLessons', () => {
  const units = outlineLessons(taskSet, contentUnits)

  it('lists every task once, in task order, under its unit', () => {
    expect(units.flatMap((u) => u.lessons.map((l) => l.id))).toEqual(taskSet.tasks.map((t) => t.id))
    expect(units[0]).toMatchObject({ id: GUIDED_PRACTICE.id, title: 'Guided practice', summary: GUIDED_PRACTICE_SUMMARY })
    expect(units[0].lessons).toHaveLength(19)
  })

  it('summarises a built-in task from its first instruction, without the bold markers', () => {
    const first = units[0].lessons[0]
    expect(first).toMatchObject({ number: 1, title: 'Enter new members', skill: 'Entering records', href: '/app?task=' + encodeURIComponent(first.id) })
    expect(first.summary).toMatch(/^Two new pupils have joined the library\. Open the tblMembers table/)
  })

  it('summarises a lesson from its text (no tags, no headings) and shows its unit summary', () => {
    const sample = units.find((u) => u.title === 'Primary keys (sample)')!
    expect(sample.summary).toBe('A sample unit made with the authoring tools: choosing and setting primary keys.')
    const lesson = sample.lessons[0]
    expect(lesson).toMatchObject({ title: 'Choose a primary key', skill: 'Lesson' })
    expect(lesson.summary).toMatch(/^A primary key is the field that picks out one record/)
    expect(lesson.summary).not.toMatch(/[<>]/)
    expect(lesson.summary.length).toBeLessThanOrEqual(221)
  })

  it('works on a task set without units', () => {
    const plain = outlineLessons({ ...taskSet, units: undefined, tasks: taskSet.tasks.slice(0, 2) })
    expect(plain).toHaveLength(1)
    expect(plain[0].lessons.map((l) => l.number)).toEqual([1, 2])
  })
})

describe('task links', () => {
  it('round-trips a task id through the address', () => {
    expect(taskHref('lesson:a b')).toBe('/app?task=lesson%3Aa%20b')
    expect(requestedTaskId(new URL(taskHref('lesson:a b'), 'http://x').search)).toBe('lesson:a b')
    expect(requestedTaskId('')).toBeUndefined()
    expect(requestedTaskId('?task=')).toBeUndefined()
  })
})
