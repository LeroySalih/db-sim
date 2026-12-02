// Plan 5 Task 5: the build step that keeps model answers and drafts out of the browser bundle
// (src/content/stripExamples.ts, used by the `stripExamples` Vite plugin in vite.config.ts).
import { describe, expect, it } from 'vitest'
import { contentFileKind, stripContentJson } from '../../src/content/stripExamples'
import { stripExamples } from '../../vite.config'

const lessonJson = (extra: Record<string, unknown> = {}) =>
  JSON.stringify(
    {
      id: 'l1', unitId: 'u1', title: 'A lesson', order: 1, status: 'published', revision: 3, bodyHtml: '<p>Hi</p>', hints: ['h'],
      exercise: {
        start: { scenario: 'library', relationships: true },
        successCriteria: [{ id: 'c', text: 'Done', selfCheck: true }],
        example: { model: { tables: [{ name: 'SECRET_MODEL_ANSWER' }] }, data: { tblX: [{ A: 'SECRET_ROW' }] } },
      },
      ...extra,
    },
    null,
    2,
  ) + '\n'

describe('contentFileKind', () => {
  it('knows unit and lesson files by their place under content/units', () => {
    expect(contentFileKind('/repo/content/units/u1/unit.json')).toBe('unit')
    expect(contentFileKind('/repo/content/units/u1/lessons/l1.json')).toBe('lesson')
    expect(contentFileKind('C:\\repo\\content\\units\\u1\\lessons\\l1.json')).toBe('lesson')
    expect(contentFileKind('/repo/content/units/u1/lessons/l1.json?import')).toBe('lesson')
    expect(contentFileKind('/repo/content/units/u1/notes.json')).toBe('other')
    expect(contentFileKind('/repo/content/units/u1/lessons/deeper/l1.json')).toBe('other')
    expect(contentFileKind('/repo/src/x.json')).toBeNull()
    expect(contentFileKind('/repo/content/units/u1/lessons/l1.ts')).toBeNull()
    expect(contentFileKind('/repo/package.json')).toBeNull()
  })
})

describe('stripContentJson', () => {
  it('removes exercise.example from a published lesson and keeps everything else', () => {
    const out = stripContentJson(lessonJson(), 'lesson', { unitPublished: true })
    expect(out).not.toContain('SECRET')
    expect(out).not.toContain('"example"')
    const parsed = JSON.parse(out)
    const original = JSON.parse(lessonJson())
    delete original.exercise.example
    expect(parsed).toEqual(original)
  })

  it('a lesson without an example is unchanged in content', () => {
    const src = JSON.parse(lessonJson())
    delete src.exercise.example
    expect(JSON.parse(stripContentJson(JSON.stringify(src), 'lesson', { unitPublished: true }))).toEqual(src)
  })

  it('a draft lesson, or a lesson of an unpublished unit, becomes a stub with no text, hints or exercise', () => {
    for (const [code, unitPublished] of [
      [lessonJson({ status: 'draft' }), true],
      [lessonJson(), false],
    ] as const) {
      const out = stripContentJson(code, 'lesson', { unitPublished })
      expect(JSON.parse(out)).toEqual({ id: 'l1', unitId: 'u1', status: 'draft' })
      expect(out).not.toContain('SECRET')
      expect(out).not.toContain('A lesson')
    }
  })

  it('a stub keeps only string ids', () => {
    const out = stripContentJson(lessonJson({ status: 'draft', id: { evil: 'SECRET' }, unitId: 7 }), 'lesson', { unitPublished: true })
    expect(JSON.parse(out)).toEqual({ status: 'draft' })
  })

  it('invalid JSON, or a file that is not a unit or lesson, becomes null (the loader reports it)', () => {
    expect(stripContentJson('{"id": "l1", "exercise": {"example": "SECRET', 'lesson', { unitPublished: true })).toBe('null')
    expect(stripContentJson('{ "example": "SECRET" }', 'other', { unitPublished: true })).toBe('null')
    expect(stripContentJson('not json', 'unit', { unitPublished: true })).toBe('null')
  })

  it('a lesson that is not an object, or has an odd exercise, loses nothing secret', () => {
    expect(stripContentJson('[1,2]', 'lesson', { unitPublished: true })).toBe('[1,2]')
    const odd = stripContentJson(JSON.stringify({ status: 'published', exercise: 'SECRET?' }), 'lesson', { unitPublished: true })
    expect(JSON.parse(odd)).toEqual({ status: 'published', exercise: 'SECRET?' })
  })

  it('units are passed through as data', () => {
    const unit = { id: 'u1', title: 'Unit', order: 1, status: 'published', revision: 1 }
    expect(JSON.parse(stripContentJson(JSON.stringify(unit), 'unit', { unitPublished: true }))).toEqual(unit)
  })
})

describe('the stripExamples Vite plugin', () => {
  it('runs before the JSON plugin and transforms only content files', () => {
    const p = stripExamples({ readUnit: () => JSON.stringify({ status: 'published' }) })
    expect(p.name).toBe('strip-examples')
    expect(p.enforce).toBe('pre')
    const transform = p.transform as (code: string, id: string) => { code: string; map: null } | null
    expect(transform('{"a":1}', '/repo/src/data.json')).toBeNull()
    const out = transform(lessonJson(), '/repo/content/units/u1/lessons/l1.json')
    expect(out?.code).not.toContain('SECRET')
    expect(JSON.parse(out!.code).title).toBe('A lesson')
  })

  it("reads the lesson's unit.json to decide whether the unit is published (unreadable: not published)", () => {
    const seen: string[] = []
    const draftUnit = stripExamples({
      readUnit: (path) => {
        seen.push(path.replaceAll('\\', '/'))
        return JSON.stringify({ status: 'draft' })
      },
    })
    const t1 = draftUnit.transform as (code: string, id: string) => { code: string } | null
    expect(JSON.parse(t1(lessonJson(), '/repo/content/units/u1/lessons/l1.json')!.code)).toEqual({ id: 'l1', unitId: 'u1', status: 'draft' })
    expect(seen).toEqual(['/repo/content/units/u1/unit.json'])
    const missing = stripExamples({
      readUnit: () => {
        throw new Error('ENOENT')
      },
    })
    const t2 = missing.transform as (code: string, id: string) => { code: string } | null
    expect(JSON.parse(t2(lessonJson(), '/repo/content/units/u1/lessons/l1.json')!.code).status).toBe('draft')
  })

  it('watches the unit.json of each lesson it transforms (vite dev picks up publishing)', () => {
    const p = stripExamples({ readUnit: () => JSON.stringify({ status: 'published' }) })
    const watched: string[] = []
    const ctx = { addWatchFile: (f: string) => watched.push(f.replaceAll('\\', '/')) }
    const transform = p.transform as unknown as (this: typeof ctx, code: string, id: string) => { code: string } | null
    transform.call(ctx, lessonJson(), '/repo/content/units/u1/lessons/l1.json')
    transform.call(ctx, JSON.stringify({ id: 'u1' }), '/repo/content/units/u1/unit.json')
    transform.call(ctx, '{}', '/repo/src/data.json')
    expect(watched).toEqual(['/repo/content/units/u1/unit.json'])
  })
})
