import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { chooseStart, opensTasks } from './app/start'
import { taskSet } from './tasks'
import { TaskApp } from './ui/tasks/TaskApp'
import { TaskProvider } from './ui/tasks/TaskProvider'
import { newWorkspace } from './workspace/workspace'

// Development builds only (for the end-to-end tests): `?start=` opens the plain workspace on a known
// database without the task layer, as does a browser driven by automation unless `?tasks` is given.
// Production builds always open the tasks.
const plainStart = !opensTasks(window.location.search, import.meta.env.DEV, navigator.webdriver === true)

function Root() {
  if (plainStart) {
    const start = chooseStart(window.location.search, import.meta.env.DEV)
    return <App initialWorkspace={newWorkspace(start.model, start.data)} />
  }
  return (
    <TaskProvider taskSet={taskSet}>
      <TaskApp />
    </TaskProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
