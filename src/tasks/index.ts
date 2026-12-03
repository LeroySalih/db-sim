// The ordered task set: the built-in tasks 1-19 on the school library database (the unit "Guided
// practice"), then the published lessons from content/units (Plan 5). Version 2 of the built-in set
// added tasks 16-19 (forms and reports); the id and tasks 1-15 are unchanged, so progress saved for
// version 1 still loads. The merged set keeps the id; its version adds a content hash.
import { buildTaskSet, loadContent } from '../content/load'
import { batchA } from './batchA'
import { batchB } from './batchB'
import { batchC } from './batchC'
import { batchD } from './batchD'
import type { TaskDef, TaskSet } from './types'

export const builtInTaskSet: TaskSet = {
  id: 'library-v1',
  version: 2,
  title: 'School library database',
  tasks: [...batchA, ...batchB, ...batchC, ...batchD].sort((a, b) => a.number - b.number),
}

// Published content, read at build time. The stripExamples plugin (vite.config.ts) removes model
// answers and drafts from these modules before they are bundled; the loader drops them again.
const contentModules = import.meta.glob(['/content/units/*/unit.json', '/content/units/*/lessons/*.json'], { eager: true, import: 'default' })
const content = loadContent(contentModules)

export const taskSet: TaskSet = buildTaskSet(builtInTaskSet, content)

if (taskSet.problems?.length) console.warn(`Some lesson files could not be used:\n${taskSet.problems.join('\n')}`)

const byId = new Map(taskSet.tasks.map((t) => [t.id, t]))

/** The task with this id, or undefined. */
export function taskById(id: string): TaskDef | undefined {
  return byId.get(id)
}

/** The published units of content/units (their summaries are shown on the lessons page). */
export const contentUnits = content.units
