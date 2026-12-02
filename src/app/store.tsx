// React wiring for the app state: context, operation queue and promise-based dialogs.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react'
import type { OpResult, Workspace } from '../workspace/types'
import { createOpQueue, hasUnsavedDesign, initialState, reducer, type Action, type AppRestore, type AppState, type DialogSpec, type Op } from './state'

export const APP_TITLE = 'Database Practice'

export interface AppApi {
  state: AppState
  /**
   * The state as it is right now, including actions dispatched since this render (for code that
   * runs after an await and must see, e.g., a draft a view has just flushed).
   */
  getState: () => AppState
  dispatch: (action: Action) => void
  /** Runs a workspace operation after every earlier one; commits it, or shows its error. */
  run: (op: Op) => Promise<OpResult>
  /** Resolves once every workspace operation queued so far has finished. */
  drain: () => Promise<void>
  /** Shows a message box and resolves with the `value` of the button chosen. */
  confirm: (spec: DialogSpec) => Promise<string>
  /** Called by the dialog component when the user answers the current dialog. */
  answerDialog: (value: string) => void
}

const AppContext = createContext<AppApi | null>(null)

export function useApp(): AppApi {
  const api = useContext(AppContext)
  if (!api) throw new Error('useApp must be used inside <AppProvider>')
  return api
}

/** An error message box with an OK button. */
export const errorDialog = (message: string): DialogSpec => ({
  title: APP_TITLE,
  message,
  buttons: [{ label: 'OK', value: 'ok' }],
  kind: 'error',
})

export function AppProvider({
  initialWorkspace,
  restore,
  workspaceSaved = false,
  children,
}: {
  initialWorkspace: Workspace
  /** Open documents to start with (the task layer puts back what a walkthrough's practice copy replaced). */
  restore?: AppRestore
  /** Workspace edits are saved elsewhere (Plan 3 autosave): only unsaved designs need the leave warning. */
  workspaceSaved?: boolean
  children: ReactNode
}) {
  const [state, rawDispatch] = useReducer(reducer, initialWorkspace, (ws) => initialState(ws, restore))
  const wsRef = useRef(state.ws)
  // The reducer is pure, so applying each action here too keeps an always-current copy.
  const stateRef = useRef(state)
  const dialogRef = useRef<DialogSpec | null>(null)
  // Dialogs asked for while another is showing wait their turn.
  const pending = useRef<{ spec: DialogSpec; resolve: (v: string) => void }[]>([])

  const dispatch = useCallback((action: Action) => {
    if (action.type === 'setWorkspace') wsRef.current = action.ws
    if (action.type === 'showDialog') dialogRef.current = action.dialog
    if (action.type === 'closeDialog') dialogRef.current = null
    stateRef.current = reducer(stateRef.current, action)
    rawDispatch(action)
  }, [])
  const getState = useCallback(() => stateRef.current, [])

  const confirm = useCallback(
    (spec: DialogSpec) =>
      new Promise<string>((resolve) => {
        pending.current.push({ spec, resolve })
        if (pending.current.length === 1 && dialogRef.current === null) dispatch({ type: 'showDialog', dialog: spec })
      }),
    [dispatch],
  )

  const answerDialog = useCallback(
    (value: string) => {
      const head = pending.current[0]
      const ownDialog = head !== undefined && head.spec === dialogRef.current
      if (ownDialog) pending.current.shift()
      dispatch({ type: 'closeDialog' })
      const next = pending.current[0]
      if (next) dispatch({ type: 'showDialog', dialog: next.spec })
      if (ownDialog) head.resolve(value)
    },
    [dispatch],
  )

  const run = useMemo(
    () =>
      createOpQueue({
        get: () => wsRef.current,
        commit: (ws) => dispatch({ type: 'setWorkspace', ws }),
        fail: (message) => void confirm(errorDialog(message)),
      }),
    [dispatch, confirm],
  )

  // Leaving or reloading the page would lose work that is not saved anywhere: warn. Unsaved designs
  // always count; workspace edits only when nothing saves them (Plan 3's autosave does).
  const unsaved = (!workspaceSaved && state.ws !== initialWorkspace) || state.docs.some(hasUnsavedDesign)
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = '' // older browsers need this as well
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  const drain = run.drain
  const api = useMemo(
    () => ({ state, getState, dispatch, run, drain, confirm, answerDialog }),
    [state, getState, dispatch, run, drain, confirm, answerDialog],
  )
  return <AppContext.Provider value={api}>{children}</AppContext.Provider>
}
