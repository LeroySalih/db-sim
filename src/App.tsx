import { useState, type ReactNode } from 'react'
import { AppProvider } from './app/store'
import { starterLibrary } from './starter/library'
import { AppErrorBoundary } from './ui/ErrorBoundary'
import { Shell } from './ui/Shell'
import { newWorkspace } from './workspace/workspace'
import type { Workspace } from './workspace/types'

export interface AppProps {
  /** Workspace to start with; defaults to the library starter database. */
  initialWorkspace?: Workspace
  /** Content of the task sidebar (Plan 3). */
  sidebar?: ReactNode
  /**
   * True while every workspace change is being saved elsewhere (Plan 3's task autosave): leaving the
   * page then warns only about unsaved designs, not about edits to the workspace.
   */
  workspaceSaved?: boolean
}

function App({ initialWorkspace, sidebar, workspaceSaved }: AppProps) {
  const [ws] = useState(() => initialWorkspace ?? newWorkspace(starterLibrary.model, starterLibrary.data))
  return (
    <AppErrorBoundary>
      <AppProvider initialWorkspace={ws} workspaceSaved={workspaceSaved}>
        <Shell sidebar={sidebar} />
      </AppProvider>
    </AppErrorBoundary>
  )
}

export default App
