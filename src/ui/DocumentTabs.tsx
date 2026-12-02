// Tabbed documents: one tab per open document, with a close button beside each tab.
import type { KeyboardEvent, ReactNode } from 'react'
import { useApp } from '../app/store'
import { docLabel, type Doc } from '../app/state'
import { useCommands } from './commands'
import { CloseIcon, DesignIcon, FormIcon, QueryIcon, RelationshipsIcon, ReportIcon, TableIcon } from './icons'

const tabId = (doc: Doc) => `doc-tab-${doc.id}`
const panelId = (doc: Doc) => `doc-panel-${doc.id}`

function DocIcon({ doc }: { doc: Doc }) {
  if (doc.kind === 'relationships') return <RelationshipsIcon />
  if (doc.view === 'design') return <DesignIcon />
  if (doc.kind === 'form') return <FormIcon />
  if (doc.kind === 'report') return <ReportIcon />
  return doc.kind === 'table' ? <TableIcon /> : <QueryIcon />
}

export function DocumentTabs({ children }: { children: (doc: Doc) => ReactNode }) {
  const { state } = useApp()
  const cmd = useCommands()

  const onKeyDown = (e: KeyboardEvent<HTMLElement>, i: number) => {
    const n = state.docs.length
    let next = -1
    if (e.key === 'ArrowRight') next = (i + 1) % n
    else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Delete' || (e.key === 'F4' && e.ctrlKey)) {
      e.preventDefault()
      void cmd.closeDocument(state.docs[i].id)
      return
    }
    if (next < 0) return
    e.preventDefault()
    const target = state.docs[next]
    void cmd.activate(target.id).then((ok) => {
      if (ok) document.getElementById(tabId(target))?.focus()
    })
  }

  return (
    <div className="documents">
      {state.docs.length > 0 && (
        <div className="doc-tabs" role="tablist" aria-label="Documents">
          {state.docs.map((doc, i) => {
            const selected = doc.id === state.activeId
            const label = docLabel(doc)
            return (
              <div key={doc.id} className={`doc-tab${selected ? ' selected' : ''}`} role="presentation">
                <button
                  type="button"
                  role="tab"
                  id={tabId(doc)}
                  aria-selected={selected}
                  aria-controls={panelId(doc)}
                  tabIndex={selected ? 0 : -1}
                  className="doc-tab-label"
                  onClick={() => void cmd.activate(doc.id)}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault()
                      void cmd.closeDocument(doc.id)
                    }
                  }}
                  onKeyDown={(e) => onKeyDown(e, i)}
                >
                  <DocIcon doc={doc} />
                  <span>{label}</span>
                </button>
                <button
                  type="button"
                  className="doc-tab-close"
                  aria-label={`Close ${label}`}
                  title={`Close ${label}`}
                  onClick={() => void cmd.closeDocument(doc.id)}
                >
                  <CloseIcon />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {/* Every document stays mounted so its view keeps its local state; inactive ones are hidden. */}
      {state.docs.map((doc) => (
        <div
          key={doc.id}
          className="doc-panel"
          role="tabpanel"
          id={panelId(doc)}
          aria-labelledby={tabId(doc)}
          hidden={doc.id !== state.activeId}
        >
          {children(doc)}
        </div>
      ))}
    </div>
  )
}
