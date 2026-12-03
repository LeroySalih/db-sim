// Units and lessons written by the teacher's authoring client (MCP) and published as content files.
// Browser-safe and pure: shared by the app and the Node-only MCP server.

import type { Check } from '../checks/types'
import type { DatabaseModel, Dataset, FormDef, QueryDef, ReportDef } from '../model/types'
import type { TourStep } from '../tour/types'

export type ContentStatus = 'draft' | 'published'

/** content/units/<id>/unit.json */
export interface Unit {
  id: string
  title: string
  summary?: string
  order: number
  status: ContentStatus
  revision: number
}

/** The database the pupil starts the exercise with, resolved against the scenario registry. */
export interface ExerciseStart {
  scenario: string
  relationships: boolean
  /** Keep only these tables of the scenario. */
  tables?: string[]
  /** Remove the primary key of these tables (relationships that need it are dropped too). */
  withoutKeys?: string[]
  savedQueries?: QueryDef[]
  forms?: FormDef[]
  reports?: ReportDef[]
}

/** A sentence for the pupil, decided by its checks (all must pass) or ticked by the pupil (not counted). */
export type SuccessCriterion =
  | { id: string; text: string; checks: Check[] }
  | { id: string; text: string; selfCheck: true }

export interface Exercise {
  start: ExerciseStart
  successCriteria: SuccessCriterion[]
  /** The teacher's model answer, used only to validate the lesson; never shown to pupils. */
  example?: { model: DatabaseModel; data: Dataset }
}

/** content/units/<unitId>/lessons/<id>.json */
export interface Lesson {
  id: string
  unitId: string
  title: string
  order: number
  status: ContentStatus
  revision: number
  /** Sanitised with sanitizeLessonHtml on write and again on render. */
  bodyHtml: string
  hints: string[]
  exercise: Exercise
  /** The "Show me" walkthrough (src/tour): absent or empty, the lesson has no Show me button. */
  walkthrough?: TourStep[]
}

export interface ContentError { path: string; message: string }
export type Result<T> = { ok: true; value: T } | { ok: false; errors: ContentError[] }
