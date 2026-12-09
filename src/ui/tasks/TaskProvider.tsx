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
import { beforeSignOut } from '../../auth/beforeSignOut'
import { APP_TITLE } from '../../app/store'
import { hasUnsavedDesign, type AppRestore, type AppState, type DialogSpec } from '../../app/state'
import { IMPORT_OTHER_USER_QUESTION } from '../../auth/messages'
import { buildExport, createMemoryStore, MAX_IMPORT_CHARS, openWorkStore, parseImport, REASON_TOO_LARGE, type AcquireWriterLock, type Store } from '../../storage'
import { runTaskChecks, type TaskRun } from '../../tasks/run'
import {
  mergeOrphans,
  newSession,
  recordAttempt,
  resetAll as resetAllSession,
  resetTask as resetTaskSession,
  selectTask,
  setSelfCheck as setSelfCheckSession,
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
  "Your work couldn't be loaded from your school account, so changes here won't be saved. Use Export progress to keep your work, and reload the page to try again."
export const SAVE_FAILED = "We couldn't save your latest changes."
export const ANOTHER_TAB = "Database Practice is open in another tab. Changes in this tab won't be saved — use the other tab."
export const PRACTICE_UNDONE = 'The practice changes have been undone. Your work is back as it was.'
export const PRACTICE_UNDO_FAILED = "The practice changes couldn't be undone yet. Your own work is safe. Try again."
export const PRACTICE_UNDO_RETRY = 'Try again'
export const EXPORT_FILE_NAME = 'database-practice-progress.json'

/** A change is saved this long after the last one, and never later than the max wait after the first. */
export const AUTOSAVE_MS = 100
export const AUTOSAVE_MAX_WAIT_MS = 1000

// ---- types ----------------------------------------------------------------------------------

/** What the app subtree lends the task layer (registered by WorkspaceBridge). */
export interface AppBridge {
  commitActive: () => Promise<boolean>
  /** Waits for the app's queued workspace operations to finish. */
  drain: () => Promise<void>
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
  /** Where the work goes: the school account (`server`), this tab only (`guest`), or nowhere (`readOnly`). */
  storageKind: Store['kind']
  /** Another tab holds the writer lock: this tab works but saves nothing. */
  anotherTab: boolean
  saveFailed: boolean
  checkView: CheckView | null
  notice: Notice
  /**
   * A walkthrough ("Show me") is running on a practice copy. While it does, nothing the pupil does is saved,
   * counted or recorded (no autosave, attempt, event, hint or progress change), and Check only shows its result.
   */
  practising: boolean
  /** The practice copy could not be undone yet: the snapshot is kept and `endPractice` can be tried again. */
  practiceUndoFailed: boolean
  /** Open documents to start the app with after a practice copy was undone (for this mount only). */
  restore: AppRestore | undefined
  /** Commits pending edits, snapshots the open documents and starts the practice copy (false: refused). */
  startPractice: () => Promise<boolean>
  /** Undoes the practice copy: the app is remounted from the snapshot (false: failed, try again). */
  endPractice: () => Promise<boolean>
  /** The resolved value of these says whether the app was remounted (task switched, reset, imported). */
  select: (id: string) => Promise<boolean>
  check: () => Promise<TaskRun | null>
  hint: () => void
  /** Ticks or unticks a self-check criterion of the current lesson (saved with the task). */
  setSelfCheck: (criterionId: string, ticked: boolean) => void
  resetTask: () => Promise<boolean>
  resetAll: () => Promise<boolean>
  exportProgress: () => Promise<void>
  importProgress: (file: File) => Promise<boolean>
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
  // Work on lessons that are hidden right now counts too (an import could otherwise replace it unasked).
  if (s.orphanEvents.length > 0 || Object.keys(s.orphanTasks).length > 0) return true
  return s.events.length > 0 || Object.values(s.tasks).some((t) => t.touched || t.passed || t.hintsShown > 0 || (t.selfChecks?.length ?? 0) > 0)
}

// ---- provider -------------------------------------------------------------------------------

const currentOf = (taskSet: TaskSet, s: TaskSession): TaskDef => taskSet.tasks.find((t) => t.id === s.currentTaskId) ?? taskSet.tasks[0]

/** The signed-in person whose work this provider holds (absent: a guest, nothing kept). */
export interface TaskIdentity {
  /** UMS person_id. */
  sub: string
  /** Their pupil classes that the school covers for db-sim (ids only). */
  groupIds: string[]
  /** The school's agreement has ended: the work is shown but never saved. */
  readOnly?: boolean
}

export function TaskProvider({
  taskSet,
  store: given,
  writerLock,
  identity,
  startTaskId,
  children,
}: {
  taskSet: TaskSet
  store?: Store
  /**
   * Opens this task instead of the saved current one (the lessons page links to `/app?task=<id>`).
   * Ignored when the task set has no task with this id.
   */
  startTaskId?: string
  /**
   * Signed in: work is kept in this person's school account (the db-sim server), and attempts and
   * exports carry their id and class ids. Absent: a guest, whose work stays in this tab only. The
   * caller remounts the provider (`key`) when the person changes.
   */
  identity?: TaskIdentity
  /** Single-writer lock across tabs (main passes `browserWriterLock`); without it this tab always saves. */
  writerLock?: AcquireWriterLock
  children: ReactNode
}) {
  const [loaded, setLoaded] = useState<{ store: Store; session: TaskSession; anotherTab: boolean; startChanged: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    const lock = writerLock?.() ?? null
    void (async () => {
      const writer = lock ? await lock.acquired : true
      let store: Store
      try {
        store = given ?? (await openWorkStore({ sub: identity?.sub, readOnly: identity?.readOnly }))
      } catch {
        store = createMemoryStore(false)
      }
      let saved = null
      try {
        saved = await store.load()
      } catch {
        // The saved work can't be read: don't start fresh on top of it (the first save would
        // overwrite it). Work unsaved, with the storage warning, instead.
        saved = null
        store = createMemoryStore(false)
      }
      // Work saved for another task set is not used (and not overwritten by loading this one).
      if (saved && saved.taskSetId !== '' && saved.taskSetId !== taskSet.id) saved = null
      // Another tab is saving: show the saved work but save nothing from this tab.
      if (!writer) store = createMemoryStore(false)
      const fresh = newSession(taskSet, saved)
      const session = startTaskId !== undefined ? selectTask(fresh, startTaskId) : fresh
      if (!cancelled) setLoaded({ store, session, anotherTab: !writer, startChanged: session.currentTaskId !== fresh.currentTaskId })
    })()
    return () => {
      cancelled = true
      lock?.release()
    }
  }, [given, taskSet, writerLock, identity?.sub, identity?.readOnly, startTaskId])

  if (!loaded) {
    return (
      <div className="ts-loading" role="status">
        Loading your work…
      </div>
    )
  }
  return (
    <LoadedTasks taskSet={taskSet} store={loaded.store} initial={loaded.session} anotherTab={loaded.anotherTab} identity={identity} startChanged={loaded.startChanged}>
      {children}
    </LoadedTasks>
  )
}

function LoadedTasks({
  taskSet,
  store,
  initial,
  anotherTab,
  identity,
  startChanged,
  children,
}: {
  taskSet: TaskSet
  store: Store
  initial: TaskSession
  anotherTab: boolean
  identity?: TaskIdentity
  /** The start task replaced the saved current task: save the new choice. */
  startChanged: boolean
  children: ReactNode
}) {
  // The session lives in a ref (always current for async code); `version` re-renders when something
  // the sidebar shows changes. Workspace edits update the ref only: the app already shows them.
  const sessionRef = useRef(initial)
  const [, setVersion] = useState(0)
  const rerender = useCallback(() => setVersion((v) => v + 1), [])
  // The live mount key (`taskId:resetCounter`) changes at the same moment as the session (switch,
  // reset, import), not at the next render: a workspace report from the replaced app subtree that
  // React runs before that render must not count.
  const resetCounterRef = useRef(0)
  const keyFor = useCallback((s: TaskSession) => `${currentOf(taskSet, s).id}:${resetCounterRef.current}`, [taskSet])
  const liveKeyRef = useRef<string | null>(null)
  if (liveKeyRef.current === null) liveKeyRef.current = keyFor(initial)
  const [saveFailed, setSaveFailed] = useState(false)
  const [checkView, setCheckView] = useState<CheckView | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const appRef = useRef<AppBridge | null>(null)
  const busy = useRef(false)
  // A walkthrough's practice copy. The persisted session is never touched while it runs: workspace
  // reports from the app are ignored (see onWorkspaceChange), so the session, and so everything
  // saved, keeps the pre-walkthrough work. Hence a closed tab, a crash or a sign-out mid-walkthrough
  // loses only the practice (no stale marker or restore-on-load is needed), and undoing it is a
  // remount of the app from the snapshot taken at the start.
  const practiceRef = useRef<{ snapshot: AppRestore } | null>(null)
  const restoreRef = useRef<{ key: string; snapshot: AppRestore } | null>(null)
  const [practiceUndoFailed, setPracticeUndoFailed] = useState(false)
  const [practising, setPractising] = useState(false)

  const session = sessionRef.current
  const current = currentOf(taskSet, session)
  const mountKey = liveKeyRef.current

  const setSession = useCallback(
    (next: TaskSession, visible = true) => {
      sessionRef.current = next
      liveKeyRef.current = keyFor(next)
      if (visible) rerender()
    },
    [keyFor, rerender],
  )
  /** A remount of the app for the same task (reset, import): bump the counter before setSession. */
  const bumpReset = useCallback(() => {
    resetCounterRef.current += 1
  }, [])

  // ---- saving ----------------------------------------------------------------------------
  // Dirty task ids are saved (with the meta record) one batch at a time; a failed batch stays dirty
  // and is retried with the next change.
  const dirty = useRef(new Set<string>())
  const metaDirty = useRef(false)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** When the oldest change not yet handed to a save was made (for the max wait). */
  const firstChangeAt = useRef<number | null>(null)
  /** Saves queued or running. */
  const inFlight = useRef(0)

  const persistNow = useCallback((): Promise<void> => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    firstChangeAt.current = null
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
          // saved.events also holds hidden lessons' events (never dropped by a save).
          store.saveMeta({ currentTaskId: s.currentTaskId, events: saved.events, taskSetId: taskSet.id, taskSetVersion: taskSet.version }),
        ])
        setSaveFailed(false)
      } catch {
        for (const id of ids) dirty.current.add(id)
        metaDirty.current = true
        setSaveFailed(true)
      }
    }
    inFlight.current += 1
    const p = chain.current.then(run, run).finally(() => {
      inFlight.current -= 1
    })
    chain.current = p
    return p
  }, [store, taskSet])

  // A guest's work is in this tab only: leaving with changes not yet downloaded asks first.
  const changes = useRef(0)
  const downloadedAt = useRef(0)
  const markDirty = useCallback((id?: string) => {
    if (id !== undefined) dirty.current.add(id)
    metaDirty.current = true
    changes.current += 1
  }, [])

  /** Saves shortly after a change: AUTOSAVE_MS after the last one, at most AUTOSAVE_MAX_WAIT_MS after the first. */
  const scheduleSave = useCallback(() => {
    const now = Date.now()
    if (firstChangeAt.current === null) firstChangeAt.current = now
    const waited = now - firstChangeAt.current
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    if (waited >= AUTOSAVE_MAX_WAIT_MS) {
      void persistNow()
      return
    }
    timer.current = setTimeout(
      () => {
        timer.current = null
        void persistNow()
      },
      Math.min(AUTOSAVE_MS, AUTOSAVE_MAX_WAIT_MS - waited),
    )
  }, [persistNow])

  /** Whether a change has not reached storage yet (waiting for its save, or being saved). */
  const unsaved = useCallback(() => timer.current !== null || dirty.current.size > 0 || metaDirty.current || inFlight.current > 0, [])

  // Flush when the page is hidden or left, and when the provider goes away. Leaving while a change is
  // still on its way to storage starts its save and asks the browser to warn first.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void persistNow()
    }
    const onPageHide = () => void persistNow()
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const guestUnsaved = store.kind === 'guest' && changes.current > downloadedAt.current
      if (!guestUnsaved && (!store.available || store.kind === 'guest' || !unsaved())) return
      void persistNow()
      e.preventDefault()
      e.returnValue = '' // older browsers need this as well
    }
    const offSignOut = store.kind === 'server' ? beforeSignOut(persistNow) : () => {}
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
      offSignOut()
      void persistNow()
    }
  }, [persistNow, store, unsaved])

  // A deep link chose the task: remember it, so a reload opens the same task.
  useEffect(() => {
    if (!startChanged) return
    markDirty()
    scheduleSave()
  }, [startChanged, markDirty, scheduleSave])

  // ---- bridge from the app subtree -------------------------------------------------------
  const registerApp = useCallback((bridge: AppBridge | null) => {
    appRef.current = bridge
  }, [])

  const onWorkspaceChange = useCallback(
    (key: string, ws: Workspace) => {
      // A late report from an app subtree that has been replaced (switch, reset, import) is ignored.
      if (key !== liveKeyRef.current) return
      if (practiceRef.current) return // the practice copy is never kept
      // The report belongs to the task in its own key (the same as the live one, checked above).
      const taskId = key.slice(0, key.lastIndexOf(':'))
      const s = sessionRef.current
      if (!Object.hasOwn(s.tasks, taskId) || s.tasks[taskId].workspace === ws) return
      setSession(updateWorkspace(s, taskId, ws, nowIso()), false)
      markDirty(taskId)
      scheduleSave()
    },
    [markDirty, scheduleSave, setSession],
  )

  /** Takes the app's current workspace into the session (after a commit, before leaving). */
  const syncFromApp = useCallback(() => {
    const app = appRef.current
    if (practiceRef.current) return
    if (app && liveKeyRef.current !== null) onWorkspaceChange(liveKeyRef.current, app.getState().ws)
  }, [onWorkspaceChange])

  /**
   * Runs one sidebar action at a time (a second click while one is waiting is ignored). An action
   * that throws gives the fallback (the error goes to the console, never an unhandled rejection).
   */
  const exclusive = useCallback(async <T,>(fallback: T, fn: () => Promise<T>): Promise<T> => {
    if (busy.current) return fallback
    busy.current = true
    try {
      return await fn()
    } catch (e) {
      console.error(e)
      return fallback
    } finally {
      busy.current = false
    }
  }, [])

  /** Commits the cell being typed, then waits for the app's queued operations (false: refused). */
  const commitApp = useCallback(async (app: AppBridge) => {
    if (!(await app.commitActive())) return false
    await app.drain()
    return true
  }, [])

  // ---- actions ---------------------------------------------------------------------------
  const select = useCallback(
    (id: string) =>
      exclusive(false, async () => {
        const s = sessionRef.current
        if (id === s.currentTaskId || !Object.hasOwn(s.tasks, id)) return false
        const app = appRef.current
        const wasPractising = practiceRef.current !== null
        // Leaving during a walkthrough drops the practice copy: no question, nothing to keep.
        if (app && !wasPractising) {
          if (!(await commitApp(app))) return false
          if (app.getState().docs.some(hasUnsavedDesign)) {
            if ((await app.confirm(question(SWITCH_QUESTION, YES_NO))) !== 'yes') return false
          }
          syncFromApp()
        }
        practiceRef.current = null
        restoreRef.current = null
        setPractising(false)
        setPracticeUndoFailed(false)
        setCheckView(null)
        setNotice(wasPractising ? { kind: 'info', text: PRACTICE_UNDONE } : null)
        setSession(selectTask(sessionRef.current, id))
        markDirty()
        void persistNow()
        return true
      }),
    [commitApp, exclusive, markDirty, persistNow, setSession, syncFromApp],
  )

  const check = useCallback(
    () =>
      exclusive<TaskRun | null>(null, async () => {
        const app = appRef.current
        const task = taskSet.tasks.find((t) => t.id === sessionRef.current.currentTaskId)
        if (!app || !task) return null
        try {
          if (!(await commitApp(app))) return null
          const st = app.getState()
          if (st.docs.some(hasUnsavedDesign)) {
            setCheckView({ kind: 'saveFirst', taskId: task.id })
            return null
          }
          syncFromApp()
          setCheckView({ kind: 'checking', taskId: task.id })
          const run = await runTaskChecks(task, st.ws, new Date(), taskSet.id, taskSet.version)
          // On the practice copy Check only shows what it found: nothing is recorded or saved.
          if (practiceRef.current) {
            setCheckView({ kind: 'run', taskId: task.id, run })
            return run
          }
          // Signed in: the attempt carries who made it (their UMS person_id) and their classes, for a later phase.
          const stamped = identity ? { ...run, event: { ...run.event, userId: identity.sub, ...(identity.groupIds.length ? { groupIds: identity.groupIds } : {}) } } : run
          setSession(recordAttempt(sessionRef.current, task.id, stamped, nowIso()))
          markDirty(task.id)
          void persistNow()
          setCheckView({ kind: 'run', taskId: task.id, run })
          return run
        } catch (e) {
          // Nothing was checked: don't leave "Checking…" (or old results) showing.
          setCheckView(null)
          throw e
        }
      }),
    [commitApp, exclusive, identity, markDirty, persistNow, setSession, syncFromApp, taskSet],
  )

  const hint = useCallback(() => {
    if (practiceRef.current) return
    const s = sessionRef.current
    const task = taskSet.tasks.find((t) => t.id === s.currentTaskId)
    if (!task) return
    const next = showNextHint(s, task.id, task)
    if (next === s) return
    setSession(next)
    markDirty(task.id)
    void persistNow()
  }, [markDirty, persistNow, setSession, taskSet])

  const setSelfCheck = useCallback(
    (criterionId: string, ticked: boolean) => {
      if (practiceRef.current) return
      const s = sessionRef.current
      const next = setSelfCheckSession(s, s.currentTaskId, criterionId, ticked, taskSet)
      if (next === s) return
      setSession(next)
      markDirty(s.currentTaskId)
      void persistNow()
    },
    [markDirty, persistNow, setSession, taskSet],
  )

  const ask = useCallback(async (message: string) => {
    const app = appRef.current
    if (!app) return true
    return (await app.confirm(question(message))) === 'yes'
  }, [])

  const resetTask = useCallback(
    () =>
      exclusive(false, async () => {
        if (practiceRef.current) return false
        const task = taskSet.tasks.find((t) => t.id === sessionRef.current.currentTaskId)
        if (!task) return false
        // Commit pending input first, as Check does: a failed commit shows its own message and the
        // pupil stays put (no question, nothing reset).
        const app = appRef.current
        if (app && !(await commitApp(app))) return false
        if (!(await ask(RESET_TASK_QUESTION))) return false
        setCheckView(null)
        setNotice(null)
        bumpReset()
        setSession(resetTaskSession(sessionRef.current, task))
        markDirty(task.id)
        void persistNow()
        return true
      }),
    [ask, bumpReset, commitApp, exclusive, markDirty, persistNow, setSession, taskSet],
  )

  /** Replaces the whole session (reset everything, import) and saves all of it. */
  const replaceSession = useCallback(
    async (next: TaskSession) => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      dirty.current.clear()
      setCheckView(null)
      bumpReset()
      setSession(next)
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
    [bumpReset, persistNow, setSession, store, taskSet],
  )

  const resetAll = useCallback(
    () =>
      exclusive(false, async () => {
        if (practiceRef.current) return false
        if (!(await ask(RESET_ALL_QUESTION))) return false
        setNotice(null)
        await replaceSession(resetAllSession(sessionRef.current, taskSet))
        return true
      }),
    [ask, exclusive, replaceSession, taskSet],
  )

  const exportProgress = useCallback(
    () =>
      exclusive(undefined, async () => {
        // Commit pending input first so a half-typed record is in the file. A failed commit shows
        // its own message and nothing is exported.
        const app = appRef.current
        if (app && !(await commitApp(app))) return
        syncFromApp()
        downloadExport(buildExport(toSavedProgress(sessionRef.current, taskSet), identity))
        downloadedAt.current = changes.current
      }),
    [commitApp, exclusive, identity, syncFromApp, taskSet],
  )

  const importProgress = useCallback(
    (file: File) =>
      exclusive(false, async () => {
        if (practiceRef.current) return false
        // Too large to be a progress file: refused before reading it.
        if (file.size > MAX_IMPORT_CHARS) {
          setNotice({ kind: 'error', text: importFailed(REASON_TOO_LARGE) })
          return false
        }
        let text: string
        try {
          text = await readFile(file)
        } catch {
          text = ''
        }
        const parsed = parseImport(text, taskSet)
        if (!parsed.ok) {
          setNotice({ kind: 'error', text: importFailed(parsed.reason) })
          return false
        }
        syncFromApp()
        // A file another account exported is never swapped in silently, even over empty work.
        if (identity && parsed.fromUser && parsed.fromUser !== identity.sub && !(await ask(IMPORT_OTHER_USER_QUESTION))) return false
        if (hasProgress(sessionRef.current) && !(await ask(IMPORT_QUESTION))) return false
        // Progress of lessons hidden right now is kept (the pupil cannot see it to choose to replace it).
        await replaceSession(mergeOrphans(newSession(taskSet, parsed.progress), sessionRef.current))
        setNotice({ kind: 'info', text: IMPORT_DONE })
        return true
      }),
    [ask, exclusive, identity, replaceSession, syncFromApp, taskSet],
  )

  const startPractice = useCallback(
    () =>
      exclusive(false, async () => {
        const app = appRef.current
        if (!app || practiceRef.current) return false
        // Pending input first (the shell contract: a view flushes what is being typed into its draft or
        // record), then everything up to now is saved, so what is on disk is the pre-walkthrough work.
        if (!(await commitApp(app))) return false
        syncFromApp()
        await persistNow()
        const st = app.getState()
        practiceRef.current = { snapshot: { docs: st.docs, activeId: st.activeId, navSelection: st.navSelection } }
        setCheckView(null)
        setNotice(null)
        setPracticeUndoFailed(false)
        setPractising(true)
        return true
      }),
    [commitApp, exclusive, persistNow, syncFromApp],
  )

  const endPractice = useCallback(
    () =>
      exclusive(false, async () => {
        const p = practiceRef.current
        if (!p) return true
        try {
          await appRef.current?.drain()
        } catch {
          /* the app is about to be replaced anyway */
        }
        const before = { counter: resetCounterRef.current, key: liveKeyRef.current, restore: restoreRef.current }
        try {
          // All or nothing: the new app is built from the snapshot (the session already holds the
          // pre-walkthrough workspace), and only then is the practice copy forgotten.
          bumpReset()
          const key = keyFor(sessionRef.current)
          restoreRef.current = { key, snapshot: p.snapshot }
          setSession(sessionRef.current)
          practiceRef.current = null
          setPractising(false)
          setCheckView(null)
          setPracticeUndoFailed(false)
          setNotice({ kind: 'info', text: PRACTICE_UNDONE })
          return true
        } catch (e) {
          console.error(e)
          resetCounterRef.current = before.counter
          liveKeyRef.current = before.key
          restoreRef.current = before.restore
          setPracticeUndoFailed(true)
          return false
        }
      }),
    [bumpReset, exclusive, keyFor, setSession],
  )

  const api = useMemo<TasksApi>(
    () => ({
      taskSet,
      session,
      current,
      mountKey,
      storageAvailable: store.available,
      storageKind: store.kind,
      anotherTab,
      saveFailed,
      checkView,
      notice,
      practising,
      practiceUndoFailed,
      restore: restoreRef.current?.key === mountKey ? restoreRef.current.snapshot : undefined,
      startPractice,
      endPractice,
      select,
      check,
      hint,
      setSelfCheck,
      resetTask,
      resetAll,
      exportProgress,
      importProgress,
      registerApp,
      onWorkspaceChange,
    }),
    [taskSet, session, current, mountKey, store, anotherTab, saveFailed, checkView, notice, practising, practiceUndoFailed, startPractice, endPractice, select, check, hint, setSelfCheck, resetTask, resetAll, exportProgress, importProgress, registerApp, onWorkspaceChange],
  )
  return <TasksContext.Provider value={api}>{children}</TasksContext.Provider>
}
