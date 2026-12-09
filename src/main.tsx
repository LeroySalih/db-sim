import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { chooseStart, opensTasks } from './app/start'
import { SignInProvider, useSignIn } from './auth/react'
import { SIGNING_IN } from './auth/messages'
import { GroupPicker } from './auth/GroupPicker'
import { writerLockFor } from './storage'
import { clearLegacyKeys } from './storage/legacy'
import { taskSet } from './tasks'
import { TaskApp } from './ui/tasks/TaskApp'
import { TaskProvider } from './ui/tasks/TaskProvider'
import { newWorkspace } from './workspace/workspace'
import { AboutPage } from './site/AboutPage'
import { LandingPage } from './site/LandingPage'
import { LessonsPage } from './site/LessonsPage'
import { ProgressPage } from './site/ProgressPage'
import { requestedTaskId } from './site/lessons'
import { routeFor, usePathname } from './site/route'
import { TaskAddress } from './ui/tasks/TaskAddress'

// Development builds only (for the end-to-end tests): `?start=library` or `?start=library-norelationships`
// opens the plain workspace on a known database without the task layer. Production builds always
// open the tasks and never read `?start=`.
const plainStart = !opensTasks(window.location.search, import.meta.env.DEV)

function Root() {
  const route = routeFor(usePathname())
  if (plainStart) {
    const start = chooseStart(window.location.search, import.meta.env.DEV)
    return <App initialWorkspace={newWorkspace(start.model, start.data)} />
  }
  switch (route) {
    case 'home':
      return <LandingPage />
    case 'about':
      return <AboutPage />
    case 'lessons':
      return <LessonsPage />
    case 'progress':
      return <ProgressPage />
    case 'callback':
    case 'app':
      return <Tasks />
  }
}

function Tasks() {
  const auth = useSignIn()
  const sub = auth.status === 'signedIn' ? auth.user!.sub : null
  // Nothing may be saved when the school's agreement has ended, or for a pupil whose classes the
  // school has all left out of db-sim: their work is shown, never saved.
  const readOnly = auth.data === 'read_only' || auth.notCovered
  // Memoised: the provider's effect depends on the identity object and the lock function.
  const identity = useMemo(() => (sub ? { sub, groupIds: auth.groupIds, readOnly } : undefined), [sub, auth.groupIds, readOnly])
  // `/app?task=<id>` (from the lessons page) opens that task; read once, when the simulator opens.
  const [startTaskId] = useState(() => requestedTaskId(window.location.search))
  if (auth.status === 'loading') {
    return (
      <div className="ts-loading" role="status">
        {SIGNING_IN}
      </div>
    )
  }
  // UMS sign-in with several groups: the person picks one before any workspace opens (each group is
  // a different person id, so a different saved workspace).
  if (auth.status === 'choosingGroup') return <GroupPicker />
  return (
    // Signed in: the work is the person's school account on the db-sim server (keyed on their UMS
    // person_id); one tab saves at a time, a second tab works but says its changes won't be saved.
    // A guest's work is in this tab only: nothing is kept in the browser.
    // `key`: signing in or out swaps the whole workspace for the other person's.
    <TaskProvider key={sub ?? 'guest'} taskSet={taskSet} writerLock={sub ? writerLockFor(sub) : undefined} identity={identity} startTaskId={startTaskId}>
      <TaskAddress />
      <TaskApp />
    </TaskProvider>
  )
}

// Sign-in state an earlier version kept in this browser goes (nothing personal is kept here now).
try {
  clearLegacyKeys(window.localStorage, window.sessionStorage)
} catch {
  /* storage blocked */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SignInProvider>
      <Root />
    </SignInProvider>
  </StrictMode>,
)
