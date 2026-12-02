// The task layer around the Plan 2 workspace: loads and saves progress, keeps each task's own
// workspace, and runs Check / Hint / Reset / Export / Import.
//
// How the workspace is swapped: <TaskApp> mounts the Plan 2 <App> with `key={mountKey}` and the
// current task's saved workspace as `initialWorkspace`. `mountKey` is `taskId:resetCounter`, so
// switching task, resetting or importing remounts the whole app subtree: every tab, draft, dialog
// and menu of the old workspace goes with it. Inside the app, <WorkspaceBridge> (rendered by the
// sidebar) reports each workspace change back here (`onWorkspaceChange`) and registers the app's
// `commitActive`, `getState` and `confirm` so Check and task switching can use them.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { APP_TITLE } from '../../app/store'
import { hasUnsavedDesign, type AppState, type DialogSpec } from '../../app/state'
import { buildExport, createMemoryStore, openStore, parseImport, type Store } from '../../storage'
import { runTaskChecks, type TaskRun } from '../../tasks/run'
import {
  newSession,
  recordAttempt,
  resetAll as resetAllSession,
  resetTask as resetTaskSession,
  selectTask,
  showNextHint,
  toSavedProgress,
  updateWorkspace,
  type TaskSession,
} from '../../tasks/session'
import type { TaskDef, TaskSet } from '../../tasks/types'
import type { Workspace } from '../../workspace/types'

// ---- drafted wording ------------------------------------------------------------------------

export const SAVE_FIRST = 'Save your work first, then press Check.'
export const SWITCH_QUESTION = 'You have unsaved changes in this task. Switch anyway?'
export const RESET_TASK_QUESTION = 'Reset this task? Your changes to this task will be lost.'
export const RESET_ALL_QUESTION = 'Reset everything? Your work and progress in every task will be lost.'
export const IMPORT_QUESTION = 'Replace your current progress with the progress in this file? Your current work will be lost.'
export const IMPORT_DONE = 'Progress imported.'
export const importFailed = (reason: string) => `Progress not imported. ${reason}`
export const STORAGE_UNAVAILABLE =
  "Your progress can't be saved in this browser (private browsing?). Use Export progress to keep your work."
export const SAVE_FAILED = "We couldn't save your latest changes."
export const EXPORT_FILE_NAME = 'database-practice-progress.json'

const AUTOSAVE_MS = 500

// ---- types ----------------------------------------------------------------------------------

/** What the app subtree lends the task layer (registered by WorkspaceBridge). */
export interface AppBridge {
  commitActive: () => Promise<boolean>
  getState: () => AppState
  confirm: (spec: DialogSpec) => Promise<string>
}

/** What the sidebar shows under Check. */
export type CheckView = { kind: 'run'; taskId: string; run: TaskRun } | { kind: 'saveFirst'; taskId: string } | { kind: 'checking'; taskId: string }

export type Notice = { kind: 'info' | 'error'; text: string } | null

export interface TasksApi {
  taskSet: TaskSet
  session: TaskSession
  current: TaskDef
  /** Key for the app subtree: changes on task switch, reset and import (remount). */
  mountKey: string
  storageAvailable: boolean
  saveFailed: boolean
  checkView: CheckView | null
  notice: Notice
  select: (id: string) => Promise<void>
  check: () => Promise<TaskRun | null>
  hint: () => void
  resetTask: () => Promise<void>
  resetAll: () => Promise<void>
  exportProgress: () => Promise<void>
  importProgress: (file: File) => Promise<void>
  /** Bridge plumbing (WorkspaceBridge). */
  registerApp: (bridge: AppBridge | null) => void
  onWorkspaceChange: (mountKey: string, ws: Workspace) => void
}

const TasksContext = createContext<TasksApi | null>(null)

export function useTasks(): TasksApi {
  const api = useContext(TasksContext)
  if (!api) throw new Error('useTasks must be used inside <TaskProvider>')
  return api
}

const YES_CANCEL = [
  { label: 'Yes', value: 'yes' },
  { label: 'Cancel', value: 'cancel' },
]
const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const question = (message: string, buttons = YES_CANCEL): DialogSpec => ({ title: APP_TITLE, message, buttons, kind: 'question' })

const nowIso = () => new Date().toISOString()

function readFile(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsText(file)
  })
}

/** Saves the export file through a Blob link (nothing goes over the network). */
function downloadExport(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = EXPORT_FILE_NAME
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** Whether the session holds anything an import would overwrite. */
function hasProgress(s: TaskSession): boolean {
  return s.events.length > 0 || Object.values(s.tasks).some((t) => t.touched || t.passed || t.hintsShown > 0)
}

// ---- provider -------------------------------------------------------------------------------

export function TaskProvider({ taskSet, store: given, children }: { taskSet: TaskSet; store?: Store; children: ReactNode }) {
  const [loaded, setLoaded] = useState<{ store: Store; session: TaskSession } | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      let store: Store
      try {
        store = given ?? (await openStore())
      } catch {
        store = createMemoryStore(false)
      }
      let saved = null
      try {
        saved = await store.load()
      } catch {
        saved = null
      }
      // Work saved for another task set is not used (and not overwritten by loading this one).
      if (saved && saved.taskSetId !== '' && saved.taskSetId !== taskSet.id) saved = null
      if (!cancelled) setLoaded({ store, session: newSession(taskSet, saved) })
    })()
    return () => {
      cancelled = true
    }
  }, [given, taskSet])

  if (!loaded) {
    return (
      <div className="ts-loading" role="status">
        Loading your work…
      </div>
    )
  }
  return (
    <LoadedTasks taskSet={taskSet} store={loaded.store} initial={loaded.session}>
      {children}
    </LoadedTasks>
  )
}

function LoadedTasks({ taskSet, store, initial, children }: { taskSet: TaskSet; store: Store; initial: TaskSession; children: ReactNode }) {
  // The session lives in a ref (always current for async code); `version` re-renders when something
  // the sidebar shows changes. Workspace edits update the ref only: the app already shows them.
  const sessionRef = useRef(initial)
  const [, setVersion] = useState(0)
  const rerender = useCallback(() => setVersion((v) => v + 1), [])
  const [resetCounter, setResetCounter] = useState(0)
  const [saveFailed, setSaveFailed] = useState(false)
  const [checkView, setCheckView] = useState<CheckView | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const appRef = useRef<AppBridge | null>(null)
  const busy = useRef(false)

  const session = sessionRef.current
  const current = taskSet.tasks.find((t) => t.id === session.currentTaskId) ?? taskSet.tasks[0]
  const mountKey = `${current.id}:${resetCounter}`
  const mountKeyRef = useRef(mountKey)
  mountKeyRef.current = mountKey

  const setSession = useCallback(
    (next: TaskSession, visible = true) => {
      sessionRef.current = next
      if (visible) rerender()
    },
    [rerender],
  )

  // ---- saving ----------------------------------------------------------------------------
  // Dirty task ids are saved (with the meta record) one batch at a time; a failed batch stays dirty
  // and is retried with the next change.
  const dirty = useRef(new Set<string>())
  const metaDirty = useRef(false)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const persistNow = useCallback((): Promise<void> => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const run = async () => {
      if (dirty.current.size === 0 && !metaDirty.current) return
      const ids = [...dirty.current]
      dirty.current.clear()
      metaDirty.current = false
      const s = sessionRef.current
      const saved = toSavedProgress(s, taskSet)
      try {
        // Every write starts now, in this task: when the page is being left (pagehide) there is no
        // later turn in which to start the next one.
        await Promise.all([
          ...ids.map((id) => {
            const t = saved.tasks[id]
            return t ? store.saveTask(t) : store.clearTask(id)
          }),
          store.saveMeta({ currentTaskId: s.currentTaskId, events: s.events, taskSetId: taskSet.id, taskSetVersion: taskSet.version }),
        ])
        setSaveFailed(false)
      } catch {
        for (const id of ids) dirty.current.add(id)
        metaDirty.current = true
        setSaveFailed(true)
      }
    }
    chain.current = chain.current.then(run, run)
    return chain.current
  }, [store, taskSet])

  const markDirty = useCallback((id?: string) => {
    if (id !== undefined) dirty.current.add(id)
    metaDirty.current = true
  }, [])

  const scheduleSave = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void persistNow()
    }, AUTOSAVE_MS)
  }, [persistNow])

  // Flush when the page is hidden or left, and when the provider goes away.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void persistNow()
    }
    const onPageHide = () => void persistNow()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      void persistNow()
    }
  }, [persistNow])

  // ---- bridge from the app subtree -------------------------------------------------------
  const registerApp = useCallback((bridge: AppBridge | null) => {
    appRef.current = bridge
  }, [])

  const onWorkspaceChange = useCallback(
    (key: string, ws: Workspace) => {
      // A late report from an app subtree that has been replaced (switch, reset) is ignored.
      if (key !== mountKeyRef.current) return
      const s = sessionRef.current
      if (s.tasks[s.currentTaskId]?.workspace === ws) return
      setSession(updateWorkspace(s, s.currentTaskId, ws, nowIso()), false)
      markDirty(s.currentTaskId)
      scheduleSave()
    },
    [markDirty, scheduleSave, setSession],
  )

  /** Takes the app's current workspace into the session (after a commit, before leaving). */
  const syncFromApp = useCallback(() => {
    const app = appRef.current
    if (app) onWorkspaceChange(mountKeyRef.current, app.getState().ws)
  }, [onWorkspaceChange])

  /** Runs one sidebar action at a time (a second click while one is waiting is ignored). */
  const exclusive = useCallback(async <T,>(fallback: T, fn: () => Promise<T>): Promise<T> => {
    if (busy.current) return fallback
    busy.current = true
    try {
      return await fn()
    } finally {
      busy.current = false
    }
  }, [])

  // ---- actions ---------------------------------------------------------------------------
  const select = useCallback(
    (id: string) =>
      exclusive(undefined, async () => {
        const s = sessionRef.current
        if (id === s.currentTaskId || !(id in s.tasks)) return
        const app = appRef.current
        if (app) {
          if (!(await app.commitActive())) return
          if (app.getState().docs.some(hasUnsavedDesign)) {
            if ((await app.confirm(question(SWITCH_QUESTION, YES_NO))) !== 'yes') return
          }
          syncFromApp()
        }
        setCheckView(null)
        setNotice(null)
        setSession(selectTask(sessionRef.current, id))
        markDirty()
        void persistNow()
      }),
    [exclusive, markDirty, persistNow, setSession, syncFromApp],
  )

  const check = useCallback(
    () =>
      exclusive<TaskRun | null>(null, async () => {
        const app = appRef.current
        const task = taskSet.tasks.find((t) => t.id === sessionRef.current.currentTaskId)
        if (!app || !task) return null
        if (!(await app.commitActive())) return null
        const st = app.getState()
        if (st.docs.some(hasUnsavedDesign)) {
          setCheckView({ kind: 'saveFirst', taskId: task.id })
          return null
        }
        syncFromApp()
        setCheckView({ kind: 'checking', taskId: task.id })
        const run = await runTaskChecks(task, st.ws, new Date(), taskSet.id, taskSet.version)
        setSession(recordAttempt(sessionRef.current, task.id, run, nowIso()))
        markDirty(task.id)
        void persistNow()
        setCheckView({ kind: 'run', taskId: task.id, run })
        return run
      }),
    [exclusive, markDirty, persistNow, setSession, syncFromApp, taskSet],
  )

  const hint = useCallback(() => {
    const s = sessionRef.current
    const task = taskSet.tasks.find((t) => t.id === s.currentTaskId)
    if (!task) return
    const next = showNextHint(s, task.id, task)
    if (next === s) return
    setSession(next)
    markDirty(task.id)
    void persistNow()
  }, [markDirty, persistNow, setSession, taskSet])

  const ask = useCallback(async (message: string) => {
    const app = appRef.current
    if (!app) return true
    return (await app.confirm(question(message))) === 'yes'
  }, [])

  const resetTask = useCallback(
    () =>
      exclusive(undefined, async () => {
        const task = taskSet.tasks.find((t) => t.id === sessionRef.current.currentTaskId)
        if (!task) return
        // Commit pending input first, as Check does: a failed commit shows its own message and the
        // pupil stays put (no question, nothing reset).
        const app = appRef.current
        if (app && !(await app.commitActive())) return
        if (!(await ask(RESET_TASK_QUESTION))) return
        setCheckView(null)
        setNotice(null)
        setSession(resetTaskSession(sessionRef.current, task))
        setResetCounter((n) => n + 1)
        markDirty(task.id)
        void persistNow()
      }),
    [ask, exclusive, markDirty, persistNow, setSession, taskSet],
  )

  /** Replaces the whole session (reset everything, import) and saves all of it. */
  const replaceSession = useCallback(
    async (next: TaskSession) => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      dirty.current.clear()
      setCheckView(null)
      setSession(next)
      setResetCounter((n) => n + 1)
      const saved = toSavedProgress(next, taskSet)
      for (const id of Object.keys(saved.tasks)) dirty.current.add(id)
      metaDirty.current = true
      chain.current = chain.current.then(async () => {
        try {
          await store.clearAll()
        } catch {
          /* the saves below report a failure */
        }
      })
      await persistNow()
    },
    [persistNow, setSession, store, taskSet],
  )

  const resetAll = useCallback(
    () =>
      exclusive(undefined, async () => {
        if (!(await ask(RESET_ALL_QUESTION))) return
        setNotice(null)
        await replaceSession(resetAllSession(sessionRef.current, taskSet))
      }),
    [ask, exclusive, replaceSession, taskSet],
  )

  const exportProgress = useCallback(
    () =>
      exclusive(undefined, async () => {
        // Commit pending input first so a half-typed record is in the file. A failed commit shows
        // its own message and nothing is exported.
        const app = appRef.current
        if (app && !(await app.commitActive())) return
        syncFromApp()
        downloadExport(buildExport(toSavedProgress(sessionRef.current, taskSet)))
      }),
    [exclusive, syncFromApp, taskSet],
  )

  const importProgress = useCallback(
    (file: File) =>
      exclusive(undefined, async () => {
        let text: string
        try {
          text = await readFile(file)
        } catch {
          text = ''
        }
        const parsed = parseImport(text, taskSet)
        if (!parsed.ok) {
          setNotice({ kind: 'error', text: importFailed(parsed.reason) })
          return
        }
        syncFromApp()
        if (hasProgress(sessionRef.current) && !(await ask(IMPORT_QUESTION))) return
        await replaceSession(newSession(taskSet, parsed.progress))
        setNotice({ kind: 'info', text: IMPORT_DONE })
      }),
    [ask, exclusive, replaceSession, syncFromApp, taskSet],
  )

  const api = useMemo<TasksApi>(
    () => ({
      taskSet,
      session,
      current,
      mountKey,
      storageAvailable: store.available,
      saveFailed,
      checkView,
      notice,
      select,
      check,
      hint,
      resetTask,
      resetAll,
      exportProgress,
      importProgress,
      registerApp,
      onWorkspaceChange,
    }),
    [taskSet, session, current, mountKey, store, saveFailed, checkView, notice, select, check, hint, resetTask, resetAll, exportProgress, importProgress, registerApp, onWorkspaceChange],
  )
  return <TasksContext.Provider value={api}>{children}</TasksContext.Provider>
}
