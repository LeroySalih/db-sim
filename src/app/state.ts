// Application state: the workspace, open documents, active tab, dialog and context menu.
// Pure reducer plus a React-free operation queue (store.tsx wires both into React).
import { formsOf, reportsOf, type FormDef, type QueryDef, type ReportDef, type Table } from '../model/types'
import { emptyForm, isEmptyForm } from '../workspace/forms'
import { emptyReport, isEmptyReport } from '../workspace/reports'
import type { OpResult, Workspace } from '../workspace/types'

/** Every view a document can show. Tables: datasheet, design; queries: + sql; forms: form, design; reports: preview, design. */
export type DocView = 'design' | 'datasheet' | 'sql' | 'form' | 'preview'

export type Doc =
  | {
      id: string
      kind: 'table'
      name: string
      view: 'design' | 'datasheet'
      draft?: Table
      /** With a draft of a saved table: old field name → new name, so renames survive a remount. */
      renames?: Record<string, string>
      /** A new table not saved yet (its name is only a placeholder). Cleared by its first save. */
      isNew?: true
    }
  | {
      id: string
      kind: 'query'
      name: string
      view: DocView
      draft?: QueryDef
      /** A new query not saved yet (its name is only a placeholder). Cleared by its first save. */
      isNew?: true
    }
  | {
      id: string
      kind: 'form'
      name: string
      view: 'design' | 'form'
      draft?: FormDef
      /** A new form not saved yet (its name is only a placeholder). Cleared by its first save. */
      isNew?: true
    }
  | {
      id: string
      kind: 'report'
      name: string
      view: 'design' | 'preview'
      draft?: ReportDef
      /** A new report not saved yet (its name is only a placeholder). Cleared by its first save. */
      isNew?: true
    }
  | { id: string; kind: 'relationships' }

export type ObjectKind = 'table' | 'query' | 'form' | 'report'

/** A saved object, named by kind and name (e.g. the one selected in the navigation pane). */
export interface ObjectRef {
  kind: ObjectKind
  name: string
}

/** The views each kind of object can show; the first is the one Open (double-click, Enter) shows. */
export const VIEWS_OF: Record<ObjectKind, readonly DocView[]> = {
  table: ['datasheet', 'design'],
  query: ['datasheet', 'design', 'sql'],
  form: ['form', 'design'],
  report: ['preview', 'design'],
}

export interface DialogSpec {
  title: string
  message: string
  buttons: { label: string; value: string }[]
  kind?: 'info' | 'warning' | 'error' | 'question'
}

export interface MenuItem {
  label: string
  onSelect: () => void
  disabled?: boolean
}

/** A context or drop-down menu at a screen position (`position: fixed` coordinates). */
export interface MenuSpec {
  x: number
  y: number
  items: MenuItem[]
  /** Accessible name of the menu. */
  label?: string
}

export interface AppState {
  ws: Workspace
  docs: Doc[]
  activeId: string | null
  dialog: DialogSpec | null
  menu: MenuSpec | null
  /** The object last selected in the navigation pane (Create → Form / Report build on it), if any. */
  navSelection: ObjectRef | null
}

export type Action =
  | { type: 'openDoc'; doc: Doc }
  | { type: 'closeDoc'; id: string }
  | { type: 'activate'; id: string }
  | { type: 'setView'; id: string; view: DocView }
  | { type: 'setWorkspace'; ws: Workspace }
  /**
   * Sets or clears a document's unsaved draft. Passing `name` as well renames the document
   * (used when a new object is saved for the first time: clear the draft and give the saved name;
   * the document keeps its id).
   */
  | { type: 'setDraft'; id: string; draft: Table | QueryDef | FormDef | ReportDef | undefined; name?: string; renames?: Record<string, string> }
  | { type: 'showDialog'; dialog: DialogSpec }
  | { type: 'closeDialog' }
  | { type: 'renameDoc'; kind: ObjectKind; oldName: string; newName: string }
  | { type: 'dropDocs'; kind: ObjectKind; name: string }
  | { type: 'showMenu'; menu: MenuSpec }
  | { type: 'closeMenu' }
  | { type: 'selectObject'; object: ObjectRef | null }

// ---- document helpers ---------------------------------------------------------------------

// Document ids are opaque and stay the same for the life of a tab (through renames and a new
// object's first save). A saved object has at most one tab: documents are matched by kind + name.
let seq = 0
const nextId = (prefix: string) => `${prefix}-${++seq}`

export const tableDoc = (name: string, view: 'design' | 'datasheet'): Doc => ({ id: nextId('table'), kind: 'table', name, view })
export const queryDoc = (name: string, view: DocView): Doc => ({ id: nextId('query'), kind: 'query', name, view })
export const formDoc = (name: string, view: 'design' | 'form'): Doc => ({ id: nextId('form'), kind: 'form', name, view })
export const reportDoc = (name: string, view: 'design' | 'preview'): Doc => ({ id: nextId('report'), kind: 'report', name, view })
export const relationshipsDoc = (): Doc => ({ id: 'relationships', kind: 'relationships' })

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * The open document for a saved object (or the Relationships window), if any. A new document not
 * saved yet is never it, even when a saved object has the same name as its placeholder.
 */
export function findOpenDoc(state: AppState, kind: ObjectKind, name: string): Exclude<Doc, { kind: 'relationships' }> | undefined {
  return findDoc(state.docs, kind, name) as Exclude<Doc, { kind: 'relationships' }> | undefined
}

function findDoc(docs: Doc[], kind: Doc['kind'], name?: string): Doc | undefined {
  return docs.find((d) => d.kind === kind && (d.kind === 'relationships' || (!d.isNew && name !== undefined && sameName(d.name, name))))
}

export const docLabel = (doc: Doc) => (doc.kind === 'relationships' ? 'Relationships' : doc.name)

/**
 * First free `Table1`, `Table2`… (or `Query1`, `Form1`, `Report1`…) among the saved objects of every
 * kind (they share one name space) and the open documents, including unsaved new ones.
 */
function nextNewName(state: AppState, base: 'Table' | 'Query' | 'Form' | 'Report'): string {
  const used = new Set<string>()
  const m = state.ws.model
  for (const o of [...m.tables, ...m.queries, ...formsOf(m), ...reportsOf(m)]) used.add(o.name.toLowerCase())
  for (const d of state.docs) if (d.kind !== 'relationships') used.add(d.name.toLowerCase())
  let n = 1
  while (used.has(`${base}${n}`.toLowerCase())) n++
  return `${base}${n}`
}

export function newTableDoc(state: AppState): Doc {
  const name = nextNewName(state, 'Table')
  return { id: nextId('table'), kind: 'table', name, view: 'design', draft: { name, fields: [], primaryKey: [] }, isNew: true }
}

export function newQueryDoc(state: AppState): Doc {
  const name = nextNewName(state, 'Query')
  return {
    id: nextId('query'),
    kind: 'query',
    name,
    view: 'design',
    draft: { name, sources: [], joins: [], columns: [], totals: false },
    isNew: true,
  }
}

/** A new, unsaved blank form (Create → Form Design), optionally on a record source. */
export function newFormDoc(state: AppState, source = ''): Doc {
  const name = nextNewName(state, 'Form')
  return { id: nextId('form'), kind: 'form', name, view: 'design', draft: emptyForm(source, name), isNew: true }
}

/** A new, unsaved blank report (Create → Report Design), optionally on a record source. */
export function newReportDoc(state: AppState, source = ''): Doc {
  const name = nextNewName(state, 'Report')
  return { id: nextId('report'), kind: 'report', name, view: 'design', draft: emptyReport(source, name), isNew: true }
}

/**
 * Whether closing `doc` should ask to save its design: it has a draft, unless it is a new document
 * whose draft is still the empty one it opened with (Access closes that without asking).
 */
export function hasUnsavedDesign(doc: Doc): boolean {
  if (doc.kind === 'relationships' || doc.draft === undefined) return false
  if (!doc.isNew) return true
  if (doc.kind === 'table') return doc.draft.fields.length > 0 || doc.draft.primaryKey.length > 0
  if (doc.kind === 'form') return !isEmptyForm(doc.draft)
  if (doc.kind === 'report') return !isEmptyReport(doc.draft)
  const q = doc.draft
  return q.sources.length > 0 || q.joins.length > 0 || q.columns.length > 0 || q.totals
}

/** What a walkthrough's practice copy puts back: the open documents (with their unsaved drafts), the active tab and the navigation selection. */
export interface AppRestore {
  docs: Doc[]
  activeId: string | null
  navSelection: ObjectRef | null
}

export function initialState(ws: Workspace, restore?: AppRestore): AppState {
  return { ws, docs: restore?.docs ?? [], activeId: restore?.activeId ?? null, dialog: null, menu: null, navSelection: restore?.navSelection ?? null }
}

// ---- reducer --------------------------------------------------------------------------------

function closeIds(state: AppState, ids: Set<string>): AppState {
  if (ids.size === 0) return state
  const docs = state.docs.filter((d) => !ids.has(d.id))
  let activeId = state.activeId
  if (activeId !== null && ids.has(activeId)) {
    // Activate the next remaining tab to the right of the closed one, else the one to its left.
    const idx = state.docs.findIndex((d) => d.id === activeId)
    const right = state.docs.slice(idx + 1).find((d) => !ids.has(d.id))
    const left = state.docs
      .slice(0, idx)
      .reverse()
      .find((d) => !ids.has(d.id))
    activeId = (right ?? left)?.id ?? null
  }
  return { ...state, docs, activeId }
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'openDoc': {
      const { doc } = action
      // A draft of a new object always gets its own tab; a saved object has at most one.
      const existing =
        doc.kind === 'relationships'
          ? findDoc(state.docs, 'relationships')
          : doc.draft === undefined
            ? findDoc(state.docs, doc.kind, doc.name)
            : undefined
      if (!existing) return { ...state, docs: [...state.docs, doc], activeId: doc.id }
      const docs =
        doc.kind !== 'relationships' && existing.kind !== 'relationships' && existing.view !== doc.view
          ? state.docs.map((d) => (d === existing ? ({ ...existing, view: doc.view } as Doc) : d))
          : state.docs
      return { ...state, docs, activeId: existing.id }
    }
    case 'closeDoc':
      return closeIds(state, new Set([action.id]))
    case 'activate':
      return state.docs.some((d) => d.id === action.id) ? { ...state, activeId: action.id } : state
    case 'setView':
      return {
        ...state,
        docs: state.docs.map((d) => {
          if (d.id !== action.id || d.kind === 'relationships') return d
          // Each kind keeps to its own views (a table has no SQL view, a form no datasheet here…).
          if (!VIEWS_OF[d.kind].includes(action.view)) return d
          // A new form or report has no saved definition for Form View / Print Preview to show
          // (the Ribbon says "Save the form first."; a designer's canSwitchView may save it first).
          if ((d.kind === 'form' || d.kind === 'report') && d.isNew && action.view !== 'design') return d
          return { ...d, view: action.view } as Doc
        }),
      }
    case 'setWorkspace':
      return { ...state, ws: action.ws }
    case 'setDraft':
      return {
        ...state,
        docs: state.docs.map((d): Doc => {
          if (d.id !== action.id || d.kind === 'relationships') return d
          const next = { ...d, draft: action.draft, ...(action.name !== undefined ? { name: action.name } : {}) } as Doc
          if (action.name !== undefined && next.kind !== 'relationships') delete next.isNew // first save
          if (next.kind === 'table') {
            if (action.draft !== undefined && action.renames && Object.keys(action.renames).length > 0) next.renames = action.renames
            else delete next.renames
          }
          return next
        }),
      }
    case 'showDialog':
      return { ...state, dialog: action.dialog }
    case 'closeDialog':
      return { ...state, dialog: null }
    case 'renameDoc': {
      const sel = state.navSelection
      const navSelection =
        sel && sel.kind === action.kind && sameName(sel.name, action.oldName) ? { kind: sel.kind, name: action.newName } : sel
      const target = findDoc(state.docs, action.kind, action.oldName)
      if (!target) return navSelection === sel ? state : { ...state, navSelection }
      return { ...state, navSelection, docs: state.docs.map((d) => (d === target ? ({ ...d, name: action.newName } as Doc) : d)) }
    }
    case 'dropDocs': {
      const sel = state.navSelection
      const next = sel && sel.kind === action.kind && sameName(sel.name, action.name) ? { ...state, navSelection: null } : state
      const target = findDoc(next.docs, action.kind, action.name)
      return target ? closeIds(next, new Set([target.id])) : next
    }
    case 'selectObject': {
      const a = state.navSelection
      const b = action.object
      if (a === b || (a && b && a.kind === b.kind && a.name === b.name)) return state
      return { ...state, navSelection: b }
    }
    case 'showMenu':
      return { ...state, menu: action.menu }
    case 'closeMenu':
      return state.menu ? { ...state, menu: null } : state
  }
}

// ---- operation queue --------------------------------------------------------------------------

export type Op = (ws: Workspace) => Promise<OpResult> | OpResult

/**
 * Serialises workspace operations: each op starts only after the previous one has committed,
 * and receives the workspace as it is at that moment. A successful result is committed; a failed
 * one is reported through `fail` and leaves the workspace unchanged. A thrown error counts as a
 * failure (its message is reported) and never blocks later operations.
 */
export interface OpQueue {
  (op: Op): Promise<OpResult>
  /** Resolves once every operation queued so far has finished (committed or failed). */
  drain: () => Promise<void>
}

export function createOpQueue(io: { get: () => Workspace; commit: (ws: Workspace) => void; fail: (message: string) => void }): OpQueue {
  let tail: Promise<unknown> = Promise.resolve()
  const run = function run(op: Op): Promise<OpResult> {
    const p = tail.then(async (): Promise<OpResult> => {
      let result: OpResult
      try {
        result = await op(io.get())
      } catch (e) {
        result = { ok: false, message: e instanceof Error ? e.message : String(e) }
      }
      if (result.ok) io.commit(result.value)
      else io.fail(result.message)
      return result
    })
    tail = p.catch(() => {})
    return p
  } as OpQueue
  // Ops queued while waiting are waited for too: wait until the tail stops moving.
  run.drain = async () => {
    let seen: Promise<unknown>
    do {
      seen = tail
      await seen
    } while (seen !== tail)
  }
  return run
}
