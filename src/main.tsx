import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { chooseStart, opensTasks } from './app/start'
import { browserWriterLock } from './storage'
import { taskSet } from './tasks'
import { TaskApp } from './ui/tasks/TaskApp'
import { TaskProvider } from './ui/tasks/TaskProvider'
import { newWorkspace } from './workspace/workspace'

// Development builds only (for the end-to-end tests): `?start=library` or `?start=library-norelationships`
// opens the plain workspace on a known database without the task layer. Production builds always
// open the tasks and never read `?start=`.
const plainStart = !opensTasks(window.location.search, import.meta.env.DEV)

function Root() {
  if (plainStart) {
    const start = chooseStart(window.location.search, import.meta.env.DEV)
    return <App initialWorkspace={newWorkspace(start.model, start.data)} />
  }
  return (
    // One tab saves at a time: a second tab works but tells the pupil its changes won't be saved.
    <TaskProvider taskSet={taskSet} writerLock={browserWriterLock}>
      <TaskApp />
    </TaskProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
