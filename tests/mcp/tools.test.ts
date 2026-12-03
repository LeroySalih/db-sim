// The authoring MCP server and its tools (Plan 5 Task 4), through a real MCP client over the SDK's
// in-memory transport, with a temporary content root per test. The last tests check the module's
// imports statically and speak raw JSON-RPC to a spawned `tsx mcp/server.ts` over stdio.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as fsp from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createAuthoringServer, TOOLS } from '../../mcp/tools/index'
import { resolveStart, scenarios } from '../../src/content/scenarios'
import { SANITIZE_LIMITS, sanitizeLessonHtml } from '../../src/content/sanitize'
import { GUIDE_TAGS } from '../../mcp/guide'
import { JSDOM } from 'jsdom'
import type { WindowLike } from 'dompurify'
import { describeCheckKinds } from '../../src/content/describe'
import { SAMPLE_WALKTHROUGH } from '../../mcp/guide'

const testWindow = () => new JSDOM('').window as unknown as WindowLike
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const EXPECTED_TOOLS = [
  'list_scenarios', 'describe_check_kinds', 'list_units', 'get_unit', 'create_unit', 'update_unit', 'reorder_units',
  'delete_unit', 'publish_unit', 'unpublish_unit', 'create_lesson', 'get_lesson', 'update_lesson', 'set_walkthrough', 'reorder_lessons',
  'delete_lesson', 'add_image', 'set_exercise_start', 'set_success_criteria', 'set_example_solution', 'validate_lesson',
  'publish_lesson', 'unpublish_lesson', 'get_scenario', 'get_start_workspace',
]

// A 1x1 PNG.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

let root: string
let server: McpServer
let client: Client

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-tools-'))
  server = createAuthoringServer({ root })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  client = new Client({ name: 'tools-test', version: '1.0.0' })
  await client.connect(clientSide)
})
afterEach(async () => {
  await client.close()
  await server.close()
  await fsp.rm(root, { recursive: true, force: true })
})

type Err = { path: string; message: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any

/** Calls a tool; the text item must hold the same JSON as structuredContent. */
async function call(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; data: Data }> {
  const r = await client.callTool({ name, arguments: args })
  const content = r.content as { type: string; text: string }[]
  expect(content).toHaveLength(1)
  expect(content[0].type).toBe('text')
  expect(JSON.parse(content[0].text)).toEqual(r.structuredContent)
  return { isError: r.isError === true, data: r.structuredContent }
}
async function ok(name: string, args: Record<string, unknown> = {}): Promise<Data> {
  const r = await call(name, args)
  if (r.isError) throw new Error(`${name} failed: ${JSON.stringify(r.data)}`)
  return r.data
}
async function bad(name: string, args: Record<string, unknown> = {}): Promise<{ errors: Err[]; data: Data }> {
  const r = await call(name, args)
  expect(r.isError, `${name} should fail: ${JSON.stringify(r.data)}`).toBe(true)
  expect(Array.isArray(r.data.errors)).toBe(true)
  expect(r.data.errors.length).toBeGreaterThan(0)
  for (const e of r.data.errors) {
    expect(typeof e.path).toBe('string')
    expect(typeof e.message).toBe('string')
    expect(e.message.length).toBeGreaterThan(10)
  }
  return { errors: r.data.errors, data: r.data }
}

const exists = (rel: string) => fsp.stat(path.join(root, rel)).then(() => true, () => false)

/** The full library with every key: the model answer for "set LoanID as the key". */
function fullLibrary() {
  const r = resolveStart({ scenario: 'library', relationships: true })
  if (!r.ok) throw new Error('library did not resolve')
  return r.value
}
const KEY_START = { scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] }
const KEY_CRITERIA = [
  { text: 'tblLoans has LoanID as its primary key.', checks: [{ kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] },
]

async function makeUnit(title = 'Keys and relationships') {
  return ok('create_unit', { title, summary: 'Primary keys and links between tables.' })
}
async function makeLesson(unitId: string, title = 'Set the primary key', bodyHtml = '<p>Every table needs a <strong>primary key</strong>.</p>') {
  return ok('create_lesson', { unitId, title, bodyHtml })
}
/** A draft lesson whose exercise validates (start, criteria and example set). */
async function makeValidLesson() {
  const u = await makeUnit()
  const l = await makeLesson(u.unitId)
  await ok('set_exercise_start', { lessonId: l.lessonId, ...KEY_START })
  await ok('set_success_criteria', { lessonId: l.lessonId, criteria: KEY_CRITERIA })
  const ex = fullLibrary()
  await ok('set_example_solution', { lessonId: l.lessonId, model: ex.model, data: ex.data })
  return { unitId: u.unitId as string, lessonId: l.lessonId as string }
}

describe('tool list', () => {
  it('lists every tool with a description, an input schema and annotations', async () => {
    const { tools } = await client.listTools()
    expect(tools.map(t => t.name).sort()).toEqual([...EXPECTED_TOOLS].sort())
    expect(TOOLS.map(t => t.name).sort()).toEqual([...EXPECTED_TOOLS].sort())
    for (const t of tools) {
      expect(t.description?.length ?? 0, t.name).toBeGreaterThan(30)
      expect(t.inputSchema.type, t.name).toBe('object')
      expect(t.annotations, t.name).toBeDefined()
      expect(typeof t.annotations?.readOnlyHint, t.name).toBe('boolean')
      // Every input property is described.
      for (const [k, v] of Object.entries(t.inputSchema.properties ?? {})) {
        expect((v as { description?: string }).description?.length ?? 0, `${t.name}.${k}`).toBeGreaterThan(5)
      }
    }
    const byName = new Map(tools.map(t => [t.name, t]))
    expect(byName.get('delete_unit')?.annotations?.destructiveHint).toBe(true)
    expect(byName.get('delete_lesson')?.annotations?.destructiveHint).toBe(true)
    expect(byName.get('get_lesson')?.annotations?.readOnlyHint).toBe(true)
    expect(byName.get('publish_lesson')?.annotations?.readOnlyHint).toBe(false)
  })
})

describe('the whole authoring flow', () => {
  it('creates, fills, validates and publishes a lesson and its unit, writing the content files', async () => {
    const u = await makeUnit()
    expect(u).toMatchObject({ unitId: 'keys-and-relationships', status: 'draft', revision: 1 })
    const l = await makeLesson(u.unitId)
    expect(l).toMatchObject({ lessonId: 'set-the-primary-key', unitId: 'keys-and-relationships', status: 'draft', revision: 1, warnings: [] })

    const img = await ok('add_image', { filename: 'Design view.png', dataBase64: PNG_B64, alt: 'The "Primary Key" button' })
    expect(img.url).toMatch(/^lesson-assets\/[0-9a-f]{8}-design-view\.png$/)
    expect(img.html).toContain(`src="${img.url}"`)
    expect(img.html).toContain('alt=')
    expect(await exists(path.join('public', img.url))).toBe(true)

    const body = `<h2>Keys</h2><p>Every table needs a <strong>primary key</strong>.</p><p>${img.html}</p>`
    const up = await ok('update_lesson', { lessonId: l.lessonId, bodyHtml: body, hints: ['Open tblLoans in Design view.'], expectedRevision: 1 })
    expect(up).toMatchObject({ lessonId: 'set-the-primary-key', revision: 2, status: 'draft', warnings: [] })

    const st = await ok('set_exercise_start', { lessonId: l.lessonId, ...KEY_START })
    expect(st.revision).toBe(3)
    const cr = await ok('set_success_criteria', { lessonId: l.lessonId, criteria: [...KEY_CRITERIA, { text: 'I can explain why LoanID is a good key.', selfCheck: true }] })
    expect(cr.revision).toBe(4)
    expect(cr.criteria.map((c: { id: string }) => c.id)).toEqual(['tblloans-has-loanid-as-its-primary-key', 'i-can-explain-why-loanid-is-a-good-key'])
    const ex = fullLibrary()
    const es = await ok('set_example_solution', { lessonId: l.lessonId, model: ex.model, data: ex.data })
    expect(es.revision).toBe(5)

    const v = await ok('validate_lesson', { lessonId: l.lessonId })
    expect(v.report.ok).toBe(true)
    expect(v.report.problems).toEqual([])
    expect(v.report.atStart).toEqual([{ criterionId: 'tblloans-has-loanid-as-its-primary-key', status: 'fail' }])

    const p = await ok('publish_lesson', { lessonId: l.lessonId })
    expect(p).toMatchObject({ lessonId: l.lessonId, status: 'published', revision: 6, unitStatus: 'draft' })
    expect(p.notes.join(' ')).toMatch(/publish_unit/)
    expect(p.notes.join(' ')).toMatch(/commit/)

    const pu = await ok('publish_unit', { unitId: u.unitId })
    expect(pu).toMatchObject({ unitId: u.unitId, status: 'published', revision: 2 })

    const unitFile = JSON.parse(await fsp.readFile(path.join(root, 'content/units/keys-and-relationships/unit.json'), 'utf8'))
    expect(unitFile.status).toBe('published')
    const lessonFile = JSON.parse(await fsp.readFile(path.join(root, 'content/units/keys-and-relationships/lessons/set-the-primary-key.json'), 'utf8'))
    expect(lessonFile).toMatchObject({ id: 'set-the-primary-key', status: 'published', revision: 6, hints: ['Open tblLoans in Design view.'] })
    expect(lessonFile.bodyHtml).toContain(img.url)
    expect(lessonFile.exercise.start).toEqual(KEY_START)
    expect(lessonFile.exercise.example.model.tables.length).toBe(3)

    const list = await ok('list_units')
    expect(list.units).toEqual([{ id: 'keys-and-relationships', title: 'Keys and relationships', summary: 'Primary keys and links between tables.', order: 1, status: 'published', revision: 2, lessonCount: 1 }])
    const gu = await ok('get_unit', { unitId: u.unitId })
    expect(gu.lessons).toEqual([{ id: 'set-the-primary-key', title: 'Set the primary key', order: 1, status: 'published', revision: 6, criteriaCount: 2, hasExample: true, validation: 'unknown' }])
    const checked = await ok('get_unit', { unitId: u.unitId, validate: true })
    expect(checked.lessons[0]).toMatchObject({ validation: 'ok', problemCount: 0 })
    // Compact: no bodies in unit summaries.
    expect(JSON.stringify(gu)).not.toContain('bodyHtml')

    const gl = await ok('get_lesson', { lessonId: l.lessonId })
    expect(gl).toMatchObject({ lessonId: l.lessonId, unitId: u.unitId, status: 'published', revision: 6 })
    expect(gl.lesson.exercise.example).toBeDefined()
    expect(gl.lesson.bodyHtml).toContain('<h2>Keys</h2>')
  })

  it('echoes the stored id: titles become slugs, duplicates get a suffix only across units', async () => {
    const a = await ok('create_unit', { title: '  Queries & Reports  ' })
    expect(a.unitId).toBe('queries-reports')
    expect(a.title).toBe('Queries & Reports')
    const b = await ok('create_unit', { title: 'Forms' })
    const l1 = await ok('create_lesson', { unitId: a.unitId, title: 'Intro' })
    const l2 = await ok('create_lesson', { unitId: b.unitId, title: 'Intro' })
    expect(l1.lessonId).toBe('intro')
    expect(l2.lessonId).toBe('intro-2')
    expect(l2.order).toBe(1)
    const l3 = await ok('create_lesson', { unitId: b.unitId, title: 'Next' })
    expect(l3.order).toBe(2)
  })

  it('a new lesson has an empty draft exercise on the library scenario', async () => {
    const u = await makeUnit()
    const l = await ok('create_lesson', { unitId: u.unitId, title: 'Empty' })
    const gl = await ok('get_lesson', { lessonId: l.lessonId })
    expect(gl.lesson).toMatchObject({ status: 'draft', bodyHtml: '', hints: [], exercise: { start: { scenario: 'library', relationships: true }, successCriteria: [] } })
    expect(gl.lesson.exercise.example).toBeUndefined()
  })
})

describe('meta tools', () => {
  it('list_scenarios lists the scenario registry', async () => {
    const r = await ok('list_scenarios')
    expect(r.scenarios.map((s: { id: string }) => s.id)).toEqual(scenarios.map(s => s.id))
    expect(r.scenarios[0]).toMatchObject({ id: 'library', tables: ['tblBooks', 'tblMembers', 'tblLoans'] })
  })

  it('describe_check_kinds covers every kind in src/checks/types.ts', async () => {
    const src = readFileSync(path.join(REPO, 'src/checks/types.ts'), 'utf8')
    const kinds = [...new Set([...src.matchAll(/kind: '(\w+)'/g)].map(m => m[1]))].sort()
    expect(kinds.length).toBeGreaterThanOrEqual(12)
    const r = await ok('describe_check_kinds')
    expect(r.kinds.map((k: { kind: string }) => k.kind).sort()).toEqual(kinds)
    for (const k of r.kinds) {
      expect(k.purpose.length).toBeGreaterThan(10)
      expect(k.example).toBeDefined()
    }
    expect(r.commonFields).toHaveProperty('failMessage')
    expect(r.notes.join(' ')).toMatch(/start/i)
  })
})

describe('ids', () => {
  const BAD_IDS = ['nope', '../x', ' set-the-primary-key ', 'a/b', 'constructor', '', 'A']

  it('unknown, path-like and whitespace lesson ids are refused by every lesson tool, naming lessonId', async () => {
    const { lessonId } = await makeValidLesson()
    const before = await fsp.readFile(path.join(root, `content/units/keys-and-relationships/lessons/${lessonId}.json`), 'utf8')
    const ex = fullLibrary()
    const calls: [string, Record<string, unknown>][] = [
      ['get_lesson', {}], ['update_lesson', { title: 'X' }], ['delete_lesson', { confirm: true }],
      ['set_exercise_start', { scenario: 'library', relationships: true }], ['set_success_criteria', { criteria: [] }],
      ['set_example_solution', { model: ex.model, data: {} }], ['validate_lesson', {}], ['publish_lesson', {}], ['unpublish_lesson', {}],
    ]
    for (const [name, args] of calls) {
      for (const id of BAD_IDS) {
        const { errors } = await bad(name, { ...args, lessonId: id })
        expect(errors[0].path, `${name} ${JSON.stringify(id)}`).toBe('lessonId')
      }
    }
    const { errors } = await bad('get_lesson', { lessonId: 'nope' })
    expect(errors[0].message).toMatch(/"nope" does not exist/)
    expect(errors[0].message).toMatch(/get_unit/)
    // Nothing changed and nothing was written outside the store.
    expect(await fsp.readFile(path.join(root, `content/units/keys-and-relationships/lessons/${lessonId}.json`), 'utf8')).toBe(before)
    expect((await fsp.readdir(root)).sort()).toEqual(['content'])
    expect(await exists('x')).toBe(false)
  })

  it('unknown, path-like and whitespace unit ids are refused by every unit tool, naming unitId', async () => {
    await makeUnit()
    const calls: [string, Record<string, unknown>][] = [
      ['get_unit', {}], ['update_unit', { title: 'X' }], ['delete_unit', { confirm: true }], ['publish_unit', {}],
      ['unpublish_unit', {}], ['create_lesson', { title: 'A lesson' }], ['reorder_lessons', { lessonIds: [] }],
    ]
    for (const [name, args] of calls) {
      for (const id of ['nope', '../x', ' keys-and-relationships ', 'a/b', '..', 'con']) {
        const { errors } = await bad(name, { ...args, unitId: id })
        expect(errors[0].path, `${name} ${JSON.stringify(id)}`).toBe('unitId')
      }
    }
    expect((await fsp.readdir(path.join(root, 'content/units'))).sort()).toEqual(['keys-and-relationships'])
  })

  it('wrong argument types, missing arguments and unknown fields give path-bearing errors', async () => {
    let r = await bad('get_lesson', {})
    expect(r.errors[0]).toMatchObject({ path: 'lessonId' })
    expect(r.errors[0].message).toMatch(/lessonId/)
    r = await bad('create_unit', { title: 5 })
    expect(r.errors[0]).toMatchObject({ path: 'title' })
    expect(r.errors[0].message).toMatch(/text/)
    r = await bad('update_lesson', { lessonId: 'x', body: '<p>x</p>' })
    expect(r.errors[0]).toMatchObject({ path: 'body' })
    expect(r.errors[0].message).toMatch(/bodyHtml/)
  })
})

describe('confirm for destructive tools', () => {
  it('delete_unit without confirm lists what would be deleted and changes nothing', async () => {
    const { unitId, lessonId } = await makeValidLesson()
    await makeLesson(unitId, 'Second lesson')
    for (const args of [{ unitId }, { unitId, confirm: false }]) {
      const r = await ok('delete_unit', args)
      expect(r.deleted).toBe(false)
      expect(r.wouldDelete).toMatchObject({ unit: { id: unitId, title: 'Keys and relationships' }, lessonCount: 2 })
      expect(r.wouldDelete.lessons.map((l: { title: string }) => l.title)).toEqual(['Set the primary key', 'Second lesson'])
      expect(r.message).toMatch(/confirm: true/)
    }
    expect(await exists(`content/units/${unitId}/lessons/${lessonId}.json`)).toBe(true)
    const done = await ok('delete_unit', { unitId, confirm: true })
    expect(done).toMatchObject({ deleted: true, unitId, deletedLessons: ['second-lesson', 'set-the-primary-key'] })
    expect(await exists(`content/units/${unitId}`)).toBe(false)
  })

  it('delete_lesson without confirm says what would be deleted; with confirm it deletes', async () => {
    const { lessonId } = await makeValidLesson()
    const r = await ok('delete_lesson', { lessonId })
    expect(r).toMatchObject({ deleted: false, wouldDelete: { lesson: { id: lessonId, title: 'Set the primary key', status: 'draft' } } })
    expect(await exists(`content/units/keys-and-relationships/lessons/${lessonId}.json`)).toBe(true)
    expect(await ok('delete_lesson', { lessonId, confirm: true })).toMatchObject({ deleted: true, lessonId })
    expect(await exists(`content/units/keys-and-relationships/lessons/${lessonId}.json`)).toBe(false)
  })
})

describe('success criteria', () => {
  it('a bad check is refused with a path into the criteria list and nothing is saved', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const { errors } = await bad('set_success_criteria', { lessonId: l.lessonId, criteria: [
      { text: 'Price has validation text.', checks: [{ kind: 'field', table: 'tblBooks', field: 'Price', expect: { type: 'Banana' } }] },
    ] })
    expect(errors.some(e => e.path.startsWith('criteria[0].checks[0]'))).toBe(true)
    const r2 = await bad('set_success_criteria', { lessonId: l.lessonId, criteria: [{ text: 'x', checks: [{ kind: 'magic' }] }] })
    expect(r2.errors[0].path).toBe('criteria[0].checks[0].kind')
    expect(r2.errors[0].message).toMatch(/describe_check_kinds|tableExists/)
    const r3 = await bad('set_success_criteria', { lessonId: l.lessonId, criteria: [{ text: 'no checks' }] })
    expect(r3.errors[0].path).toMatch(/^criteria\[0\]/)
    expect((await ok('get_lesson', { lessonId: l.lessonId })).revision).toBe(1)
  })

  it('returns warnings and keeps self-check items; ids are generated when missing', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const r = await ok('set_success_criteria', { lessonId: l.lessonId, criteria: [
      { id: 'isbn', text: 'tblBooks has an ISBN field.', checks: [{ kind: 'field', table: 'tblBooks', field: 'ISBN', expect: { type: 'ShortText' } }] },
      { text: 'I checked my spelling.', selfCheck: true },
    ] })
    expect(r.criteria).toEqual([{ id: 'isbn', text: 'tblBooks has an ISBN field.', checks: 1 }, { id: 'i-checked-my-spelling', text: 'I checked my spelling.', selfCheck: true }])
    expect(r.warnings.join(' ')).toMatch(/criteria\[0\]\.checks\[0\].*ISBN/)
    const gl = await ok('get_lesson', { lessonId: l.lessonId })
    expect(gl.lesson.exercise.successCriteria[0].checks[0]).toMatchObject({ id: 'c1', kind: 'field' })
  })
})

describe('revisions', () => {
  it('a stale expectedRevision is refused with path "revision", telling the client to read it again', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const { errors } = await bad('update_lesson', { lessonId: l.lessonId, title: 'New', expectedRevision: 7 })
    expect(errors[0].path).toBe('revision')
    expect(errors[0].message).toMatch(/get_lesson/)
    const r2 = await bad('set_success_criteria', { lessonId: l.lessonId, criteria: [], expectedRevision: 0 })
    expect(r2.errors[0].path).toBe('revision')
    const r3 = await bad('update_unit', { unitId: u.unitId, title: 'New', expectedRevision: 9 })
    expect(r3.errors[0].path).toBe('revision')
    expect(r3.errors[0].message).toMatch(/get_unit/)
    expect((await ok('get_lesson', { lessonId: l.lessonId })).lesson.title).toBe('Set the primary key')
    // Other errors never invite a blind retry.
    const other = await bad('get_lesson', { lessonId: 'nope' })
    expect(other.errors[0].message).not.toMatch(/retry|try again/i)
  })
})

describe('lesson text', () => {
  it('removed content is returned as warnings and the sanitised text is saved', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const input = '<p onclick="steal()">Hello <b>there</b></p><script>alert(1)</script><div class="dialog">x</div>'
    const expected = sanitizeLessonHtml(input, { window: testWindow() })
    const r = await ok('update_lesson', { lessonId: l.lessonId, bodyHtml: input })
    expect(r.warnings).toEqual(expected.removed)
    expect(r.warnings).toEqual(expect.arrayContaining(['onclick attribute', '<script> element']))
    expect(r.warnings.some((w: string) => w.includes('<b>'))).toBe(true)
    expect(r.warnings.some((w: string) => w.includes('dialog'))).toBe(true)
    const gl = await ok('get_lesson', { lessonId: l.lessonId })
    expect(gl.lesson.bodyHtml).toBe(expected.html)
    expect(gl.lesson.bodyHtml).toMatch(/^<p>Hello (<strong>)?there(<\/strong>)?<\/p><div>x<\/div>$/)
    const file = await fsp.readFile(path.join(root, `content/units/${u.unitId}/lessons/${l.lessonId}.json`), 'utf8')
    expect(file).not.toMatch(/script|onclick/)
    // create_lesson does the same.
    const c = await ok('create_lesson', { unitId: u.unitId, title: 'Another', bodyHtml: '<p style="color:red">Hi</p>' })
    expect(c.warnings).toEqual(['style attribute'])
  })

  it('text the sanitiser cannot clean is refused with its message and nothing is saved', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const deep = '<div>'.repeat(SANITIZE_LIMITS.maxDepth + 5) + 'x'
    const { errors } = await bad('update_lesson', { lessonId: l.lessonId, bodyHtml: deep })
    expect(errors[0].path).toBe('bodyHtml')
    const expected = sanitizeLessonHtml(deep, { window: testWindow() }).error
    expect(expected).toBeDefined()
    expect(errors[0].message).toBe(expected)
    const tooLong = 'a'.repeat(SANITIZE_LIMITS.maxChars + 1)
    const r2 = await bad('update_lesson', { lessonId: l.lessonId, bodyHtml: tooLong })
    expect(r2.errors[0].path).toBe('bodyHtml')
    expect(r2.errors[0].message).toContain(SANITIZE_LIMITS.maxChars.toLocaleString('en-GB'))
    const r3 = await bad('create_lesson', { unitId: u.unitId, title: 'Deep', bodyHtml: deep })
    expect(r3.errors[0].path).toBe('bodyHtml')
    expect((await ok('get_lesson', { lessonId: l.lessonId })).revision).toBe(1)
    expect((await ok('get_unit', { unitId: u.unitId })).lessons).toHaveLength(1)
  })

  it('set_walkthrough saves a walkthrough (also on a published lesson), refuses a bad one with paths, and [] removes it', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const r = await ok('set_walkthrough', { lessonId: l.lessonId, steps: SAMPLE_WALKTHROUGH, expectedRevision: 1 })
    expect(r).toMatchObject({ lessonId: l.lessonId, revision: 2, stepCount: SAMPLE_WALKTHROUGH.length })
    expect(r.next).toMatch(/Show me/)
    expect((await ok('get_lesson', { lessonId: l.lessonId })).lesson.walkthrough).toEqual(SAMPLE_WALKTHROUGH)

    const { errors } = await bad('set_walkthrough', {
      lessonId: l.lessonId,
      steps: [
        { id: 'a', text: 'Click it.', target: { role: 'spinbutton', name: 'X' } },
        { id: 'a', text: '<b>Click</b>' },
        { id: 'c', text: 'Type.', advance: { on: 'input' } },
      ],
    })
    expect(errors.map((e: { path: string }) => e.path)).toEqual(['steps[0].target.role', 'steps[1].id', 'steps[1].text', 'steps[2].target'])
    expect((await ok('get_lesson', { lessonId: l.lessonId })).revision).toBe(2)

    const gone = await ok('set_walkthrough', { lessonId: l.lessonId, steps: [] })
    expect(gone.stepCount).toBe(0)
    expect((await ok('get_lesson', { lessonId: l.lessonId })).lesson).not.toHaveProperty('walkthrough')
  })

  it('more than 20 hints are refused', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const { errors } = await bad('update_lesson', { lessonId: l.lessonId, hints: Array.from({ length: 21 }, (_, i) => `Hint ${i}`) })
    expect(errors[0].path).toBe('hints')
    expect(errors[0].message).toMatch(/20/)
  })

  it('duplicate titles are refused (units, and lessons in one unit)', async () => {
    const u = await makeUnit()
    let r = await bad('create_unit', { title: 'keys and Relationships ' })
    expect(r.errors[0].path).toBe('title')
    expect(r.errors[0].message).toMatch(/keys-and-relationships/)
    await makeLesson(u.unitId)
    r = await bad('create_lesson', { unitId: u.unitId, title: 'SET THE PRIMARY KEY' })
    expect(r.errors[0].path).toBe('title')
  })
})

describe('images', () => {
  it('oversize, garbage and non-picture data are refused before anything is written', async () => {
    const tooBig = 'A'.repeat(Math.ceil((1024 * 1024) / 3) * 4 + 8192)
    let r = await bad('add_image', { filename: 'big.png', dataBase64: tooBig, alt: 'Big' })
    expect(r.errors[0].path).toBe('dataBase64')
    expect(r.errors[0].message).toMatch(/1 MB/)
    r = await bad('add_image', { filename: 'x.png', dataBase64: '!!not base64!!', alt: 'x' })
    expect(r.errors[0].path).toBe('dataBase64')
    expect(r.errors[0].message).toMatch(/base64/)
    r = await bad('add_image', { filename: 'x.png', dataBase64: Buffer.from('<svg onload=alert(1)>').toString('base64'), alt: 'x' })
    expect(r.errors[0].path).toBe('dataBase64')
    r = await bad('add_image', { filename: 'x.png', dataBase64: PNG_B64, alt: '' })
    expect(r.errors[0].path).toBe('alt')
    expect(await exists('public')).toBe(false)
  })

  it('accepts a data: URL prefix and escapes the alt text', async () => {
    const r = await ok('add_image', { filename: 'k.png', dataBase64: 'data:image/png;base64,' + PNG_B64, alt: 'a <b> & "c"' })
    expect(r.html).not.toContain('<b>')
    expect(r.html).toMatch(/^<img src="lesson-assets\/[0-9a-f]{8}-k\.png" alt="[^"]*">$/)
  })
})

describe('example solution', () => {
  it('more than 5000 rows are refused', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const ex = fullLibrary()
    const rows = Array.from({ length: 5001 }, (_, i) => ({ BookID: i + 1 }))
    const { errors } = await bad('set_example_solution', { lessonId: l.lessonId, model: ex.model, data: { tblBooks: rows } })
    expect(errors[0].path).toBe('data')
    expect(errors[0].message).toMatch(/5000|5,000/)
  })

  it('a model that is not a database is refused with paths', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    const { errors } = await bad('set_example_solution', { lessonId: l.lessonId, model: { tables: [] }, data: {} })
    expect(errors.some(e => e.path.startsWith('model.'))).toBe(true)
  })
})

describe('publishing', () => {
  it('publish is refused with the validation report while validation fails', async () => {
    const u = await makeUnit()
    const l = await makeLesson(u.unitId)
    await ok('set_exercise_start', { lessonId: l.lessonId, ...KEY_START })
    await ok('set_success_criteria', { lessonId: l.lessonId, criteria: KEY_CRITERIA })
    const r = await bad('publish_lesson', { lessonId: l.lessonId })
    expect(r.data.report.ok).toBe(false)
    expect(r.data.report.problems.join(' ')).toMatch(/no model answer/)
    expect(r.data.status).toBe('draft')
    expect((await ok('get_lesson', { lessonId: l.lessonId })).status).toBe('draft')
  })

  it('a lesson with no text cannot be published', async () => {
    const { lessonId } = await makeValidLesson()
    for (const body of ['', '<p> </p>', '<p><br></p>']) {
      await ok('update_lesson', { lessonId, bodyHtml: body, allowEmpty: true })
      const { errors } = await bad('publish_lesson', { lessonId })
      expect(errors[0]).toEqual({ path: 'bodyHtml', message: 'Add the lesson text first.' })
      // The full report comes back too.
      const pr = await call('publish_lesson', { lessonId })
      expect(pr.data.report.problems[0]).toBe('Add the lesson text first.')
      expect(pr.data.report.atStart.length).toBe(1)
      const v = await ok('validate_lesson', { lessonId })
      expect(v.report.ok).toBe(false)
      expect(v.report.problems).toContain('Add the lesson text first.')
    }
    // A picture alone is enough.
    const img = await ok('add_image', { filename: 'k.png', dataBase64: PNG_B64, alt: 'Key' })
    await ok('update_lesson', { lessonId, bodyHtml: img.html })
    expect((await ok('publish_lesson', { lessonId })).status).toBe('published')
  })

  it('a published lesson: exercise edits that break validation are refused, valid ones and text edits accepted', async () => {
    const { lessonId } = await makeValidLesson()
    await ok('publish_lesson', { lessonId })
    const before = await ok('get_lesson', { lessonId })

    const r = await bad('set_success_criteria', { lessonId, criteria: [{ text: 'There is a books table.', checks: [{ kind: 'tableExists', table: 'tblBooks' }] }] })
    expect(r.data.report.ok).toBe(false)
    expect(r.data.report.problems.join(' ')).toMatch(/already passes/)
    expect(r.errors[0].message).toMatch(/published/)
    const r2 = await bad('set_exercise_start', { lessonId, scenario: 'library', relationships: true })
    expect(r2.data.report.ok).toBe(false)
    const ex = fullLibrary()
    const noKeys = structuredClone(ex)
    for (const t of noKeys.model.tables) if (t.name === 'tblLoans') t.primaryKey = []
    const r3 = await bad('set_example_solution', { lessonId, model: noKeys.model, data: noKeys.data })
    expect(r3.data.report.ok).toBe(false)
    const after = await ok('get_lesson', { lessonId })
    expect(after.revision).toBe(before.revision)
    expect(after.lesson.exercise).toEqual(before.lesson.exercise)

    const good = await ok('set_success_criteria', { lessonId, criteria: [...KEY_CRITERIA, { text: 'I can say why.', selfCheck: true }] })
    expect(good.status).toBe('published')
    const t = await ok('update_lesson', { lessonId, title: 'Choose the primary key' })
    expect(t).toMatchObject({ status: 'published', title: 'Choose the primary key' })
    const un = await ok('unpublish_lesson', { lessonId })
    expect(un.status).toBe('draft')
  })

  it('publish_unit warns when no lesson is published; unpublish_unit makes it a draft', async () => {
    const u = await makeUnit()
    const p = await ok('publish_unit', { unitId: u.unitId })
    expect(p.status).toBe('published')
    expect(p.warnings.join(' ')).toMatch(/no published lessons/)
    expect((await ok('unpublish_unit', { unitId: u.unitId })).status).toBe('draft')
  })
})

describe('reordering', () => {
  it('reorder_units needs the full list: missing, unknown and duplicate ids are refused', async () => {
    const a = await makeUnit('A unit')
    const b = await makeUnit('B unit')
    const c = await makeUnit('C unit')
    let r = await bad('reorder_units', { unitIds: [a.unitId, b.unitId] })
    expect(r.errors[0].message).toMatch(/c-unit/)
    r = await bad('reorder_units', { unitIds: [a.unitId, b.unitId, c.unitId, 'zzz'] })
    expect(r.errors.some(e => e.message.includes('zzz'))).toBe(true)
    r = await bad('reorder_units', { unitIds: [a.unitId, b.unitId, b.unitId, c.unitId] })
    expect(r.errors.some(e => /more than once/.test(e.message))).toBe(true)
    r = await bad('reorder_units', { unitIds: [a.unitId, '../x', b.unitId, c.unitId] })
    expect(r.errors[0].path).toBe('unitIds[1]')
    const done = await ok('reorder_units', { unitIds: [c.unitId, a.unitId, b.unitId] })
    expect(done.units.map((u: { id: string }) => u.id)).toEqual(['c-unit', 'a-unit', 'b-unit'])
    expect((await ok('list_units')).units.map((u: { id: string }) => u.id)).toEqual(['c-unit', 'a-unit', 'b-unit'])
  })

  it('reorder_lessons needs the full list of the unit', async () => {
    const u = await makeUnit()
    const l1 = await makeLesson(u.unitId, 'One')
    const l2 = await makeLesson(u.unitId, 'Two')
    let r = await bad('reorder_lessons', { unitId: u.unitId, lessonIds: [l2.lessonId] })
    expect(r.errors[0].message).toMatch(/one/)
    r = await bad('reorder_lessons', { unitId: u.unitId, lessonIds: [l2.lessonId, l2.lessonId, l1.lessonId] })
    expect(r.errors.some(e => /more than once/.test(e.message))).toBe(true)
    const done = await ok('reorder_lessons', { unitId: u.unitId, lessonIds: [l2.lessonId, l1.lessonId] })
    expect(done.lessons.map((l: { id: string }) => l.id)).toEqual(['two', 'one'])
    expect((await ok('get_unit', { unitId: u.unitId })).lessons.map((l: { id: string; order: number }) => [l.id, l.order])).toEqual([['two', 1], ['one', 2]])
  })
})

describe('guide and prompt', () => {
  it('the guide resource is markdown generated from the same data, mentioning every tool', async () => {
    const { resources } = await client.listResources()
    expect(resources.map(r => r.uri)).toContain('guide://authoring')
    const res = await client.readResource({ uri: 'guide://authoring' })
    const guide = (res.contents[0] as { text: string; mimeType?: string })
    expect(guide.mimeType).toBe('text/markdown')
    const text = guide.text
    // Every tool is explained in the hand-written part, not only in the generated reference.
    const prose = text.split('## Tool reference')[0]
    for (const name of EXPECTED_TOOLS) expect(prose, name).toContain(name)
    for (const k of describeCheckKinds()) expect(text, k.kind).toContain(k.kind)
    for (const s of scenarios) expect(text, s.id).toContain(s.id)
    expect(text).toContain(SANITIZE_LIMITS.maxTags.toLocaleString('en-GB'))
    expect(text).toContain(SANITIZE_LIMITS.maxChars.toLocaleString('en-GB'))
    for (const tag of ['<h2>', '<table>', '<img>', '<blockquote>', '<span>']) expect(text).toContain(tag)
    expect(text).toContain('lesson-')
    expect(text).toContain('&lt;')
    expect(text).toMatch(/commit/)
    expect(text).toMatch(/start database/)
  })

  it('every tag the guide lists is kept by the sanitiser, and <font> is not', () => {
    const win = testWindow()
    for (const tag of GUIDE_TAGS) {
      const html = tag === 'img' ? '<img src="lesson-assets/a.png" alt="a">' : tag === 'br' ? '<p>a<br>b</p>'
        : tag === 'a' ? '<a href="https://example.org">a</a>'
          : ['thead', 'tbody', 'tr', 'th', 'td', 'table'].includes(tag) ? '<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table>'
            : ['li'].includes(tag) ? '<ul><li>a</li></ul>' : `<${tag}>a</${tag}>`
      const r = sanitizeLessonHtml(html, { window: win })
      expect(r.removed, tag).toEqual([])
      expect(r.html, tag).toContain(`<${tag}`)
    }
    const font = sanitizeLessonHtml('<font>a</font>', { window: win })
    expect(font.removed.length).toBeGreaterThan(0)
    expect(font.html).not.toContain('<font')
  })

  it('the author_lesson prompt walks through the workflow', async () => {
    const { prompts } = await client.listPrompts()
    expect(prompts.map(p => p.name)).toEqual(['author_lesson'])
    const r = await client.getPrompt({ name: 'author_lesson', arguments: { unitTitle: 'Queries', learningGoal: 'Sort a query by price' } })
    const text = r.messages.map(m => (m.content as { text: string }).text).join('\n')
    expect(text).toContain('Queries')
    expect(text).toContain('Sort a query by price')
    for (const name of ['create_unit', 'create_lesson', 'set_success_criteria', 'set_example_solution', 'validate_lesson', 'publish_lesson', 'guide://authoring']) expect(text).toContain(name)
  })
})

describe('server module boundaries', () => {
  /** Every module reachable from mcp/server.ts by relative imports (static and dynamic). */
  function importGraph(entry: string): { files: string[]; packages: string[] } {
    const files = new Set<string>()
    const packages = new Set<string>()
    const todo = [entry]
    while (todo.length) {
      const file = todo.pop()!
      if (files.has(file)) continue
      files.add(file)
      const src = readFileSync(file, 'utf8')
      for (const m of src.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? m[2] ?? m[3]
        if (!spec.startsWith('.')) { packages.add(spec); continue }
        const base = path.resolve(path.dirname(file), spec.replace(/\?.*$/, ''))
        const candidates = [base, base + '.ts', base + '.tsx', path.join(base, 'index.ts')]
        const found = candidates.find(c => { try { return readFileSync(c) && /\.tsx?$/.test(c) } catch { return false } })
        if (found) todo.push(found)
      }
    }
    return { files: [...files].map(f => path.relative(REPO, f).split(path.sep).join('/')).sort(), packages: [...packages].sort() }
  }

  it('imports nothing from src/ui, src/app or React', () => {
    const g = importGraph(path.join(REPO, 'mcp/server.ts'))
    expect(g.files).toContain('mcp/tools/index.ts')
    expect(g.files).toContain('src/content/validateLesson.ts')
    for (const f of g.files) expect(f, f).not.toMatch(/^src\/(ui|app)\/|\.tsx$|^src\/main|^src\/App/)
    for (const p of g.packages) expect(p, p).not.toMatch(/^react|^react-dom|^@vitejs/)
  })
})

describe('stdio', () => {
  it('a spawned server answers raw JSON-RPC and writes nothing else to stdout', async () => {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-stdio-'))
    const tsx = path.join(REPO, 'node_modules/.bin/tsx')
    const child = spawn(tsx, ['mcp/server.ts', '--root', tmp], { cwd: REPO, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, LESSON_ROOT: '' } })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d: string) => { stdout += d })
    child.stderr.on('data', (d: string) => { stderr += d })
    const send = (msg: unknown) => child.stdin.write(JSON.stringify(msg) + '\n')
    const waitFor = async (id: number) => {
      const until = Date.now() + 30_000
      while (Date.now() < until) {
        const line = stdout.split('\n').find(l => l.trim() && (JSON.parse(l) as { id?: number }).id === id)
        if (line) return JSON.parse(line) as { id: number; result?: Data; error?: unknown }
        await new Promise(r => setTimeout(r, 25))
      }
      throw new Error(`no response ${id}; stdout=${stdout}; stderr=${stderr}`)
    }
    try {
      send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1.0.0' } } })
      const init = await waitFor(1)
      expect(init.result.serverInfo.name).toBe('access-sim-lessons')
      expect(init.result.capabilities.tools).toBeDefined()
      send({ jsonrpc: '2.0', method: 'notifications/initialized' })
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      const list = await waitFor(2)
      expect(list.result.tools).toHaveLength(EXPECTED_TOOLS.length)
      send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_units', arguments: {} } })
      const units = await waitFor(3)
      expect(units.result.structuredContent).toEqual({ units: [], unreadable: [] })
      send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'validate_lesson', arguments: { lessonId: 'nope' } } })
      const v = await waitFor(4)
      expect(v.result.isError).toBe(true)
      // A real dry run: sql.js must load in plain Node (src/engine/sql.ts's Vite `?url` import is stubbed by mcp/server.ts).
      send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'create_unit', arguments: { title: 'Queries' } } })
      expect((await waitFor(5)).result.isError).not.toBe(true)
      send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'create_lesson', arguments: { unitId: 'queries', title: 'Sci-Fi', bodyHtml: '<p>Find the Sci-Fi books.</p>' } } })
      expect((await waitFor(6)).result.isError).not.toBe(true)
      send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'set_success_criteria', arguments: { lessonId: 'sci-fi', criteria: [{ text: 'qrySciFi lists the Sci-Fi books.', checks: [{ kind: 'query', query: 'qrySciFi', referenceSql: "SELECT Title FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", orderMatters: false, columnOrderMatters: false }] }] } } })
      expect((await waitFor(7)).result.isError).not.toBe(true)
      send({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'validate_lesson', arguments: { lessonId: 'sci-fi' } } })
      const report = (await waitFor(8)).result.structuredContent.report
      expect(report.atStart.map((a: { status: string }) => a.status)).toEqual(['fail'])
      expect(report.problems.join(' ')).toMatch(/no model answer/)
      expect(report.problems.join(' ')).not.toMatch(/could not|does not run|failed/)
      await new Promise(r => setTimeout(r, 200))
      // Every byte on stdout is part of a JSON-RPC frame.
      expect(stdout.endsWith('\n')).toBe(true)
      const lines = stdout.split('\n').slice(0, -1)
      expect(lines).toHaveLength(8)
      for (const l of lines) expect(JSON.parse(l)).toMatchObject({ jsonrpc: '2.0' })
      expect(stderr).toMatch(/ready/)
    } finally {
      child.stdin.end()
      if (child.exitCode === null) {
        const exited = new Promise(r => child.once('exit', r))
        child.kill('SIGTERM')
        await Promise.race([exited, new Promise(r => setTimeout(r, 5000))])
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }
      await fsp.rm(tmp, { recursive: true, force: true })
    }
  }, 60_000)
})
