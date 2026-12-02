import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { chooseStart } from './app/start'
import { newWorkspace } from './workspace/workspace'

// `?start=` is honoured by development builds only (used by the end-to-end tests).
const start = chooseStart(window.location.search, import.meta.env.DEV)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialWorkspace={newWorkspace(start.model, start.data)} />
  </StrictMode>,
)
