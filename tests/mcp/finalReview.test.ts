// Plan 5 final review fixes: one writer at a time across authoring servers on one repository (I1),
// deleted lesson and unit ids are never reused (I2), delete_unit lists everything it removes (M-c),
// and a published lesson's text cannot point at a missing picture (M-d).
// Every test works in its own temporary folder under os.tmpdir(), removed afterwards.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as fsp from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createAuthoringServer, handlesOf, type AuthoringServerOptions } from '../../mcp/tools/index'
import { createChecker, DEFAULT_CHECK_MEMORY_MB } from '../../mcp/checker'
import { createFileStore } from '../../mcp/store'
import { LOCK_FILE } from '../../mcp/fsutil'
import { resolveStart } from '../../src/content/scenarios'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any
type Call = (name: string, args?: Record<string, unknown>) => Promise<{ isError: boolean; data: Data }>

let root: string
const closers: (() => Promise<void>)[] = []

beforeEach(async () => { root = await fsp.mkdtemp(path.join(os.tmpdir(), 'access-sim-final-')) })
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close()
  await fsp.rm(root, { recursive: true, force: true })
})

/** A server on `root` (its own store, as a second process would have) and a function to call its tools. */
let lastServer: McpServer
async function connect(opts: Omit<AuthoringServerOptions, 'root'> = {}): Promise<Call> {
  const server: McpServer = createAuthoringServer({ root, ...opts })
  lastServer = server
  const [c, s] = InMemoryTransport.createLinkedPair()
  await server.connect(s)
  const client = new Client({ name: 'final-review-test', version: '1.0.0' })
  await client.connect(c)
  closers.push(async () => { await client.close(); await server.close() })
  return clientCall(client)
}

function clientCall(client: Client): Call {
  return async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args })
    return { isError: r.isError === true, data: r.structuredContent }
  }
}

const okOf = (call: Call) => async (name: string, args: Record<string, unknown> = {}): Promise<Data> => {
  const r = await call(name, args)
  if (r.isError) throw new Error(`${name} failed: ${JSON.stringify(r.data)}`)
  return r.data
}

const lockPath = () => path.join(root, 'content', LOCK_FILE)
const exists = (p: string) => fsp.lstat(p).then(() => true, () => false)

/** A pid that belonged to a process that has exited. */
function deadPid(): number {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'])
  return Number(r.stdout.toString())
}

describe('one writer at a time across servers (I1)', { timeout: 120_000 }, () => {
  it('20 concurrent update_lesson calls across two servers all land (revision 21)', async () => {
    const a = okOf(await connect())
    const b = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'One' })
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b)('update_lesson', { lessonId: l.lessonId, hints: [`Hint ${i}`] })))
    expect(results.map(r => r.revision).sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 2))
    expect((await a('get_lesson', { lessonId: l.lessonId })).revision).toBe(21)
    expect(await exists(lockPath())).toBe(false)
  })

  it('two update_lesson calls with the same expectedRevision on two servers: exactly one succeeds', async () => {
    const callA = await connect()
    const callB = await connect()
    const a = okOf(callA)
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'One' })
    for (let round = 0; round < 5; round++) {
      const rev = (await a('get_lesson', { lessonId: l.lessonId })).revision
      const rs = await Promise.all([callA, callB].map((c, i) => c('update_lesson', { lessonId: l.lessonId, hints: [`r${round}-${i}`], expectedRevision: rev })))
      expect(rs.filter(r => !r.isError)).toHaveLength(1)
      expect(rs.find(r => r.isError)!.data.errors[0].path).toBe('revision')
      expect((await a('get_lesson', { lessonId: l.lessonId })).revision).toBe(rev + 1)
    }
  })

  it('create_lesson with the same title in two units on two servers gives two different ids', async () => {
    const a = okOf(await connect())
    const b = okOf(await connect())
    const u1 = await a('create_unit', { title: 'Unit one' })
    const u2 = await a('create_unit', { title: 'Unit two' })
    for (let round = 0; round < 3; round++) {
      const [x, y] = await Promise.all([a('create_lesson', { unitId: u1.unitId, title: `Same ${round}` }), b('create_lesson', { unitId: u2.unitId, title: `Same ${round}` })])
      expect(x.lessonId).not.toBe(y.lessonId)
      expect([x.lessonId, y.lessonId].sort()).toEqual([`same-${round}`, `same-${round}-2`])
    }
    const units = await a('list_units')
    expect(units.units.map((x: { lessonCount: number }) => x.lessonCount)).toEqual([3, 3])
  })

  it('a second real process (tsx mcp/server.ts over stdio) and this one never lose an update', async () => {
    const a = okOf(await connect())
    const transport = new StdioClientTransport({
      command: path.join(REPO, 'node_modules/.bin/tsx'), args: [path.join(REPO, 'mcp/server.ts'), '--root', root], cwd: REPO, stderr: 'pipe',
      env: { ...process.env, LESSON_ROOT: '' } as Record<string, string>,
    })
    const client = new Client({ name: 'final-review-child', version: '1.0.0' })
    await client.connect(transport)
    closers.push(async () => { await client.close() })
    const b = okOf(clientCall(client))
    const u = await a('create_unit', { title: 'Keys' })
    const l = await b('create_lesson', { unitId: u.unitId, title: 'One' })
    await Promise.all(Array.from({ length: 16 }, (_, i) => (i % 2 ? a : b)('update_lesson', { lessonId: l.lessonId, hints: [`Hint ${i}`] })))
    expect((await a('get_lesson', { lessonId: l.lessonId })).revision).toBe(17)
    expect(await exists(lockPath())).toBe(false)
  })

  it('takes over a lock left by a process that has gone; the lock is removed afterwards', async () => {
    await fsp.mkdir(path.join(root, 'content'), { recursive: true })
    await fsp.writeFile(lockPath(), JSON.stringify({ pid: deadPid(), host: os.hostname(), time: new Date().toISOString(), token: 'old' }))
    const a = okOf(await connect())
    const t0 = Date.now()
    await a('create_unit', { title: 'Keys' })
    expect(Date.now() - t0).toBeLessThan(2_000)
    expect(await exists(lockPath())).toBe(false)
    expect((await fsp.readdir(path.join(root, 'content'))).filter(f => f.startsWith(LOCK_FILE))).toEqual([])
  })

  it('takes over a lock older than the stale age, even from a live process', async () => {
    await fsp.mkdir(path.join(root, 'content'), { recursive: true })
    await fsp.writeFile(lockPath(), JSON.stringify({ pid: process.pid, host: os.hostname(), time: 'long ago', token: 'old' }))
    const old = new Date(Date.now() - 120_000)
    await fsp.utimes(lockPath(), old, old)
    const a = okOf(await connect())
    await a('create_unit', { title: 'Keys' })
    expect(await exists(lockPath())).toBe(false)
  })

  it('waits for a live lock, then says another server is saving (nothing saved, the lock left alone)', async () => {
    await fsp.mkdir(path.join(root, 'content'), { recursive: true })
    const held = JSON.stringify({ pid: process.pid, host: os.hostname(), time: new Date().toISOString(), token: 'theirs' })
    await fsp.writeFile(lockPath(), held)
    const call = await connect({ store: createFileStore(root, { lock: { timeoutMs: 300 } }) })
    const t0 = Date.now()
    const r = await call('create_unit', { title: 'Keys' })
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250)
    expect(r.isError).toBe(true)
    expect(r.data.errors[0].message).toBe('Another authoring server (for example Claude Desktop and Claude Code open on the same repository) is saving a change right now, so nothing was saved. Try again in a moment.')
    expect(await fsp.readFile(lockPath(), 'utf8')).toBe(held)
    expect(await exists(path.join(root, 'content', 'units', 'keys'))).toBe(false)
    // Once it is released, the next write goes through.
    await fsp.rm(lockPath())
    expect((await call('create_unit', { title: 'Keys' })).isError).toBe(false)
  })

  it('the lock file is git-ignored', async () => {
    const r = spawnSync('git', ['check-ignore', '-q', `content/${LOCK_FILE}`], { cwd: REPO })
    expect(r.status).toBe(0)
    expect(spawnSync('git', ['check-ignore', '-q', 'content/.deleted-ids.json'], { cwd: REPO }).status).toBe(1)
  })
})

describe('deleted ids are never reused (I2)', { timeout: 60_000 }, () => {
  it('a lesson made after delete_lesson with the same title gets a new id; the result explains why', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'Choose a key' })
    expect(l.lessonId).toBe('choose-a-key')
    const d = await a('delete_lesson', { lessonId: l.lessonId, confirm: true })
    expect(d.notes).toEqual(['Pupils who worked on this lesson keep their saved progress in their browsers, but it is hidden now. The id "choose-a-key" is retired: a new lesson never gets it (the deleted ids are listed in content/.deleted-ids.json; commit that file too).'])
    expect((await a('create_lesson', { unitId: u.unitId, title: 'Choose a key' })).lessonId).toBe('choose-a-key-2')
    const file = JSON.parse(await fsp.readFile(path.join(root, 'content', '.deleted-ids.json'), 'utf8'))
    expect(file).toEqual({ units: [], lessons: ['choose-a-key'] })
  })

  it('after delete_unit neither the unit id nor its lesson ids come back, also on another server', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    await a('create_lesson', { unitId: u.unitId, title: 'One' })
    await a('create_lesson', { unitId: u.unitId, title: 'Two' })
    const d = await a('delete_unit', { unitId: u.unitId, confirm: true })
    expect(d.deletedLessons).toEqual(['one', 'two'])
    expect(d.notes[0]).toMatch(/^Pupils who worked on these lessons keep their saved progress in their browsers, but it is hidden now\. The unit and lesson ids are retired/)
    const b = okOf(await connect())
    const u2 = await b('create_unit', { title: 'Keys' })
    expect(u2.unitId).toBe('keys-2')
    expect((await b('create_lesson', { unitId: u2.unitId, title: 'One' })).lessonId).toBe('one-2')
    expect((await b('create_lesson', { unitId: u2.unitId, title: 'Two' })).lessonId).toBe('two-2')
    expect(JSON.parse(await fsp.readFile(path.join(root, 'content', '.deleted-ids.json'), 'utf8'))).toEqual({ units: ['keys'], lessons: ['one', 'two'] })
  })

  it('the store refuses to save a new lesson under a retired id (checked under the lock)', async () => {
    const store = createFileStore(root)
    await store.putUnit({ id: 'keys', title: 'Keys', order: 1, status: 'draft', revision: 0 })
    const lesson = { id: 'one', unitId: 'keys', title: 'One', order: 1, status: 'draft' as const, revision: 0, bodyHtml: '', hints: [], exercise: { start: { scenario: 'library', relationships: true }, successCriteria: [] } }
    expect((await store.putLesson(lesson)).ok).toBe(true)
    expect((await store.deleteLesson('one')).ok).toBe(true)
    const again = await store.putLesson(lesson, { expectedRevision: 0 })
    expect(again).toEqual({ ok: false, errors: [{ path: 'revision', message: 'The lesson id "one" belonged to a deleted lesson and is never reused (pupils\' saved progress is kept by lesson id). Create the lesson again to get a new id.' }] })
    expect((await store.putLesson(lesson)).ok).toBe(false)
    expect(await store.retiredIds()).toEqual({ units: [], lessons: ['one'] })
  })

  it('a damaged retired-ids file (a merge conflict) still retires every id in it', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    await fsp.writeFile(path.join(root, 'content', '.deleted-ids.json'), '{\n  "units": [],\n  "lessons": [\n<<<<<<< HEAD\n    "one"\n=======\n    "two"\n>>>>>>> theirs\n  ]\n}\n')
    expect((await a('create_lesson', { unitId: u.unitId, title: 'One' })).lessonId).toBe('one-2')
    expect((await a('create_lesson', { unitId: u.unitId, title: 'Two' })).lessonId).toBe('two-2')
    // The next delete rewrites it as valid JSON with every id kept.
    await a('delete_lesson', { lessonId: 'one-2', confirm: true })
    expect(JSON.parse(await fsp.readFile(path.join(root, 'content', '.deleted-ids.json'), 'utf8')).lessons).toEqual(['one', 'one-2', 'two'])
  })

  it('the content loader and problems() ignore the dot files in content/', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'One' })
    await a('delete_lesson', { lessonId: l.lessonId, confirm: true })
    expect((await a('list_units')).unreadable).toEqual([])
    expect(await createFileStore(root).problems()).toEqual([])
  })
})

describe('delete_unit lists everything it removes (M-c)', () => {
  it('stray files and subfolders in the unit folder are listed in the preview and in the result', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    await a('create_lesson', { unitId: u.unitId, title: 'One' })
    const dir = path.join(root, 'content', 'units', u.unitId)
    await fsp.writeFile(path.join(dir, 'notes.txt'), 'keep me')
    await fsp.mkdir(path.join(dir, 'drafts'))
    await fsp.writeFile(path.join(dir, 'drafts', 'old.md'), 'x')
    const preview = await a('delete_unit', { unitId: u.unitId })
    expect(preview.wouldDelete.otherFiles).toEqual(['drafts/', 'drafts/old.md', 'notes.txt'])
    expect(preview.message).toContain('It would also delete 3 other files or folders in the unit\'s folder (listed in "wouldDelete.otherFiles"): move anything you want to keep out of content/units/keys first.')
    const done = await a('delete_unit', { unitId: u.unitId, confirm: true })
    expect(done.deletedOtherFiles).toEqual(['drafts/', 'drafts/old.md', 'notes.txt'])
  })
  it('a unit folder with only its own files lists no other files', async () => {
    const a = okOf(await connect())
    const u = await a('create_unit', { title: 'Keys' })
    await a('create_lesson', { unitId: u.unitId, title: 'One' })
    const preview = await a('delete_unit', { unitId: u.unitId })
    expect(preview.wouldDelete.otherFiles).toEqual([])
    expect(preview.message).not.toContain('other file')
  })
})

describe('a published lesson\'s text cannot point at a missing picture (M-d)', { timeout: 60_000 }, () => {
  it('update_lesson refuses a missing or wrong-case picture in a published lesson\'s text; a draft only warns', async () => {
    const a = okOf(await connect())
    const call = await connect()
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'One', bodyHtml: '<p>Text.</p>' })
    const img = await a('add_image', { filename: 'a.png', dataBase64: PNG_B64, alt: 'A' })
    await a('set_exercise_start', { lessonId: l.lessonId, scenario: 'library', relationships: true, withoutKeys: ['tblLoans'] })
    await a('set_success_criteria', { lessonId: l.lessonId, criteria: [{ text: 'tblLoans has LoanID as its primary key.', checks: [{ kind: 'primaryKey', table: 'tblLoans', fields: ['LoanID'] }] }] })
    const full = resolveStart({ scenario: 'library', relationships: true })
    if (!full.ok) throw new Error('library did not resolve')
    await a('set_example_solution', { lessonId: l.lessonId, model: full.value.model, data: full.value.data })
    // Draft: a warning only.
    const draft = await a('update_lesson', { lessonId: l.lessonId, bodyHtml: '<p>Text.</p><img src="lesson-assets/00000000-missing.png" alt="x">' })
    expect(draft.warnings).toEqual(['The image lesson-assets/00000000-missing.png does not exist. Add it with add_image and use the returned html.'])
    await a('update_lesson', { lessonId: l.lessonId, bodyHtml: `<p>Text.</p>${img.html}` })
    const pub = await call('publish_lesson', { lessonId: l.lessonId })
    expect(pub.isError, JSON.stringify(pub.data)).toBe(false)
    const rev = pub.data.revision
    for (const src of ['lesson-assets/00000000-missing.png', img.url.replace('lesson-assets/', 'Lesson-Assets/')]) {
      const r = await call('update_lesson', { lessonId: l.lessonId, bodyHtml: `<p>New text.</p><img src="${src}" alt="x">` })
      expect(r.isError).toBe(true)
      expect(r.data.errors[0].path).toBe('bodyHtml')
      expect(r.data.errors[0].message).toMatch(/This lesson is published, so its pictures must exist: nothing was saved\. Fix the picture \(use the html that add_image returned\), or call unpublish_lesson first\.$/)
    }
    const after = await a('get_lesson', { lessonId: l.lessonId })
    expect(after.revision).toBe(rev)
    expect(after.lesson.bodyHtml).toContain(img.url)
    // Editing other fields of the published lesson still works.
    expect((await call('update_lesson', { lessonId: l.lessonId, hints: ['A hint.'] })).isError).toBe(false)
  })
})

describe('check worker minors (M-c)', () => {
  it('a memory-signal death before the job started (idle watchdog racing a new job) is retried once on a fresh worker', async () => {
    const marker = path.join(root, 'memory-marker')
    const a = okOf(await connect({ checker: { workerFile: path.join(REPO, 'tests/mcp/fixtures/memoryOnceWorker.ts'), workerEnv: { MEMORY_MARKER: marker } } }))
    const u = await a('create_unit', { title: 'Keys' })
    const l = await a('create_lesson', { unitId: u.unitId, title: 'One', bodyHtml: '<p>Text.</p>' })
    const v = await a('validate_lesson', { lessonId: l.lessonId })
    expect(v.report).toBeDefined()
    expect(handlesOf(lastServer)!.checker.starts()).toBe(2)
  }, 60_000)

  it('LESSON_CHECK_MEMORY_MB below 256 is ignored, with one line on stderr', () => {
    const before = process.env.LESSON_CHECK_MEMORY_MB
    try {
      for (const [value, expected, lines] of [['100', DEFAULT_CHECK_MEMORY_MB, 1], ['255', DEFAULT_CHECK_MEMORY_MB, 1], ['256', 256, 0], ['2048', 2048, 0]] as const) {
        process.env.LESSON_CHECK_MEMORY_MB = value
        const log: string[] = []
        const checker = createChecker({ log: line => log.push(line) })
        expect(checker.memoryMb, value).toBe(expected)
        expect(log, value).toHaveLength(lines)
        if (lines) expect(log[0]).toBe(`[access-sim-lessons] LESSON_CHECK_MEMORY_MB=${value} is below 256 MB, so it is ignored and the default of ${DEFAULT_CHECK_MEMORY_MB} MB applies.`)
        checker.stop()
      }
    } finally {
      if (before === undefined) delete process.env.LESSON_CHECK_MEMORY_MB
      else process.env.LESSON_CHECK_MEMORY_MB = before
    }
  })
})

describe('the guide states the real limits and wording (M-b)', () => {
  it('lists every text, picture and attribute limit from the constants, the removal wording and the heading levels', async () => {
    const { authoringGuide } = await import('../../mcp/guide')
    const { SANITIZE_LIMITS, MAX_DATA_IMAGE_CHARS } = await import('../../src/content/sanitize')
    const { STORE_LIMITS } = await import('../../mcp/store')
    const g = authoringGuide([])
    const n = (x: number) => x.toLocaleString('en-GB')
    for (const text of [
      `${n(SANITIZE_LIMITS.maxChars)} characters`, `${n(SANITIZE_LIMITS.maxTags)} tags`, `${SANITIZE_LIMITS.maxDepth} levels of nesting`,
      `${SANITIZE_LIMITS.maxAttributes} attributes`, `${n(SANITIZE_LIMITS.maxUrlChars)} characters`, `${SANITIZE_LIMITS.maxDisallowedTags} tags that are removed with their content`,
      `${SANITIZE_LIMITS.maxImages} pictures`, `${STORE_LIMITS.assets} pictures in all`, `${n(MAX_DATA_IMAGE_CHARS)} characters`,
      '"<b> changed to <strong>"', '"<script> element"', 'no spaces',
      'The lesson title is shown above the text as a heading', 'use `<h3>` and `<h4>`',
      'npm test', 'content/.deleted-ids.json', 'another authoring server',
    ]) expect(g, text).toContain(text)
    expect(g).not.toContain('the lesson title is the `<h1>`')
    expect(g).not.toContain('(for example "<b> element")')
  })
  it('the author_lesson prompt asks for <h3> headings', async () => {
    const { authorLessonPrompt } = await import('../../mcp/guide')
    expect(authorLessonPrompt({ unitTitle: 'Q', learningGoal: 'sort' })).toContain('<h3> headings')
  })
})
