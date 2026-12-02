// The content store behind the authoring MCP tools, and its file-backed implementation.
// Node-only. Tool inputs reach this file, so every id is checked as a slug before any path is built,
// every directory is checked to be a real folder inside the store (no links), writes are atomic and
// serialised per id, and asset names are derived here, never taken from the client.
// oxlint-disable-next-line triple-slash-reference -- jsdom ships no types; tests type-check this file under tsconfig.app.json too
/// <reference path="./jsdom.d.ts" />
/* oxlint-disable no-control-regex -- control characters are matched on purpose (refused or escaped) */
import * as fsp from 'node:fs/promises'
import { constants as fsConstants, type Stats } from 'node:fs'
import * as path from 'node:path'
import { createHash } from 'node:crypto'
import { JSDOM } from 'jsdom'
import type { WindowLike } from 'dompurify'
import type { ContentError, Lesson, Result, Unit } from '../src/content/types'
import { RESERVED_IDS, SLUG_RE, validateLesson, validateUnit } from '../src/content/validate'
import { sanitizeLessonHtml } from '../src/content/sanitize'
import {
  ASSET_FILE_RE, FileLock, IMAGE_TYPES, KeyedLock, LOCK_FILE, LockBusy, WINDOWS_DEVICE_RE,
  cleanTemps, isInside, nameStem, ordered, safeAssetName, sniffImage, stableJson, writeFileAtomic,
} from './fsutil'

export interface ContentStore {
  /** Valid units, sorted by order, then id. */
  listUnits(): Promise<Unit[]>
  getUnit(id: string): Promise<{ unit: Unit; lessons: Lesson[] } | null>
  putUnit(unit: Unit, opts?: { expectedRevision?: number }): Promise<Result<Unit>>
  deleteUnit(id: string): Promise<Result<{ deletedLessons: string[] }>>
  /** Lesson ids are unique across all units. */
  getLesson(id: string): Promise<Lesson | null>
  putLesson(lesson: Lesson, opts?: { expectedRevision?: number }): Promise<Result<Lesson>>
  deleteLesson(id: string): Promise<Result<void>>
  putAsset(bytes: Uint8Array, name: string, mime: string): Promise<Result<{ url: string }>>
  /** Urls (`lesson-assets/…`) of the stored pictures, sorted. */
  listAssets(): Promise<string[]>
  /** Files that were skipped while reading (not JSON, invalid, too large, links…), sorted by file. */
  problems(): Promise<{ file: string; message: string }[]>
  /**
   * Ids taken on disk, from folder and file names only (nothing is parsed): every unit folder and lesson
   * file whose name is a valid id, readable or not. Used so new ids never land on an unreadable file.
   */
  idsOnDisk(): Promise<{ units: string[]; lessons: { id: string; unitId: string }[] }>
  /**
   * Ids of deleted units and lessons (content/.deleted-ids.json): never given to a new unit or lesson,
   * because pupils' saved progress is kept by lesson id. Read leniently: a damaged file retires every
   * id-like word in it.
   */
  retiredIds(): Promise<{ units: string[]; lessons: string[] }>
  /** Every file and folder inside a unit's folder (paths relative to it, sorted), or null when there is no such unit folder. */
  unitFiles(id: string): Promise<string[] | null>
}

/** content/.deleted-ids.json: ids of deleted units and lessons (committed, so every copy of the repository knows them). */
export const RETIRED_FILE = '.deleted-ids.json'

// ----- limits -----

export const STORE_LIMITS = {
  /** Content files larger than this are not read. */
  fileBytes: 1024 * 1024,
  assetBytes: 1024 * 1024,
  assets: 200,
  assetNameChars: 255,
} as const

// ----- messages (drafted wording, listed in docs/superpowers/plans/ui-wording-for-review.md) -----

const clip = (v: string, n = 80) => (v.length > n ? v.slice(0, n) + '…' : v).replace(/[\u0000-\u001f\u007f]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'))

const MSG = {
  notText: 'Expected text (a string).',
  slug: (v: string) => `Must be a slug: lowercase letters a–z, digits and hyphens, starting with a letter or digit, at most 64 characters (got "${clip(v)}").`,
  reserved: (id: string) => `"${id}" is a reserved word: choose another id.`,
  device: (id: string) => `"${id}" is a reserved device name on Windows: choose another id.`,
  conflict: (title: string, rev: number) => `"${title}" changed since you read it: the current revision is ${rev}. Read it again and retry.`,
  noUnit: (id: string) => `Unit "${id}" does not exist.`,
  noUnitForLesson: (id: string) => `Unit "${id}" does not exist: create it first or use an existing unit id.`,
  noLesson: (id: string) => `Lesson "${id}" does not exist.`,
  lessonElsewhere: (id: string, unitId: string) => `Lesson "${id}" already exists in unit "${unitId}": lesson ids must be unique across all units.`,
  bodyRemoved: (removed: string[]) => `The lesson text has content that is not allowed: ${removed.join('; ')}. Remove it and try again.`,
  link: (rel: string) => `"${rel}" is a link to somewhere outside the content folder: the store will not write there. Remove the link.`,
  notFolder: (rel: string) => `"${rel}" is not a folder: move it away and try again.`,
  notFile: (rel: string) => `"${rel}" is not a file: move it away and try again.`,
  writeFailed: (code: string) => `The file could not be saved (${code}). Try again.`,
  // problems() (files skipped while reading)
  pNotJson: 'This file is not valid JSON, so it was skipped.',
  pInvalid: (details: string) => `This file has invalid content, so it was skipped: ${details}`,
  pTooLarge: 'This file is larger than 1 MB, so it was skipped.',
  pLink: 'This is a link to somewhere outside the content folder, so it was skipped.',
  pNotFile: 'This is not a file, so it was skipped.',
  pNotFolder: 'This is not a folder, so it was skipped.',
  pStray: 'This file does not belong in the content folder, so it was ignored.',
  pBadUnitName: 'This folder name is not a valid unit id, so it was skipped.',
  pBadLessonName: 'This file name is not a valid lesson id, so it was skipped.',
  pNoUnitFile: 'This unit folder has no unit.json, so it was skipped.',
  pUnreadable: (code: string) => `This could not be read (${code}), so it was skipped.`,
  pDuplicate: (unitId: string) => `A lesson with this id is also in unit "${unitId}": lesson ids must be unique, so this copy was skipped.`,
  pWrongId: (expected: string, got: string) => `id: Must be "${expected}" (where this file is stored), got "${got}".`,
  // assets
  notBytes: 'Expected the picture\'s bytes.',
  empty: 'The picture is empty.',
  tooBig: (n: number) => `The picture is ${(n / (1024 * 1024)).toFixed(1)} MB; pictures can be at most 1 MB. Make it smaller and try again.`,
  notImage: 'This file is not a PNG, JPEG, GIF or WebP picture (HTML, SVG and other files are not allowed).',
  wrongMime: (label: string, got: string, want: string) => `The picture is a ${label} image but was sent as "${clip(got, 60)}": send it as ${want}.`,
  badName: `A picture name must be text of 1 to ${STORE_LIMITS.assetNameChars} characters without control characters.`,
  trailingDot: 'A picture name cannot end with a dot or a space.',
  deviceName: (name: string) => `"${clip(name, 60)}" is a reserved device name on Windows: choose another name.`,
  tooMany: `There are already ${STORE_LIMITS.assets} pictures, the most allowed. Delete unused files from public/lesson-assets in your repository first (pictures no lesson uses), then try again.`,
  busy: 'Another authoring server (for example Claude Desktop and Claude Code open on the same repository) is saving a change right now, so nothing was saved. Try again in a moment.',
  retiredLesson: (id: string) => `The lesson id "${id}" belonged to a deleted lesson and is never reused (pupils' saved progress is kept by lesson id). Create the lesson again to get a new id.`,
  retiredUnit: (id: string) => `The unit id "${id}" belonged to a deleted unit and is never reused. Create the unit again to get a new id.`,
  idTaken: (id: string, unitId: string) => `The lesson id "${id}" was just taken by a lesson in unit "${unitId}".`,
  hashClash: 'A different picture already has this name. Rename the picture and try again.',
}

const fail = <T,>(errors: ContentError[]): Result<T> => ({ ok: false, errors })
const err = <T,>(p: string, message: string): Result<T> => fail([{ path: p, message }])

/** Checks an id from a tool before any path is built from it. Null when it is safe to use. */
export function idError(id: unknown): string | null {
  if (typeof id !== 'string') return MSG.notText
  if (!SLUG_RE.test(id)) return MSG.slug(id)
  if (RESERVED_IDS.has(id)) return MSG.reserved(id)
  if (WINDOWS_DEVICE_RE.test(id)) return MSG.device(id)
  return null
}

const errCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e && typeof e.code === 'string' ? e.code : 'error')
const isMissing = (e: unknown) => errCode(e) === 'ENOENT' || errCode(e) === 'ENOTDIR'

async function lstatOrNull(p: string): Promise<Stats | null> {
  try { return await fsp.lstat(p) } catch (e) { if (isMissing(e)) return null; throw e }
}

async function readdirOrEmpty(p: string): Promise<string[]> {
  try { return (await fsp.readdir(p)).sort() } catch (e) { if (isMissing(e)) return []; throw e }
}

type Report = (file: string, message: string) => void
const ignore: Report = () => {}

type DirResult = { dir: string } | { missing: true } | { error: string }

interface FoundUnit { unit: Unit; dir: string }

const byOrderThenId = <T extends { order: number; id: string }>(a: T, b: T) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export interface FileStoreOptions {
  /** The DOM window used to sanitise lesson text; the MCP server passes its one shared jsdom window. */
  window?: WindowLike
  /** Cross-process lock timings (tests shorten them); see FileLock. */
  lock?: { timeoutMs?: number; staleMs?: number }
}

/** Unit and lesson ids from the retired-ids file's text (lenient: see ContentStore.retiredIds). */
export function parseRetired(text: string): { units: string[]; lessons: string[] } {
  const ids = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && idError(v) === null) : [])
  try {
    const o = JSON.parse(text) as { units?: unknown; lessons?: unknown }
    if (o && typeof o === 'object' && !Array.isArray(o)) return { units: [...new Set(ids(o.units))].sort(), lessons: [...new Set(ids(o.lessons))].sort() }
  } catch { /* damaged (a merge conflict?): fall through */ }
  const words = [...new Set([...text.matchAll(/"([^"\\\n]{1,64})"/g)].map(m => m[1]).filter(w => idError(w) === null && w !== 'units' && w !== 'lessons'))].sort()
  return { units: words, lessons: words }
}

const retiredJson = (r: { units: string[]; lessons: string[] }) => JSON.stringify({ units: [...new Set(r.units)].sort(), lessons: [...new Set(r.lessons)].sort() }, null, 2) + '\n'

/** A file-backed store under `root/content/units` and `root/public/lesson-assets` (`root` = repository root). */
export function createFileStore(root: string, opts: FileStoreOptions = {}): ContentStore {
  const rootAbs = path.resolve(root)
  const locks = new KeyedLock()
  const inflight = new Set<string>()
  let realRoot: string | null = null
  let domWindow: WindowLike | null = opts.window ?? null
  const fileLock = new FileLock(async () => {
    const base = await baseDir(true)
    if (!('dir' in base)) throw Object.assign(new Error('no root'), { code: 'ENOENT' })
    await fsp.mkdir(path.join(base.dir, 'content'), { recursive: true })
    return path.join(base.dir, 'content', LOCK_FILE)
  }, opts.lock)

  /** Runs a write under the cross-process lock (every write and read-modify-write of the store). */
  async function exclusive<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await fileLock.run(fn)
    } catch (e) {
      if (e instanceof LockBusy) return err('', MSG.busy)
      return err('', MSG.writeFailed(errCode(e)))
    }
  }

  /** content/ as a real folder inside the store, for the retired-ids file. */
  async function contentDir(create: boolean): Promise<DirResult> {
    const base = await baseDir(create)
    if (!('dir' in base)) return base
    return childDir(base.dir, 'content', create)
  }

  async function readRetired(): Promise<{ units: string[]; lessons: string[] }> {
    const d = await contentDir(false)
    if (!('dir' in d)) return { units: [], lessons: [] }
    const file = path.join(d.dir, RETIRED_FILE)
    const st = await lstatOrNull(file)
    if (!st || !st.isFile()) return { units: [], lessons: [] }
    return parseRetired(await fsp.readFile(file, 'utf8'))
  }

  /** Adds ids to the retired-ids file (called under the lock, after a delete). */
  async function retire(add: { units?: string[]; lessons?: string[] }): Promise<void> {
    const cur = await readRetired()
    const next = { units: [...cur.units, ...(add.units ?? [])], lessons: [...cur.lessons, ...(add.lessons ?? [])] }
    const d = await contentDir(true)
    if (!('dir' in d)) throw Object.assign(new Error('no content folder'), { code: 'ENOENT' })
    const st = await lstatOrNull(path.join(d.dir, RETIRED_FILE))
    if (st && !st.isFile()) throw Object.assign(new Error('not a file'), { code: 'EISDIR' })
    await writeFileAtomic(d.dir, RETIRED_FILE, retiredJson(next), inflight)
  }

  const rel = (p: string) => path.relative(realRoot ?? rootAbs, p).split(path.sep).join('/')

  async function baseDir(create: boolean): Promise<DirResult> {
    if (realRoot) return { dir: realRoot }
    if (create) await fsp.mkdir(rootAbs, { recursive: true })
    try {
      realRoot = await fsp.realpath(rootAbs)
      return { dir: realRoot }
    } catch (e) {
      if (isMissing(e)) return { missing: true }
      throw e
    }
  }

  /**
   * `parent/seg` as a real folder inside the store: never a link (checked with lstat and realpath),
   * created when `create`. `parent` must itself come from this function or baseDir.
   */
  async function childDir(parent: string, seg: string, create: boolean): Promise<DirResult> {
    const p = path.join(parent, seg)
    if (!isInside(parent, p) || path.dirname(p) !== parent) return { error: MSG.link(rel(p)) }
    let st = await lstatOrNull(p)
    if (!st) {
      if (!create) return { missing: true }
      try { await fsp.mkdir(p) } catch (e) { if (errCode(e) !== 'EEXIST') throw e }
      st = await fsp.lstat(p)
    }
    if (st.isSymbolicLink()) return { error: MSG.link(rel(p)) }
    if (!st.isDirectory()) return { error: MSG.notFolder(rel(p)) }
    const real = await fsp.realpath(p)
    if (real !== p || !realRoot || !isInside(realRoot, real)) return { error: MSG.link(rel(p)) }
    return { dir: real }
  }

  async function storeDir(which: 'units' | 'assets', create: boolean): Promise<DirResult> {
    const base = await baseDir(create)
    if (!('dir' in base)) return base
    const [a, b] = which === 'units' ? ['content', 'units'] : ['public', 'lesson-assets']
    const first = await childDir(base.dir, a, create)
    if (!('dir' in first)) return first
    return childDir(first.dir, b, create)
  }

  /** Reads a JSON file that must be a plain file (not a link) of at most 1 MB. */
  async function readJson(file: string, report: Report): Promise<{ value: unknown } | null> {
    const st = await lstatOrNull(file)
    if (!st) return null
    if (st.isSymbolicLink()) { report(rel(file), MSG.pLink); return null }
    if (!st.isFile()) { report(rel(file), MSG.pNotFile); return null }
    if (st.size > STORE_LIMITS.fileBytes) { report(rel(file), MSG.pTooLarge); return null }
    let text: string
    try {
      const fh = await fsp.open(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0))
      try {
        if ((await fh.stat()).size > STORE_LIMITS.fileBytes) { report(rel(file), MSG.pTooLarge); return null }
        text = await fh.readFile('utf8')
      } finally {
        await fh.close()
      }
    } catch (e) {
      if (isMissing(e)) return null
      report(rel(file), errCode(e) === 'ELOOP' ? MSG.pLink : MSG.pUnreadable(errCode(e)))
      return null
    }
    try {
      return { value: JSON.parse(text) as unknown }
    } catch {
      report(rel(file), MSG.pNotJson)
      return null
    }
  }

  const details = (errors: ContentError[]) =>
    errors.slice(0, 5).map(e => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; ') + (errors.length > 5 ? ` (and ${errors.length - 5} more)` : '')

  async function readUnit(unitsDir: string, id: string, report: Report): Promise<FoundUnit | null> {
    const d = await childDir(unitsDir, id, false)
    if ('missing' in d) return null
    if ('error' in d) { report(rel(path.join(unitsDir, id)), (await lstatOrNull(path.join(unitsDir, id)))?.isSymbolicLink() ? MSG.pLink : MSG.pNotFolder); return null }
    const file = path.join(d.dir, 'unit.json')
    const raw = await readJson(file, report)
    if (!raw) {
      if (!(await lstatOrNull(file))) report(rel(d.dir), MSG.pNoUnitFile)
      return null
    }
    const v = validateUnit(raw.value)
    if (!v.ok) { report(rel(file), MSG.pInvalid(details(v.errors))); return null }
    if (v.value.id !== id) { report(rel(file), MSG.pInvalid(MSG.pWrongId(id, v.value.id))); return null }
    return { unit: v.value, dir: d.dir }
  }

  async function scanUnits(report: Report): Promise<FoundUnit[]> {
    const u = await storeDir('units', false)
    if ('missing' in u) return []
    if ('error' in u) { report('content/units', MSG.pLink); return [] }
    const names = await readdirOrEmpty(u.dir)
    await cleanTemps(u.dir, names, inflight)
    const found: FoundUnit[] = []
    for (const name of names) {
      if (name.startsWith('.')) continue
      const p = path.join(u.dir, name)
      const st = await lstatOrNull(p)
      if (!st) continue
      if (st.isSymbolicLink()) { report(rel(p), MSG.pLink); continue }
      if (!st.isDirectory()) { report(rel(p), MSG.pStray); continue }
      if (idError(name) !== null) { report(rel(p), MSG.pBadUnitName); continue }
      const f = await readUnit(u.dir, name, report)
      if (f) found.push(f)
    }
    return found.sort((a, b) => byOrderThenId(a.unit, b.unit))
  }

  async function scanLessons(unit: FoundUnit, report: Report): Promise<Lesson[]> {
    await cleanTemps(unit.dir, await readdirOrEmpty(unit.dir), inflight)
    const d = await childDir(unit.dir, 'lessons', false)
    if ('missing' in d) return []
    if ('error' in d) { report(rel(path.join(unit.dir, 'lessons')), MSG.pLink); return [] }
    const names = await readdirOrEmpty(d.dir)
    await cleanTemps(d.dir, names, inflight)
    const lessons: Lesson[] = []
    for (const name of names) {
      if (name.startsWith('.')) continue
      const m = /^(.*)\.json$/.exec(name)
      if (!m || idError(m[1]) !== null) { report(rel(path.join(d.dir, name)), MSG.pBadLessonName); continue }
      const l = await readLesson(d.dir, m[1], unit.unit.id, report)
      if (l) lessons.push(l)
    }
    return lessons.sort(byOrderThenId)
  }

  async function readLesson(lessonsDir: string, id: string, unitId: string, report: Report): Promise<Lesson | null> {
    const file = path.join(lessonsDir, id + '.json')
    const raw = await readJson(file, report)
    if (!raw) return null
    const v = validateLesson(raw.value, { expectId: id, expectUnitId: unitId })
    if (!v.ok) { report(rel(file), MSG.pInvalid(details(v.errors))); return null }
    return v.value
  }

  /** Where lesson `id` is stored (the first unit in order that has a file of that name), if anywhere. */
  async function findLesson(id: string): Promise<{ unit: FoundUnit; lessonsDir: string; file: string; stat: Stats } | null> {
    for (const unit of await scanUnits(ignore)) {
      const d = await childDir(unit.dir, 'lessons', false)
      if (!('dir' in d)) continue
      const file = path.join(d.dir, id + '.json')
      const stat = await lstatOrNull(file)
      if (stat) return { unit, lessonsDir: d.dir, file, stat }
    }
    return null
  }

  /** The stored revision and title of a file being replaced (read leniently so an invalid file still counts). */
  async function currentOf(file: string): Promise<{ revision: number; title?: string } | null> {
    const raw = await readJson(file, ignore)
    if (!raw || raw.value === null || typeof raw.value !== 'object') return null
    const o = raw.value as { revision?: unknown; title?: unknown }
    const revision = typeof o.revision === 'number' && Number.isInteger(o.revision) && o.revision >= 0 ? o.revision : 0
    return { revision, title: typeof o.title === 'string' ? o.title : undefined }
  }

  function conflict<T>(expected: number | undefined, cur: { revision: number; title?: string } | null, fallbackTitle: string): Result<T> | null {
    if (expected === undefined) return null
    const revision = cur?.revision ?? 0
    return expected === revision ? null : err('revision', MSG.conflict(cur?.title ?? fallbackTitle, revision))
  }

  async function guarded<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    try { return await fn() } catch (e) { return err('', MSG.writeFailed(errCode(e))) }
  }

  function sanitize(html: string): { html: string } | { error: string } {
    domWindow ??= new JSDOM('').window as unknown as WindowLike
    const s = sanitizeLessonHtml(html, { window: domWindow })
    if (s.error) return { error: s.error }
    if (s.removed.length > 0) return { error: MSG.bodyRemoved(s.removed) }
    return { html: s.html }
  }

  const ids = {
    unitKey: (id: string) => 'unit:' + id,
    lessonKey: (id: string) => 'lesson:' + id,
  }

  return {
    async listUnits() {
      try { return (await scanUnits(ignore)).map(f => f.unit) } catch { return [] }
    },

    async getUnit(id) {
      if (idError(id) !== null) return null
      try {
        const u = await storeDir('units', false)
        if (!('dir' in u)) return null
        const f = await readUnit(u.dir, id, ignore)
        if (!f) return null
        return { unit: f.unit, lessons: await scanLessons(f, ignore) }
      } catch {
        return null
      }
    },

    async putUnit(input, opts = {}) {
      const v = validateUnit(input)
      if (!v.ok) return v
      const id = v.value.id
      const bad = idError(id)
      if (bad) return err('id', bad)
      return exclusive(() => locks.run(ids.unitKey(id), true, () => guarded(async () => {
        const u = await storeDir('units', true)
        if (!('dir' in u)) return err('id', 'error' in u ? u.error : MSG.noUnit(id))
        if (!(await lstatOrNull(path.join(u.dir, id, 'unit.json'))) && (await readRetired()).units.includes(id)) {
          return err(opts.expectedRevision === 0 ? 'revision' : 'id', MSG.retiredUnit(id))
        }
        const d = await childDir(u.dir, id, true)
        if (!('dir' in d)) return err('id', 'error' in d ? d.error : MSG.noUnit(id))
        const file = path.join(d.dir, 'unit.json')
        const st = await lstatOrNull(file)
        if (st && st.isSymbolicLink()) return err('id', MSG.link(rel(file)))
        if (st && !st.isFile()) return err('id', MSG.notFile(rel(file)))
        const cur = st ? await currentOf(file) : null
        const c = conflict<Unit>(opts.expectedRevision, cur, v.value.title)
        if (c) return c
        const value = ordered.unit({ ...v.value, revision: (cur?.revision ?? 0) + 1 })
        await writeFileAtomic(d.dir, 'unit.json', stableJson.unit(value), inflight)
        await cleanTemps(d.dir, await readdirOrEmpty(d.dir), inflight)
        return { ok: true, value }
      })))
    },

    async deleteUnit(id) {
      const bad = idError(id)
      if (bad) return err('id', bad)
      return exclusive(() => locks.run(ids.unitKey(id), true, () => guarded(async () => {
        const u = await storeDir('units', false)
        if ('missing' in u) return err('id', MSG.noUnit(id))
        if ('error' in u) return err('id', u.error)
        const d = await childDir(u.dir, id, false)
        if ('missing' in d) return err('id', MSG.noUnit(id))
        if ('error' in d) return err('id', d.error)
        const lessonsDir = await childDir(d.dir, 'lessons', false)
        const deletedLessons: string[] = []
        if ('dir' in lessonsDir) {
          for (const name of await readdirOrEmpty(lessonsDir.dir)) {
            const m = /^(.*)\.json$/.exec(name)
            if (m && idError(m[1]) === null && (await lstatOrNull(path.join(lessonsDir.dir, name)))?.isFile()) deletedLessons.push(m[1])
          }
        }
        // Remove exactly this unit's folder: re-resolved, a direct child of the units folder, not a link.
        const real = await fsp.realpath(d.dir)
        if (real !== d.dir || path.dirname(real) !== u.dir || !isInside(u.dir, real)) return err('id', MSG.link(rel(d.dir)))
        await retire({ units: [id], lessons: deletedLessons })
        await fsp.rm(real, { recursive: true, force: false })
        return { ok: true, value: { deletedLessons: deletedLessons.sort() } }
      })))
    },

    async getLesson(id) {
      if (idError(id) !== null) return null
      try {
        const found = await findLesson(id)
        if (!found) return null
        return await readLesson(found.lessonsDir, id, found.unit.unit.id, ignore)
      } catch {
        return null
      }
    },

    async putLesson(input, opts = {}) {
      const v = validateLesson(input)
      if (!v.ok) return v
      const { id, unitId } = v.value
      for (const [p, x] of [['id', id], ['unitId', unitId]] as const) {
        const bad = idError(x)
        if (bad) return err(p, bad)
      }
      const s = sanitize(v.value.bodyHtml)
      if ('error' in s) return err('bodyHtml', s.error)
      const lesson: Lesson = { ...v.value, bodyHtml: s.html }
      return exclusive(() => locks.run(ids.lessonKey(id), true, () => locks.run(ids.unitKey(unitId), false, () => guarded(async () => {
        const u = await storeDir('units', false)
        if ('error' in u) return err('unitId', u.error)
        const unit = 'dir' in u ? await readUnit(u.dir, unitId, ignore) : null
        if (!unit) return err('unitId', MSG.noUnitForLesson(unitId))
        // Checked under the cross-process lock, so two servers cannot both take a new id.
        const creating = opts.expectedRevision === 0
        const existing = await findLesson(id)
        if (existing && existing.unit.unit.id !== unitId) {
          return creating ? err('revision', MSG.idTaken(id, existing.unit.unit.id)) : err('id', MSG.lessonElsewhere(id, existing.unit.unit.id))
        }
        if (!existing && (await readRetired()).lessons.includes(id)) return err(creating ? 'revision' : 'id', MSG.retiredLesson(id))
        if (existing && existing.stat.isSymbolicLink()) return err('id', MSG.link(rel(existing.file)))
        if (existing && !existing.stat.isFile()) return err('id', MSG.notFile(rel(existing.file)))
        const cur = existing ? await currentOf(existing.file) : null
        const c = conflict<Lesson>(opts.expectedRevision, cur, lesson.title)
        if (c) return c
        const d = await childDir(unit.dir, 'lessons', true)
        if (!('dir' in d)) return err('unitId', 'error' in d ? d.error : MSG.noUnitForLesson(unitId))
        const value = ordered.lesson({ ...lesson, revision: (cur?.revision ?? 0) + 1 })
        await writeFileAtomic(d.dir, id + '.json', stableJson.lesson(value), inflight)
        await cleanTemps(d.dir, await readdirOrEmpty(d.dir), inflight)
        return { ok: true, value }
      }))))
    },

    async deleteLesson(id) {
      const bad = idError(id)
      if (bad) return err('id', bad)
      return exclusive(() => locks.run(ids.lessonKey(id), true, () => guarded(async () => {
        const found = await findLesson(id)
        if (!found) return err('id', MSG.noLesson(id))
        return locks.run(ids.unitKey(found.unit.unit.id), false, () => guarded(async () => {
          const st = await lstatOrNull(found.file)
          if (!st) return err<void>('id', MSG.noLesson(id))
          if (!isInside(found.lessonsDir, found.file)) return err<void>('id', MSG.link(rel(found.file)))
          await retire({ lessons: [id] })
          await fsp.unlink(found.file) // removes a link itself, never what it points to
          return { ok: true, value: undefined }
        }))
      })))
    },

    async putAsset(bytes, name, mime) {
      if (!(bytes instanceof Uint8Array)) return err('bytes', MSG.notBytes)
      if (bytes.length === 0) return err('bytes', MSG.empty)
      if (bytes.length > STORE_LIMITS.assetBytes) return err('bytes', MSG.tooBig(bytes.length))
      const kind = sniffImage(bytes)
      if (!kind) return err('bytes', MSG.notImage)
      const type = IMAGE_TYPES.get(kind)!
      if (typeof mime !== 'string') return err('mime', MSG.notText)
      const claimed = mime.split(';')[0].trim().toLowerCase()
      if (!type.accepted.includes(claimed)) return err('mime', MSG.wrongMime(type.label, mime, type.mime))
      if (typeof name !== 'string' || name.length === 0 || name.length > STORE_LIMITS.assetNameChars || /[\u0000-\u001f\u007f]/.test(name)) return err('name', MSG.badName)
      if (/[. ]$/.test(name)) return err('name', MSG.trailingDot)
      const base = name.split(/[\\/]/).pop() ?? ''
      const safe = safeAssetName(name)
      if (WINDOWS_DEVICE_RE.test(base.split('.')[0].trim()) || WINDOWS_DEVICE_RE.test(nameStem(name).trim()) || WINDOWS_DEVICE_RE.test(safe)) {
        return err('name', MSG.deviceName(base))
      }
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8)
      const fileName = `${hash}-${safe}.${type.ext}`
      return exclusive(() => locks.run('assets', true, () => guarded(async () => {
        const d = await storeDir('assets', true)
        if (!('dir' in d)) return err('bytes', 'error' in d ? d.error : MSG.writeFailed('ENOENT'))
        const names = await readdirOrEmpty(d.dir)
        await cleanTemps(d.dir, names, inflight)
        // Identical bytes are stored once, whatever name they were sent with.
        for (const n of names) {
          if (!ASSET_FILE_RE.test(n) || !n.startsWith(hash + '-') || !n.endsWith('.' + type.ext)) continue
          const p = path.join(d.dir, n)
          const st = await lstatOrNull(p)
          if (!st || !st.isFile() || st.size !== bytes.length) continue
          const existing = await fsp.readFile(p)
          if (Buffer.compare(existing, bytes) === 0) return { ok: true, value: { url: 'lesson-assets/' + n } }
          if (n === fileName) return err('name', MSG.hashClash)
        }
        const target = await lstatOrNull(path.join(d.dir, fileName))
        if (target) return err('name', MSG.hashClash)
        const count = names.filter(n => ASSET_FILE_RE.test(n)).length
        if (count >= STORE_LIMITS.assets) return err('bytes', MSG.tooMany)
        await writeFileAtomic(d.dir, fileName, bytes, inflight)
        return { ok: true, value: { url: 'lesson-assets/' + fileName } }
      })))
    },

    async listAssets() {
      try {
        const d = await storeDir('assets', false)
        if (!('dir' in d)) return []
        const names = await readdirOrEmpty(d.dir)
        await cleanTemps(d.dir, names, inflight)
        const urls: string[] = []
        for (const n of names) {
          if (!ASSET_FILE_RE.test(n)) continue
          if ((await lstatOrNull(path.join(d.dir, n)))?.isFile()) urls.push('lesson-assets/' + n)
        }
        return urls.sort()
      } catch {
        return []
      }
    },

    async retiredIds() {
      try { return await readRetired() } catch { return { units: [], lessons: [] } }
    },

    async unitFiles(id) {
      if (idError(id) !== null) return null
      try {
        const u = await storeDir('units', false)
        if (!('dir' in u)) return null
        const d = await childDir(u.dir, id, false)
        if (!('dir' in d)) return null
        const out: string[] = []
        const walk = async (dir: string, prefix: string) => {
          for (const name of await readdirOrEmpty(dir)) {
            const p = path.join(dir, name)
            const st = await lstatOrNull(p)
            if (!st) continue
            out.push(prefix + name + (st.isDirectory() ? '/' : ''))
            if (st.isDirectory() && !st.isSymbolicLink()) await walk(p, prefix + name + '/')
          }
        }
        await walk(d.dir, '')
        return out.sort()
      } catch {
        return null
      }
    },

    async idsOnDisk() {
      const units: string[] = []
      const lessons: { id: string; unitId: string }[] = []
      try {
        const u = await storeDir('units', false)
        if (!('dir' in u)) return { units, lessons }
        for (const name of await readdirOrEmpty(u.dir)) {
          if (idError(name) !== null || !(await lstatOrNull(path.join(u.dir, name)))?.isDirectory()) continue
          units.push(name)
          const d = await childDir(u.dir, name, false)
          if (!('dir' in d)) continue
          const l = await childDir(d.dir, 'lessons', false)
          if (!('dir' in l)) continue
          for (const f of await readdirOrEmpty(l.dir)) {
            const m = /^(.*)\.json$/.exec(f)
            if (m && idError(m[1]) === null) lessons.push({ id: m[1], unitId: name })
          }
        }
      } catch {
        // Reading names only; anything odd is reported by problems().
      }
      return { units, lessons }
    },

    async problems() {
      const found = new Map<string, Set<string>>()
      const report: Report = (file, message) => {
        let s = found.get(file)
        if (!s) { s = new Set(); found.set(file, s) }
        s.add(message)
      }
      try {
        const lessonUnit = new Map<string, string>()
        for (const unit of await scanUnits(report)) {
          for (const l of await scanLessons(unit, report)) {
            const first = lessonUnit.get(l.id)
            if (first !== undefined) report(`content/units/${unit.unit.id}/lessons/${l.id}.json`, MSG.pDuplicate(first))
            else lessonUnit.set(l.id, unit.unit.id)
          }
        }
      } catch (e) {
        report('content/units', MSG.pUnreadable(errCode(e)))
      }
      const out: { file: string; message: string }[] = []
      for (const file of [...found.keys()].sort()) for (const message of found.get(file)!) out.push({ file, message })
      return out
    },
  }
}

