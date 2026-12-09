// The course outline on the lessons page (src/site/curriculum.ts): every "Practise it now" link points at a
// task or published lesson that really exists, and every lesson marked as built has one.
import { describe, expect, it } from 'vitest'
import { CURRICULUM } from '../../src/site/curriculum'
import { taskSet } from '../../src/tasks'

const ids = new Set(taskSet.tasks.map((t) => t.id))
const lessons = CURRICULUM.flatMap((u) => u.lessons)

describe('course outline', () => {
  it('links only to tasks and lessons in the task list', () => {
    const missing = lessons.flatMap((l) => (l.existing ?? []).filter((id) => !ids.has(id)).map((id) => `${l.title}: ${id}`))
    expect(missing).toEqual([])
  })
  it('every lesson that is built has a link, and the course lessons come as a walkthrough and an on-your-own part', () => {
    expect(lessons.filter((l) => l.status === 'existing' && !(l.existing?.length)).map((l) => l.title)).toEqual([])
    const course = lessons.flatMap((l) => (l.existing ?? []).filter((id) => id.endsWith('-walkthrough')))
    expect(course.length).toBe(13)
    for (const w of course) expect(ids.has(w.replace(/-walkthrough$/, '-on-your-own'))).toBe(true)
  })
  it('lists the lessons still waiting for simulator features', () => {
    expect(lessons.filter((l) => l.status !== 'existing').map((l) => l.title)).toEqual([
      'Sort a table',
      'Sizes in centimetres',
      'House style: colours, fonts and borders',
      'Logo and a Save Record button',
      'Columnar and tabular layouts',
      'House style: logo and serif fonts',
    ])
  })
})
