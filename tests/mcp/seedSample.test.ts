// The sample lesson is made through the real authoring tools (scripts/seed-sample-lesson.ts drives a
// spawned `tsx mcp/server.ts` over stdio). Seeding a temporary root must validate and publish, and must
// produce exactly the files committed under content/ and public/lesson-assets/ (so the committed sample
// is what the tools make, and the tools' output is deterministic).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as fsp from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { SAMPLE_LESSON_ID, SAMPLE_UNIT_ID, seedSampleLesson } from '../../scripts/seed-sample-lesson'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

let root: string
beforeEach(async () => { root = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-seed-')) })
afterEach(async () => { await fsp.rm(root, { recursive: true, force: true }) })

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (d: string) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) await walk(p)
      else out.push(path.relative(dir, p).split(path.sep).join('/'))
    }
  }
  await walk(dir)
  return out.sort()
}

describe('the sample lesson seed', () => {
  it('runs the whole workflow through the tools, validates, publishes and matches the committed files', async () => {
    const r = await seedSampleLesson(root)
    expect(r.report.ok).toBe(true)
    expect(r.report.problems).toEqual([])
    expect(r.report.atStart.map((a: { status: string }) => a.status)).toEqual(['fail', 'fail'])
    expect(r.report.withExample.map((a: { status: string }) => a.status)).toEqual(['pass', 'pass'])
    for (const tool of ['create_unit', 'update_unit', 'create_lesson', 'add_image', 'update_lesson', 'set_walkthrough', 'set_exercise_start', 'set_success_criteria', 'get_start_workspace', 'set_example_solution', 'validate_lesson', 'publish_lesson', 'publish_unit']) {
      expect(r.calls, tool).toContain(tool)
    }

    const unitDir = `content/units/${SAMPLE_UNIT_ID}`
    const made = await filesUnder(root)
    expect(made).toEqual([`${unitDir}/lessons/${SAMPLE_LESSON_ID}.json`, `${unitDir}/unit.json`, `public/${r.imageUrl}`].sort())
    for (const f of made) {
      const [mine, committed] = await Promise.all([fsp.readFile(path.join(root, f)), fsp.readFile(path.join(REPO, f))])
      expect(Buffer.compare(mine, committed), `${f} differs from the committed file: run npx tsx scripts/seed-sample-lesson.ts --replace`).toBe(0)
    }
    const lesson = JSON.parse(await fsp.readFile(path.join(root, `${unitDir}/lessons/${SAMPLE_LESSON_ID}.json`), 'utf8'))
    expect(lesson.status).toBe('published')
    expect(lesson.bodyHtml).toContain(`<img src="${r.imageUrl}"`)
    expect(lesson.hints.length).toBeGreaterThan(0)
    expect(lesson.walkthrough.length).toBeGreaterThan(0)
    expect(lesson.exercise.example).toBeDefined()
  }, 120_000)

  it('refuses to seed over an existing sample unless asked to replace it', async () => {
    await seedSampleLesson(root)
    await expect(seedSampleLesson(root)).rejects.toThrow(/already exists.*--replace/)
    const again = await seedSampleLesson(root, { replace: true })
    expect(again.report.ok).toBe(true)
  }, 180_000)
})
