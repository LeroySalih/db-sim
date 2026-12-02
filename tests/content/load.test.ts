// Plan 5 Task 5: loading published content files into the task set (src/content/load.ts).
// Content is built in memory here (the shape import.meta.glob gives: path -> parsed JSON).
import { describe, expect, it } from 'vitest'
import { buildTaskSet, contentHash, GUIDED_PRACTICE, loadContent, type LoadedContent } from '../../src/content/load'
import type { Unit } from '../../src/content/types'
import { buildExport, parseImport, validateProgress, type SavedProgress } from '../../src/storage'
import { builtInTaskSet, taskSet } from '../../src/tasks'
import { newSession, setSelfCheck, toSavedProgress } from '../../src/tasks/session'
import { startWorkspace } from '../../src/tasks/snapshot'
import { pkLesson, queryLesson, ruleLesson } from './fixtures/lessons'

type Json = Record<string, unknown>

const unit = (id: string, order: number, extra: Partial<Unit> = {}): Unit => ({ id, title: `Unit ${id}`, order, status: 'published', revision: 1, ...extra })

/** A published lesson of `unitId` built from a fixture (fixtures are drafts of unit "guided-again"). */
function lesson(make: () => Json, unitId: string, extra: Json = {}): Json {
  return { ...make(), unitId, status: 'published', revision: 1, ...extra }
}

const unitPath = (u: string) => `/content/units/${u}/unit.json`
const lessonPath = (u: string, l: string) => `/content/units/${u}/lessons/${l}.json`

function modules(entries: [string, unknown][]): Record<string, unknown> {
  return Object.fromEntries(entries)
}

/** Two published units with lessons in a shuffled file order. */
function twoUnits() {
  return modules([
    [lessonPath('b-unit', 'validate-book-prices'), lesson(ruleLesson, 'b-unit', { order: 1 })],
    [unitPath('b-unit'), unit('b-unit', 2)],
    [lessonPath('a-unit', 'find-the-sci-fi-books'), lesson(queryLesson, 'a-unit', { order: 2 })],
    [lessonPath('a-unit', 'set-the-primary-key'), lesson(pkLesson, 'a-unit', { order: 1 })],
    [unitPath('a-unit'), unit('a-unit', 1)],
  ])
}

describe('loadContent', () => {
  it('loads valid units and lessons, sorted by unit order then lesson order', () => {
    const c = loadContent(twoUnits())
    expect(c.problems).toEqual([])
    expect(c.units.map((u) => u.id)).toEqual(['a-unit', 'b-unit'])
    expect(c.lessons.map((l) => `${l.unitId}/${l.id}`)).toEqual([
      'a-unit/set-the-primary-key',
      'a-unit/find-the-sci-fi-books',
      'b-unit/validate-book-prices',
    ])
  })

  it('no files: nothing loaded, no problems', () => {
    expect(loadContent({})).toEqual({ units: [], lessons: [], problems: [] })
  })

  it('ties in order are broken by id', () => {
    const c = loadContent(modules([
      [unitPath('zz'), unit('zz', 1)],
      [unitPath('aa'), unit('aa', 1)],
      [lessonPath('zz', 'set-the-primary-key'), lesson(pkLesson, 'zz', { order: 5 })],
      [lessonPath('aa', 'validate-book-prices'), lesson(ruleLesson, 'aa', { order: 5 })],
      [lessonPath('aa', 'find-the-sci-fi-books'), lesson(queryLesson, 'aa', { order: 5 })],
    ]))
    expect(c.units.map((u) => u.id)).toEqual(['aa', 'zz'])
    expect(c.lessons.map((l) => l.id)).toEqual(['find-the-sci-fi-books', 'validate-book-prices', 'set-the-primary-key'])
  })

  it('an invalid lesson file is skipped with a message naming the file and the field', () => {
    const m = twoUnits()
    ;(m[lessonPath('a-unit', 'set-the-primary-key')] as Json).title = ''
    const c = loadContent(m)
    expect(c.lessons.map((l) => l.id)).toEqual(['find-the-sci-fi-books', 'validate-book-prices'])
    expect(c.problems).toHaveLength(1)
    expect(c.problems[0]).toMatch(/^content\/units\/a-unit\/lessons\/set-the-primary-key\.json: title: /)
  })

  it('a file that was not valid JSON (null module), a non-object and a stray file are reported, never thrown', () => {
    const m = twoUnits()
    m[lessonPath('a-unit', 'broken')] = null
    m[lessonPath('a-unit', 'list')] = [1, 2]
    m['/content/units/a-unit/notes.json'] = { x: 1 }
    const c = loadContent(m)
    expect(c.lessons).toHaveLength(3)
    expect(c.problems).toEqual([
      'content/units/a-unit/lessons/broken.json: the file is not valid lesson data (is it valid JSON?), so it was skipped.',
      'content/units/a-unit/lessons/list.json: the file is not valid lesson data (is it valid JSON?), so it was skipped.',
      'content/units/a-unit/notes.json: not a unit or lesson file, so it was ignored.',
    ])
  })

  it('an invalid unit is skipped with its lessons; a lesson whose unit has no unit.json is reported', () => {
    const m = twoUnits()
    ;(m[unitPath('b-unit')] as Json).order = 'second'
    m[lessonPath('ghost', 'set-the-primary-key')] = lesson(pkLesson, 'ghost')
    const c = loadContent(m)
    expect(c.units.map((u) => u.id)).toEqual(['a-unit'])
    expect(c.lessons.map((l) => l.unitId)).toEqual(['a-unit', 'a-unit'])
    expect(c.problems).toEqual([
      expect.stringMatching(/^content\/units\/b-unit\/unit\.json: order: /),
      'content/units/ghost/lessons/set-the-primary-key.json: its unit "ghost" has no unit.json, so it was skipped.',
    ])
  })

  it('ids must match where the file is stored', () => {
    const m = twoUnits()
    m[lessonPath('a-unit', 'elsewhere')] = lesson(pkLesson, 'a-unit', { id: 'moved-lesson' })
    const c = loadContent(m)
    expect(c.lessons.map((l) => l.id)).not.toContain('moved-lesson')
    expect(c.problems).toEqual([expect.stringMatching(/^content\/units\/a-unit\/lessons\/elsewhere\.json: id: /)])
  })

  it('draft lessons and every lesson of a draft unit are left out silently', () => {
    const m = twoUnits()
    ;(m[lessonPath('a-unit', 'set-the-primary-key')] as Json).status = 'draft'
    ;(m[unitPath('b-unit')] as Json).status = 'draft'
    // The build reduces a draft lesson to a stub (see stripExamples); that is left out silently too.
    m[lessonPath('a-unit', 'stub')] = { id: 'stub', unitId: 'a-unit', status: 'draft' }
    const c = loadContent(m)
    expect(c.problems).toEqual([])
    expect(c.units.map((u) => u.id)).toEqual(['a-unit'])
    expect(c.lessons.map((l) => l.id)).toEqual(['find-the-sci-fi-books'])
  })

  it('a stored model answer is never part of the loaded lesson', () => {
    const m = twoUnits()
    ;((m[lessonPath('a-unit', 'set-the-primary-key')] as Json).exercise as Json).example = { model: { tables: [] }, data: {} }
    const c = loadContent(m)
    expect(c.problems).toEqual([])
    for (const l of c.lessons) expect('example' in l.exercise).toBe(false)
  })

  it('a lesson id used twice keeps the first (in unit order) and reports the second', () => {
    const m = twoUnits()
    m[lessonPath('b-unit', 'set-the-primary-key')] = lesson(pkLesson, 'b-unit', { order: 9 })
    const c = loadContent(m)
    expect(c.lessons.filter((l) => l.id === 'set-the-primary-key').map((l) => l.unitId)).toEqual(['a-unit'])
    expect(c.problems).toEqual([
      'content/units/b-unit/lessons/set-the-primary-key.json: the lesson id "set-the-primary-key" is already used by content/units/a-unit/lessons/set-the-primary-key.json, so it was skipped.',
    ])
  })

  it('reserved-looking ids and titles: "tostring" works, "constructor" is refused with a message, nothing breaks', () => {
    const m = modules([
      [unitPath('proto'), unit('proto', 1, { title: 'constructor __proto__ toString hasOwnProperty' })],
      [lessonPath('proto', 'tostring'), lesson(pkLesson, 'proto', { id: 'tostring', title: '__proto__' })],
      [lessonPath('proto', 'constructor'), lesson(ruleLesson, 'proto', { id: 'constructor' })],
      [unitPath('constructor'), unit('constructor', 2)],
    ])
    const c = loadContent(m)
    expect(c.units.map((u) => [u.id, u.title])).toEqual([['proto', 'constructor __proto__ toString hasOwnProperty']])
    expect(c.lessons.map((l) => [l.id, l.title])).toEqual([['tostring', '__proto__']])
    expect(c.problems).toHaveLength(2)
    expect(c.problems.join('\n')).toMatch(/content\/units\/proto\/lessons\/constructor\.json: id: /)
    expect(c.problems.join('\n')).toMatch(/content\/units\/constructor\/unit\.json: id: /)
  })

  it('never mutates its input', () => {
    const m = twoUnits()
    ;((m[lessonPath('a-unit', 'set-the-primary-key')] as Json).exercise as Json).example = { model: { tables: [] }, data: {} }
    const before = JSON.stringify(m)
    loadContent(m)
    expect(JSON.stringify(m)).toBe(before)
  })
})

describe('buildTaskSet', () => {
  const built = () => buildTaskSet(builtInTaskSet, loadContent(twoUnits()))

  it('built-in tasks come first, unchanged, as the unit "Guided practice"; lessons follow by unit', () => {
    const ts = built()
    expect(ts.id).toBe('library-v1')
    expect(ts.title).toBe(builtInTaskSet.title)
    expect(ts.tasks.slice(0, 19)).toEqual(builtInTaskSet.tasks)
    expect(ts.tasks.slice(0, 19).every((t, i) => t === builtInTaskSet.tasks[i])).toBe(true)
    expect(ts.tasks.slice(19).map((t) => t.id)).toEqual([
      'lesson:set-the-primary-key',
      'lesson:find-the-sci-fi-books',
      'lesson:validate-book-prices',
    ])
    // Numbering continues after the built-in tasks.
    expect(ts.tasks.slice(19).map((t) => t.number)).toEqual([20, 21, 22])
    expect(ts.units).toEqual([
      { id: GUIDED_PRACTICE.id, title: 'Guided practice', taskIds: builtInTaskSet.tasks.map((t) => t.id) },
      { id: 'a-unit', title: 'Unit a-unit', taskIds: ['lesson:set-the-primary-key', 'lesson:find-the-sci-fi-books'] },
      { id: 'b-unit', title: 'Unit b-unit', taskIds: ['lesson:validate-book-prices'] },
    ])
    expect(ts.problems).toEqual([])
  })

  it('a lesson task carries its unit title, body and criteria (with their check ids), and no model answer', () => {
    const t = built().tasks.find((x) => x.id === 'lesson:set-the-primary-key')!
    expect(t.lesson).toEqual({
      unitId: 'a-unit',
      unitTitle: 'Unit a-unit',
      bodyHtml: '<p>Set the primary key</p>',
      criteria: [
        { id: 'loan-key', text: 'tblLoans has LoanID as its primary key.', checkIds: ['loan-key/1'] },
        { id: 'explain', text: 'I can explain why LoanID is a good key.', selfCheck: true, checkIds: [] },
      ],
    })
    expect(JSON.stringify(t)).not.toContain('"example"')
  })

  it('no content: the built-in set unchanged (same version, one unit)', () => {
    const ts = buildTaskSet(builtInTaskSet, { units: [], lessons: [], problems: [] })
    expect(ts.version).toBe(builtInTaskSet.version)
    expect(ts.tasks).toEqual(builtInTaskSet.tasks)
    expect(ts.units).toEqual([{ id: GUIDED_PRACTICE.id, title: 'Guided practice', taskIds: builtInTaskSet.tasks.map((t) => t.id) }])
  })

  it('the version is the built-in version plus a content hash (0..99999) that changes with the content', () => {
    const a = built()
    const content = loadContent(twoUnits())
    const h = contentHash(content)
    expect(Number.isInteger(h) && h >= 0 && h <= 99999).toBe(true)
    expect(a.version).toBe(builtInTaskSet.version + h)
    expect(built().version).toBe(a.version) // deterministic
    const m = twoUnits()
    ;(m[lessonPath('a-unit', 'set-the-primary-key')] as Json).bodyHtml = '<p>Changed text</p>'
    const b = buildTaskSet(builtInTaskSet, loadContent(m))
    expect(b.version).not.toBe(a.version)
    expect(b.id).toBe('library-v1')
    expect(contentHash({ units: [], lessons: [], problems: [] })).toBe(0)
  })

  it('a lesson that fails to compile is skipped with a message; the others still load', () => {
    const m = twoUnits()
    const bad = m[lessonPath('b-unit', 'validate-book-prices')] as { exercise: { successCriteria: { checks: Json[] }[] } }
    bad.exercise.successCriteria[0].checks[0].shouldPass = 'not a list'
    const c = loadContent(m)
    expect(c.problems).toEqual([]) // structurally fine
    const ts = buildTaskSet(builtInTaskSet, c)
    expect(ts.tasks.map((t) => t.id)).not.toContain('lesson:validate-book-prices')
    expect(ts.units!.map((u) => u.id)).toEqual([GUIDED_PRACTICE.id, 'a-unit']) // no empty unit heading
    expect(ts.problems).toEqual([
      expect.stringMatching(/^content\/units\/b-unit\/lessons\/validate-book-prices\.json: the lesson could not be used: exercise\.successCriteria\[0\]\.checks\[0\]\.shouldPass: /),
    ])
  })

  it('content problems are passed on to the task set', () => {
    const m = twoUnits()
    m[lessonPath('a-unit', 'broken')] = null
    const ts = buildTaskSet(builtInTaskSet, loadContent(m))
    expect(ts.problems).toEqual(['content/units/a-unit/lessons/broken.json: the file is not valid lesson data (is it valid JSON?), so it was skipped.'])
  })

  it('never mutates the built-in set or the content', () => {
    const content = loadContent(twoUnits())
    const before = JSON.stringify([builtInTaskSet, content])
    buildTaskSet(builtInTaskSet, content)
    expect(JSON.stringify([builtInTaskSet, content])).toBe(before)
  })
})

describe('progress across content changes', () => {
  const content = (): LoadedContent => loadContent(twoUnits())

  it('the app task set (no content files yet) is the built-in set with id library-v1', () => {
    expect(taskSet.id).toBe('library-v1')
    expect(taskSet.tasks.slice(0, 19)).toEqual(builtInTaskSet.tasks)
  })

  it('old progress saved for library-v1 (built-in version) still loads into the merged set', () => {
    const merged = buildTaskSet(builtInTaskSet, content())
    const t02 = builtInTaskSet.tasks.find((t) => t.id === 't02')!
    const ws = startWorkspace(t02)
    ws.data.tblMembers[0].FirstName = 'Zed'
    const old: SavedProgress = {
      schemaVersion: 1, taskSetId: 'library-v1', taskSetVersion: 2, events: [], currentTaskId: 't02',
      tasks: { t02: { taskId: 't02', workspace: ws, hintsShown: 1, passed: true, passedAt: '2026-11-01T10:00:00.000Z', lastModified: '2026-11-01T10:00:00.000Z' } },
    }
    const v = validateProgress(JSON.parse(JSON.stringify(old)), merged)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const s = newSession(merged, v.progress)
    expect(s.currentTaskId).toBe('t02')
    expect(s.tasks.t02.workspace.data.tblMembers[0].FirstName).toBe('Zed')
    expect(s.tasks.t02.passed).toBe(true)
    expect(s.tasks['lesson:set-the-primary-key'].passed).toBe(false)
  })

  it('a lesson whose text changed keeps the pupil\'s saved work; a removed lesson is ignored', () => {
    const merged = buildTaskSet(builtInTaskSet, content())
    const id = 'lesson:set-the-primary-key'
    const task = merged.tasks.find((t) => t.id === id)!
    const ws = startWorkspace(task)
    ws.data.tblMembers[0].FirstName = 'Kept'
    let s = newSession(merged)
    s = { ...s, currentTaskId: id, tasks: { ...s.tasks, [id]: { ...s.tasks[id], workspace: ws, touched: true, lastModified: 'x' } } }
    s = setSelfCheck(s, id, 'explain', true, merged)
    const saved = JSON.parse(buildExport(toSavedProgress(s, merged)))

    // The teacher edits the lesson text: new version, same id: the saved copy and the tick are kept.
    const m = twoUnits()
    ;(m[lessonPath('a-unit', 'set-the-primary-key')] as Json).bodyHtml = '<p>New wording</p>'
    const edited = buildTaskSet(builtInTaskSet, loadContent(m))
    expect(edited.version).not.toBe(merged.version)
    const imported = parseImport(JSON.stringify(saved), edited)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const s2 = newSession(edited, imported.progress)
    expect(s2.currentTaskId).toBe(id)
    expect(s2.tasks[id].workspace.data.tblMembers[0].FirstName).toBe('Kept')
    expect(s2.tasks[id].selfChecks).toEqual(['explain'])

    // The lesson is unpublished: its saved work is ignored, the pupil starts at task 1.
    delete m[lessonPath('a-unit', 'set-the-primary-key')]
    const removed = buildTaskSet(builtInTaskSet, loadContent(m))
    const r = parseImport(JSON.stringify(saved), removed)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const s3 = newSession(removed, r.progress)
    expect(id in s3.tasks).toBe(false)
    expect(s3.currentTaskId).toBe('t01')
  })
})

describe('self-check ticks in saved progress', () => {
  const merged = () => buildTaskSet(builtInTaskSet, loadContent(twoUnits()))
  const id = 'lesson:set-the-primary-key'

  it('setSelfCheck ticks and unticks only self-check criteria of that lesson', () => {
    const ts = merged()
    let s = newSession(ts)
    s = setSelfCheck(s, id, 'explain', true, ts)
    expect(s.tasks[id].selfChecks).toEqual(['explain'])
    expect(setSelfCheck(s, id, 'explain', true, ts)).toBe(s) // already ticked
    expect(setSelfCheck(s, id, 'loan-key', true, ts)).toBe(s) // a checked criterion cannot be ticked
    expect(setSelfCheck(s, 't01', 'explain', true, ts)).toBe(s) // built-in task: no criteria
    expect(setSelfCheck(s, id, 'nope', true, ts)).toBe(s)
    const off = setSelfCheck(s, id, 'explain', false, ts)
    expect(off.tasks[id].selfChecks).toEqual([])
    expect(off.tasks[id].touched).toBe(false) // ticks are not workspace changes
  })

  it('a task with only a tick is saved; unticking everything stops saving it', () => {
    const ts = merged()
    const s = setSelfCheck(newSession(ts), id, 'explain', true, ts)
    const saved = toSavedProgress(s, ts)
    expect(saved.tasks[id].selfChecks).toEqual(['explain'])
    expect(toSavedProgress(setSelfCheck(s, id, 'explain', false, ts), ts).tasks[id]).toBeUndefined()
    // Untouched tasks without ticks are not saved at all, and built-in saved tasks have no selfChecks field.
    expect(Object.keys(toSavedProgress(newSession(ts), ts).tasks)).toEqual([])
  })

  it('validateProgress keeps valid ticks, drops bad ones, and old data without the field still validates', () => {
    const ts = merged()
    const task = ts.tasks.find((t) => t.id === id)!
    const base = { taskId: id, workspace: startWorkspace(task), hintsShown: 0, passed: false, lastModified: '' }
    const raw = (selfChecks: unknown) => JSON.parse(JSON.stringify({
      schemaVersion: 1, taskSetId: 'library-v1', taskSetVersion: 2, events: [], currentTaskId: id,
      tasks: { [id]: selfChecks === undefined ? base : { ...base, selfChecks } },
    }))
    const tasksOf = (x: unknown) => {
      const v = validateProgress(x, ts)
      if (!v.ok) throw new Error(v.reason)
      return v.progress.tasks
    }
    expect(tasksOf(raw(undefined))[id]).toEqual(base)
    expect(tasksOf(raw(['explain', 'explain', 7, 'other']))[id].selfChecks).toEqual(['explain', 'other'])
    expect(tasksOf(raw('explain'))[id]).toEqual(base) // not a list: dropped, the task itself is kept
    // newSession keeps only ticks for the lesson's own self-check criteria.
    const v = validateProgress(raw(['explain', 'other', 'loan-key']), ts)
    if (!v.ok) throw new Error(v.reason)
    expect(newSession(ts, v.progress).tasks[id].selfChecks).toEqual(['explain'])
  })
})
