// Shell commands shared by the ribbon, navigation pane and document tabs.
import { useApp, APP_TITLE, errorDialog } from '../app/store'
import {
  findOpenDoc,
  hasUnsavedDesign,
  newQueryDoc,
  newTableDoc,
  queryDoc,
  relationshipsDoc,
  tableDoc,
  type Doc,
  type DocView,
  type ObjectKind,
} from '../app/state'
import { checkObjectName, deleteQuery, deleteTable, renameQuery, renameTable } from '../workspace/workspace'
import { useQueryRunner } from './query/queryRunner'
import { useViewHost } from './viewHost'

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

/** Runs `then` on a result straight away when it is already known, else once it resolves. */
function after<T>(r: boolean | Promise<boolean>, then: (ok: boolean) => T): T | Promise<T> {
  return typeof r === 'boolean' ? then(r) : r.then(then)
}

export function useCommands() {
  const { state, getState, dispatch, run, confirm } = useApp()
  const host = useViewHost()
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
  const openNew = (make: () => Doc): Promise<void> =>
    Promise.resolve(
      after(leaveActive(), (ok) => {
        if (ok) dispatch({ type: 'openDoc', doc: make() })
      }),
    )

  /**
   * Opens a table or query. An open document is brought to the front; if it shows another view,
   * that view is asked first (`canSwitchView`: e.g. an unsaved table design must be saved first)
   * and may refuse. Opening a query in Datasheet view runs it first, as Access does: an error or
   * Cancel on its prompts opens nothing (an open document keeps its view).
   */
  const openObject = async (kind: ObjectKind, name: string, view: DocView) => {
    const want: DocView = kind === 'table' && view !== 'design' ? 'datasheet' : view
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

  const newTable = () => openNew(() => newTableDoc(getState()))
  const newQuery = () => openNew(() => newQueryDoc(getState()))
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

  /** True while `name` has an open tab, or an open query's unsaved design uses it as a source. */
  const inUse = (kind: ObjectKind, name: string): boolean => {
    const s = getState()
    if (findOpenDoc(s, kind, name)) return true
    const lower = name.toLowerCase()
    return s.docs.some((d) => d.kind === 'query' && d.draft?.sources.some((src) => src.toLowerCase() === lower))
  }

  /** Renames a saved table or query. Resolves true when renamed. */
  const renameObject = async (kind: ObjectKind, oldName: string, newName: string): Promise<boolean> => {
    if (newName === oldName) return true
    if (inUse(kind, oldName)) {
      await confirm(errorDialog(renameWhileOpen(kind, oldName)))
      return false
    }
    const problem = checkObjectName(state.ws, newName, oldName)
    if (problem) {
      await confirm(errorDialog(problem))
      return false
    }
    const r = await run((ws) => (kind === 'table' ? renameTable(ws, oldName, newName) : renameQuery(ws, oldName, newName)))
    if (!r.ok) return false
    dispatch({ type: 'renameDoc', kind, oldName, newName })
    return true
  }

  /** Asks, then deletes a saved table or query and closes the tabs of everything deleted. */
  const deleteObject = async (kind: ObjectKind, name: string) => {
    if (inUse(kind, name)) {
      await confirm(errorDialog(deleteWhileOpen(kind, name)))
      return
    }
    // A delete that would be refused says so straight away, without asking first.
    const trial = kind === 'table' ? deleteTable(state.ws, name) : deleteQuery(state.ws, name)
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
    const r = await run((ws) => (kind === 'table' ? deleteTable(ws, name) : deleteQuery(ws, name)))
    if (!r.ok) return
    dispatch({ type: 'dropDocs', kind, name })
    const remaining = new Set(r.value.model.queries.map((q) => q.name))
    for (const q of before) if (!remaining.has(q)) dispatch({ type: 'dropDocs', kind: 'query', name: q })
  }

  return { activate, openObject, newTable, newQuery, openRelationships, closeDocument, renameObject, deleteObject }
}
