// Task 4 review fixes: runaway reference SQL in an isolated, killable check worker; unreadable content
// files; pictures that do not exist; database shapes and the start tools; oversized stdio messages;
// draining calls at stdin EOF; and the minor fixes (accidental wipes, contention, warning caps, wording).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as fsp from 'node:fs/promises'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { JSDOM } from 'jsdom'
import type { WindowLike } from 'dompurify'
import { createAuthoringServer, handlesOf, type AuthoringServerOptions } from '../../mcp/tools/index'
import { createFileStore, type ContentStore } from '../../mcp/store'
import { GUIDE_EXAMPLES, GUIDE_TAGS, authoringGuide } from '../../mcp/guide'
import { exampleShapeErrors } from '../../mcp/modelShape'
import { canRegisterHooks, nodeTooOld } from '../../mcp/hooks'
import { resolveStart } from '../../src/content/scenarios'
import { checkLesson } from '../../src/content/validateLesson'
import { sanitizeLessonHtml } from '../../src/content/sanitize'
import { validateFormDef, validateQueryDef, validateReportDef } from '../../src/content/validate'
import { AccessDb } from '../../src/engine/database'
import type { Lesson } from '../../src/content/types'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const SLOW = 1500

type Err = { path: string; message: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any

let root: string
let server: McpServer
let client: Client

async function connect(opts: Omit<AuthoringServerOptions, 'root'> = {}) {
  server = createAuthoringServer({ root, ...opts })
  const [c, s] = InMemoryTransport.createLinkedPair()
  await server.connect(s)
  client = new Client({ name: 'robustness-test', version: '1.0.0' })
  await client.connect(c)
}
beforeEach(async () => { root = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-robust-')) })
afterEach(async () => {
  await client?.close()
  await server?.close()
  await fsp.rm(root, { recursive: true, force: true })
})

async function call(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<{ isError: boolean; data: Data }> {
  const r = await client.callTool({ name, arguments: args }, undefined, signal ? { signal } : undefined)
  const text = (r.content as { text: string }[])[0].text
  expect(JSON.parse(text)).toEqual(r.structuredContent)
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
  return { errors: r.data.errors, data: r.data }
}

function fullLibrary() {
  const r = resolveStart({ scenario: 'library', relationships: true })
  if (!r.ok) throw new Error('library')
  return r.value
}
const KEY_START = { scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] }
const KEY_CRITERIA = [{ text: 'tblLoans has LoanID as its primary key.', checks: [{ kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] }]

async function validLesson(title = 'Set the primary key') {
  const u = (await ok('list_units')).units.find((x: { id: string }) => x.id === 'keys') ?? await ok('create_unit', { title: 'Keys' })
  const unitId = u.unitId ?? u.id
  const l = await ok('create_lesson', { unitId, title, bodyHtml: '<p>Set the key.</p>' })
  await ok('set_exercise_start', { lessonId: l.lessonId, ...KEY_START })
  await ok('set_success_criteria', { lessonId: l.lessonId, criteria: KEY_CRITERIA })
  const ex = fullLibrary()
  await ok('set_example_solution', { lessonId: l.lessonId, model: ex.model, data: ex.data })
  return { unitId: unitId as string, lessonId: l.lessonId as string }
}

/** A lesson whose only check is a query with this reference SQL. */
async function sqlLesson(sql: string, title: string) {
  const u = (await ok('list_units')).units[0] ?? await ok('create_unit', { title: 'Queries' })
  const l = await ok('create_lesson', { unitId: u.unitId ?? u.id, title, bodyHtml: '<p>Make the query.</p>' })
  await ok('set_success_criteria', { lessonId: l.lessonId, criteria: [{ id: 'right-rows', text: 'qryX lists the right rows.', checks: [{ kind: 'query', query: 'qryX', referenceSql: sql, orderMatters: false, columnOrderMatters: false }] }] })
  return l.lessonId as string
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
async function waitDead(pid: number) {
  const until = Date.now() + 5000
  while (alive(pid) && Date.now() < until) await new Promise(r => setTimeout(r, 25))
  return !alive(pid)
}

const RUNAWAY = {
  recursive: 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT x FROM c',
  cartesian: 'SELECT COUNT(*) FROM tblBooks a, tblBooks b, tblBooks c, tblBooks d, tblBooks e, tblBooks f, tblBooks g, tblBooks h',
  randomblob: 'SELECT length(randomblob(1000000000)) AS n FROM tblBooks',
}

describe('IMPORTANT 1: lesson checks run in an isolated, killable worker', () => {
  for (const [name, sql] of Object.entries(RUNAWAY)) {
    it(`runaway reference SQL (${name}) is stopped, the server stays responsive, and the worker restarts`, async () => {
      await connect({ checkTimeoutMs: SLOW })
      const lessonId = await sqlLesson(sql, `Runaway ${name}`)
      const started = Date.now()
      const pending = call('validate_lesson', { lessonId })
      // The server answers other calls while the check runs.
      await new Promise(r => setTimeout(r, 300))
      const t0 = Date.now()
      const list = await ok('list_units')
      expect(Date.now() - t0).toBeLessThan(1000)
      expect(list.units).toHaveLength(1)
      const pid = handlesOf(server)!.checker.pid()
      expect(pid).toBeDefined()
      const r = await pending
      expect(Date.now() - started).toBeLessThan(SLOW + 15_000)
      expect(r.isError).toBe(true)
      expect(r.data.errors[0].path).toBe('checks')
      expect(r.data.errors[0].message).toMatch(/was stopped|stopped unexpectedly/)
      expect(r.data.errors[0].message).toMatch(/criterion "right-rows", check 1/)
      expect(r.data.errors[0].message).toMatch(/Simplify the reference SQL/)
      expect(await waitDead(pid!)).toBe(true)
      expect(await ok('list_units')).toBeDefined()
      // A normal lesson validates afterwards (in a new worker).
      const good = await validLesson()
      const v = await ok('validate_lesson', { lessonId: good.lessonId })
      expect(v.report.ok).toBe(true)
      expect(handlesOf(server)!.checker.starts()).toBe(2)
    }, 60_000)
  }

  it('the timeout message names the limit', async () => {
    await connect({ checkTimeoutMs: SLOW })
    const lessonId = await sqlLesson(RUNAWAY.cartesian, 'Cartesian')
    const { errors } = await bad('validate_lesson', { lessonId })
    expect(errors[0].message).toBe('Checking this lesson took too long (more than 1.5 s) and was stopped. It was running criterion "right-rows", check 1. A reference query probably never finishes (recursive WITH, a cross join of many tables, randomblob). Simplify the reference SQL.')
  }, 60_000)

  it('publish_lesson and get_unit validate:true are protected too', async () => {
    await connect({ checkTimeoutMs: SLOW })
    const lessonId = await sqlLesson(RUNAWAY.cartesian, 'Cartesian')
    expect((await bad('publish_lesson', { lessonId })).errors[0].path).toBe('checks')
    const gu = await ok('get_unit', { unitId: 'queries', validate: true })
    expect(gu.lessons[0]).toMatchObject({ validation: 'could not check' })
    expect(gu.lessons[0].reason).toMatch(/was stopped/)
  }, 60_000)

  it('the report for a normal lesson is identical to the in-process checkLesson result', async () => {
    await connect()
    const { lessonId } = await validLesson()
    const v = await ok('validate_lesson', { lessonId })
    const lesson = (await ok('get_lesson', { lessonId })).lesson as Lesson
    expect(v.report).toEqual(await checkLesson(lesson, { unitTitle: 'Keys' }))
    // A failing one too.
    const l2 = await sqlLesson("SELECT Title FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", 'Sci-Fi')
    const v2 = await ok('validate_lesson', { lessonId: l2 })
    const lesson2 = (await ok('get_lesson', { lessonId: l2 })).lesson as Lesson
    expect(v2.report).toEqual(await checkLesson(lesson2, { unitTitle: 'Keys' }))
  }, 60_000)

  it('parallel validations queue in one worker and each gets its own report', async () => {
    await connect()
    const a = await validLesson('Lesson A')
    const b = await sqlLesson("SELECT Title FROM tblBooks WHERE Genre = 'Sci-Fi' COLLATE NOCASE", 'Lesson B')
    const results = await Promise.all([a.lessonId, b, a.lessonId, b].map(lessonId => ok('validate_lesson', { lessonId })))
    expect(results.map(r => r.lessonId)).toEqual([a.lessonId, b, a.lessonId, b])
    expect(results.map(r => r.report.ok)).toEqual([true, false, true, false])
    expect(results[0].report).toEqual(results[2].report)
    expect(results[1].report).toEqual(results[3].report)
    expect(handlesOf(server)!.checker.starts()).toBe(1)
  }, 60_000)

  it('a cancelled call stops its check; closing the server leaves no worker behind', async () => {
    await connect({ checkTimeoutMs: 30_000 })
    const lessonId = await sqlLesson(RUNAWAY.cartesian, 'Cartesian')
    const ac = new AbortController()
    const pending = call('validate_lesson', { lessonId }, ac.signal)
    const until = Date.now() + 15_000
    while (!handlesOf(server)!.checker.pid() && Date.now() < until) await new Promise(r => setTimeout(r, 25))
    const pid = handlesOf(server)!.checker.pid()!
    await new Promise(r => setTimeout(r, 1500))
    ac.abort()
    await expect(pending).rejects.toThrow()
    expect(await waitDead(pid)).toBe(true)
    // Next job gets a new worker; closing the server kills it.
    const good = await validLesson()
    expect((await ok('validate_lesson', { lessonId: good.lessonId })).report.ok).toBe(true)
    const pid2 = handlesOf(server)!.checker.pid()!
    expect(pid2).not.toBe(pid)
    await client.close()
    await server.close()
    expect(await waitDead(pid2)).toBe(true)
  }, 60_000)
})

describe('IMPORTANT 2: unreadable content files', () => {
  const CONFLICT = '<<<<<<< HEAD\n{ "id": "broken" }\n=======\n{ "id": "broken", "title": "x" }\n>>>>>>> other\n'

  it('are listed, named in errors, never overwritten, and counted by the delete preview', async () => {
    await connect()
    const { unitId } = await validLesson()
    const brokenFile = path.join(root, `content/units/${unitId}/lessons/broken.json`)
    await fsp.writeFile(brokenFile, CONFLICT)

    const gl = await bad('get_lesson', { lessonId: 'broken' })
    expect(gl.errors[0].message).toBe(`A file with this name already exists but can't be read: content/units/${unitId}/lessons/broken.json. Fix or delete it first (it may contain a git merge conflict).`)
    const gu = await ok('get_unit', { unitId })
    expect(gu.unreadable).toEqual([{ file: 'lessons/broken.json', reason: 'This file is not valid JSON, so it was skipped.' }])
    expect(JSON.stringify(gu.unreadable)).not.toContain('<<<<')
    const lu = await ok('list_units')
    expect(lu.unreadable).toEqual([{ file: `${unitId}/lessons/broken.json`, reason: 'This file is not valid JSON, so it was skipped.' }])

    // Creating a lesson whose id would be that file is refused; the file is untouched.
    const c = await bad('create_lesson', { unitId, title: 'Broken' })
    expect(c.errors[0].path).toBe('title')
    expect(c.errors[0].message).toMatch(/can't be read: content\/units\/keys\/lessons\/broken\.json/)
    for (const name of ['update_lesson', 'set_success_criteria', 'publish_lesson', 'delete_lesson']) {
      const args: Record<string, unknown> = { lessonId: 'broken', title: 'X', criteria: [], confirm: true }
      if (name !== 'update_lesson') delete args.title
      if (name !== 'set_success_criteria') delete args.criteria
      if (name !== 'delete_lesson') delete args.confirm
      expect((await bad(name, args)).errors[0].message, name).toMatch(/can't be read/)
    }
    expect(await fsp.readFile(brokenFile, 'utf8')).toBe(CONFLICT)

    // The preview counts what confirm deletes.
    const preview = await ok('delete_unit', { unitId })
    expect(preview.wouldDelete.unreadable).toEqual([{ file: 'lessons/broken.json', reason: 'This file is not valid JSON, so it was skipped.' }])
    const deleted = await ok('delete_unit', { unitId, confirm: true })
    expect(deleted.deletedLessons.length).toBe(preview.wouldDelete.lessonCount)
    expect(preview.wouldDelete.lessonCount).toBe(2)
  }, 60_000)

  it('a unit folder that cannot be read blocks a unit with the same id and is named', async () => {
    await connect()
    await fsp.mkdir(path.join(root, 'content/units/queries'), { recursive: true })
    await fsp.writeFile(path.join(root, 'content/units/queries/unit.json'), CONFLICT)
    const r = await bad('create_unit', { title: 'Queries' })
    expect(r.errors[0]).toMatchObject({ path: 'title' })
    expect(r.errors[0].message).toMatch(/can't be read: content\/units\/queries/)
    expect((await bad('get_unit', { unitId: 'queries' })).errors[0].message).toMatch(/can't be read/)
    expect(await fsp.readFile(path.join(root, 'content/units/queries/unit.json'), 'utf8')).toBe(CONFLICT)
  })

  it('store.idsOnDisk lists ids from names only, readable or not', async () => {
    await fsp.mkdir(path.join(root, 'content/units/keys/lessons'), { recursive: true })
    await fsp.writeFile(path.join(root, 'content/units/keys/unit.json'), CONFLICT)
    await fsp.writeFile(path.join(root, 'content/units/keys/lessons/broken.json'), CONFLICT)
    await fsp.writeFile(path.join(root, 'content/units/keys/lessons/Not An Id.json'), '{}')
    await fsp.writeFile(path.join(root, 'content/units/stray.txt'), 'x')
    const store = createFileStore(root)
    expect(await store.idsOnDisk()).toEqual({ units: ['keys'], lessons: [{ id: 'broken', unitId: 'keys' }] })
    expect(await createFileStore(path.join(root, 'missing')).idsOnDisk()).toEqual({ units: [], lessons: [] })
  })

  it('new lesson ids come from file names, so an unreadable file is never reused', async () => {
    await connect()
    const { unitId } = await validLesson()
    await fsp.writeFile(path.join(root, `content/units/${unitId}/lessons/intro.json`), CONFLICT)
    expect((await bad('create_lesson', { unitId, title: 'Intro' })).errors[0].path).toBe('title')
    const other = await ok('create_unit', { title: 'Other' })
    const l = await ok('create_lesson', { unitId: other.unitId, title: 'Intro 2' })
    expect(l.lessonId).toBe('intro-2')
  })
})

describe('IMPORTANT 3: pictures that do not exist', () => {
  it('warn on edit, block publishing, pass once the picture exists, and are caught if deleted later', async () => {
    await connect()
    const { lessonId } = await validLesson()
    const up = await ok('update_lesson', { lessonId, bodyHtml: '<p>Look:</p><img src="lesson-assets/design-view.png" alt="Design view">' })
    expect(up.warnings).toEqual(['The image lesson-assets/design-view.png does not exist. Add it with add_image and use the returned html.'])
    const p = await bad('publish_lesson', { lessonId })
    expect(p.errors).toContainEqual({ path: 'bodyHtml', message: 'The image lesson-assets/design-view.png does not exist. Add it with add_image and use the returned html.' })
    expect(p.data.report.problems[0]).toMatch(/design-view\.png does not exist/)
    const img = await ok('add_image', { filename: 'design-view.png', dataBase64: PNG_B64, alt: 'Design view' })
    const up2 = await ok('update_lesson', { lessonId, bodyHtml: `<p>Look:</p>${img.html}` })
    expect(up2.warnings).toEqual([])
    expect((await ok('validate_lesson', { lessonId })).report.ok).toBe(true)
    expect((await ok('publish_lesson', { lessonId })).status).toBe('published')
    await fsp.rm(path.join(root, 'public', img.url))
    const v = await ok('validate_lesson', { lessonId })
    expect(v.report.ok).toBe(false)
    expect(v.report.problems, JSON.stringify(v.report.problems)).toContain(`The image ${img.url} does not exist. Add it with add_image and use the returned html.`)
    // A published lesson's exercise edit is gated on it too.
    const e = await bad('set_success_criteria', { lessonId, criteria: KEY_CRITERIA })
    expect(e.data.report.problems.join(' ')).toMatch(/does not exist/)
  }, 60_000)
})

describe('IMPORTANT 4: database shapes and the start tools', () => {
  it('get_scenario returns the resolved model and sample rows', async () => {
    await connect()
    const r = await ok('get_scenario', { scenario: 'library', withoutKeys: ['tblLoans'] })
    const loans = r.model.tables.find((t: { name: string }) => t.name === 'tblLoans')
    expect(loans.primaryKey).toEqual([])
    expect(loans.fields[0]).toMatchObject({ name: 'LoanID', type: 'AutoNumber' })
    expect(r.data.tblBooks).toHaveLength(5)
    expect(r.rowCounts.tblBooks).toBe(40)
    expect(r.complete).toBe(false)
    expect((await ok('get_scenario', { scenario: 'library', includeData: true })).data.tblBooks).toHaveLength(40)
    expect((await bad('get_scenario', { scenario: 'nope' })).errors[0].path).toBe('scenario')
  })

  it('get_start_workspace gives the lesson start, which works as the base of a model answer', async () => {
    await connect()
    const u = await ok('create_unit', { title: 'Keys' })
    const l = await ok('create_lesson', { unitId: u.unitId, title: 'Set the key', bodyHtml: '<p>Set it.</p>' })
    await ok('set_exercise_start', { lessonId: l.lessonId, ...KEY_START })
    await ok('set_success_criteria', { lessonId: l.lessonId, criteria: KEY_CRITERIA })
    const ws = await ok('get_start_workspace', { lessonId: l.lessonId, includeData: true })
    expect(ws.howToUse).toMatch(/set_example_solution/)
    expect(ws.complete).toBe(true)
    const loans = ws.model.tables.find((t: { name: string }) => t.name === 'tblLoans')
    loans.primaryKey = ['LoanID']
    await ok('set_example_solution', { lessonId: l.lessonId, model: ws.model, data: ws.data })
    expect((await ok('validate_lesson', { lessonId: l.lessonId })).report.ok).toBe(true)
    expect((await ok('get_start_workspace', { lessonId: l.lessonId })).data.tblLoans).toHaveLength(50)
  }, 60_000)

  it('a malformed model answer is refused at set time with a precise path', async () => {
    await connect()
    const u = await ok('create_unit', { title: 'Keys' })
    const l = await ok('create_lesson', { unitId: u.unitId, title: 'Set the key' })
    const ex = fullLibrary()
    const cases: [(m: Data, d: Data) => void, string, RegExp][] = [
      [(m) => { m.tables[2].fields = ['LoanID'] }, 'model.tables[2].fields[0]', /^Expected an object with name and type, got a string\.$/],
      [(m) => { delete m.tables[0].primaryKey }, 'model.tables[0].primaryKey', /^Expected a list of field names\.$/],
      [(m) => { m.tables[0].fields[1].type = 'Text' }, 'model.tables[0].fields[1].type', /Unknown field type "Text"/],
      [(m) => { m.tables[0].primaryKey = ['Nope'] }, 'model.tables[0].primaryKey[0]', /"Nope" is not a field/],
      [(m) => { m.relationships[0].enforceIntegrity = 'yes' }, 'model.relationships[0].enforceIntegrity', /true or false/],
      [(_m, d) => { d.tblGhosts = [{ a: 1 }] }, 'data.tblGhosts', /not a table in the model/],
      [(m) => { m.queries = [{ name: 'q' }] }, 'model.queries[0]', /./],
    ]
    for (const [breakIt, p, msg] of cases) {
      const m = structuredClone(ex.model) as Data
      const d = structuredClone(ex.data) as Data
      breakIt(m, d)
      const { errors } = await bad('set_example_solution', { lessonId: l.lessonId, model: m, data: d })
      const e = errors.find(x => x.path === p || x.path.startsWith(p + '.'))
      expect(e, `${p}: ${JSON.stringify(errors)}`).toBeDefined()
      expect(e!.message).toMatch(msg)
    }
    expect((await ok('get_lesson', { lessonId: l.lessonId })).revision).toBe(1)
  })

  it('validate_lesson never shows a raw JavaScript error for a stored model answer it cannot read', async () => {
    await connect()
    const { unitId, lessonId } = await validLesson()
    const file = path.join(root, `content/units/${unitId}/lessons/${lessonId}.json`)
    const json = JSON.parse(await fsp.readFile(file, 'utf8'))
    json.exercise.example.model.tables[2].fields = ['LoanID']
    await fsp.writeFile(file, JSON.stringify(json, null, 2))
    const v = await ok('validate_lesson', { lessonId })
    expect(v.report.ok).toBe(false)
    expect(v.report.problems, JSON.stringify(v.report.problems)).toContain('The model answer could not be read: model.tables[2].fields[0]: Expected an object with name and type, got a string (and 1 more). Send it again with set_example_solution.')
    for (const p of v.report.problems) expect(p).not.toMatch(/TypeError|Cannot read propert|reading '/)
  }, 60_000)

  it('the guide shows each shape with examples that parse and are valid', () => {
    const guide = authoringGuide([])
    for (const block of guide.matchAll(/```json\n([\s\S]*?)\n```/g)) expect(() => JSON.parse(block[1])).not.toThrow()
    for (const key of ['table', 'relationship', 'query', 'form', 'report', 'example'] as const) {
      expect(guide).toContain(JSON.stringify(GUIDE_EXAMPLES[key], null, 2))
    }
    expect(guide).toContain('## Database shapes')
    expect(guide).not.toMatch(/describe_check_kinds' query examples/)
    expect(validateQueryDef(GUIDE_EXAMPLES.query)).toEqual([])
    expect(validateFormDef(GUIDE_EXAMPLES.form)).toEqual([])
    expect(validateReportDef(GUIDE_EXAMPLES.report)).toEqual([])
    const start = resolveStart({ scenario: 'library', relationships: true, savedQueries: [GUIDE_EXAMPLES.query], forms: [GUIDE_EXAMPLES.form], reports: [GUIDE_EXAMPLES.report] })
    expect(start.ok, JSON.stringify(start)).toBe(true)
    const { model, data } = GUIDE_EXAMPLES.example
    expect(exampleShapeErrors(model, data)).toEqual([])
  })

  it('the tiny set_example_solution example builds a database', async () => {
    const { model, data } = GUIDE_EXAMPLES.example
    const db = await AccessDb.create(model as never, data as never)
    expect(db.exec('SELECT COUNT(*) AS n FROM tblPets').rows[0][0]).toBe(2)
    db.close()
  })
})

/** Spawns the stdio server on `dir`; collects stdout/stderr; always cleaned up by the caller's finally. */
function spawnServer(dir: string) {
  const child = spawn(path.join(REPO, 'node_modules/.bin/tsx'), ['mcp/server.ts', '--root', dir], { cwd: REPO, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, LESSON_ROOT: '' } })
  const out = { stdout: '', stderr: '' }
  child.stdin.on('error', () => {}) // EPIPE when the server has already stopped (the oversize test)
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (d: string) => { out.stdout += d })
  child.stderr.on('data', (d: string) => { out.stderr += d })
  const exited = new Promise<number | null>(r => child.once('exit', code => r(code)))
  const kill = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await Promise.race([exited, new Promise(r => setTimeout(r, 5000))])
    }
  }
  return { child, out, exited, kill }
}
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'robust', version: '1' } } }

describe('IMPORTANT 5 and minor 10: stdio limits and EOF', () => {
  it('a message over the read limit stops the server with exit code 2 and one stderr line', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-big-'))
    const s = spawnServer(dir)
    try {
      s.child.stdin.write(JSON.stringify(INIT) + '\n')
      const huge = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'update_lesson', arguments: { lessonId: 'x', bodyHtml: 'a'.repeat(30 * 1024 * 1024) } } }) + '\n'
      s.child.stdin.write(huge)
      const code = await Promise.race([s.exited, new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 30_000))])
      expect(code).toBe(2)
      expect(s.out.stderr).toMatch(/Message larger than the limit \(16 MB\); stopping\./)
      for (const l of s.out.stdout.split('\n').filter(Boolean)) expect(JSON.parse(l).jsonrpc).toBe('2.0')
    } finally {
      await s.kill()
      await fsp.rm(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it('a message between 4 MB and the read limit gets a "request too large" reply', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-big-'))
    const s = spawnServer(dir)
    try {
      s.child.stdin.write(JSON.stringify(INIT) + '\n')
      s.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      s.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'update_lesson', arguments: { lessonId: 'x', bodyHtml: 'a'.repeat(6 * 1024 * 1024) } } }) + '\n')
      s.child.stdin.end()
      const code = await Promise.race([s.exited, new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 30_000))])
      expect(code).toBe(0)
      const replies = s.out.stdout.split('\n').filter(Boolean).map(l => JSON.parse(l))
      const r = replies.find(x => x.id === 2)
      expect(r.result.isError).toBe(true)
      expect(r.result.structuredContent.errors[0].message).toMatch(/The request is too large/)
    } finally {
      await s.kill()
      await fsp.rm(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it('at stdin EOF every running call finishes and is answered before the process exits', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-eof-'))
    // A valid lesson on disk, so validate_lesson needs the (slow-to-start) check worker.
    const store = createFileStore(dir, { window: new JSDOM('').window as unknown as WindowLike })
    await store.putUnit({ id: 'keys', title: 'Keys', order: 1, status: 'draft', revision: 0 })
    const ex = fullLibrary()
    await store.putLesson({
      id: 'set-key', unitId: 'keys', title: 'Set the key', order: 1, status: 'draft', revision: 0, bodyHtml: '<p>Set it.</p>', hints: [],
      exercise: { start: KEY_START, successCriteria: [{ id: 'k', text: 'LoanID is the key.', checks: [{ id: 'c1', kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] }], example: ex },
    } as Lesson)
    const s = spawnServer(dir)
    try {
      s.child.stdin.write([
        JSON.stringify(INIT),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'validate_lesson', arguments: { lessonId: 'set-key' } } }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_units', arguments: {} } }),
      ].join('\n') + '\n')
      s.child.stdin.end()
      const code = await Promise.race([s.exited, new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 45_000))])
      expect(code).toBe(0)
      const replies = s.out.stdout.split('\n').filter(Boolean).map(l => JSON.parse(l))
      expect(replies.map(r => r.id).sort()).toEqual([1, 2, 3])
      expect(replies.find(r => r.id === 2).result.structuredContent.report.ok).toBe(true)
      expect(s.out.stdout.endsWith('\n')).toBe(true)
    } finally {
      await s.kill()
      await fsp.rm(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('minor fixes', () => {
  it('(1) text that cleans to nothing: a warning, and an accidental wipe is refused unless allowEmpty', async () => {
    await connect()
    const u = await ok('create_unit', { title: 'Keys' })
    const c = await ok('create_lesson', { unitId: u.unitId, title: 'Scripted', bodyHtml: '<script>alert(1)</script>' })
    expect(c.warnings).toContain('The saved text is now empty (everything was removed). Send the text again.')
    const l = await ok('create_lesson', { unitId: u.unitId, title: 'Real', bodyHtml: '<p>Real text.</p>' })
    for (const body of ['<script>x()</script>', '<!-- only a comment -->', '<noscript>x</noscript>', '<img src="/lesson-assets/a.png" alt="a">', '']) {
      const r = await bad('update_lesson', { lessonId: l.lessonId, bodyHtml: body })
      expect(r.errors[0]).toEqual({ path: 'bodyHtml', message: 'This would replace the lesson text with nothing, so nothing was saved. Send the text again, or pass allowEmpty: true to empty it on purpose.' })
    }
    expect((await ok('get_lesson', { lessonId: l.lessonId })).lesson.bodyHtml).toBe('<p>Real text.</p>')
    const w = await ok('update_lesson', { lessonId: l.lessonId, bodyHtml: '<script>x()</script>', allowEmpty: true })
    expect(w.warnings).toContain('The saved text is now empty (everything was removed). Send the text again.')
    expect((await ok('get_lesson', { lessonId: l.lessonId })).lesson.bodyHtml).toBe('')
  })

  it('(6) parallel updates without expectedRevision all land; reorder reports a partial failure', async () => {
    await connect()
    const u = await ok('create_unit', { title: 'Keys' })
    const l = await ok('create_lesson', { unitId: u.unitId, title: 'One' })
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => ok('update_lesson', { lessonId: l.lessonId, hints: [`Hint ${i}`] })))
    expect(results.map(r => r.revision).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    const units = await Promise.all(Array.from({ length: 5 }, (_, i) => ok('create_unit', { title: `Unit ${i}` })))
    expect(new Set(units.map(x => x.unitId)).size).toBe(5)
  }, 60_000)

  it('(6) a reorder that fails part-way says which ids were applied', async () => {
    const real = createFileStore(root)
    let failFor = ''
    const store: ContentStore = { ...real, putLesson: (lesson, o) => (lesson.id === failFor ? Promise.resolve({ ok: false, errors: [{ path: '', message: 'The file could not be saved (EIO). Try again.' }] }) : real.putLesson(lesson, o)) }
    await connect({ store })
    const u = await ok('create_unit', { title: 'Keys' })
    for (const t of ['A', 'B', 'C']) await ok('create_lesson', { unitId: u.unitId, title: t })
    failFor = 'a'
    const r = await bad('reorder_lessons', { unitId: u.unitId, lessonIds: ['c', 'b', 'a'] })
    expect(r.data.applied).toEqual(['c'])
    expect(r.errors.at(-1)!.message).toMatch(/only partly saved: "c" now have their new place/)
  })

  it('(9) warnings are capped at 50 plus "and N more"', async () => {
    await connect()
    const u = await ok('create_unit', { title: 'Keys' })
    // 60 missing pictures: 60 warnings from the tool itself (the sanitiser now caps its own list too).
    const body = '<p>Pictures:</p>' + Array.from({ length: 60 }, (_, i) => `<img src="lesson-assets/missing-${i}.png" alt="m">`).join('')
    const r = await ok('create_lesson', { unitId: u.unitId, title: 'Many', bodyHtml: body })
    expect(r.warnings).toHaveLength(51)
    expect(r.warnings[50]).toBe('… and 10 more.')
  })

  it('(12) wording and limits: check id is optional, tags match the sanitiser, too long after cleaning', async () => {
    await connect()
    const d = await ok('describe_check_kinds')
    expect(d.commonFields.id).toMatch(/^Optional in set_success_criteria/)
    // Every tag the sanitiser keeps is listed in the guide (the other direction is in tools.test.ts).
    const win = new JSDOM('').window as unknown as WindowLike
    const candidates = ['a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr', 'video', 'audio', 'picture', 'source', 'label', 'fieldset', 'legend', 'output', 'progress', 'meter', 'dialog', 'menu']
    for (const tag of candidates) {
      const r = sanitizeLessonHtml(`<div><${tag}>x</${tag}></div>`, { window: win })
      if (!r.removed.includes(`<${tag}> element`) && r.html.includes(`<${tag}`)) expect(GUIDE_TAGS, tag).toContain(tag)
    }
    const u = await ok('create_unit', { title: 'Keys' })
    const r = await bad('create_lesson', { unitId: u.unitId, title: 'Amps', bodyHtml: '<p>' + '&'.repeat(30_000) + '</p>' })
    // Whichever limit fires first: ours after cleaning, or the sanitiser's own output limit.
    expect(r.errors[0].path).toBe('bodyHtml')
    expect(r.errors[0].message).toMatch(/^The text is too long after cleaning \(150,007 characters; the limit is 102,400\)\. Shorten it\.$|too complicated|too long/)
  })

  it('(13) Node version guard', async () => {
    expect(JSON.parse(await fsp.readFile(path.join(REPO, 'package.json'), 'utf8')).engines).toEqual({ node: '>=22.15' })
    expect(canRegisterHooks()).toBe(true)
    expect(nodeTooOld()).toBe(`This server needs Node 22.15 or newer (you have ${process.versions.node}).`)
  })
})

const hasPs = (() => { try { return Number(execFileSync('ps', ['-o', 'rss=', '-p', String(process.pid)]).toString().trim()) > 0 } catch { return false } })()

describe('round 2', () => {
  it.skipIf(!hasPs)('a reference query that eats memory is stopped at the resident-memory limit (needs ps)', async () => {
    await connect({ checkTimeoutMs: 30_000, checkMemoryMb: 400 })
    const lessonId = await sqlLesson('WITH RECURSIVE c(x, b) AS (SELECT 1, randomblob(100000) UNION ALL SELECT x+1, randomblob(100000) FROM c WHERE x < 1000000) SELECT x FROM c ORDER BY b', 'Memory hog')
    const t0 = Date.now()
    const pending = call('validate_lesson', { lessonId })
    await new Promise(r => setTimeout(r, 500))
    expect((await ok('list_units')).units).toHaveLength(1)
    const r = await pending
    expect(Date.now() - t0).toBeLessThan(15_000)
    expect(r.isError).toBe(true)
    expect(r.data.errors[0].path).toBe('checks')
    expect(r.data.errors[0].message).toMatch(/^Checking this lesson used too much memory \(more than 400 MB\) and was stopped\. It was running criterion "right-rows", check 1\./)
    expect(handlesOf(server)!.checker.lastPeakMb()).toBeLessThan(1500)
    expect(await ok('list_units')).toBeDefined()
  }, 30_000)

  it('lesson pictures must use lowercase lesson-assets/ (the sanitiser accepts any case)', async () => {
    await connect()
    const { lessonId } = await validLesson()
    const img = await ok('add_image', { filename: 'k.png', dataBase64: PNG_B64, alt: 'Key' })
    const upper = img.url.replace('lesson-assets/', 'LESSON-ASSETS/')
    const up = await ok('update_lesson', { lessonId, bodyHtml: `<p>Look</p><img src="${upper}" alt="Key">` })
    expect(up.warnings).toEqual([`The image ${upper} must start with lowercase "lesson-assets/" (web addresses are case-sensitive): use the html that add_image returned.`])
    const v = await ok('validate_lesson', { lessonId })
    expect(v.report.ok).toBe(false)
    expect(v.report.problems[0]).toMatch(/must start with lowercase/)
    const missing = await ok('update_lesson', { lessonId, bodyHtml: '<p>Look</p><img src="Lesson-Assets/nope.png" alt="x">' })
    expect(missing.warnings[0]).toMatch(/must start with lowercase/)
  }, 60_000)

  it('a worker that cannot start says so (not "too much memory")', async () => {
    await connect({ checker: { workerFile: path.join(REPO, 'tests/mcp/fixtures/brokenWorker.ts') } })
    const lessonId = await sqlLesson('SELECT Title FROM tblBooks', 'Plain')
    const { errors } = await bad('validate_lesson', { lessonId })
    expect(errors[0]).toEqual({ path: 'checks', message: 'The lesson checker could not be started (it stopped while starting, exit code 3), so the lesson was not checked. Make sure the project\'s packages are installed (npm install) and Node is 22.15 or newer, then start the server again.' })
  }, 30_000)

  it('a hung worker ends itself within ~3 s when its parent is SIGKILLed', async () => {
    const loader = pathToFileURL(path.join(path.dirname(createRequire(import.meta.url).resolve('tsx/package.json')), 'dist/loader.mjs')).href
    const parent = spawn(process.execPath, ['--import', loader, path.join(REPO, 'tests/mcp/fixtures/hungParent.ts')], { cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    parent.stdout.setEncoding('utf8')
    parent.stdout.on('data', (d: string) => { out += d })
    let workerPid: number | undefined
    try {
      const until = Date.now() + 20_000
      while (!/worker (\d+)/.test(out) && Date.now() < until) await new Promise(r => setTimeout(r, 50))
      workerPid = Number(/worker (\d+)/.exec(out)?.[1])
      expect(workerPid).toBeGreaterThan(0)
      await new Promise(r => setTimeout(r, 1500)) // the job is now stuck in sql.js
      expect(alive(workerPid)).toBe(true)
      parent.kill('SIGKILL')
      const t0 = Date.now()
      const deadline = Date.now() + 3000
      while (alive(workerPid) && Date.now() < deadline) await new Promise(r => setTimeout(r, 50))
      expect(alive(workerPid), 'worker still alive 3 s after its parent was killed').toBe(false)
      expect(Date.now() - t0).toBeLessThan(3000)
    } finally {
      if (parent.exitCode === null && parent.signalCode === null) parent.kill('SIGKILL')
      if (workerPid && alive(workerPid)) process.kill(workerPid, 'SIGKILL')
    }
  }, 40_000)
})

const HOG = 'WITH RECURSIVE c(x, b) AS (SELECT 1, randomblob(100000) UNION ALL SELECT x+1, randomblob(100000) FROM c WHERE x < 1000000) SELECT x FROM c ORDER BY b'
const MEMORY_MSG = /^Checking this lesson used too much memory \(more than 400 MB\) and was stopped\. It was running criterion "right-rows", check 1\./

describe('round 3', () => {
  it.skipIf(!hasPs)('one or two failed ps calls do not switch the memory limit off (needs ps)', async () => {
    const { residentMb } = await import('../../mcp/checker')
    let calls = 0
    const lines: string[] = []
    const measure = (pid: number) => (++calls <= 2 ? Promise.resolve(undefined) : residentMb(pid))
    // The worker's own watchdog limit is raised, so only ps polling can stop this hog.
    await connect({ checkTimeoutMs: 30_000, checkMemoryMb: 400, checker: { measure, log: l => lines.push(l), workerEnv: { LESSON_CHECK_RSS_LIMIT_MB: '100000' } } })
    const lessonId = await sqlLesson(HOG, 'Hog')
    const r = await call('validate_lesson', { lessonId })
    expect(r.data.errors[0].message).toMatch(MEMORY_MSG)
    expect(handlesOf(server)!.checker.memoryPolling()).toBe(true)
    expect(handlesOf(server)!.checker.lastPeakMb()).toBeGreaterThan(400)
    expect(calls).toBeGreaterThan(2)
    expect(lines).toEqual([])
  }, 30_000)

  it('three failed ps calls in a row switch polling off with one stderr line', async () => {
    const lines: string[] = []
    await connect({ checkTimeoutMs: 2000, checker: { measure: () => Promise.resolve(undefined), log: l => lines.push(l) } })
    const lessonId = await sqlLesson(RUNAWAY.cartesian, 'Cartesian')
    expect((await bad('validate_lesson', { lessonId })).errors[0].message).toMatch(/took too long/)
    expect(handlesOf(server)!.checker.memoryPolling()).toBe(false)
    expect(lines).toEqual(['[access-sim-lessons] Measuring the check worker\'s memory with "ps" failed 3 times in a row, so the server stopped doing it; the worker\'s own memory watchdog and the time limit still apply.'])
    expect((await bad('validate_lesson', { lessonId })).errors[0].message).toMatch(/took too long/)
    expect(lines).toHaveLength(1)
  }, 60_000)

  it('without ps, the worker\'s own watchdog still stops a memory hog with the memory message', async () => {
    await connect({ checkTimeoutMs: 30_000, checkMemoryMb: 400, checker: { measure: () => Promise.resolve(undefined), log: () => {} } })
    const lessonId = await sqlLesson(HOG, 'Hog')
    const t0 = Date.now()
    const r = await call('validate_lesson', { lessonId })
    expect(Date.now() - t0).toBeLessThan(15_000)
    expect(r.data.errors[0]).toMatchObject({ path: 'checks' })
    expect(r.data.errors[0].message).toMatch(MEMORY_MSG)
    const good = await validLesson()
    expect((await ok('validate_lesson', { lessonId: good.lessonId })).report.ok).toBe(true)
  }, 60_000)

  it('a worker that dies right after starting is replaced once, and the check succeeds', async () => {
    const marker = path.join(root, 'flaky-marker')
    await connect({ checker: { workerFile: path.join(REPO, 'tests/mcp/fixtures/flakyWorker.ts'), workerEnv: { FLAKY_MARKER: marker } } })
    const { lessonId } = await validLesson()
    const v = await ok('validate_lesson', { lessonId })
    expect(v.report.ok).toBe(true)
    expect(handlesOf(server)!.checker.starts()).toBe(2)
  }, 60_000)
})
