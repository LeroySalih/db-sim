// Node-only helpers for the file-backed content store: stable JSON, atomic writes, temp-file cleanup,
// per-key locks, path containment, image sniffing and safe asset names. Never imported by the app.
import * as fsp from 'node:fs/promises'
import { readFileSync, unlinkSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { randomBytes } from 'node:crypto'
import type { Exercise, Lesson, SuccessCriterion, Unit } from '../src/content/types'

// ----- stable JSON (2-space indent, keys in the type's declared order, trailing newline) -----

type Obj = Record<string, unknown>

/**
 * A copy of `x` with the `declared` keys first, in that order, then any other keys in their own order
 * (so a field added to the type later is kept, never silently dropped). Null-prototype result.
 */
function orderKeys(x: object, declared: readonly string[]): Obj {
  const src = x as Obj
  const out: Obj = Object.create(null) as Obj
  for (const k of declared) if (Object.hasOwn(src, k)) out[k] = src[k]
  for (const k of Object.keys(src)) if (!declared.includes(k)) out[k] = src[k]
  return out
}

/** Declared key order of each content type (types.ts, spec §5.1). */
export const KEY_ORDER = {
  unit: ['id', 'title', 'summary', 'order', 'status', 'revision'],
  lesson: ['id', 'unitId', 'title', 'order', 'status', 'revision', 'bodyHtml', 'hints', 'walkthrough', 'exercise'],
  exercise: ['start', 'successCriteria', 'example'],
  start: ['scenario', 'relationships', 'tables', 'withoutKeys', 'savedQueries', 'forms', 'reports'],
  criterion: ['id', 'text', 'checks', 'selfCheck'],
  /** A check's own fields keep the client's order, after id and kind. */
  check: ['id', 'kind'],
  example: ['model', 'data'],
} as const

function orderedUnit(u: Unit): Obj {
  return orderKeys(u, KEY_ORDER.unit)
}

function orderedCriterion(c: SuccessCriterion): Obj {
  const out = orderKeys(c, KEY_ORDER.criterion)
  if (Array.isArray(out.checks)) out.checks = (out.checks as object[]).map(k => orderKeys(k, KEY_ORDER.check))
  return out
}

function orderedExercise(e: Exercise): Obj {
  const out = orderKeys(e, KEY_ORDER.exercise)
  if (out.start && typeof out.start === 'object') out.start = orderKeys(out.start, KEY_ORDER.start)
  if (Array.isArray(out.successCriteria)) out.successCriteria = (out.successCriteria as SuccessCriterion[]).map(orderedCriterion)
  if (out.example && typeof out.example === 'object') out.example = orderKeys(out.example, KEY_ORDER.example)
  return out
}

function orderedLesson(l: Lesson): Obj {
  const out = orderKeys(l, KEY_ORDER.lesson)
  if (out.exercise && typeof out.exercise === 'object') out.exercise = orderedExercise(out.exercise as Exercise)
  return out
}

/** Drops `undefined` properties (JSON.stringify would too) so returned values equal what is read back. */
function plain<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

export const ordered = {
  unit: (u: Unit): Unit => plain(orderedUnit(u)) as unknown as Unit,
  lesson: (l: Lesson): Lesson => plain(orderedLesson(l)) as unknown as Lesson,
}

export const stableJson = {
  unit: (u: Unit): string => JSON.stringify(orderedUnit(u), null, 2) + '\n',
  lesson: (l: Lesson): string => JSON.stringify(orderedLesson(l), null, 2) + '\n',
}

// ----- atomic writes and temp files -----

export const TEMP_PREFIX = '.tmp-'
/** A temp file older than this is a leftover from a crash (a write in progress takes milliseconds). */
export const TEMP_MAX_AGE_MS = 60_000

async function fsyncDir(dir: string): Promise<void> {
  // Makes the rename durable where the platform allows opening a directory (not on Windows).
  try {
    const fh = await fsp.open(dir, 'r')
    try { await fh.sync() } finally { await fh.close() }
  } catch { /* not supported here */ }
}

/**
 * Writes `data` to `dir/name` atomically: a temp file in the same directory, fsync, rename over the
 * target, fsync the directory. `inflight` records temp files in progress so cleanup never removes them.
 */
export async function writeFileAtomic(dir: string, name: string, data: string | Uint8Array, inflight: Set<string>): Promise<void> {
  const tmp = path.join(dir, TEMP_PREFIX + randomBytes(8).toString('hex'))
  inflight.add(tmp)
  try {
    const fh = await fsp.open(tmp, 'wx', 0o644)
    try {
      await fh.writeFile(data)
      await fh.sync()
    } finally {
      await fh.close()
    }
    await fsp.rename(tmp, path.join(dir, name))
    await fsyncDir(dir)
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw e
  } finally {
    inflight.delete(tmp)
  }
}

/** Removes leftover temp files (older than TEMP_MAX_AGE_MS and not in progress here) among `names` in `dir`. */
export async function cleanTemps(dir: string, names: readonly string[], inflight: ReadonlySet<string>): Promise<void> {
  const now = Date.now()
  for (const name of names) {
    if (!name.startsWith(TEMP_PREFIX)) continue
    const p = path.join(dir, name)
    if (inflight.has(p)) continue
    try {
      const st = await fsp.lstat(p)
      if (!st.isDirectory() && now - st.mtimeMs > TEMP_MAX_AGE_MS) await fsp.rm(p, { force: true })
    } catch { /* gone already */ }
  }
}

// ----- locks -----

interface LockState { readers: number; writer: boolean; queue: { write: boolean; grant: () => void }[] }

/**
 * Per-key reader/writer locks, granted first come first served. Writers are exclusive; readers share.
 * Used as a write queue: concurrent writes to one id are serialised, different ids run in parallel.
 */
export class KeyedLock {
  private readonly states = new Map<string, LockState>()

  acquire(key: string, write: boolean): Promise<() => void> {
    let st = this.states.get(key)
    if (!st) { st = { readers: 0, writer: false, queue: [] }; this.states.set(key, st) }
    const state = st
    return new Promise(resolve => {
      state.queue.push({
        write,
        grant: () => {
          let released = false
          resolve(() => {
            if (released) return
            released = true
            if (write) state.writer = false
            else state.readers--
            this.pump(key, state)
          })
        },
      })
      this.pump(key, state)
    })
  }

  async run<T>(key: string, write: boolean, fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire(key, write)
    try { return await fn() } finally { release() }
  }

  private pump(key: string, st: LockState): void {
    while (st.queue.length > 0 && !st.writer) {
      const head = st.queue[0]
      if (head.write) {
        if (st.readers > 0) break
        st.writer = true
      } else {
        st.readers++
      }
      st.queue.shift()
      head.grant()
    }
    if (!st.writer && st.readers === 0 && st.queue.length === 0) this.states.delete(key)
  }
}

// ----- the cross-process lock -----

/** The lock file every authoring server on one repository takes around each write (git-ignored). */
export const LOCK_FILE = '.authoring.lock'

export const FILE_LOCK_DEFAULTS = {
  /** How long a write waits for another server's lock before giving up. */
  timeoutMs: 5_000,
  /** A lock older than this is a leftover (a write holds it for milliseconds). */
  staleMs: 60_000,
} as const

/** Thrown when another process holds the lock for longer than `timeoutMs`. */
export class LockBusy extends Error {
  constructor() { super('lock busy') }
}

const codeOf = (e: unknown) => (e && typeof e === 'object' && 'code' in e && typeof e.code === 'string' ? e.code : '')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Lock files held by this process (path -> token), removed on exit if a write is cut short. */
const heldLocks = new Map<string, string>()
let exitHookInstalled = false
function installExitHook(): void {
  if (exitHookInstalled) return
  exitHookInstalled = true
  process.once('exit', () => {
    for (const [file, token] of heldLocks) {
      try { if (readFileSync(file, 'utf8').includes(token)) unlinkSync(file) } catch { /* gone already */ }
    }
  })
}

/** True when the process `pid` on this machine is gone (only ESRCH counts: EPERM means it exists). */
function pidIsGone(pid: number): boolean {
  try { process.kill(pid, 0); return false } catch (e) { return codeOf(e) === 'ESRCH' }
}

/**
 * One writer at a time across processes: Claude Desktop and Claude Code may each run a server on the
 * same repository. Calls in this process queue in order; each then creates `file` exclusively
 * (open 'wx') holding {pid, host, time, token}, retrying with a short backoff for up to `timeoutMs`
 * (then LockBusy). A lock whose process is gone (same host, ESRCH) or older than `staleMs` is moved
 * aside and removed. The lock is always removed in `finally`, and on process exit if still held.
 */
export class FileLock {
  private tail: Promise<unknown> = Promise.resolve()
  private readonly timeoutMs: number
  private readonly staleMs: number
  private readonly fileOf: () => Promise<string>

  constructor(fileOf: () => Promise<string>, opts: { timeoutMs?: number; staleMs?: number } = {}) {
    this.fileOf = fileOf
    this.timeoutMs = opts.timeoutMs ?? FILE_LOCK_DEFAULTS.timeoutMs
    this.staleMs = opts.staleMs ?? FILE_LOCK_DEFAULTS.staleMs
  }

  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(() => this.locked(fn))
    this.tail = next.catch(() => {})
    return next
  }

  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    const file = await this.fileOf()
    const token = await this.acquire(file)
    try {
      return await fn()
    } finally {
      await this.release(file, token)
    }
  }

  private async acquire(file: string): Promise<string> {
    const token = randomBytes(12).toString('hex')
    const body = JSON.stringify({ pid: process.pid, host: os.hostname(), time: new Date().toISOString(), token }) + '\n'
    const deadline = Date.now() + this.timeoutMs
    installExitHook()
    for (let attempt = 0; ; attempt++) {
      try {
        const fh = await fsp.open(file, 'wx', 0o644)
        heldLocks.set(file, token)
        try { await fh.writeFile(body) } finally { await fh.close() }
        return token
      } catch (e) {
        if (heldLocks.get(file) === token) { heldLocks.delete(file); await fsp.rm(file, { force: true }).catch(() => {}) }
        if (codeOf(e) !== 'EEXIST') throw e
      }
      if (await this.removeIfStale(file)) continue
      if (Date.now() >= deadline) throw new LockBusy()
      await sleep(Math.min(2 * 2 ** attempt, 50) + Math.random() * 10)
    }
  }

  /** Removes a leftover lock; true when the lock is gone (so retry at once). */
  private async removeIfStale(file: string): Promise<boolean> {
    let st
    try { st = await fsp.lstat(file) } catch (e) { if (codeOf(e) === 'ENOENT') return true; throw e }
    let raw = ''
    if (st.isFile()) raw = await fsp.readFile(file, 'utf8').catch(() => '')
    let stale = Date.now() - st.mtimeMs > this.staleMs
    if (!stale) {
      try {
        const info = JSON.parse(raw) as { pid?: unknown; host?: unknown }
        if (info.host === os.hostname() && typeof info.pid === 'number' && Number.isInteger(info.pid) && info.pid > 0) stale = pidIsGone(info.pid)
      } catch { /* being written, or not ours: only its age counts */ }
    }
    if (!stale) return false
    // Move it aside (atomic), then make sure it was the lock judged stale before removing it.
    const aside = `${file}.stale-${randomBytes(6).toString('hex')}`
    try { await fsp.rename(file, aside) } catch { return true }
    const moved = st.isFile() ? await fsp.readFile(aside, 'utf8').catch(() => '') : raw
    if (moved !== raw) await fsp.link(aside, file).catch(() => {}) // a new lock was moved by mistake: put it back
    await fsp.rm(aside, { force: true }).catch(() => {})
    return true
  }

  private async release(file: string, token: string): Promise<void> {
    heldLocks.delete(file)
    try {
      if ((await fsp.readFile(file, 'utf8')).includes(token)) await fsp.unlink(file)
    } catch { /* already gone */ }
  }
}

// ----- paths and names -----

/** True when `child` is strictly inside `parent` (both absolute, already resolved). */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** Names Windows reserves for devices (also with any extension). */
export const WINDOWS_DEVICE_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

// ----- images -----

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp'

export const IMAGE_TYPES: ReadonlyMap<ImageKind, { ext: string; mime: string; label: string; accepted: readonly string[] }> = new Map([
  ['png', { ext: 'png', mime: 'image/png', label: 'PNG', accepted: ['image/png'] }],
  ['jpeg', { ext: 'jpg', mime: 'image/jpeg', label: 'JPEG', accepted: ['image/jpeg', 'image/jpg', 'image/pjpeg'] }],
  ['gif', { ext: 'gif', mime: 'image/gif', label: 'GIF', accepted: ['image/gif'] }],
  ['webp', { ext: 'webp', mime: 'image/webp', label: 'WebP', accepted: ['image/webp'] }],
] as const)

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v)
const ascii = (s: string) => [...s].map(ch => ch.charCodeAt(0))

/** The picture type from the file's first bytes (never from its name or claimed type), or null. */
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a'))) return 'gif'
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return 'webp'
  return null
}

export const ASSET_NAME_MAX = 40
/** File names the store writes: `<8-hex sha256 prefix>-<safe name>.<ext>`. */
export const ASSET_FILE_RE = /^[0-9a-f]{8}-[a-z0-9-]{1,40}\.(png|jpg|gif|webp)$/

/** The last path part of a client-supplied name, without its extension. */
export function nameStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

/** Lowercase ASCII letters, digits and hyphens, at most 40 characters; 'image' when nothing is left. */
export function safeAssetName(name: string): string {
  const s = nameStem(name).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, ASSET_NAME_MAX).replace(/-+$/, '')
  return s || 'image'
}
