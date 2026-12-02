// Shell commands shared by the ribbon, navigation pane and document tabs.
import { useApp, APP_TITLE, errorDialog } from '../app/store'
import {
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

export function useCommands() {
  const { state, dispatch, run, confirm } = useApp()
  const host = useViewHost()
  const runner = useQueryRunner()

  /**
   * Opens a table or query. Opening a query in Datasheet view runs it first, as Access does: an
   * error or Cancel on its prompts opens nothing (an open document keeps its view).
   */
  const openObject = async (kind: ObjectKind, name: string, view: DocView) => {
    if (kind === 'table') {
      dispatch({ type: 'openDoc', doc: tableDoc(name, view === 'design' ? 'design' : 'datasheet') })
      return
    }
    const doc = queryDoc(name, view)
    const existing = state.docs.find(
      (d): d is Extract<Doc, { kind: 'query' }> => d.kind === 'query' && d.name.toLowerCase() === name.toLowerCase(),
    )
    if (view !== 'datasheet' || existing?.view === 'datasheet') {
      dispatch({ type: 'openDoc', doc })
      return
    }
    // The active document's own check flushes a half-typed cell before running (Design view).
    const canSwitch = existing && existing.id === state.activeId ? host.handlersFor(existing.id).canSwitchView : undefined
    if (existing && canSwitch) {
      if (await canSwitch('datasheet')) dispatch({ type: 'setView', id: existing.id, view: 'datasheet' })
      return
    }
    const q = existing?.draft ?? state.ws.model.queries.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (!q) return
    const r = await runner.start(q)
    if (r.status !== 'ok') return
    runner.hand(existing?.id ?? doc.id, r.outcome)
    dispatch({ type: 'openDoc', doc })
  }

  const newTable = () => dispatch({ type: 'openDoc', doc: newTableDoc(state) })
  const newQuery = () => dispatch({ type: 'openDoc', doc: newQueryDoc(state) })
  const openRelationships = () => dispatch({ type: 'openDoc', doc: relationshipsDoc() })

  /** Closes a tab; a document with unsaved changes asks first (Yes saves through the view). */
  const closeDocument = async (id: string) => {
    const doc = state.docs.find((d) => d.id === id)
    if (!doc) return
    if (doc.kind !== 'relationships' && doc.draft) {
      dispatch({ type: 'activate', id })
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

  /** Renames a saved table or query. Resolves true when renamed. */
  const renameObject = async (kind: ObjectKind, oldName: string, newName: string): Promise<boolean> => {
    if (newName === oldName) return true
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

  return { openObject, newTable, newQuery, openRelationships, closeDocument, renameObject, deleteObject }
}
