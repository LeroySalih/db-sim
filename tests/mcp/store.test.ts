// File-backed content store for the authoring MCP (Plan 5 Task 3).
// Every test works in its own temporary directory under os.tmpdir(), removed afterwards.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as os from 'node:os'
import * as path from 'node:path'
import * as realFs from 'node:fs/promises'
import { createHash } from 'node:crypto'

// Wrap node:fs/promises in spies (calling through) so tests can prove that bad ids never touch the disk.
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const wrapped: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(actual)) wrapped[k] = typeof v === 'function' ? vi.fn(v as (...a: unknown[]) => unknown) : v
  return { ...wrapped, default: wrapped }
})

import * as fsp from 'node:fs/promises'
import { createFileStore, type ContentStore } from '../../mcp/store'
import { stableJson } from '../../mcp/fsutil'
import type { Lesson, Unit } from '../../src/content/types'

let root: string
let store: ContentStore

beforeEach(async () => {
  root = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-store-'))
  store = createFileStore(root)
})
afterEach(async () => {
  await realFs.rm(root, { recursive: true, force: true })
})

const unit = (over: Partial<Unit> = {}): Unit => ({ id: 'queries', title: 'Queries', order: 1, status: 'draft', revision: 0, ...over })
const lesson = (over: Partial<Lesson> = {}): Lesson => ({
  id: 'sort-a-query', unitId: 'queries', title: 'Sort a query', order: 1, status: 'draft', revision: 0,
  bodyHtml: '<p>Sort the books by <strong>price</strong>.</p>',
  hints: ['Use the Sort row.'],
  exercise: {
    start: { scenario: 'library', relationships: true },
    successCriteria: [{ id: 'sorted', text: 'The query lists books by price.', checks: [{ id: 'c1', kind: 'tableExists', table: 'tblBooks' } as never] }],
  },
  ...over,
})

const ok = <T,>(r: { ok: true; value: T } | { ok: false; errors: unknown }): T => {
  if (!r.ok) throw new Error('expected ok, got ' + JSON.stringify(r.errors))
  return r.value
}
const errs = (r: { ok: boolean; errors?: { path: string; message: string }[] }) => {
  expect(r.ok).toBe(false)
  return r.errors ?? []
}
const exists = (p: string) => realFs.stat(p).then(() => true, () => false)
const unitsDir = () => path.join(root, 'content', 'units')
const assetsDir = () => path.join(root, 'public', 'lesson-assets')

// ----- tiny image fixtures (magic bytes are what matters) -----
const PNG = (extra = 'a') => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.from(extra)])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])
const GIF = new Uint8Array([...Buffer.from('GIF89a'), 1, 0, 1, 0])
const GIF87 = new Uint8Array([...Buffer.from('GIF87a'), 1, 0, 1, 0])
const WEBP = new Uint8Array([...Buffer.from('RIFF'), 0x24, 0, 0, 0, ...Buffer.from('WEBPVP8 ')])
const hash8 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 8)

describe('creating the folders', () => {
  it('works when content/ and public/lesson-assets/ do not exist yet', async () => {
    expect(await exists(path.join(root, 'content'))).toBe(false)
    expect(await store.listUnits()).toEqual([])
    expect(await store.listAssets()).toEqual([])
    expect(await store.getUnit('queries')).toBeNull()
    expect(await store.getLesson('sort-a-query')).toBeNull()
    ok(await store.putUnit(unit()))
    expect(await exists(path.join(unitsDir(), 'queries', 'unit.json'))).toBe(true)
    ok(await store.putAsset(PNG(), 'shot.png', 'image/png'))
    expect(await exists(assetsDir())).toBe(true)
  })
  it('creates the repository root itself when missing', async () => {
    const s = createFileStore(path.join(root, 'new-root'))
    ok(await s.putUnit(unit()))
    expect(await exists(path.join(root, 'new-root', 'content', 'units', 'queries', 'unit.json'))).toBe(true)
  })
})

describe('round trips', () => {
  it('unit: put then get and list; revision starts at 1 and increments', async () => {
    const u = ok(await store.putUnit(unit({ summary: 'Select queries', revision: 99 })))
    expect(u).toEqual(unit({ summary: 'Select queries', revision: 1 }))
    expect(await store.listUnits()).toEqual([u])
    expect(await store.getUnit('queries')).toEqual({ unit: u, lessons: [] })
    const u2 = ok(await store.putUnit({ ...u, title: 'Select queries' }))
    expect(u2.revision).toBe(2)
    expect((await store.getUnit('queries'))?.unit.title).toBe('Select queries')
  })
  it('lesson: put then get; listed in its unit', async () => {
    ok(await store.putUnit(unit()))
    const l = ok(await store.putLesson(lesson()))
    expect(l).toEqual(lesson({ revision: 1 }))
    expect(await store.getLesson('sort-a-query')).toEqual(l)
    expect((await store.getUnit('queries'))?.lessons).toEqual([l])
    const l2 = ok(await store.putLesson({ ...l, hints: ['A', 'B'] }))
    expect(l2.revision).toBe(2)
    expect((await store.getLesson('sort-a-query'))?.hints).toEqual(['A', 'B'])
  })
  it('keeps the example solution and self-check criteria', async () => {
    ok(await store.putUnit(unit()))
    const withExample = lesson({
      exercise: {
        start: { scenario: 'library', relationships: false, tables: ['tblBooks'] },
        successCriteria: [{ id: 'tidy', text: 'I named it well.', selfCheck: true }],
        example: { model: { tables: [], relationships: [], queries: [] } as never, data: { tblBooks: [{ Title: 'A' }] } as never },
      },
    })
    ok(await store.putLesson(withExample))
    expect((await store.getLesson('sort-a-query'))?.exercise).toEqual(withExample.exercise)
  })
  it('writes stable JSON: 2-space indent, declared key order, trailing newline', async () => {
    // keys deliberately out of order
    const scrambled = { revision: 0, status: 'draft', order: 3, summary: 'S', title: 'Queries', id: 'queries' } as Unit
    ok(await store.putUnit(scrambled))
    const text = await realFs.readFile(path.join(unitsDir(), 'queries', 'unit.json'), 'utf8')
    expect(text).toBe('{\n  "id": "queries",\n  "title": "Queries",\n  "summary": "S",\n  "order": 3,\n  "status": "draft",\n  "revision": 1\n}\n')
    const l = lesson()
    const scrambledLesson = { exercise: l.exercise, hints: l.hints, bodyHtml: l.bodyHtml, revision: 0, status: 'draft', order: 1, title: l.title, unitId: 'queries', id: l.id } as Lesson
    ok(await store.putLesson(scrambledLesson))
    const lt = await realFs.readFile(path.join(unitsDir(), 'queries', 'lessons', 'sort-a-query.json'), 'utf8')
    expect(Object.keys(JSON.parse(lt))).toEqual(['id', 'unitId', 'title', 'order', 'status', 'revision', 'bodyHtml', 'hints', 'exercise'])
    expect(lt.endsWith('}\n')).toBe(true)
    expect(lt).toContain('\n  "unitId": "queries",\n')
    expect(lt).toBe(stableJson.lesson((await store.getLesson('sort-a-query'))!))
    expect(lt).toBe(JSON.stringify(JSON.parse(lt), null, 2) + '\n')
  })
  it('stable JSON keeps fields it does not know (after the declared ones) and orders nested levels', () => {
    const l = lesson()
    const start = { reports: [], futureField: 1, tables: ['tblBooks'], withoutKeys: ['tblBooks'], relationships: true, scenario: 'library' }
    const check = { table: 'tblBooks', kind: 'tableExists', id: 'c1' }
    const text = stableJson.lesson({ ...l, exercise: { successCriteria: [{ checks: [check], text: 'T', id: 'sorted' }], start } } as never)
    const parsed = JSON.parse(text)
    expect(Object.keys(parsed.exercise)).toEqual(['start', 'successCriteria'])
    expect(Object.keys(parsed.exercise.start)).toEqual(['scenario', 'relationships', 'tables', 'withoutKeys', 'reports', 'futureField'])
    expect(Object.keys(parsed.exercise.successCriteria[0])).toEqual(['id', 'text', 'checks'])
    expect(Object.keys(parsed.exercise.successCriteria[0].checks[0])).toEqual(['id', 'kind', 'table'])
  })
  it('validates with the content validators and returns their errors', async () => {
    const e = errs(await store.putUnit({ ...unit(), title: '' }))
    expect(e[0].path).toBe('title')
    ok(await store.putUnit(unit()))
    const e2 = errs(await store.putLesson({ ...lesson(), hints: 'x' as never }))
    expect(e2.map(x => x.path)).toContain('hints')
  })
  it('refuses lesson HTML that the sanitiser has to change, listing what was removed', async () => {
    ok(await store.putUnit(unit()))
    const e = errs(await store.putLesson(lesson({ bodyHtml: '<p>Hi</p><script>alert(1)</script>' })))
    expect(e).toEqual([{ path: 'bodyHtml', message: 'The lesson text has content that is not allowed: <script> element. Remove it and try again.' }])
    expect(await store.getLesson('sort-a-query')).toBeNull()
  })
  it('refuses a lesson whose unit does not exist', async () => {
    const e = errs(await store.putLesson(lesson()))
    expect(e).toEqual([{ path: 'unitId', message: 'Unit "queries" does not exist: create it first or use an existing unit id.' }])
  })
  it('lesson ids are unique across all units', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putUnit(unit({ id: 'forms', title: 'Forms' })))
    ok(await store.putLesson(lesson()))
    const e = errs(await store.putLesson(lesson({ unitId: 'forms' })))
    expect(e).toEqual([{ path: 'id', message: 'Lesson "sort-a-query" already exists in unit "queries": lesson ids must be unique across all units.' }])
    expect((await store.getUnit('forms'))?.lessons).toEqual([])
  })
  it('deleteLesson removes the file; deleting again reports that it does not exist', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putLesson(lesson()))
    expect(await store.deleteLesson('sort-a-query')).toEqual({ ok: true, value: undefined })
    expect(await store.getLesson('sort-a-query')).toBeNull()
    expect(errs(await store.deleteLesson('sort-a-query'))).toEqual([{ path: 'id', message: 'Lesson "sort-a-query" does not exist.' }])
  })
})

describe('ordering', () => {
  it('lists units by order then id (gaps allowed, ties broken by id)', async () => {
    ok(await store.putUnit(unit({ id: 'c', title: 'C', order: 5 })))
    ok(await store.putUnit(unit({ id: 'b', title: 'B', order: 1 })))
    ok(await store.putUnit(unit({ id: 'a', title: 'A', order: 5 })))
    ok(await store.putUnit(unit({ id: 'd', title: 'D', order: -2.5 })))
    expect((await store.listUnits()).map(u => u.id)).toEqual(['d', 'b', 'a', 'c'])
  })
  it('lists a unit\'s lessons by order then id', async () => {
    ok(await store.putUnit(unit()))
    for (const [id, order] of [['z', 1], ['m', 10], ['a', 10], ['q', 0]] as const) ok(await store.putLesson(lesson({ id, order })))
    expect((await store.getUnit('queries'))?.lessons.map(l => l.id)).toEqual(['q', 'z', 'a', 'm'])
  })
})

describe('revisions and optimistic locking', () => {
  it('a stale expectedRevision is refused with the current revision', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putUnit(unit(), { expectedRevision: 1 }))
    const e = errs(await store.putUnit(unit({ title: 'Mine' }), { expectedRevision: 1 }))
    expect(e).toEqual([{ path: 'revision', message: '"Queries" changed since you read it: the current revision is 2. Read it again and retry.' }])
    ok(await store.putLesson(lesson()))
    const e2 = errs(await store.putLesson(lesson({ title: 'Other' }), { expectedRevision: 0 }))
    expect(e2).toEqual([{ path: 'revision', message: '"Sort a query" changed since you read it: the current revision is 1. Read it again and retry.' }])
    expect((await store.getLesson('sort-a-query'))?.title).toBe('Sort a query')
  })
  it('expectedRevision 0 means "create only"', async () => {
    ok(await store.putUnit(unit(), { expectedRevision: 0 }))
    errs(await store.putUnit(unit(), { expectedRevision: 0 }))
  })
})

// Many real fsyncs: generous timeouts so a busy full-suite run does not time out.
describe('concurrency', { timeout: 60_000 }, () => {
  it('50 parallel updates of one lesson with retries: no lost update', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putLesson(lesson({ hints: [] })))
    const addHint = async (n: number) => {
      for (let attempt = 0; attempt < 500; attempt++) {
        const cur = (await store.getLesson('sort-a-query'))!
        const r = await store.putLesson({ ...cur, hints: [...cur.hints, `h${n}`].slice(-20), order: cur.order + 1 }, { expectedRevision: cur.revision })
        if (r.ok) return
        expect(r.errors[0].path).toBe('revision')
      }
      throw new Error('gave up')
    }
    await Promise.all(Array.from({ length: 50 }, (_, i) => addHint(i)))
    const final = (await store.getLesson('sort-a-query'))!
    expect(final.revision).toBe(51)
    expect(final.order).toBe(51) // every update counted once
    expect(await store.problems()).toEqual([])
  })
  it('50 parallel blind updates of one lesson are serialised (revision counts every write)', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putLesson(lesson()))
    const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => store.putLesson(lesson({ title: `T${i}` }))))
    expect(rs.every(r => r.ok)).toBe(true)
    expect(rs.map(r => (r.ok ? r.value.revision : 0)).sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 2))
    expect((await store.getLesson('sort-a-query'))?.revision).toBe(51)
  })
  it('20 parallel creations of different lessons all land', async () => {
    ok(await store.putUnit(unit()))
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => store.putLesson(lesson({ id: `l-${i}`, order: i }))))
    expect(rs.every(r => r.ok)).toBe(true)
    expect((await store.getUnit('queries'))?.lessons.map(l => l.id)).toEqual(Array.from({ length: 20 }, (_, i) => `l-${i}`))
    const left = await realFs.readdir(path.join(unitsDir(), 'queries', 'lessons'))
    expect(left.filter(f => f.startsWith('.tmp-'))).toEqual([])
  })
  it('the same new lesson id created in two units at once: exactly one wins', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putUnit(unit({ id: 'forms', title: 'Forms' })))
    const [a, b] = await Promise.all([store.putLesson(lesson()), store.putLesson(lesson({ unitId: 'forms' }))])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
  })
  it('deleteUnit and putLesson into it do not interleave', async () => {
    ok(await store.putUnit(unit()))
    const [, put] = await Promise.all([store.deleteUnit('queries'), store.putLesson(lesson())])
    // Either the lesson was written before the delete (and deleted with it) or refused because the unit is gone.
    if (put.ok) expect(await store.getLesson('sort-a-query')).toBeNull()
    expect(await exists(path.join(unitsDir(), 'queries'))).toBe(false)
  })
})

describe('crash simulation', () => {
  it('a leftover temp file is ignored by reads and cleaned on the next write', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putLesson(lesson()))
    const dir = path.join(unitsDir(), 'queries', 'lessons')
    const stale = path.join(dir, '.tmp-deadbeef')
    const fresh = path.join(dir, '.tmp-cafef00d')
    await realFs.writeFile(stale, '{"id": "half-writ')
    await realFs.writeFile(fresh, '{"id": "half-writ')
    const old = new Date(Date.now() - 10 * 60_000)
    await realFs.utimes(stale, old, old)
    expect((await store.getUnit('queries'))?.lessons.map(l => l.id)).toEqual(['sort-a-query'])
    expect(await store.problems()).toEqual([])
    ok(await store.putLesson(lesson({ id: 'another' })))
    expect(await exists(stale)).toBe(false)
    expect(await exists(fresh)).toBe(true) // recent: may belong to a write in progress
  })
  it('a stale temp file is cleaned up when listing', async () => {
    ok(await store.putUnit(unit()))
    const stale = path.join(unitsDir(), '.tmp-0123')
    await realFs.writeFile(stale, 'x')
    const old = new Date(Date.now() - 10 * 60_000)
    await realFs.utimes(stale, old, old)
    expect((await store.listUnits()).map(u => u.id)).toEqual(['queries'])
    expect(await exists(stale)).toBe(false)
  })
  it('a truncated JSON file is skipped and listed in problems()', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putLesson(lesson()))
    await realFs.writeFile(path.join(unitsDir(), 'queries', 'lessons', 'broken.json'), '{"id": "broken", "unitId": "que')
    expect((await store.getUnit('queries'))?.lessons.map(l => l.id)).toEqual(['sort-a-query'])
    expect(await store.getLesson('broken')).toBeNull()
    expect(await store.problems()).toEqual([{ file: 'content/units/queries/lessons/broken.json', message: 'This file is not valid JSON, so it was skipped.' }])
  })
  it('an invalid unit or lesson file is skipped and reported, never thrown', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putUnit(unit({ id: 'forms', title: 'Forms' })))
    await realFs.writeFile(path.join(unitsDir(), 'forms', 'unit.json'), JSON.stringify({ id: 'forms', title: '' }))
    await realFs.mkdir(path.join(unitsDir(), 'queries', 'lessons'), { recursive: true })
    await realFs.writeFile(path.join(unitsDir(), 'queries', 'lessons', 'wrong-id.json'), JSON.stringify({ ...lesson(), id: 'other' }))
    expect((await store.listUnits()).map(u => u.id)).toEqual(['queries'])
    expect(await store.getUnit('forms')).toBeNull()
    expect((await store.getUnit('queries'))?.lessons).toEqual([])
    const p = await store.problems()
    expect(p.map(x => x.file)).toEqual(['content/units/forms/unit.json', 'content/units/queries/lessons/wrong-id.json'])
    expect(p[0].message).toMatch(/^This file has invalid content, so it was skipped: .*title: /)
    expect(p[1].message).toMatch(/^This file has invalid content, so it was skipped: id: Must be "wrong-id"/)
  })
  it('a file larger than 1 MB is refused and reported', async () => {
    ok(await store.putUnit(unit()))
    await realFs.mkdir(path.join(unitsDir(), 'queries', 'lessons'), { recursive: true })
    await realFs.writeFile(path.join(unitsDir(), 'queries', 'lessons', 'huge.json'), '"' + 'x'.repeat(1024 * 1024 + 10) + '"')
    expect(await store.getLesson('huge')).toBeNull()
    expect(await store.problems()).toEqual([{ file: 'content/units/queries/lessons/huge.json', message: 'This file is larger than 1 MB, so it was skipped.' }])
  })
  it('a unit file that is a directory, and stray files, do not crash reading', async () => {
    await realFs.mkdir(path.join(unitsDir(), 'odd', 'unit.json'), { recursive: true })
    await realFs.writeFile(path.join(unitsDir(), 'notes.txt'), 'hello')
    await realFs.writeFile(path.join(unitsDir(), '.DS_Store'), '')
    expect(await store.listUnits()).toEqual([])
    const p = await store.problems()
    expect(p.map(x => x.file)).toEqual(['content/units/notes.txt', 'content/units/odd/unit.json'])
  })
})

const BAD_IDS = ['../x', 'a/b', '/etc/passwd', path.join(os.tmpdir(), 'x'), 'a\0b', '..%2fx', '..', '.', '', 'x'.repeat(65), 'y'.repeat(10_000), 'A', 'a b', 'a\\b', 'C:\\x', 'con', 'aux', 'nul', 'prn', 'com1', 'lpt9', 'a.', 'x..']

describe('path traversal and odd ids are refused before touching the filesystem', () => {
  const fsCalls = () => Object.values(fsp).filter(v => vi.isMockFunction(v)).reduce((n, f) => n + (f as ReturnType<typeof vi.fn>).mock.calls.length, 0)

  it('every entry point refuses every bad id without a single fs call', async () => {
    const s = createFileStore(path.join(root, 'untouched'))
    vi.clearAllMocks()
    for (const id of BAD_IDS) {
      expect(await s.getUnit(id), id).toBeNull()
      expect(await s.getLesson(id), id).toBeNull()
      errs(await s.deleteUnit(id))
      errs(await s.deleteLesson(id))
      errs(await s.putUnit(unit({ id })))
      errs(await s.putLesson(lesson({ id })))
      errs(await s.putLesson(lesson({ unitId: id })))
    }
    expect(fsCalls()).toBe(0)
    expect(await exists(path.join(root, 'untouched'))).toBe(false)
  })
  it('non-string ids are refused', async () => {
    vi.clearAllMocks()
    for (const id of [undefined, null, 3, {}, ['a']] as unknown as string[]) {
      expect(await store.getUnit(id)).toBeNull()
      expect(await store.getLesson(id)).toBeNull()
      errs(await store.deleteUnit(id))
      errs(await store.deleteLesson(id))
    }
    expect(fsCalls()).toBe(0)
  })
  it('explains Windows device names', async () => {
    expect(errs(await store.putUnit(unit({ id: 'con' })))).toEqual([{ path: 'id', message: '"con" is a reserved device name on Windows: choose another id.' }])
    expect(errs(await store.deleteUnit('../x'))).toEqual([{ path: 'id', message: 'Must be a slug: lowercase letters a–z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "../x").' }])
  })
  it('reserved words and prototype names are refused; ids are never looked up on plain objects', async () => {
    for (const id of ['constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'tostring', 'proto']) {
      const r = await store.putUnit(unit({ id }))
      if (id === 'tostring' || id === 'proto') ok(r) // ordinary slugs
      else errs(r)
      expect(await store.getUnit(id) === null).toBe(id !== 'tostring' && id !== 'proto')
      expect(await store.getLesson(id)).toBeNull()
    }
    expect((await store.listUnits()).map(u => u.id)).toEqual(['proto', 'tostring'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
  it('a unit directory with a reserved or non-slug name on disk is ignored and reported', async () => {
    await realFs.mkdir(path.join(unitsDir(), 'constructor'), { recursive: true })
    await realFs.writeFile(path.join(unitsDir(), 'constructor', 'unit.json'), JSON.stringify(unit({ id: 'constructor' })))
    await realFs.mkdir(path.join(unitsDir(), 'Bad Name'), { recursive: true })
    expect(await store.listUnits()).toEqual([])
    expect((await store.problems()).map(p => p.file)).toEqual(['content/units/Bad Name', 'content/units/constructor'])
  })
})

describe('symlinks', () => {
  it('a unit directory that links outside the store is refused for reads, writes and deletes', async () => {
    const outside = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-outside-'))
    try {
      await realFs.writeFile(path.join(outside, 'unit.json'), JSON.stringify(unit({ id: 'evil', title: 'Evil' }), null, 2))
      await realFs.mkdir(unitsDir(), { recursive: true })
      await realFs.symlink(outside, path.join(unitsDir(), 'evil'), 'dir')
      expect(await store.getUnit('evil')).toBeNull()
      expect(await store.listUnits()).toEqual([])
      expect((await store.problems()).map(p => p.message)).toContain('This is a link to somewhere outside the content folder, so it was skipped.')
      const e = errs(await store.putUnit(unit({ id: 'evil', title: 'Evil' })))
      expect(e[0].message).toBe('"content/units/evil" is a link to somewhere outside the content folder: the store will not write there. Remove the link.')
      errs(await store.deleteUnit('evil'))
      expect(await realFs.readdir(outside)).toEqual(['unit.json'])
      expect(JSON.parse(await realFs.readFile(path.join(outside, 'unit.json'), 'utf8')).title).toBe('Evil')
    } finally {
      await realFs.rm(outside, { recursive: true, force: true })
    }
  })
  it('a lesson file that links outside is not read and not written through', async () => {
    const outside = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-outside-'))
    try {
      const target = path.join(outside, 'secret.json')
      await realFs.writeFile(target, JSON.stringify(lesson()))
      ok(await store.putUnit(unit()))
      await realFs.mkdir(path.join(unitsDir(), 'queries', 'lessons'), { recursive: true })
      await realFs.symlink(target, path.join(unitsDir(), 'queries', 'lessons', 'sort-a-query.json'))
      expect(await store.getLesson('sort-a-query')).toBeNull()
      errs(await store.putLesson(lesson()))
      expect(JSON.parse(await realFs.readFile(target, 'utf8')).revision).toBe(0)
    } finally {
      await realFs.rm(outside, { recursive: true, force: true })
    }
  })
  it('content/ itself linking outside the repository is refused', async () => {
    const outside = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-outside-'))
    try {
      await realFs.symlink(outside, path.join(root, 'content'), 'dir')
      errs(await store.putUnit(unit()))
      expect(await realFs.readdir(outside)).toEqual([])
      expect(await store.listUnits()).toEqual([])
    } finally {
      await realFs.rm(outside, { recursive: true, force: true })
    }
  })
  it('the assets folder linking outside is refused', async () => {
    const outside = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-outside-'))
    try {
      await realFs.mkdir(path.join(root, 'public'), { recursive: true })
      await realFs.symlink(outside, assetsDir(), 'dir')
      errs(await store.putAsset(PNG(), 'a.png', 'image/png'))
      expect(await realFs.readdir(outside)).toEqual([])
      expect(await store.listAssets()).toEqual([])
    } finally {
      await realFs.rm(outside, { recursive: true, force: true })
    }
  })
})

describe('deleting a unit', () => {
  it('removes the unit folder and its lesson files, returns the deleted lesson ids, keeps assets', async () => {
    ok(await store.putUnit(unit()))
    ok(await store.putUnit(unit({ id: 'forms', title: 'Forms' })))
    ok(await store.putLesson(lesson({ id: 'b', order: 2 })))
    ok(await store.putLesson(lesson({ id: 'a', order: 1 })))
    ok(await store.putLesson(lesson({ id: 'f', unitId: 'forms' })))
    const { url } = ok(await store.putAsset(PNG(), 'shot.png', 'image/png'))
    expect(ok(await store.deleteUnit('queries'))).toEqual({ deletedLessons: ['a', 'b'] })
    expect(await exists(path.join(unitsDir(), 'queries'))).toBe(false)
    expect(await store.getLesson('a')).toBeNull()
    expect(await store.getUnit('forms')).not.toBeNull()
    expect(await store.getLesson('f')).not.toBeNull()
    expect(await store.listAssets()).toEqual([url])
    expect(errs(await store.deleteUnit('queries'))).toEqual([{ path: 'id', message: 'Unit "queries" does not exist.' }])
  })
  it('only removes the unit directory, even when a lesson file is a link to outside', async () => {
    const outside = await realFs.mkdtemp(path.join(os.tmpdir(), 'access-sim-outside-'))
    try {
      await realFs.writeFile(path.join(outside, 'keep.txt'), 'keep')
      ok(await store.putUnit(unit()))
      await realFs.mkdir(path.join(unitsDir(), 'queries', 'lessons'), { recursive: true })
      await realFs.symlink(outside, path.join(unitsDir(), 'queries', 'lessons', 'linked'), 'dir')
      ok(await store.deleteUnit('queries'))
      expect(await realFs.readFile(path.join(outside, 'keep.txt'), 'utf8')).toBe('keep')
    } finally {
      await realFs.rm(outside, { recursive: true, force: true })
    }
  })
})

describe('assets', { timeout: 60_000 }, () => {
  it('accepts png, jpeg, gif (87a and 89a) and webp by magic bytes; names are re-derived', async () => {
    const cases: [Uint8Array, string, string, string][] = [
      [PNG(), 'Design View.PNG', 'image/png', 'design-view.png'],
      [JPEG, 'photo.jpeg', 'image/jpeg', 'photo.jpg'],
      [GIF, 'anim.gif', 'image/gif', 'anim.gif'],
      [GIF87, 'old.gif', 'image/gif', 'old.gif'],
      [WEBP, 'pic.webp', 'image/webp', 'pic.webp'],
      [PNG('b'), '../../etc/évil name!!.png', 'image/png', 'evil-name.png'],
      [PNG('c'), 'x'.repeat(100) + '.png', 'image/png', 'x'.repeat(40) + '.png'],
      [PNG('d'), '***.png', 'image/png', 'image.png'],
      [PNG('e'), 'C:\\Users\\me\\shot.png', 'IMAGE/PNG', 'shot.png'],
      [PNG('f'), 'shot.gif', 'image/png; charset=binary', 'shot.png'], // extension follows the bytes, not the name
    ]
    for (const [bytes, name, mime, tail] of cases) {
      const { url } = ok(await store.putAsset(bytes, name, mime))
      expect(url).toBe(`lesson-assets/${hash8(bytes)}-${tail}`)
      expect(new Uint8Array(await realFs.readFile(path.join(root, 'public', url)))).toEqual(bytes)
      expect(url).toMatch(/^lesson-assets\/[0-9a-f]{8}-[a-z0-9-]{1,40}\.(png|jpg|gif|webp)$/)
    }
    expect(await store.listAssets()).toHaveLength(cases.length)
  })
  it('refuses HTML, SVG and anything that is not one of the four picture types', async () => {
    const html = new Uint8Array(Buffer.from('<html><script>alert(1)</script></html>'))
    const svg = new Uint8Array(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'))
    const riffNotWebp = new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WAVE')])
    const msg = 'This file is not a PNG, JPEG, GIF or WebP picture (HTML, SVG and other files are not allowed).'
    for (const [b, n, m] of [[html, 'x.png', 'image/png'], [svg, 'x.svg', 'image/svg+xml'], [riffNotWebp, 'x.webp', 'image/webp'], [new Uint8Array([0x89, 0x50]), 'x.png', 'image/png']] as const) {
      expect(errs(await store.putAsset(b, n, m))).toEqual([{ path: 'bytes', message: msg }])
    }
    expect(await store.listAssets()).toEqual([])
  })
  it('refuses a picture sent with the wrong type', async () => {
    expect(errs(await store.putAsset(PNG(), 'a.png', 'image/jpeg'))).toEqual([{ path: 'mime', message: 'The picture is a PNG image but was sent as "image/jpeg": send it as image/png.' }])
    errs(await store.putAsset(JPEG, 'a.jpg', 'text/html'))
    ok(await store.putAsset(JPEG, 'a.jpg', 'image/jpg'))
  })
  it('enforces the 1 MB limit and refuses empty files', async () => {
    const max = new Uint8Array(1024 * 1024); max.set(PNG())
    ok(await store.putAsset(max, 'max.png', 'image/png'))
    const over = new Uint8Array(1024 * 1024 + 1); over.set(PNG())
    expect(errs(await store.putAsset(over, 'big.png', 'image/png'))).toEqual([{ path: 'bytes', message: 'The picture is 1.0 MB; pictures can be at most 1 MB. Make it smaller and try again.' }])
    expect(errs(await store.putAsset(new Uint8Array(0), 'e.png', 'image/png'))).toEqual([{ path: 'bytes', message: 'The picture is empty.' }])
  })
  it('the same bytes give the same url and are stored once', async () => {
    const a = ok(await store.putAsset(PNG(), 'shot.png', 'image/png'))
    const b = ok(await store.putAsset(PNG(), 'shot.png', 'image/png'))
    const c = ok(await store.putAsset(PNG(), 'other name.png', 'image/png'))
    expect(b.url).toBe(a.url)
    expect(c.url).toBe(a.url)
    expect(await store.listAssets()).toEqual([a.url])
    const rs = await Promise.all(Array.from({ length: 10 }, () => store.putAsset(PNG('z'), 'p.png', 'image/png')))
    expect(new Set(rs.map(r => ok(r).url)).size).toBe(1)
    expect(await store.listAssets()).toHaveLength(2)
  })
  it('refuses a new picture beyond 200, but identical bytes still resolve', async () => {
    await Promise.all(Array.from({ length: 200 }, (_, i) => store.putAsset(PNG(String(i)), `p${i}.png`, 'image/png')))
    expect(await store.listAssets()).toHaveLength(200)
    expect(errs(await store.putAsset(PNG('new'), 'n.png', 'image/png'))).toEqual([{ path: 'bytes', message: 'There are already 200 pictures, the most allowed. Delete unused files from public/lesson-assets in your repository first (pictures no lesson uses), then try again.' }])
    ok(await store.putAsset(PNG('7'), 'again.png', 'image/png'))
    expect(await store.listAssets()).toHaveLength(200)
  })
  it('concurrent new pictures never exceed the cap', async () => {
    await Promise.all(Array.from({ length: 195 }, (_, i) => store.putAsset(PNG(String(i)), 'p.png', 'image/png')))
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => store.putAsset(PNG(`n${i}`), 'n.png', 'image/png')))
    expect(rs.filter(r => r.ok)).toHaveLength(5)
    expect(await store.listAssets()).toHaveLength(200)
  })
  it('refuses Windows device names and trailing dots as picture names', async () => {
    for (const name of ['con.png', 'AUX.png', 'nul', 'com1.gif', 'lpt3.png']) {
      expect(errs(await store.putAsset(PNG(), name, 'image/png'))[0].message).toMatch(/is a reserved device name on Windows: choose another name\.$/)
    }
    for (const name of ['photo.', 'photo.png.', 'photo. ', 'x ']) {
      expect(errs(await store.putAsset(PNG(), name, 'image/png'))).toEqual([{ path: 'name', message: 'A picture name cannot end with a dot or a space.' }])
    }
    errs(await store.putAsset(PNG(), 'a\0b.png', 'image/png'))
    errs(await store.putAsset(PNG(), 'n'.repeat(300), 'image/png'))
    errs(await store.putAsset('nope' as never, 'a.png', 'image/png'))
    expect(await store.listAssets()).toEqual([])
  })
  it('lists only picture files, sorted, and ignores temp and stray files', async () => {
    const a = ok(await store.putAsset(PNG('2'), 'b.png', 'image/png'))
    const b = ok(await store.putAsset(GIF, 'a.gif', 'image/gif'))
    await realFs.writeFile(path.join(assetsDir(), '.tmp-abc'), 'x')
    await realFs.writeFile(path.join(assetsDir(), 'readme.txt'), 'x')
    expect(await store.listAssets()).toEqual([a.url, b.url].sort())
  })
})

describe('the store never logs lesson HTML', () => {
  it('no console output while writing and reading lessons', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}))
    try {
      ok(await store.putUnit(unit()))
      errs(await store.putLesson(lesson({ bodyHtml: '<p>SECRET</p><script>x</script>' })))
      ok(await store.putLesson(lesson({ bodyHtml: '<p>SECRET</p>' })))
      await store.getLesson('sort-a-query')
      await store.problems()
      for (const s of spies) expect(s).not.toHaveBeenCalled()
    } finally {
      for (const s of spies) s.mockRestore()
    }
  })
})
