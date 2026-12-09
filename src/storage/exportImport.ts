import { REASON_NEWER, REASON_SET, REASON_SHAPE, SCHEMA_VERSION, validateProgress } from './schema'
import type { ProgressResult, SavedProgress } from './schema'
import type { TaskSet } from '../tasks/types'

export const APP_ID = 'database-practice'

/** A progress file larger than this (25 MB) is refused before it is read. */
export const MAX_IMPORT_CHARS = 25 * 1024 * 1024
export const REASON_TOO_LARGE = "That file is too large to be a progress file, so it can't be used."

/** `user` (the signed-in UMS person_id and covered class ids) goes in the file when there is one; no names or emails. */
export function buildExport(progress: SavedProgress, user?: { sub: string; groupIds: string[] }): string {
  return JSON.stringify(
    { app: APP_ID, exportedAt: new Date().toISOString(), ...(user ? { user: { sub: user.sub, groupIds: user.groupIds } } : {}), ...progress, schemaVersion: SCHEMA_VERSION },
    null,
    2,
  )
}

export function parseImport(text: string, taskSet: TaskSet): ProgressResult {
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, reason: REASON_TOO_LARGE }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: "That file isn't a progress file. It couldn't be read as saved data." }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: "That file isn't a progress file from this app." }
  }
  const o = raw as Record<string, unknown>
  if (o.app !== APP_ID) {
    return { ok: false, reason: 'That file is from another app, not from Database Practice, so it was not imported.' }
  }
  if (typeof o.schemaVersion === 'number' && o.schemaVersion > SCHEMA_VERSION) return { ok: false, reason: REASON_NEWER }
  if (o.schemaVersion !== SCHEMA_VERSION) return { ok: false, reason: REASON_SHAPE }
  if (typeof o.taskSetId === 'string' && o.taskSetId !== taskSet.id) return { ok: false, reason: REASON_SET }
  const result = validateProgress(raw, taskSet)
  const u = o.user
  const fromUser = typeof u === 'object' && u !== null && typeof (u as { sub?: unknown }).sub === 'string' ? (u as { sub: string }).sub : undefined
  return result.ok && fromUser ? { ...result, fromUser } : result
}
