// The task sidebar (inside the Plan 2 shell's `sidebar` slot): which task, progress, the task list,
// instructions and hints, Check / Hint / Reset task / More, and Check's results. It collapses to a
// thin rail so documents get the width back. It also hosts the bridge that tells the task layer
// about the app's workspace (see ./TaskProvider). For a lesson (Plan 5) it also shows the lesson
// text (./LessonPanel) and the success criteria checklist, ticked from the last Check's results.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../../app/store'
import type { CheckResult } from '../../checks/types'
import type { TaskRun } from '../../tasks/run'
import { progressOf } from '../../tasks/session'
import type { LessonInfo } from '../../tasks/types'
import { useViewHost } from '../viewHost'
import { CheckResults } from './CheckResults'
import { PRACTICE_INTRO, tourFor } from '../../tasks/tours'
import { Tour } from '../../tour'
import { TOUR_SHOW_ME, TOUR_SHOW_ME_TITLE } from '../../tour/messages'
import { LessonPanel, lessonRenderProblems } from './LessonPanel'
import { TaskList } from './TaskList'
import { GUEST_NOTE } from '../../auth/messages'
import { ANOTHER_TAB, PRACTICE_UNDO_FAILED, PRACTICE_UNDO_RETRY, SAVE_FAILED, SAVE_FIRST, STORAGE_UNAVAILABLE, useTasks, type TasksApi } from './TaskProvider'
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

// A task switch, Reset task, Reset everything or Import remounts the sidebar with the new app, and
// the focused button goes with the old one: the new sidebar puts focus here when it mounts.
type FocusTarget = 'list' | 'check' | 'more' | 'showme'
let focusAfterRemount: FocusTarget | null = null

/** Runs an action that may remount the app; focus goes to `target` in the new sidebar if it does. */
function withFocusAfterRemount(target: FocusTarget, action: () => Promise<boolean>) {
  focusAfterRemount = target
  void action().then(
    (remounted) => {
      if (!remounted && focusAfterRemount === target) focusAfterRemount = null
    },
    () => {
      if (focusAfterRemount === target) focusAfterRemount = null
    },
  )
}

/** Plain text with **bold** spans. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  )
}

// ---- success criteria (lessons) -----------------------------------------------------------------

export type CriterionStatus = 'pass' | 'fail' | 'unsure' | 'notChecked'

// Drafted wording (docs/superpowers/plans/ui-wording-for-review.md, "Lessons in the app").
export const CRITERIA_HEADING = 'Success criteria'
export const CRITERION_STATUS: Record<CriterionStatus, { sign: string; text: string }> = {
  pass: { sign: '✓', text: 'passed' },
  fail: { sign: '✗', text: 'not passed' },
  unsure: { sign: '?', text: "couldn't be checked" },
  notChecked: { sign: '–', text: 'not checked yet' },
}
export const DEV_PROBLEMS_LABEL = 'Lesson files that could not be used'
export const DEV_PROBLEMS_INTRO = 'Development only: these lesson files could not be used, so pupils will not see them.'

/**
 * A criterion's status from the last Check: it passes when all its checks pass, fails when any fails,
 * otherwise it couldn't be checked (an unsure check, or a check with no result). Before a Check: not
 * checked yet.
 */
export function criterionStatus(checkIds: string[], run: TaskRun | null): CriterionStatus {
  if (!run) return 'notChecked'
  const byId = new Map<string, CheckResult['status']>(run.results.map((r) => [r.checkId, r.status]))
  const statuses = checkIds.map((id) => byId.get(id))
  if (statuses.some((s) => s === 'fail')) return 'fail'
  if (statuses.length === 0 || statuses.some((s) => s !== 'pass')) return 'unsure'
  return 'pass'
}

function SuccessCriteria({ lesson, run, ticked, onTick }: { lesson: LessonInfo; run: TaskRun | null; ticked: string[]; onTick: (id: string, on: boolean) => void }) {
  if (lesson.criteria.length === 0) return null
  return (
    <div className="ts-criteria">
      <h3 id="ts-criteria-title" className="ts-criteria-title">
        {CRITERIA_HEADING}
      </h3>
      <ul className="ts-criteria-list" role="list" aria-labelledby="ts-criteria-title">
        {lesson.criteria.map((c) => {
          if (c.selfCheck) {
            return (
              <li key={c.id} className="ts-criterion ts-criterion-self">
                <label>
                  <input type="checkbox" checked={ticked.includes(c.id)} onChange={(e) => onTick(c.id, e.target.checked)} />
                  <span>{c.text}</span>
                </label>
              </li>
            )
          }
          const status = criterionStatus(c.checkIds, run)
          return (
            <li key={c.id} className={`ts-criterion ts-criterion-${status}`}>
              <span className="ts-criterion-mark" aria-hidden="true">
                {CRITERION_STATUS[status].sign}
              </span>
              <span className="ts-criterion-text">{c.text}</span>
              <span className="ts-sr-only">{CRITERION_STATUS[status].text}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Content files that could not be used, and lesson text the sanitiser refuses: development builds only. */
function DevProblems({ taskSet }: { taskSet: TasksApi['taskSet'] }) {
  if (!import.meta.env.DEV) return null
  const problems = [...(taskSet.problems ?? []), ...lessonRenderProblems(taskSet)]
  if (!problems.length) return null
  return (
    <section className="ts-banner ts-banner-warn ts-dev-problems" aria-label={DEV_PROBLEMS_LABEL}>
      <p>{DEV_PROBLEMS_INTRO}</p>
      <ul>
        {problems.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </section>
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
  const { getState, confirm, drain } = app
  useLayoutEffect(() => {
    registerApp({ commitActive, drain, getState, confirm })
    return () => registerApp(null)
  }, [registerApp, commitActive, drain, getState, confirm])
  useEffect(() => {
    if (app.state.ws !== initial.current) onWorkspaceChange(mountKey, app.state.ws)
  }, [app.state.ws, mountKey, onWorkspaceChange])
  return null
}

/** The storage, save and import messages (shown at the top; while collapsed, read out only). */
function Banners({ t }: { t: TasksApi }) {
  return (
    <>
      {t.anotherTab ? (
        <p className="ts-banner ts-banner-warn" role="status">
          {ANOTHER_TAB}
        </p>
      ) : (
        <>
          {!t.storageAvailable && (
            <p className="ts-banner ts-banner-warn" role="status">
              {STORAGE_UNAVAILABLE}
            </p>
          )}
          {t.storageAvailable && t.storageKind === 'guest' && (
            <p className="ts-banner ts-banner-info" role="status">
              {GUEST_NOTE}
            </p>
          )}
        </>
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
    </>
  )
}

export function TaskSidebar({ mountKey }: { mountKey: string }) {
  const t = useTasks()
  const { dispatch, state: appState } = useApp()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  // The walkthrough lives here: a task switch or reset remounts the sidebar and so closes it.
  const [touring, setTouring] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const checkRef = useRef<HTMLButtonElement>(null)
  const showMeRef = useRef<HTMLButtonElement>(null)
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
    // Cleared a moment later, not now: a development build runs this effect twice, and the second run
    // (after the toggle effect above has taken focus) must still find its target.
    queueMicrotask(() => {
      focusAfterRemount = null
    })
    if (target === null) return
    const el =
      target === 'list'
        ? rootRef.current?.querySelector<HTMLElement>('.ts-list [aria-current="true"]')
        : target === 'check'
          ? checkRef.current
          : target === 'showme'
            ? showMeRef.current
            : moreRef.current
    // Collapsed, none of those exist: the rail button takes focus.
    ;(el ?? toggleRef.current)?.focus()
  }, [])

  const { session, current, taskSet } = t
  const tourSteps = tourFor(current)
  // Show me works on a practice copy: it starts after pending edits are committed and ends (in any way) by
  // putting the pupil's work back as it was, which remounts the app and with it this sidebar.
  const startTour = async () => {
    if (await t.startPractice()) setTouring(true)
  }
  const endTour = () => {
    setTouring(false)
    withFocusAfterRemount('showme', t.endPractice)
  }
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
          { label: 'Reset everything', onSelect: () => withFocusAfterRemount('more', t.resetAll) },
        ],
      },
    })
  }

  const moreOpen = appState.menu?.label === 'More'
  const attention = t.anotherTab || !t.storageAvailable || t.saveFailed || t.notice?.kind === 'error'

  if (collapsed) {
    return (
      <div className="ts ts-collapsed" ref={rootRef}>
        <WorkspaceBridge mountKey={mountKey} />
        {touring && tourSteps && <Tour steps={[PRACTICE_INTRO, ...tourSteps]} onClose={endTour} />}
        {/* The messages are still announced; the rail shows a "!" so the pupil knows to open it. */}
        <div className="ts-sr-only">
          <Banners t={t} />
        </div>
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
          {attention && (
            <span className="ts-rail-badge" aria-hidden="true">
              !
            </span>
          )}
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
      {touring && tourSteps && <Tour steps={[PRACTICE_INTRO, ...tourSteps]} onClose={endTour} />}
      <div className="ts-head">
        <div>
          <div className="ts-count">{`Task ${index} of ${taskSet.tasks.length}`}</div>
          <div className="ts-progress">{`${progress.passed} of ${progress.total} done`}</div>
        </div>
        <div className="ts-head-buttons">
          <button ref={moreRef} type="button" className="ts-toggle" aria-haspopup="menu" aria-expanded={moreOpen} onClick={showMore}>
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

      <Banners t={t} />
      {t.practiceUndoFailed && (
        <p className="ts-banner ts-banner-error" role="alert">
          {PRACTICE_UNDO_FAILED}{' '}
          <button type="button" className="ts-btn" onClick={() => withFocusAfterRemount('showme', t.endPractice)}>
            {PRACTICE_UNDO_RETRY}
          </button>
        </p>
      )}
      <DevProblems taskSet={taskSet} />

      <TaskList
        tasks={taskSet.tasks}
        units={taskSet.units}
        session={session}
        onSelect={(id) => withFocusAfterRemount('list', () => t.select(id))}
      />

      <section className="ts-task" aria-labelledby="ts-task-title">
        <h2 id="ts-task-title" className="ts-title">
          {current.title}
        </h2>
        {current.lesson && <LessonPanel task={current} />}
        {current.instructions.map((p, i) => (
          <p key={i}>{rich(p)}</p>
        ))}
        {current.lesson && (
          <SuccessCriteria
            lesson={current.lesson}
            run={view?.kind === 'run' ? view.run : null}
            ticked={state?.selfChecks ?? []}
            onTick={t.setSelfCheck}
          />
        )}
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
        <button ref={checkRef} type="button" className="ts-btn ts-btn-primary" onClick={() => void t.check()}>
          Check
        </button>
        <button type="button" className="ts-btn" onClick={t.hint} disabled={hintsShown >= current.hints.length || t.practising}>
          Hint
        </button>
        {tourSteps && (
          <button ref={showMeRef} type="button" className="ts-btn" title={TOUR_SHOW_ME_TITLE} disabled={t.practising} onClick={() => void startTour()}>
            {TOUR_SHOW_ME}
          </button>
        )}
        <button type="button" className="ts-btn" onClick={() => withFocusAfterRemount('check', t.resetTask)}>
          Reset task
        </button>
      </div>

      {/* One live region, always there, so each change inside it is announced. */}
      <div className="ts-results-area" role="status">
        {view?.kind === 'checking' && <p className="ts-checking">Checking…</p>}
        {view?.kind === 'saveFirst' && <p className="ts-banner ts-banner-warn">{SAVE_FIRST}</p>}
        {view?.kind === 'run' && <CheckResults run={view.run} />}
      </div>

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
          if (file) withFocusAfterRemount('more', () => t.importProgress(file))
        }}
      />
    </div>
  )
}
