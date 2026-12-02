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
/** LESSON_CHECK_MEMORY_MB below this is ignored: the worker alone needs about 150 MB to start. */
export const MIN_CHECK_MEMORY_MB = 256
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
  /** False once `ps` polling was switched off after repeated failures (tests). */
  memoryPolling(): boolean
  readonly timeoutMs: number
  readonly memoryMb: number
}

export interface CheckerOptions {
  timeoutMs?: number
  /** Resident memory limit in MB (default 1024, or LESSON_CHECK_MEMORY_MB). */
  memoryMb?: number
  /** A different worker module (tests: one that cannot start). */
  workerFile?: string
  /** Extra environment for the worker (tests). */
  workerEnv?: Record<string, string>
  /** How the resident size is measured (tests inject failures); default `ps`. */
  measure?: (pid: number) => Promise<number | undefined>
  /** Where the one "memory polling disabled" line goes; default stderr (never stdout). */
  log?: (line: string) => void
}

/** Consecutive `ps` failures (with the worker alive and the job running) after which polling stops. */
export const MAX_PS_FAILURES = 3
/** The worker's watchdog thread signals this when its own resident size passes the limit. */
export const MEMORY_SIGNAL = 'SIGUSR2'

export const CHECKER_MESSAGES = {
  pollingOff: (n: number) => `[access-sim-lessons] Measuring the check worker's memory with "ps" failed ${n} times in a row, so the server stopped doing it; the worker's own memory watchdog and the time limit still apply.`,
  memoryTooLow: (value: number) => `[access-sim-lessons] LESSON_CHECK_MEMORY_MB=${value} is below ${MIN_CHECK_MEMORY_MB} MB, so it is ignored and the default of ${DEFAULT_CHECK_MEMORY_MB} MB applies.`,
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
  const log = opts.log ?? ((line: string) => { process.stderr.write(line + '\n') })
  const timeoutMs = opts.timeoutMs ?? envNumber('LESSON_CHECK_TIMEOUT_MS') ?? DEFAULT_CHECK_TIMEOUT_MS
  let envMemory = envNumber('LESSON_CHECK_MEMORY_MB')
  if (opts.memoryMb === undefined && envMemory !== undefined && envMemory < MIN_CHECK_MEMORY_MB) { log(CHECKER_MESSAGES.memoryTooLow(envMemory)); envMemory = undefined }
  const memoryMb = opts.memoryMb ?? envMemory ?? DEFAULT_CHECK_MEMORY_MB
  let child: ChildProcess | undefined
  let ready: Promise<ChildProcess> | undefined
  let started = 0
  let nextId = 1
  let peak = 0
  let queue: Promise<unknown> = Promise.resolve()
  let stopped = false
  let psWorks = true
  const measure = opts.measure ?? residentMb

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
        env: { ...process.env, LESSON_CHECK_RSS_LIMIT_MB: String(memoryMb), ...opts.workerEnv },
      })
    } catch (e) {
      return Promise.reject(new CheckFailure('unavailable', undefined, e instanceof Error ? e.message.slice(0, 200) : 'unknown error'))
    }
    child = c
    const p = new Promise<ChildProcess>((resolve, reject) => {
      const fail = (reason: string) => { cleanup(); kill(c); reject(new CheckFailure('unavailable', undefined, reason)) }
      const timer = setTimeout(() => fail(`it did not start within ${START_TIMEOUT_MS / 1000} s`), START_TIMEOUT_MS)
      const onMsg = (m: FromWorker) => { if (m.type === 'ready') { cleanup(); resolve(c) } }
      const onExit = (code: number | null, signal: string | null) => fail(`it stopped while starting, ${signal ?? `exit code ${code}`}`)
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

  const alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null && c.connected

  async function run(lesson: Lesson, unitTitle: string, signal?: AbortSignal, retry = true): Promise<ValidationReport> {
    if (stopped || signal?.aborted) throw new CheckFailure('cancelled')
    let c = await start()
    // A worker that died just after starting is replaced once.
    if (!alive(c) && retry) { kill(c); retry = false; c = await start() }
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
      const onExit = (_code: number | null, sig: string | null) => {
        // Died before it even started the job (no progress yet): start a new one once. This includes a
        // memory stop, which then came from the idle worker's watchdog racing this new job; if the job
        // itself uses too much memory, the fresh worker stops again and that is reported.
        if (retry && !stopped && running === undefined) { sendFailed(); return }
        finish(() => reject(new CheckFailure(stopped ? 'cancelled' : sig === MEMORY_SIGNAL ? 'memory' : 'crash', running)))
      }
      const onAbort = () => stopWith('cancelled')
      const timer = setTimeout(() => stopWith('timeout'), timeoutMs)
      let polling = false
      let failures = 0
      const poll = setInterval(() => {
        if (!psWorks || polling || settled || c.pid === undefined) return
        polling = true
        void measure(c.pid).then(mb => {
          polling = false
          if (settled || c.killed || !alive(c)) return
          if (mb === undefined) {
            // One failure (fork EAGAIN, a slow ps, a race with an exit) is not enough to give up.
            if (++failures >= MAX_PS_FAILURES && psWorks) { psWorks = false; log(CHECKER_MESSAGES.pollingOff(failures)) }
            return
          }
          failures = 0
          peak = Math.max(peak, mb)
          if (mb > memoryMb) stopWith('memory')
        }, () => { polling = false })
      }, MEMORY_POLL_MS)
      c.on('message', onMsg)
      c.on('exit', onExit)
      signal?.addEventListener('abort', onAbort)
      try {
        const msg: ToWorker = { type: 'check', id, lesson, unitTitle, deadlineMs: timeoutMs + 10_000 }
        c.send(msg, (err) => { if (err) sendFailed() })
      } catch {
        sendFailed()
      }
      function sendFailed() {
        // The worker died before it got the job: start a new one once, then report a crash.
        if (retry) finish(() => { kill(c); run(lesson, unitTitle, signal, false).then(resolve, reject) })
        else stopWith('crash')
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
    memoryPolling: () => psWorks,
  }
}
