// The ordered task set (tasks 1-15 on the school library database).
import { batchA } from './batchA'
import { batchB } from './batchB'
import { batchC } from './batchC'
import type { TaskDef, TaskSet } from './types'

export const taskSet: TaskSet = {
  id: 'library-v1',
  version: 1,
  title: 'School library database',
  tasks: [...batchA, ...batchB, ...batchC].sort((a, b) => a.number - b.number),
}

const byId = new Map(taskSet.tasks.map((t) => [t.id, t]))

/** The task with this id, or undefined. */
export function taskById(id: string): TaskDef | undefined {
  return byId.get(id)
}
