import type { DatabaseModel, Dataset } from '../model/types'

export interface Workspace {
  model: DatabaseModel
  data: Dataset
  /** Highest AutoNumber value issued so far, per table. */
  autoCounters: Record<string, number>
  layout: { relationships: Record<string, { x: number; y: number }> }
}

export type OpResult<T = Workspace> = { ok: true; value: T } | { ok: false; message: string }
