// The check worker: a child process (forked by mcp/checker.ts) that runs lesson dry runs, so that
// client-written SQL that never finishes or eats memory can be stopped by killing this process without
// touching the server. Messages arrive over IPC; nothing is written to stdout.
//
// A watchdog THREAD keeps working while the main thread is stuck inside sql.js: it kills this process when
// the parent server is gone (even after a SIGKILL, when 'disconnect' cannot fire) or when a job runs past
// its hard deadline (the parent's timeout plus a grace period). It also measures this process's resident
// memory (independent of the parent's ps polling) and signals SIGUSR2 above the limit, which the parent
// reports as "used too much memory".
import { Worker } from 'node:worker_threads'
import { canRegisterHooks, installUrlHook } from './hooks'
import type { ValidationReport } from '../src/content/validateLesson'
import type { Lesson } from '../src/content/types'

export type ToWorker = { type: 'check'; id: number; lesson: Lesson; unitTitle: string; deadlineMs: number }
export type FromWorker =
  | { type: 'ready' }
  | { type: 'progress'; id: number; label: string }
  | { type: 'done'; id: number; report: ValidationReport }
  | { type: 'error'; id: number; message: string }

/** Watchdog thread source (CommonJS, eval'd). Polls every 500 ms; signals the whole process, not just itself. */
export const WATCHDOG_SOURCE = `
const { workerData, parentPort } = require('node:worker_threads')
let deadline = null
parentPort.on('message', m => { deadline = m.deadline })
setInterval(() => {
  let parentGone = false
  try { process.kill(workerData.ppid, 0) } catch (e) { parentGone = e.code === 'ESRCH' }
  if (parentGone || (deadline !== null && Date.now() > deadline)) process.kill(workerData.pid, 'SIGKILL')
  else if (workerData.limitMb > 0 && process.memoryUsage.rss() > workerData.limitMb * 1024 * 1024) process.kill(workerData.pid, 'SIGUSR2')
}, 500)
`

const send = (m: FromWorker) => { process.send?.(m) }

const watchdog = new Worker(WATCHDOG_SOURCE, { eval: true, workerData: { ppid: process.ppid, pid: process.pid, limitMb: Number(process.env.LESSON_CHECK_RSS_LIMIT_MB) || 0 } })
watchdog.unref()

if (canRegisterHooks()) installUrlHook()
const { runLessonCheck } = await import('./checkRun')

process.on('message', (m: ToWorker) => {
  if (!m || m.type !== 'check') return
  watchdog.postMessage({ deadline: Date.now() + m.deadlineMs })
  runLessonCheck(m.lesson, m.unitTitle, label => send({ type: 'progress', id: m.id, label }))
    .then(report => send({ type: 'done', id: m.id, report }))
    .catch((e: unknown) => send({ type: 'error', id: m.id, message: e instanceof Error ? e.message.slice(0, 300) : 'unknown error' }))
    .finally(() => watchdog.postMessage({ deadline: null }))
})
process.on('disconnect', () => process.exit(0))
send({ type: 'ready' })
