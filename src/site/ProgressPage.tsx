// The progress page (/progress), where sign-in lands: every unit and lesson in the lessons page's
// order, each marked Completed, Started or Not started for the signed-in pupil. A lesson's title
// opens it in the simulator (`/app?task=<id>`).
import { useEffect, useState, type ReactNode } from 'react'
import { GroupPicker } from '../auth/GroupPicker'
import { SIGN_IN_LABEL, SIGNING_IN, signedInLabel } from '../auth/messages'
import { useSignIn } from '../auth/react'
import { contentUnits, taskSet } from '../tasks'
import type { SavedProgress } from '../storage'
import { outlineLessons } from './lessons'
import {
  OPEN_SIMULATOR, PROGRESS_LOADING, PROGRESS_SIGNED_OUT, PROGRESS_SAVED, PROGRESS_UNAVAILABLE, STATUS_LABEL, progressSummary, unitSummary,
} from './messages'
import { loadSavedProgress, progressOf, type LessonProgress, type UnitProgress } from './progress'
import { PATHS } from './route'
import { SiteLayout } from './SiteLayout'
import { SiteLink } from './SiteLink'
import './progress.css'

const outline = outlineLessons(taskSet, contentUnits)
const anchor = (id: string) => `progress-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`
const MARK = { done: '✓', started: '', notStarted: '' } as const

type Loaded = { key: string; available: boolean; saved: SavedProgress | null }

/** The saved work for this user (or the signed-out workspace when sign-in is off), read once per user. */
function useSavedProgress(sub: string | undefined, enabled: boolean): Loaded | null {
  const key = sub ?? ''
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void loadSavedProgress().then((r) => {
      if (!cancelled) setLoaded({ key, ...r })
    })
    return () => {
      cancelled = true
    }
  }, [sub, key, enabled])
  return loaded && loaded.key === key ? loaded : null
}

function LessonRow({ lesson }: { lesson: LessonProgress }) {
  const label = STATUS_LABEL[lesson.status]
  return (
    <li className={`pp-lesson pp-lesson--${lesson.status}`}>
      <span className="pp-mark" aria-hidden="true">
        {MARK[lesson.status]}
      </span>
      <span className="pp-num" aria-hidden="true">
        {lesson.number}
      </span>
      <span className="pp-title">
        <SiteLink href={lesson.href} aria-label={`Lesson ${lesson.number}: ${lesson.title} (${label})`}>
          {lesson.title}
        </SiteLink>
        <span className="pp-skill">{lesson.skill}</span>
      </span>
      <span className="pp-status">{label}</span>
    </li>
  )
}

function UnitSection({ unit }: { unit: UnitProgress }) {
  const id = anchor(unit.id)
  const total = unit.lessons.length
  return (
    <section className="site-card pp-unit" aria-labelledby={`${id}-h`}>
      <div className="pp-unit-head">
        <h2 id={`${id}-h`}>{unit.title}</h2>
        <span className="pp-unit-count">{unitSummary(unit.done, total)}</span>
      </div>
      <div className="pp-bar" role="progressbar" aria-label={`${unit.title} progress`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={unit.done}>
        <span style={{ width: `${total ? (100 * unit.done) / total : 0}%` }} />
      </div>
      <ol className="pp-lessons">
        {unit.lessons.map((l) => (
          <LessonRow key={l.id} lesson={l} />
        ))}
      </ol>
    </section>
  )
}

function Intro({ children }: { children: ReactNode }) {
  return (
    <section className="site-section pp-intro">
      <div className="site-container">
        <span className="site-eyebrow">My progress</span>
        <h1>Your lessons</h1>
        {children}
      </div>
    </section>
  )
}

function Body() {
  const s = useSignIn()
  const signedIn = s.status === 'signedIn'
  // Progress is the signed-in person's saved work on the server; guests have none saved anywhere.
  const sub = signedIn ? s.user!.sub : undefined
  const loaded = useSavedProgress(sub, signedIn)

  if (s.enabled && s.status === 'loading') {
    return (
      <Intro>
        <p className="site-lead" role="status">
          {SIGNING_IN}
        </p>
      </Intro>
    )
  }
  if (s.status === 'choosingGroup') {
    return (
      <Intro>
        <GroupPicker />
      </Intro>
    )
  }
  if (!signedIn) {
    return (
      <Intro>
        <p className="site-lead pp-lead">{s.message ?? PROGRESS_SIGNED_OUT}</p>
        <div className="pp-actions">
          {s.enabled && (
            <button type="button" className="site-btn" onClick={() => s.signIn(PATHS.progress)}>
              {SIGN_IN_LABEL}
            </button>
          )}
          <SiteLink href={PATHS.lessons} className="site-btn site-btn--outline">
            See all lessons
          </SiteLink>
        </div>
      </Intro>
    )
  }
  if (!loaded) {
    return (
      <Intro>
        <p className="site-lead" role="status">
          {PROGRESS_LOADING}
        </p>
      </Intro>
    )
  }
  const progress = progressOf(outline, taskSet, loaded.saved)
  return (
    <>
      <Intro>
        {signedIn && <p className="pp-who">{signedInLabel(s.name)}</p>}
        <p className="site-lead pp-lead" role="status">
          {progressSummary(progress.done, progress.total)}
        </p>
        <p className="pp-note">{loaded.available ? PROGRESS_SAVED : PROGRESS_UNAVAILABLE}</p>
        <div className="pp-actions">
          <SiteLink href={PATHS.app} className="site-btn">
            {OPEN_SIMULATOR}
          </SiteLink>
        </div>
      </Intro>
      <section className="site-section site-section--tight">
        <div className="site-container pp-units">
          {progress.units.map((u) => (
            <UnitSection key={u.id} unit={u} />
          ))}
        </div>
      </section>
    </>
  )
}

export function ProgressPage() {
  return (
    <SiteLayout current="progress" title="My progress">
      <Body />
    </SiteLayout>
  )
}
