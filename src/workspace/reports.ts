// Saved reports in the workspace: save (add or replace by name), rename, delete, and a check that the
// record source, group and sort fields and bound fields still exist. Pure: inputs are never mutated.
import { reportsOf } from '../model/types'
import type { Band, ReportDef } from '../model/types'
import { canonicalSource, firstDuplicate, missingSourceMessage, sameName, sourceExists, sourceFieldNames } from './forms'
import type { OpResult, Workspace } from './types'
import { checkObjectName } from './workspace'

function bands(def: ReportDef): Band[] {
  return [
    def.reportHeader, def.pageHeader, ...def.groupHeaders, def.detail, ...def.groupFooters, def.pageFooter, def.reportFooter,
  ].filter((b): b is Band => b !== null && b !== undefined)
}
const allControls = (def: ReportDef) => bands(def).flatMap((b) => b.controls)

/**
 * Saves `def` under `def.name`. With `replaceName`, it replaces that saved report in place (the name is
 * checked ignoring the report itself); otherwise it is added as a new report.
 */
export function saveReport(ws: Workspace, def: ReportDef, replaceName?: string): OpResult {
  const reports = reportsOf(ws.model)
  const index = replaceName === undefined ? -1 : reports.findIndex((r) => sameName(r.name, replaceName))
  if (replaceName !== undefined && index === -1) return { ok: false, message: `The report '${replaceName}' does not exist.` }
  const problem = checkObjectName(ws, def.name, replaceName)
  if (problem) return { ok: false, message: problem }
  const source = canonicalSource(ws.model, def.source)
  if (source === undefined) return { ok: false, message: missingSourceMessage(def.source) }
  const dup = firstDuplicate(allControls(def).map((c) => c.id))
  if (dup !== undefined) return { ok: false, message: `Two controls on this report have the same id '${dup}'.` }
  const saved = source === def.source ? def : { ...def, source }
  const next = index === -1 ? [...reports, saved] : reports.map((r, i) => (i === index ? saved : r))
  return { ok: true, value: { ...ws, model: { ...ws.model, reports: next } } }
}

export function renameReport(ws: Workspace, oldName: string, newName: string): OpResult {
  const reports = reportsOf(ws.model)
  if (!reports.some((r) => r.name === oldName)) return { ok: false, message: `The report '${oldName}' does not exist.` }
  const msg = checkObjectName(ws, newName, oldName)
  if (msg) return { ok: false, message: msg }
  const next = reports.map((r) => (r.name === oldName ? { ...r, name: newName } : r))
  return { ok: true, value: { ...ws, model: { ...ws.model, reports: next } } }
}

export function deleteReport(ws: Workspace, name: string): OpResult {
  const reports = reportsOf(ws.model)
  if (!reports.some((r) => r.name === name)) return { ok: false, message: `The report '${name}' does not exist.` }
  return { ok: true, value: { ...ws, model: { ...ws.model, reports: reports.filter((r) => r.name !== name) } } }
}

/**
 * A message when the report's record source is missing, or a group field, sort field or bound control
 * field is not in the source; otherwise null. Expressions (`=...`), labels and lines are not checked.
 */
export function reportSourceProblem(ws: Workspace, def: ReportDef): string | null {
  try {
    return reportProblem(ws, def)
  } catch {
    return `The report '${String((def as { name?: unknown } | null)?.name)}' is damaged and can't be opened.`
  }
}

function reportProblem(ws: Workspace, def: ReportDef): string | null {
  if (!sourceExists(ws.model, def.source)) return missingSourceMessage(def.source)
  const fields = sourceFieldNames(ws.model, def.source)
  if (fields === null) return null
  const has = (f: string) => fields.some((x) => sameName(x, f))
  for (const g of def.groups) {
    if (!has(g.field)) return `The field '${g.field}' used for grouping is not in '${def.source}'.`
  }
  for (const s of def.sort) {
    if (!has(s.field)) return `The field '${s.field}' used for sorting is not in '${def.source}'.`
  }
  for (const c of allControls(def)) {
    if (c.kind !== 'textbox' || c.source === undefined || c.source === '' || c.source.startsWith('=')) continue
    if (!has(c.source)) return `The field '${c.source}' used by the control '${c.name}' is not in '${def.source}'.`
  }
  return null
}
