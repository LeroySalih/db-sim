// Runs lesson dry runs (checkLesson) in a separate, killable child process. The server stays responsive
// while a check runs; jobs are queued one at a time; a job that takes longer than the timeout, crashes
// the worker (for example out of memory) or is cancelled kills the worker, which is started again for
// the next job. One warm worker is kept per server.
import { fork, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Lesson } from '../src/content/types'
import type { ValidationReport } from '../src/content/validateLesson'
import type { FromWorker, ToWorker } from './checkWorker'

export const DEFAULT_CHECK_TIMEOUT_MS = 20_000
export const CHECK_MEMORY_MB = 512
/** Starting the worker (TypeScript loader, sql.js) is not counted in the job's timeout. */
const START_TIMEOUT_MS = 60_000

export class CheckFailure extends Error {
  readonly kind: 'timeout' | 'crash' | 'cancelled'
  readonly running?: string
  constructor(kind: 'timeout' | 'crash' | 'cancelled', running?: string) {
    super(kind)
    this.kind = kind
    this.running = running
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
  readonly timeoutMs: number
}

const here = path.dirname(fileURLToPath(import.meta.url))
const tsxLoader = () => pathToFileURL(path.join(path.dirname(createRequire(import.meta.url).resolve('tsx/package.json')), 'dist/loader.mjs')).href

export function createChecker(opts: { timeoutMs?: number; memoryMb?: number } = {}): Checker {
  const envTimeout = Number(process.env.LESSON_CHECK_TIMEOUT_MS)
  const timeoutMs = opts.timeoutMs ?? (Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : DEFAULT_CHECK_TIMEOUT_MS)
  let child: ChildProcess | undefined
  let ready: Promise<ChildProcess> | undefined
  let started = 0
  let nextId = 1
  let queue: Promise<unknown> = Promise.resolve()
  let stopped = false

  function kill() {
    const c = child
    child = undefined
    ready = undefined
    if (c && c.exitCode === null && c.signalCode === null) c.kill('SIGKILL')
  }

  function start(): Promise<ChildProcess> {
    if (ready) return ready
    started++
    const c = fork(path.join(here, 'checkWorker.ts'), [], {
      execArgv: ['--import', tsxLoader(), `--max-old-space-size=${opts.memoryMb ?? CHECK_MEMORY_MB}`],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    child = c
    ready = new Promise<ChildProcess>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); kill(); reject(new CheckFailure('crash')) }, START_TIMEOUT_MS)
      const onMsg = (m: FromWorker) => { if (m.type === 'ready') { cleanup(); resolve(c) } }
      const onExit = () => { cleanup(); if (child === c) { child = undefined; ready = undefined } reject(new CheckFailure('crash')) }
      const cleanup = () => { clearTimeout(timer); c.off('message', onMsg); c.off('exit', onExit) }
      c.on('message', onMsg)
      c.on('exit', onExit)
    })
    c.on('exit', () => { if (child === c) { child = undefined; ready = undefined } })
    ready.catch(() => {})
    return ready
  }

  async function run(lesson: Lesson, unitTitle: string, signal?: AbortSignal): Promise<ValidationReport> {
    if (stopped || signal?.aborted) throw new CheckFailure('cancelled')
    const c = await start()
    const id = nextId++
    let running: string | undefined
    return new Promise<ValidationReport>((resolve, reject) => {
      const finish = (f: () => void) => { clearTimeout(timer); c.off('message', onMsg); c.off('exit', onExit); signal?.removeEventListener('abort', onAbort); f() }
      const onMsg = (m: FromWorker) => {
        if (!('id' in m) || m.id !== id) return
        if (m.type === 'progress') running = m.label
        else if (m.type === 'done') finish(() => resolve(m.report))
        else if (m.type === 'error') finish(() => { kill(); reject(new CheckFailure('crash', running)) })
      }
      const onExit = () => finish(() => reject(new CheckFailure(stopped ? 'cancelled' : 'crash', running)))
      const onAbort = () => finish(() => { kill(); reject(new CheckFailure('cancelled', running)) })
      const timer = setTimeout(() => finish(() => { kill(); reject(new CheckFailure('timeout', running)) }), timeoutMs)
      c.on('message', onMsg)
      c.on('exit', onExit)
      signal?.addEventListener('abort', onAbort)
      const msg: ToWorker = { type: 'check', id, lesson, unitTitle }
      c.send(msg)
    })
  }

  return {
    timeoutMs,
    check(lesson, unitTitle, signal) {
      const job = queue.then(() => run(lesson, unitTitle, signal))
      queue = job.catch(() => {})
      return job
    },
    stop() { stopped = true; kill() },
    pid: () => child?.pid,
    starts: () => started,
  }
}
