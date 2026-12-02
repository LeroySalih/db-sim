// The check worker: a child process (forked by mcp/checker.ts) that runs lesson dry runs, so that
// client-written SQL that never finishes or eats memory can be stopped by killing this process without
// touching the server. Messages arrive over IPC; nothing is written to stdout.
import { canRegisterHooks, installUrlHook } from './hooks'
import type { ValidationReport } from '../src/content/validateLesson'
import type { Lesson } from '../src/content/types'

export type ToWorker = { type: 'check'; id: number; lesson: Lesson; unitTitle: string }
export type FromWorker =
  | { type: 'ready' }
  | { type: 'progress'; id: number; label: string }
  | { type: 'done'; id: number; report: ValidationReport }
  | { type: 'error'; id: number; message: string }

const send = (m: FromWorker) => { process.send?.(m) }

if (canRegisterHooks()) installUrlHook()
const { runLessonCheck } = await import('./checkRun')

process.on('message', (m: ToWorker) => {
  if (!m || m.type !== 'check') return
  runLessonCheck(m.lesson, m.unitTitle, label => send({ type: 'progress', id: m.id, label }))
    .then(report => send({ type: 'done', id: m.id, report }))
    .catch((e: unknown) => send({ type: 'error', id: m.id, message: e instanceof Error ? e.message.slice(0, 300) : 'unknown error' }))
})
process.on('disconnect', () => process.exit(0))
send({ type: 'ready' })
