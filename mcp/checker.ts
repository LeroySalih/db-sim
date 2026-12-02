// Runs lesson dry runs (checkLesson) in a separate, killable child process. The server stays responsive
// while a check runs; jobs are queued one at a time; a job that takes longer than the timeout, uses too
// much memory, crashes the worker or is cancelled kills the worker, which is started again for the next
// job. One warm worker is kept per server.
//
// Memory: --max-old-space-size only limits the JavaScript heap, not sql.js's wasm memory, so while a job
// runs the parent polls the worker's resident size with `ps` (macOS and Linux) and kills it above the
// limit. If `ps` cannot be run the polling stops and only the time limit applies.
import { execFile, fork, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Lesson } from '../src/content/types'
import type { ValidationReport } from '../src/content/validateLesson'
import type { FromWorker, ToWorker } from './checkWorker'

export const DEFAULT_CHECK_TIMEOUT_MS = 20_000
/** JavaScript heap of the worker. */
export const CHECK_HEAP_MB = 512
/** Resident memory (heap + wasm + everything) above which a running check is stopped. */
export const DEFAULT_CHECK_MEMORY_MB = 1024
const MEMORY_POLL_MS = 250
/** Starting the worker (TypeScript loader, sql.js) is not counted in the job's timeout. */
const START_TIMEOUT_MS = 60_000

export type CheckFailureKind = 'timeout' | 'memory' | 'crash' | 'cancelled' | 'unavailable'

export class CheckFailure extends Error {
  readonly kind: CheckFailureKind
  readonly running?: string
  /** For 'unavailable': why the worker could not start (no file contents, no stack). */
  readonly reason?: string
  constructor(kind: CheckFailureKind, running?: string, reason?: string) {
    super(kind)
    this.kind = kind
    this.running = running
    this.reason = reason
  }
}

export interface Checker {
  check(lesson: Lesson, unitTitle: string, signal?: AbortSignal): Promise<ValidationReport>
  /** Kills the worker (pending jobs fail as cancelled). */
  stop(): void
  /** The worker's process id while one runs (tests). */
  pid(): number | undefined
  /** How many workers have been started (tests). */
  starts(): number
  /** The largest resident size seen for the last job, in MB (tests). */
  lastPeakMb(): number
  readonly timeoutMs: number
  readonly memoryMb: number
}

export interface CheckerOptions {
  timeoutMs?: number
  /** Resident memory limit in MB (default 1024, or LESSON_CHECK_MEMORY_MB). */
  memoryMb?: number
  /** A different worker module (tests: one that cannot start). */
  workerFile?: string
}

const here = path.dirname(fileURLToPath(import.meta.url))
const tsxLoader = () => pathToFileURL(path.join(path.dirname(createRequire(import.meta.url).resolve('tsx/package.json')), 'dist/loader.mjs')).href

const envNumber = (name: string) => {
  const v = Number(process.env[name])
  return Number.isFinite(v) && v > 0 ? v : undefined
}

/** Resident size of `pid` in MB, or undefined when `ps` is unavailable or the process is gone. */
export function residentMb(pid: number): Promise<number | undefined> {
  return new Promise(resolve => {
    try {
      execFile('ps', ['-o', 'rss=', '-p', String(pid)], { timeout: 2000 }, (err, stdout) => {
        const kb = Number(String(stdout).trim())
        resolve(err || !Number.isFinite(kb) || kb <= 0 ? undefined : kb / 1024)
      })
    } catch {
      resolve(undefined)
    }
  })
}

export function createChecker(opts: CheckerOptions = {}): Checker {
  const timeoutMs = opts.timeoutMs ?? envNumber('LESSON_CHECK_TIMEOUT_MS') ?? DEFAULT_CHECK_TIMEOUT_MS
  const memoryMb = opts.memoryMb ?? envNumber('LESSON_CHECK_MEMORY_MB') ?? DEFAULT_CHECK_MEMORY_MB
  let child: ChildProcess | undefined
  let ready: Promise<ChildProcess> | undefined
  let started = 0
  let nextId = 1
  let peak = 0
  let queue: Promise<unknown> = Promise.resolve()
  let stopped = false
  let psWorks = true

  /** Kills exactly this worker (never a newer one that replaced it). */
  function kill(c: ChildProcess | undefined) {
    if (!c) return
    if (child === c) { child = undefined; ready = undefined }
    if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL')
  }

  function start(): Promise<ChildProcess> {
    if (ready) return ready
    started++
    let c: ChildProcess
    try {
      c = fork(opts.workerFile ?? path.join(here, 'checkWorker.ts'), [], {
        execArgv: ['--import', tsxLoader(), `--max-old-space-size=${CHECK_HEAP_MB}`],
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      })
    } catch (e) {
      return Promise.reject(new CheckFailure('unavailable', undefined, e instanceof Error ? e.message.slice(0, 200) : 'unknown error'))
    }
    child = c
    const p = new Promise<ChildProcess>((resolve, reject) => {
      const fail = (reason: string) => { cleanup(); kill(c); reject(new CheckFailure('unavailable', undefined, reason)) }
      const timer = setTimeout(() => fail(`it did not start within ${START_TIMEOUT_MS / 1000} s`), START_TIMEOUT_MS)
      const onMsg = (m: FromWorker) => { if (m.type === 'ready') { cleanup(); resolve(c) } }
      const onExit = (code: number | null, signal: string | null) => fail(`it stopped while starting (${signal ?? `exit code ${code}`})`)
      const onError = (e: Error) => fail(e.message.slice(0, 200))
      const cleanup = () => { clearTimeout(timer); c.off('message', onMsg); c.off('exit', onExit); c.off('error', onError) }
      c.on('message', onMsg)
      c.on('exit', onExit)
      c.on('error', onError)
    })
    ready = p
    c.on('exit', () => { if (child === c) { child = undefined; ready = undefined } })
    c.on('error', () => {})
    p.catch(() => {})
    return p
  }

  async function run(lesson: Lesson, unitTitle: string, signal?: AbortSignal): Promise<ValidationReport> {
    if (stopped || signal?.aborted) throw new CheckFailure('cancelled')
    const c = await start()
    const id = nextId++
    let running: string | undefined
    peak = 0
    return new Promise<ValidationReport>((resolve, reject) => {
      let settled = false
      const finish = (f: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        clearInterval(poll)
        c.off('message', onMsg)
        c.off('exit', onExit)
        signal?.removeEventListener('abort', onAbort)
        f()
      }
      const stopWith = (kind: CheckFailureKind) => finish(() => { kill(c); reject(new CheckFailure(kind, running)) })
      const onMsg = (m: FromWorker) => {
        if (!('id' in m) || m.id !== id) return
        if (m.type === 'progress') running = m.label
        else if (m.type === 'done') finish(() => resolve(m.report))
        else if (m.type === 'error') stopWith('crash')
      }
      const onExit = () => finish(() => reject(new CheckFailure(stopped ? 'cancelled' : 'crash', running)))
      const onAbort = () => stopWith('cancelled')
      const timer = setTimeout(() => stopWith('timeout'), timeoutMs)
      let polling = false
      const poll = setInterval(() => {
        if (!psWorks || polling || settled || c.pid === undefined) return
        polling = true
        void residentMb(c.pid).then(mb => {
          polling = false
          if (mb === undefined) { if (c.exitCode === null && c.signalCode === null) psWorks = false; return }
          peak = Math.max(peak, mb)
          if (mb > memoryMb) stopWith('memory')
        })
      }, MEMORY_POLL_MS)
      c.on('message', onMsg)
      c.on('exit', onExit)
      signal?.addEventListener('abort', onAbort)
      try {
        const msg: ToWorker = { type: 'check', id, lesson, unitTitle, deadlineMs: timeoutMs + 10_000 }
        c.send(msg, (err) => { if (err) stopWith('crash') })
      } catch {
        stopWith('crash')
      }
    })
  }

  return {
    timeoutMs,
    memoryMb,
    check(lesson, unitTitle, signal) {
      const job = queue.then(() => run(lesson, unitTitle, signal))
      queue = job.catch(() => {})
      return job
    },
    stop() { stopped = true; kill(child) },
    pid: () => child?.pid,
    starts: () => started,
    lastPeakMb: () => peak,
  }
}
