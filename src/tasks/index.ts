// The ordered task set (tasks 1-19 on the school library database). Version 2 added tasks 16-19
// (forms and reports); the id and tasks 1-15 are unchanged, so progress saved for version 1 still loads.
import { batchA } from './batchA'
import { batchB } from './batchB'
import { batchC } from './batchC'
import { batchD } from './batchD'
import type { TaskDef, TaskSet } from './types'

export const taskSet: TaskSet = {
  id: 'library-v1',
  version: 2,
  title: 'School library database',
  tasks: [...batchA, ...batchB, ...batchC, ...batchD].sort((a, b) => a.number - b.number),
}

const byId = new Map(taskSet.tasks.map((t) => [t.id, t]))

/** The task with this id, or undefined. */
export function taskById(id: string): TaskDef | undefined {
  return byId.get(id)
}
