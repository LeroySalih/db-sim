// Saved forms in the workspace: save (add or replace by name), rename, delete, and a check that the
// record source and the fields a form is bound to still exist. Pure: inputs are never mutated.
import { compileQuery } from '../query/compile'
import { formsOf } from '../model/types'
import type { DatabaseModel, FormDef } from '../model/types'
import type { OpResult, Workspace } from './types'
import { checkObjectName } from './workspace'

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The message Access gives when a record source is not a table or saved query. */
export const missingSourceMessage = (source: string) => `Cannot find the input table or query '${source}'.`

/** True when `source` names a table or a saved query. */
export function sourceExists(model: DatabaseModel, source: string): boolean {
  return model.tables.some((t) => sameName(t.name, source)) || model.queries.some((q) => sameName(q.name, source))
}

/** The real name of the table or saved query that `source` names (any case), or undefined. */
export function canonicalSource(model: DatabaseModel, source: string): string | undefined {
  return (model.tables.find((t) => sameName(t.name, source)) ?? model.queries.find((q) => sameName(q.name, source)))?.name
}

/** The field names a table or saved query offers, or null when the source is missing or cannot be compiled. */
export function sourceFieldNames(model: DatabaseModel, source: string): string[] | null {
  const table = model.tables.find((t) => sameName(t.name, source))
  if (table) return table.fields.map((f) => f.name)
  const saved = model.queries.find((q) => sameName(q.name, source))
  if (!saved) return null
  try {
    return compileQuery(saved, model).columnNames
  } catch {
    return null
  }
}

/** The first id that appears twice in `ids`, or undefined. */
export function firstDuplicate(ids: string[]): string | undefined {
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) return id
    seen.add(id)
  }
  return undefined
}

const allControls = (def: FormDef) => [...def.header.controls, ...def.detail.controls, ...def.footer.controls]

/**
 * Saves `def` under `def.name`. With `replaceName`, it replaces that saved form in place (the name is
 * checked ignoring the form itself); otherwise it is added as a new form.
 */
export function saveForm(ws: Workspace, def: FormDef, replaceName?: string): OpResult {
  const forms = formsOf(ws.model)
  const index = replaceName === undefined ? -1 : forms.findIndex((f) => sameName(f.name, replaceName))
  if (replaceName !== undefined && index === -1) return { ok: false, message: `The form '${replaceName}' does not exist.` }
  const problem = checkObjectName(ws, def.name, replaceName)
  if (problem) return { ok: false, message: problem }
  const source = canonicalSource(ws.model, def.source)
  if (source === undefined) return { ok: false, message: missingSourceMessage(def.source) }
  const dup = firstDuplicate(allControls(def).map((c) => c.id))
  if (dup !== undefined) return { ok: false, message: `Two controls on this form have the same id '${dup}'.` }
  const saved = source === def.source ? def : { ...def, source }
  const next = index === -1 ? [...forms, saved] : forms.map((f, i) => (i === index ? saved : f))
  return { ok: true, value: { ...ws, model: { ...ws.model, forms: next } } }
}

export function renameForm(ws: Workspace, oldName: string, newName: string): OpResult {
  const forms = formsOf(ws.model)
  if (!forms.some((f) => f.name === oldName)) return { ok: false, message: `The form '${oldName}' does not exist.` }
  const msg = checkObjectName(ws, newName, oldName)
  if (msg) return { ok: false, message: msg }
  const next = forms.map((f) => (f.name === oldName ? { ...f, name: newName } : f))
  return { ok: true, value: { ...ws, model: { ...ws.model, forms: next } } }
}

export function deleteForm(ws: Workspace, name: string): OpResult {
  const forms = formsOf(ws.model)
  if (!forms.some((f) => f.name === name)) return { ok: false, message: `The form '${name}' does not exist.` }
  return { ok: true, value: { ...ws, model: { ...ws.model, forms: forms.filter((f) => f.name !== name) } } }
}

/**
 * A message when the form's record source is missing, or a control is bound to a field the source no
 * longer has; otherwise null. Expressions (`=...`) and labels are not checked.
 */
export function formSourceProblem(ws: Workspace, def: FormDef): string | null {
  try {
    return formProblem(ws, def)
  } catch {
    return `The form '${String((def as { name?: unknown } | null)?.name)}' is damaged and can't be opened.`
  }
}

function formProblem(ws: Workspace, def: FormDef): string | null {
  if (!sourceExists(ws.model, def.source)) return missingSourceMessage(def.source)
  const fields = sourceFieldNames(ws.model, def.source)
  if (fields === null) return null
  for (const c of allControls(def)) {
    if (c.kind === 'label' || c.source === undefined || c.source === '' || c.source.startsWith('=')) continue
    if (!fields.some((f) => sameName(f, c.source as string))) {
      return `The field '${c.source}' used by the control '${c.name}' is not in '${def.source}'.`
    }
  }
  return null
}

/** Section heights of a blank form (pixels): Access's Form Design shows only the Detail section. */
const BLANK_FORM = { width: 480, detailHeight: 240 }

/**
 * A blank form design (Create → Form Design): no record source unless given, no controls, the Form
 * Header and Footer hidden (height 0). The name is a placeholder until the designer saves it.
 */
export function emptyForm(source = '', name = ''): FormDef {
  return {
    name,
    source,
    defaultView: 'single',
    width: BLANK_FORM.width,
    header: { height: 0, controls: [] },
    detail: { height: BLANK_FORM.detailHeight, controls: [] },
    footer: { height: 0, controls: [] },
  }
}

/** True when `def` is still a blank form as `emptyForm()` made it (its name aside). */
export function isEmptyForm(def: FormDef): boolean {
  const blank = emptyForm()
  return (
    def.source === '' &&
    def.defaultView === blank.defaultView &&
    def.width === blank.width &&
    allControls(def).length === 0 &&
    def.header.height === blank.header.height &&
    def.detail.height === blank.detail.height &&
    def.footer.height === blank.footer.height
  )
}
