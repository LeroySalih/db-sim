import type { DatabaseModel, Dataset } from '../model/types'
import type { Check } from '../checks/types'
import type { TourStep } from '../tour/types'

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
  /** Walkthrough steps for "Show me" (src/tour); a built-in task's are in ./tours.ts. */
  tour?: TourStep[]
}

/** What the sidebar needs about a lesson: its unit, its (sanitised) body and the success criteria checklist. */
export interface LessonInfo {
  unitId: string
  unitTitle: string
  bodyHtml: string
  /** In lesson order; `checkIds` are the ids in TaskDef.checks that decide the criterion (none for a self-check). */
  criteria: { id: string; text: string; selfCheck?: true; checkIds: string[] }[]
}

/** A heading in the task list and the tasks under it, in order (src/content/load.ts). */
export interface TaskUnit {
  id: string
  title: string
  taskIds: string[]
}

export interface TaskSet {
  id: string
  version: number
  title: string
  tasks: TaskDef[]
  /** The unit headings of the task list, in order, covering every task (absent: one plain list). */
  units?: TaskUnit[]
  /** Content files that could not be used (shown in a development-only banner). */
  problems?: string[]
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
  /** DINO user id (`sub`) when the pupil was signed in; never a name or email. */
  userId?: string
  /** The pupil's DINO class ids when signed in. */
  groupIds?: string[]
}
