// Shell commands shared by the ribbon, navigation pane and document tabs.
import { useApp, APP_TITLE, errorDialog, type AppApi } from '../app/store'
import {
  findOpenDoc,
  formDoc,
  hasUnsavedDesign,
  newFormDoc,
  newQueryDoc,
  newReportDoc,
  newTableDoc,
  queryDoc,
  relationshipsDoc,
  reportDoc,
  tableDoc,
  VIEWS_OF,
  type AppState,
  type Doc,
  type DocView,
  type ObjectKind,
  type ObjectRef,
} from '../app/state'
import { formsOf, reportsOf } from '../model/types'
import type { OpResult, Workspace } from '../workspace/types'
import { deleteForm, renameForm } from '../workspace/forms'
import { deleteReport, renameReport } from '../workspace/reports'
import { checkObjectName, deleteQuery, deleteTable, renameQuery, renameTable } from '../workspace/workspace'
import { useModalHost, type ModalRender } from './ModalHost'
import { useQueryRunner } from './query/queryRunner'
import { useViewHost } from './viewHost'

const OPS: Record<ObjectKind, { rename: (ws: Workspace, from: string, to: string) => OpResult; remove: (ws: Workspace, name: string) => OpResult }> = {
  table: { rename: renameTable, remove: deleteTable },
  query: { rename: renameQuery, remove: deleteQuery },
  form: { rename: renameForm, remove: deleteForm },
  report: { rename: renameReport, remove: deleteReport },
}

// ---- create handlers (Create → Form, Form Wizard, Report, Report Wizard) ------------------------

/** The Create commands a later task fills in (Plan 4: quick form/report Tasks 4 and 8, wizards too). */
export type CreateKind = 'form:quick' | 'form:wizard' | 'report:quick' | 'report:wizard'

/** What a create handler gets. Everything that changes the active document goes through the shell. */
export interface CreateContext {
  app: AppApi
  /**
   * The table or query to build on: the one selected in the navigation pane, else the active
   * document's saved table or query; null when there is none (or it no longer exists).
   */
  selected: ObjectRef | null
  /** Opens a new document in its own tab, after the active document has committed (stays if it can't). */
  openNew: (make: (state: AppState) => Doc) => Promise<void>
  /** Opens a saved object in a view, exactly as the navigation pane does (commit, canSwitchView). */
  openObject: (kind: ObjectKind, name: string, view: DocView) => Promise<void>
  /** Shows a modal component (e.g. a wizard dialog) until it calls `close`. */
  showModal: (render: ModalRender) => void
}

export type CreateHandler = (ctx: CreateContext) => void | Promise<void>

/** Until a later task registers its own, Form / Report and their wizards open a blank new design. */
const defaultCreate: Record<CreateKind, CreateHandler> = {
  'form:quick': (ctx) => ctx.openNew((s) => newFormDoc(s)),
  'form:wizard': (ctx) => ctx.openNew((s) => newFormDoc(s)),
  'report:quick': (ctx) => ctx.openNew((s) => newReportDoc(s)),
  'report:wizard': (ctx) => ctx.openNew((s) => newReportDoc(s)),
}
const createHandlers = new Map<CreateKind, CreateHandler>()

/**
 * Registers (or replaces) the handler of a Create command and returns a function that restores
 * the previous one, e.g. `registerCreateHandler('form:wizard', (ctx) => ctx.showModal((close) => <FormWizard onClose={close} />))`.
 */
export function registerCreateHandler(kind: CreateKind, fn: CreateHandler): () => void {
  const previous = createHandlers.get(kind)
  createHandlers.set(kind, fn)
  return () => {
    if (previous) createHandlers.set(kind, previous)
    else createHandlers.delete(kind)
  }
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function objectExists(state: AppState, kind: ObjectKind, name: string): boolean {
  const m = state.ws.model
  const list = kind === 'table' ? m.tables : kind === 'query' ? m.queries : kind === 'form' ? formsOf(m) : reportsOf(m)
  return list.some((o) => sameName(o.name, name))
}

/** The table or query a quick form/report or a wizard starts from (see `CreateContext.selected`). */
export function selectedSource(state: AppState): ObjectRef | null {
  const sel = state.navSelection
  if (sel && (sel.kind === 'table' || sel.kind === 'query') && objectExists(state, sel.kind, sel.name)) return sel
  const active = state.docs.find((d) => d.id === state.activeId)
  if (active && (active.kind === 'table' || active.kind === 'query') && !active.isNew && objectExists(state, active.kind, active.name)) {
    return { kind: active.kind, name: active.name }
  }
  return null
}

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const YES_NO_CANCEL = [...YES_NO, { label: 'Cancel', value: 'cancel' }]

const quoteList = (names: string[]) => names.map((n) => `'${n}'`).join(', ')

/** Drafted wording: the delete question, mentioning saved queries that will go with a table. */
export function deleteQuestion(kind: ObjectKind, name: string, dependentQueries: string[] = []): string {
  const q = `Do you want to permanently delete the ${kind} '${name}'?`
  if (dependentQueries.length === 0) return q
  if (dependentQueries.length === 1) {
    return `${q} The query ${quoteList(dependentQueries)} uses this table and will also be deleted.`
  }
  return `${q} The queries ${quoteList(dependentQueries)} use this table and will also be deleted.`
}

/** Drafted wording: closing a tab whose record breaks a rule (Access's own text names the product). */
export const CLOSE_ANYWAY_QUESTION = "This record can't be saved. Close anyway and lose your changes?"

/** Drafted wording: renaming or deleting an object that is open (Access refuses both). */
export const renameWhileOpen = (kind: ObjectKind, name: string) => `You can't rename the ${kind} '${name}' while it is open.`
export const deleteWhileOpen = (kind: ObjectKind, name: string) =>
  `You can't delete the ${kind} '${name}' while it is open. Close it, and then delete it.`

/** Drafted wording: Home → View to Form View / Print Preview of a new form or report not saved yet. */
export const saveFirstMessage = (kind: 'form' | 'report') => (kind === 'form' ? 'Save the form first.' : 'Save the report first.')

/** Runs `then` on a result straight away when it is already known, else once it resolves. */
function after<T>(r: boolean | Promise<boolean>, then: (ok: boolean) => T): T | Promise<T> {
  return typeof r === 'boolean' ? then(r) : r.then(then)
}

export function useCommands() {
  const app = useApp()
  const { getState, dispatch, run, confirm } = app
  const host = useViewHost()
  const modal = useModalHost()
  const runner = useQueryRunner()

  /**
   * Every change of active document goes through here: the active document first commits what is
   * being typed (a datasheet saves its record). Resolves false, staying put, when it can't (the
   * message has already been shown).
   */
  // A plain boolean when nothing was pending, so the change happens within the same click or key
  // event (as before commits existed); a promise when something had to be saved first.
  const leaveActive = (): boolean | Promise<boolean> => {
    const id = getState().activeId
    const commit = id === null ? undefined : host.handlersOf(id).commit
    return commit ? commit() : true
  }

  /** Makes `id` the active document. Resolves false when it stays where it is. */
  const activate = (id: string): Promise<boolean> => {
    if (getState().activeId === id) return Promise.resolve(true)
    return Promise.resolve(
      after(leaveActive(), (ok) => {
        if (!ok || !getState().docs.some((d) => d.id === id)) return false
        dispatch({ type: 'activate', id })
        return true
      }),
    )
  }

  /** Opens a new document in its own tab (after the active one has committed). */
  const openNew = (make: (state: AppState) => Doc): Promise<void> =>
    Promise.resolve(
      after(leaveActive(), (ok) => {
        if (ok) dispatch({ type: 'openDoc', doc: make(getState()) })
      }),
    )

  /**
   * Opens a table, query, form or report. An open document is brought to the front; if it shows
   * another view, that view is asked first (`canSwitchView`: e.g. an unsaved table design must be
   * saved first) and may refuse. Opening a query in Datasheet view runs it first, as Access does: an
   * error or Cancel on its prompts opens nothing (an open document keeps its view). A view the kind
   * does not have means its Open view (Datasheet, Form View, Print Preview).
   */
  const openObject = async (kind: ObjectKind, name: string, view: DocView) => {
    const want: DocView = VIEWS_OF[kind].includes(view) ? view : VIEWS_OF[kind][0]
    const found = findOpenDoc(getState(), kind, name)
    if (found) {
      if (!(await activate(found.id))) return
      const existing = getState().docs.find((d) => d.id === found.id)
      if (!existing || existing.kind === 'relationships' || existing.view === want) return
      const canSwitch = host.handlersOf(existing.id).canSwitchView
      if (canSwitch) {
        if (await canSwitch(want)) dispatch({ type: 'setView', id: existing.id, view: want })
        return
      }
      if (existing.kind === 'query' && want === 'datasheet') {
        const q = existing.draft ?? getState().ws.model.queries.find((x) => x.name.toLowerCase() === name.toLowerCase())
        if (!q) return
        const r = await runner.start(q)
        if (r.status !== 'ok') return
        runner.hand(existing.id, r.outcome)
      }
      dispatch({ type: 'setView', id: existing.id, view: want })
      return
    }
    const left = leaveActive()
    if (left !== true && !(await left)) return
    if (kind === 'table') {
      dispatch({ type: 'openDoc', doc: tableDoc(name, want === 'design' ? 'design' : 'datasheet') })
      return
    }
    if (kind === 'form') {
      dispatch({ type: 'openDoc', doc: formDoc(name, want === 'design' ? 'design' : 'form') })
      return
    }
    if (kind === 'report') {
      dispatch({ type: 'openDoc', doc: reportDoc(name, want === 'design' ? 'design' : 'preview') })
      return
    }
    const doc = queryDoc(name, want)
    if (want !== 'datasheet') {
      dispatch({ type: 'openDoc', doc })
      return
    }
    const q = getState().ws.model.queries.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (!q) return
    const r = await runner.start(q)
    if (r.status !== 'ok') return
    runner.hand(doc.id, r.outcome)
    dispatch({ type: 'openDoc', doc })
  }

  const newTable = () => openNew(newTableDoc)
  const newQuery = () => openNew(newQueryDoc)
  const openForm = (name: string, view: 'form' | 'design') => openObject('form', name, view)
  const openReport = (name: string, view: 'preview' | 'design') => openObject('report', name, view)

  const createContext = (): CreateContext => ({ app, selected: selectedSource(getState()), openNew, openObject, showModal: modal.showModal })
  /** Create → Form Design ('blank'), Form ('quick') or Form Wizard ('wizard'). */
  const newForm = async (how: 'blank' | 'quick' | 'wizard') => {
    if (how === 'blank') return openNew(newFormDoc)
    const kind: CreateKind = how === 'quick' ? 'form:quick' : 'form:wizard'
    await (createHandlers.get(kind) ?? defaultCreate[kind])(createContext())
  }
  /** Create → Report Design ('blank'), Report ('quick') or Report Wizard ('wizard'). */
  const newReport = async (how: 'blank' | 'quick' | 'wizard') => {
    if (how === 'blank') return openNew(newReportDoc)
    const kind: CreateKind = how === 'quick' ? 'report:quick' : 'report:wizard'
    await (createHandlers.get(kind) ?? defaultCreate[kind])(createContext())
  }
  const openRelationships = async () => {
    const open = getState().docs.find((d) => d.kind === 'relationships')
    if (open) await activate(open.id)
    else await openNew(relationshipsDoc)
  }

  /**
   * Closes a tab. What is being typed is committed first; a record that can't be saved asks
   * whether to close anyway. A document with unsaved changes asks first (Yes saves through the view).
   */
  const closeDocument = async (id: string) => {
    if (!getState().docs.some((d) => d.id === id)) return
    const committed = host.handlersOf(id).commit?.() ?? true
    if (committed !== true && !(await committed)) {
      // Only a view that can drop what it couldn't save (the datasheet) offers to close anyway; any
      // other refusal (e.g. a refused field name) has shown its message and keeps the tab open.
      if (!host.handlersOf(id).discard) return
      if (getState().activeId !== id && !(await activate(id))) return
      const anyway = await confirm({ title: APP_TITLE, message: CLOSE_ANYWAY_QUESTION, buttons: YES_NO, kind: 'warning' })
      if (anyway !== 'yes') return
      host.handlersOf(id).discard?.()
    }
    const doc = getState().docs.find((d) => d.id === id)
    if (!doc) return
    if (doc.kind !== 'relationships' && hasUnsavedDesign(doc)) {
      // Bringing it to the front leaves the active document, which commits first (or stays put).
      if (getState().activeId !== id && !(await activate(id))) return
      const answer = await confirm({
        title: APP_TITLE,
        message: `Do you want to save changes to the design of ${doc.kind} '${doc.name}'?`,
        buttons: YES_NO_CANCEL,
        kind: 'warning',
      })
      if (answer === 'cancel') return
      if (answer === 'yes') {
        const onSave = host.handlersFor(id).onSave
        if (!onSave || !(await onSave())) return
      }
    }
    dispatch({ type: 'closeDoc', id })
  }

  /**
   * True while `name` has an open tab; for a table or query, also while an open query's unsaved
   * design uses it as a source, or an open form or report (saved or a draft) uses it as its record
   * source. For deleting a table, also while an open form or report uses one of the saved queries
   * that would be deleted with it (a saved definition is refused by deleteTable itself; a draft is
   * not in the workspace, so it is caught here).
   */
  const inUse = (kind: ObjectKind, name: string, forDelete = false): boolean => {
    const s = getState()
    if (findOpenDoc(s, kind, name)) return true
    if (kind !== 'table' && kind !== 'query') return false
    const goingWith =
      forDelete && kind === 'table' ? s.ws.model.queries.filter((q) => q.sources.some((src) => sameName(src, name))).map((q) => q.name) : []
    const blocks = (source: string) => sameName(source, name) || goingWith.some((q) => sameName(q, source))
    return s.docs.some((d) => {
      if (d.kind === 'query') return d.draft?.sources.some((src) => sameName(src, name)) ?? false
      if (d.kind !== 'form' && d.kind !== 'report') return false
      const saved = d.isNew ? undefined : (d.kind === 'form' ? formsOf(s.ws.model) : reportsOf(s.ws.model)).find((x) => sameName(x.name, d.name))
      const def = d.draft ?? saved
      return def !== undefined && blocks(def.source)
    })
  }

  /** Renames a saved table, query, form or report. Resolves true when renamed. */
  const renameObject = async (kind: ObjectKind, oldName: string, newName: string): Promise<boolean> => {
    if (newName === oldName) return true
    if (inUse(kind, oldName)) {
      await confirm(errorDialog(renameWhileOpen(kind, oldName)))
      return false
    }
    const problem = checkObjectName(getState().ws, newName, oldName)
    if (problem) {
      await confirm(errorDialog(problem))
      return false
    }
    const r = await run((ws) => OPS[kind].rename(ws, oldName, newName))
    if (!r.ok) return false
    dispatch({ type: 'renameDoc', kind, oldName, newName })
    return true
  }

  /** Asks, then deletes a saved table, query, form or report and closes the tabs of everything deleted. */
  const deleteObject = async (kind: ObjectKind, name: string) => {
    if (inUse(kind, name, true)) {
      await confirm(errorDialog(deleteWhileOpen(kind, name)))
      return
    }
    const state = getState()
    // A delete that would be refused says so straight away, without asking first.
    const trial = OPS[kind].remove(state.ws, name)
    if (!trial.ok) {
      await confirm(errorDialog(trial.message))
      return
    }
    const dependents =
      kind === 'table' ? state.ws.model.queries.filter((q) => q.sources.includes(name)).map((q) => q.name) : []
    const answer = await confirm({
      title: APP_TITLE,
      message: deleteQuestion(kind, name, dependents),
      buttons: YES_NO,
      kind: 'warning',
    })
    if (answer !== 'yes') return
    const before = state.ws.model.queries.map((q) => q.name)
    const r = await run((ws) => OPS[kind].remove(ws, name))
    if (!r.ok) return
    dispatch({ type: 'dropDocs', kind, name })
    const remaining = new Set(r.value.model.queries.map((q) => q.name))
    for (const q of before) if (!remaining.has(q)) dispatch({ type: 'dropDocs', kind: 'query', name: q })
  }

  return {
    activate,
    openObject,
    openForm,
    openReport,
    newTable,
    newQuery,
    newForm,
    newReport,
    openRelationships,
    closeDocument,
    renameObject,
    deleteObject,
  }
}
