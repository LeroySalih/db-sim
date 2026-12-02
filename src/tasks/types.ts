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
