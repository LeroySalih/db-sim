import type { DatabaseModel, Dataset } from '../model/types'
import type { Check } from '../checks/types'

export interface TaskDef {
  id: string
  number: number
  title: string
  skill: string
  /** Paragraphs: plain text, **bold** allowed. */
  instructions: string[]
  hints: string[]
  start: { model: DatabaseModel; data: Dataset }
  checks: Check[]
  /** Teacher-facing note. */
  reference?: string
  /** Present on tasks compiled from a lesson (src/content/compile.ts); the sidebar shows the body and criteria. */
  lesson?: LessonInfo
}

/** What the sidebar needs about a lesson: its unit, its (sanitised) body and the success criteria checklist. */
export interface LessonInfo {
  unitId: string
  unitTitle: string
  bodyHtml: string
  /** In lesson order; `checkIds` are the ids in TaskDef.checks that decide the criterion (none for a self-check). */
  criteria: { id: string; text: string; selfCheck?: true; checkIds: string[] }[]
}

export interface TaskSet {
  id: string
  version: number
  title: string
  tasks: TaskDef[]
}

export interface AttemptEvent {
  taskSetId: string
  taskSetVersion: number
  taskId: string
  /** ISO timestamp. */
  timestamp: string
  passed: boolean
  failedCheckIds: string[]
  unsureCheckIds: string[]
  misconceptionIds: string[]
}
