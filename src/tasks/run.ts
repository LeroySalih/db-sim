// Runs a task's checks against the pupil's workspace and derives the attempt event.
import { runChecks } from '../checks/runChecks'
import type { CheckResult } from '../checks/types'
import type { Workspace } from '../workspace/types'
import { taskSet } from './index'
import type { AttemptEvent, TaskDef } from './types'

export interface TaskRun {
  results: CheckResult[]
  allPassed: boolean
  hasUnsure: boolean
  event: AttemptEvent
}

/** The id of the single result shown when the checks could not run at all (its message is shown as is). */
export const RUN_ERROR_ID = 'run-error'

const FAILED_MESSAGE = 'Something went wrong while checking this task. Your work is safe — try Check again.'

export async function runTaskChecks(
  task: TaskDef,
  ws: Workspace,
  now: Date = new Date(),
  taskSetId: string = taskSet.id,
  taskSetVersion: number = taskSet.version,
): Promise<TaskRun> {
  let results: CheckResult[]
  try {
    results = await runChecks(task.checks, { model: structuredClone(ws.model), data: structuredClone(ws.data) })
  } catch {
    results = [{ checkId: RUN_ERROR_ID, status: 'unsure', message: FAILED_MESSAGE, misconceptions: [] }]
  }
  // No results is not a pass (a task with no checks must never be ticked).
  const allPassed = results.length > 0 && results.every((r) => r.status === 'pass')
  const ids = (s: CheckResult['status']) => results.filter((r) => r.status === s).map((r) => r.checkId)
  const event: AttemptEvent = {
    taskSetId,
    taskSetVersion,
    taskId: task.id,
    timestamp: now.toISOString(),
    passed: allPassed,
    failedCheckIds: ids('fail'),
    unsureCheckIds: ids('unsure'),
    misconceptionIds: [...new Set(results.flatMap((r) => r.misconceptions.map((m) => m.id)))],
  }
  return { results, allPassed, hasUnsure: results.some((r) => r.status === 'unsure'), event }
}
