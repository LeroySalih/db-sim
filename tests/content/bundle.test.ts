// Plan 5 Task 5: what reaches the browser bundle. Two real Vite builds into temporary folders:
// 1. the app as configured (vite.config.ts): no MCP server code, no MCP SDK, no zod;
// 2. the task layer with a temporary content folder: published lessons are in, their model answers
//    and every draft are not.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { stripExamples } from '../../vite.config'

const repo = resolve(__dirname, '../..')
const temps: string[] = []
const temp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix))
  temps.push(d)
  return d
}
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true })
})

/** Every .js file under dir, concatenated. */
function bundleText(dir: string): string {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.js')) out.push(readFileSync(p, 'utf8'))
    }
  }
  walk(dir)
  return out.join('\n')
}

const write = (path: string, data: unknown) => {
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n')
}

const lesson = (id: string, unitId: string, status: string, marker: string) => ({
  id, unitId, title: `Title ${marker}`, order: 1, status, revision: 1, bodyHtml: `<p>Body ${marker}</p>`, hints: [`Hint ${marker}`],
  exercise: {
    start: { scenario: 'library', relationships: true },
    successCriteria: [
      { id: 'books', text: `Criterion ${marker}`, checks: [{ id: 'n', kind: 'recordCount', table: 'tblBooks', count: 99 }] },
    ],
    example: { model: { tables: [{ name: `ModelAnswer${marker}` }] }, data: { tblX: [{ A: `Solution${marker}` }] } },
  },
})

describe('browser bundle', () => {
  it('the app build has no MCP server code, MCP SDK or zod', async () => {
    const outDir = temp('ds-app-build-')
    await build({ root: repo, configFile: resolve(repo, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } })
    const js = bundleText(outDir)
    expect(js.length).toBeGreaterThan(1000)
    expect(js).not.toContain('@modelcontextprotocol')
    expect(js).not.toMatch(/\bzod\b/i)
    expect(js).not.toContain('mcp/')
    expect(js).not.toContain('McpServer')
    // The committed content (content/units): the sample lesson is bundled, its model answer is not.
    // The stored lesson ends its exercise with `example` after the criteria; in the bundle the
    // exercise must end right after the last criterion (the self-check), with no example object.
    expect(js).toContain('Choose a primary key')
    const self = js.indexOf('I can explain why a primary key must be unique and never empty.')
    expect(self).toBeGreaterThan(0)
    const after = js.slice(self, self + 200)
    expect(after).toMatch(/^I can explain why a primary key must be unique and never empty\.[`'"],selfCheck:(!0|true)\}\]\}\}/)
    expect(js).not.toMatch(/\bexample\s*:\s*\{\s*model\b/)
    expect(js).not.toMatch(/["']?example["']?\s*:\s*\{\s*["']?model["']?\s*:/)
  }, 180_000)

  it('published lessons are bundled without their model answers; drafts are not bundled at all', async () => {
    const root = temp('ds-content-build-')
    write(join(root, 'content/units/pub/unit.json'), { id: 'pub', title: 'Published unit', order: 1, status: 'published', revision: 1 })
    write(join(root, 'content/units/pub/lessons/shown.json'), lesson('shown', 'pub', 'published', 'AAA111'))
    write(join(root, 'content/units/pub/lessons/draft.json'), lesson('draft', 'pub', 'draft', 'BBB222'))
    write(join(root, 'content/units/hidden/unit.json'), { id: 'hidden', title: 'Hidden unit', order: 2, status: 'draft', revision: 1 })
    write(join(root, 'content/units/hidden/lessons/inside.json'), lesson('inside', 'hidden', 'published', 'CCC333'))
    write(join(root, 'content/units/pub/lessons/broken.json'), '{ "id": "broken", "exercise": { "example": "SolutionDDD444')
    write(join(root, 'content/units/pub/notes.json'), { secret: 'SolutionEEE555' })
    write(join(root, 'entry.ts'), `import { taskSet } from ${JSON.stringify(resolve(repo, 'src/tasks/index.ts'))}\nconsole.log(JSON.stringify(taskSet))\n`)
    write(join(root, 'index.html'), '<!doctype html><html><body><script type="module" src="/entry.ts"></script></body></html>')
    const outDir = join(root, 'dist')
    await build({ root, configFile: false, logLevel: 'silent', plugins: [stripExamples()], build: { outDir, emptyOutDir: true } })
    const js = bundleText(outDir)
    expect(js).toContain('Body AAA111') // the published lesson is there
    expect(js).toContain('Criterion AAA111')
    expect(js).not.toContain('ModelAnswerAAA111')
    expect(js).not.toContain('SolutionAAA111')
    for (const m of ['BBB222', 'CCC333', 'DDD444', 'EEE555']) expect(js).not.toContain(m)
  }, 180_000)
})
