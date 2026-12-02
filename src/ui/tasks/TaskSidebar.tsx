// The task sidebar (inside the Plan 2 shell's `sidebar` slot): which task, progress, the task list,
// instructions and hints, Check / Hint / Reset task / More, and Check's results. It collapses to a
// thin rail so documents get the width back. It also hosts the bridge that tells the task layer
// about the app's workspace (see ./TaskProvider).
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../../app/store'
import { progressOf } from '../../tasks/session'
import { useViewHost } from '../viewHost'
import { CheckResults } from './CheckResults'
import { TaskList } from './TaskList'
import { SAVE_FAILED, SAVE_FIRST, STORAGE_UNAVAILABLE, useTasks } from './TaskProvider'
import './sidebar.css'

const COLLAPSE_KEY = 'database-practice.sidebarCollapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}
function writeCollapsed(v: boolean) {
  try {
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0')
  } catch {
    /* not remembered */
  }
}

// After a task switch the sidebar is remounted with the new app: put focus back where it was.
let focusAfterRemount: 'list' | 'check' | null = null

/** Plain text with **bold** spans. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  )
}

/** Reports the app's workspace to the task layer and lends it the app's commit/confirm. */
function WorkspaceBridge({ mountKey }: { mountKey: string }) {
  const app = useApp()
  const host = useViewHost()
  const tasks = useTasks()
  const { registerApp, onWorkspaceChange } = tasks
  const initial = useRef(app.state.ws)
  const { commitActive } = host
  const { getState, confirm } = app
  useLayoutEffect(() => {
    registerApp({ commitActive, getState, confirm })
    return () => registerApp(null)
  }, [registerApp, commitActive, getState, confirm])
  useEffect(() => {
    if (app.state.ws !== initial.current) onWorkspaceChange(mountKey, app.state.ws)
  }, [app.state.ws, mountKey, onWorkspaceChange])
  return null
}

export function TaskSidebar({ mountKey }: { mountKey: string }) {
  const t = useTasks()
  const { dispatch } = useApp()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const rootRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const firstToggle = useRef(true)

  const toggle = () => {
    setCollapsed((c) => {
      writeCollapsed(!c)
      return !c
    })
  }
  // Keep focus on the toggle as it swaps between the rail and the header.
  useEffect(() => {
    if (firstToggle.current) {
      firstToggle.current = false
      return
    }
    toggleRef.current?.focus()
  }, [collapsed])

  useEffect(() => {
    const target = focusAfterRemount
    focusAfterRemount = null
    if (target === 'list') rootRef.current?.querySelector<HTMLElement>('.ts-list [aria-current="true"]')?.focus()
  }, [])

  const { session, current, taskSet } = t
  const state = session.tasks[current.id]
  const progress = progressOf(session, taskSet)
  const index = taskSet.tasks.findIndex((x) => x.id === current.id) + 1
  const view = t.checkView?.taskId === current.id ? t.checkView : null

  const showMore = () => {
    const r = moreRef.current?.getBoundingClientRect()
    dispatch({
      type: 'showMenu',
      menu: {
        x: Math.max(0, (r?.right ?? 0) - 180),
        y: r?.bottom ?? 0,
        label: 'More',
        items: [
          { label: 'Export progress', onSelect: () => void t.exportProgress() },
          { label: 'Import progress…', onSelect: () => fileRef.current?.click() },
          { label: 'Reset everything', onSelect: () => void t.resetAll() },
        ],
      },
    })
  }

  if (collapsed) {
    return (
      <div className="ts ts-collapsed" ref={rootRef}>
        <WorkspaceBridge mountKey={mountKey} />
        <button
          ref={toggleRef}
          type="button"
          className="ts-toggle ts-rail"
          aria-expanded="false"
          aria-label="Show task sidebar"
          title="Show task sidebar"
          onClick={toggle}
        >
          <span aria-hidden="true">«</span>
          <span className="ts-rail-label" aria-hidden="true">
            Task {index}
          </span>
        </button>
      </div>
    )
  }

  const hintsShown = state?.hintsShown ?? 0
  return (
    <div className="ts" ref={rootRef}>
      <WorkspaceBridge mountKey={mountKey} />
      <div className="ts-head">
        <div>
          <div className="ts-count">{`Task ${index} of ${taskSet.tasks.length}`}</div>
          <div className="ts-progress">{`${progress.passed} of ${progress.total} done`}</div>
        </div>
        <div className="ts-head-buttons">
          <button ref={moreRef} type="button" className="ts-toggle" aria-haspopup="menu" onClick={showMore}>
            More
          </button>
          <button
            ref={toggleRef}
            type="button"
            className="ts-toggle"
            aria-expanded="true"
            aria-label="Hide task sidebar"
            title="Hide task sidebar"
            onClick={toggle}
          >
            <span aria-hidden="true">»</span>
          </button>
        </div>
      </div>

      {!t.storageAvailable && (
        <p className="ts-banner ts-banner-warn" role="status">
          {STORAGE_UNAVAILABLE}
        </p>
      )}
      {t.saveFailed && (
        <p className="ts-banner ts-banner-error" role="alert">
          {SAVE_FAILED}
        </p>
      )}
      {t.notice && (
        <p className={`ts-banner ${t.notice.kind === 'error' ? 'ts-banner-error' : 'ts-banner-info'}`} role={t.notice.kind === 'error' ? 'alert' : 'status'}>
          {t.notice.text}
        </p>
      )}

      <TaskList
        tasks={taskSet.tasks}
        session={session}
        onSelect={(id) => {
          focusAfterRemount = 'list'
          void t.select(id).finally(() => {
            focusAfterRemount = null
          })
        }}
      />

      <section className="ts-task" aria-labelledby="ts-task-title">
        <h2 id="ts-task-title" className="ts-title">
          {current.title}
        </h2>
        {current.instructions.map((p, i) => (
          <p key={i}>{rich(p)}</p>
        ))}
        {hintsShown > 0 && (
          <div className="ts-hints">
            <p className="ts-hint-count">{`Hint ${hintsShown} of ${current.hints.length}`}</p>
            <ol>
              {current.hints.slice(0, hintsShown).map((h, i) => (
                <li key={i}>{rich(h)}</li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <div className="ts-actions">
        <button type="button" className="ts-btn ts-btn-primary" onClick={() => void t.check()}>
          Check
        </button>
        <button type="button" className="ts-btn" onClick={t.hint} disabled={hintsShown >= current.hints.length}>
          Hint
        </button>
        <button type="button" className="ts-btn" onClick={() => void t.resetTask()}>
          Reset task
        </button>
      </div>

      {view?.kind === 'checking' && (
        <p className="ts-checking" role="status">
          Checking…
        </p>
      )}
      {view?.kind === 'saveFirst' && (
        <p className="ts-banner ts-banner-warn" role="alert">
          {SAVE_FIRST}
        </p>
      )}
      {view?.kind === 'run' && <CheckResults run={view.run} />}

      <input
        ref={fileRef}
        className="ts-file"
        type="file"
        accept=".json,application/json"
        aria-label="Import progress file"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void t.importProgress(file)
        }}
      />
    </div>
  )
}
