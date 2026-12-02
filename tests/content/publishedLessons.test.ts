// Every committed PUBLISHED lesson (status "published" in a published unit, under content/units) must
// be usable by the app and must pass the same dry run as validate_lesson: valid structure, text that the
// sanitiser leaves unchanged, every checked criterion failing at the start and passing with the stored
// model answer (query references run on the visible and hidden data). The lesson's file is named in
// every failure. Also: the app's task set holds exactly these lessons, and the review-document
// generator refuses a published lesson that does not validate.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import type { WindowLike } from 'dompurify'
import { describe, expect, it } from 'vitest'
import { sanitizeLessonHtml } from '../../src/content/sanitize'
import type { Lesson } from '../../src/content/types'
import { validateLesson } from '../../src/content/validate'
import { checkLesson } from '../../src/content/validateLesson'
import { builtInTaskSet, taskSet } from '../../src/tasks'
import { assertLessonReady } from '../../scripts/generate-review-docs'

const UNITS = resolve(__dirname, '../../content/units')
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

interface Found { file: string; unitId: string; lessonId: string; unitTitle: string; data: unknown }

/** content/units/<unit>/lessons/<lesson>.json files whose lesson and unit are both published. */
function publishedLessons(): Found[] {
  if (!existsSync(UNITS)) return []
  const out: Found[] = []
  for (const unitId of readdirSync(UNITS).sort()) {
    const unitFile = join(UNITS, unitId, 'unit.json')
    if (!existsSync(unitFile)) continue
    const unit = readJson(unitFile) as { status?: string; title?: string }
    const dir = join(UNITS, unitId, 'lessons')
    if (unit.status !== 'published' || !existsSync(dir)) continue
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const data = readJson(join(dir, name)) as { status?: string }
      if (data.status !== 'published') continue
      out.push({ file: `content/units/${unitId}/lessons/${name}`, unitId, lessonId: name.replace(/\.json$/, ''), unitTitle: unit.title ?? unitId, data })
    }
  }
  return out
}

const found = publishedLessons()
const window = new JSDOM('').window as unknown as WindowLike
/** The sample lesson (scripts/seed-sample-lesson.ts), if the teacher has kept it published. */
const sample = found.find((f) => f.lessonId === 'choose-a-primary-key')
const NO_SAMPLE = 'skipped: the sample lesson (content/units/sample-primary-keys) is not published any more, which is fine once the teacher has their own lessons'

describe('committed published lessons', () => {
  it.skipIf(!sample)(`the sample lesson is published (${NO_SAMPLE.replace('skipped: ', 'skipped when ')})`, () => {
    expect(found.map((f) => f.lessonId)).toContain('choose-a-primary-key')
  })

  it('the app shows exactly the published lessons after the 19 built-in tasks', () => {
    expect(builtInTaskSet.tasks).toHaveLength(19)
    expect(taskSet.tasks.length).toBe(19 + found.length)
    expect(taskSet.tasks.slice(19).map((t) => t.id).sort()).toEqual(found.map((f) => `lesson:${f.lessonId}`).sort())
    expect(taskSet.problems ?? []).toEqual([])
  })

  it.each(found.map((f) => [f.file, f] as const))('%s validates (structure, text, dry run)', { timeout: 60_000 }, async (file, f) => {
    const structural = validateLesson(f.data, { expectId: f.lessonId, expectUnitId: f.unitId })
    expect(structural.ok ? [] : structural.errors, `${file}: structure`).toEqual([])
    const lesson = f.data as Lesson
    const clean = sanitizeLessonHtml(lesson.bodyHtml, { window })
    expect(clean.error, `${file}: the sanitiser refuses its text`).toBeUndefined()
    expect(clean.html, `${file}: the sanitiser changes its text (removed: ${clean.removed.join(', ')})`).toBe(lesson.bodyHtml)
    expect(lesson.exercise.example, `${file}: no model answer`).toBeDefined()

    const report = await checkLesson(lesson, { unitTitle: f.unitTitle })
    expect(report.problems, `${file}: validation problems`).toEqual([])
    expect(report.ok, `${file}: validation`).toBe(true)
    expect(report.atStart.length, `${file}: no checked criteria`).toBeGreaterThan(0)
    for (const a of report.atStart) expect(a.status, `${file}: criterion ${a.criterionId} at the start`).toBe('fail')
    expect(report.withExample?.length, `${file}: model answer not run`).toBe(report.atStart.length)
    for (const w of report.withExample ?? []) expect(w.status, `${file}: criterion ${w.criterionId} with the model answer (${w.message})`).toBe('pass')
  })

  // Uses any published lesson (the sample when it is there); with none published there is nothing to break.
  it.skipIf(found.length === 0)('the review-document generator refuses a published lesson that does not validate (skipped when no lesson is published)', async () => {
    const one = sample ?? found[0]
    const broken = structuredClone(one.data) as Lesson
    delete broken.exercise.example
    const report = await checkLesson(broken, { unitTitle: one.unitTitle })
    expect(report.ok).toBe(false)
    const name = one.file.split('/').pop()!.replace(/[.]/g, '\\.')
    expect(() => assertLessonReady(one.file, report)).toThrow(new RegExp(`${name} does not validate: .*model answer`))
    expect(() => assertLessonReady(one.file, { ok: true, problems: [] })).not.toThrow()
  })
})
