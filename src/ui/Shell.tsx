// The application window: title bar, ribbon, navigation pane, tabbed documents, task sidebar.
import { useEffect, useLayoutEffect, useRef, type ComponentType, type ReactNode } from 'react'
import { APP_TITLE, useApp, type AppApi } from '../app/store'
import type { Doc } from '../app/state'
import { registerCreateHandler } from './commands'
import { MenuHost } from './ContextMenu'
import { DialogHost } from './Dialog'
import { ModalOutlet, ModalProvider, useModalHost } from './ModalHost'
import { Datasheet } from './datasheet/Datasheet'
import { TableDesign } from './design/TableDesign'
import { DocumentTabs } from './DocumentTabs'
import { DocErrorBoundary } from './ErrorBoundary'
import { formWizardHandler, quickFormHandler } from './forms/createForms'
import { quickReportHandler, reportWizardHandler } from './reports/createReports'
import { ReportPreview } from './reports/ReportPreview'
import { FormDesign } from './forms/FormDesign'
import { FormView } from './forms/FormView'
import { NavPane } from './NavPane'
import { Ribbon } from './Ribbon'
import { RelationshipsWindow } from './relationships/RelationshipsWindow'
import { QueryDesign } from './query/QueryDesign'
import { QueryResults } from './query/QueryResults'
import { QueryRunProvider } from './query/queryRunner'
import { SqlView } from './query/SqlView'
import { ViewHostProvider, useViewHost, type RibbonGroup } from './viewHost'
import './shell.css'

// ---- view registry --------------------------------------------------------------------------

/** Every document view the shell can show. */
export type ViewKey =
  | 'table:datasheet'
  | 'table:design'
  | 'query:design'
  | 'query:datasheet'
  | 'query:sql'
  | 'form:form'
  | 'form:design'
  | 'report:preview'
  | 'report:design'
  | 'relationships'

export const viewKey = (doc: Doc): ViewKey =>
  doc.kind === 'relationships' ? 'relationships' : (`${doc.kind}:${doc.view}` as ViewKey)

/**
 * Props every document view receives. Every open document's view stays mounted; inactive ones are
 * hidden (see ./viewHost for what a hidden view must not do).
 */
export interface ViewProps {
  doc: Doc
}

/**
 * Register a view here (one line per view key) when it is built:
 *   'table:datasheet': DatasheetView,   // Task 8
 *   'table:design': TableDesignView,    // Task 9
 *   'relationships': RelationshipsView, // Task 11
 *   'query:design': QueryDesignView,    // Task 13
 *   'query:datasheet' / 'query:sql'     // Task 14
 *   'form:form': FormView               // Plan 4 Task 5
 *   'form:design': FormDesign           // Plan 4 Task 6
 *   'report:preview': ReportPreview     // Plan 4 Task 9
 *   'report:design'                     // Plan 4 Task 10 (placeholder until then)
 * Views publish contextual ribbon groups and a save handler with `useRibbonGroups` /
 * `useDocHandlers` from ./viewHost.
 */
const views: Partial<Record<ViewKey, ComponentType<ViewProps>>> = {
  'table:datasheet': Datasheet,
  'table:design': TableDesign,
  relationships: RelationshipsWindow,
  'query:design': QueryDesign,
  'query:datasheet': QueryResults,
  'query:sql': SqlView,
  'form:form': FormView,
  'form:design': FormDesign,
  'report:preview': ReportPreview,
  'report:design': ObjectPlaceholderView,
}

/**
 * Registers (or replaces) the view for a key at run time and returns a function that restores
 * the previous one. Used by tests to plug in stub views; real views go in the map above.
 */
export function registerView(key: ViewKey, view: ComponentType<ViewProps>): () => void {
  const previous = views[key]
  views[key] = view
  return () => {
    if (previous) views[key] = previous
    else delete views[key]
  }
}

const OBJECT_VIEW_LABELS: Partial<Record<string, string>> = {
  'form:form': 'Form View',
  'form:design': 'Design View',
  'report:preview': 'Print Preview',
  'report:design': 'Design View',
}

/**
 * Placeholder for the form and report views until Plan 4 registers the real ones: a region named
 * after the object and its view. It publishes nothing, so it never takes focus or keys.
 */
function ObjectPlaceholderView({ doc }: ViewProps) {
  if (doc.kind === 'relationships') return null
  const label = `${doc.name}: ${OBJECT_VIEW_LABELS[viewKey(doc)] ?? doc.view}`
  return (
    <section
      aria-label={label}
      data-testid="doc-body"
      data-doc-kind={doc.kind}
      data-doc-view={doc.view}
      className="doc-placeholder doc-placeholder-object"
    >
      <h2>{label}</h2>
    </section>
  )
}

// Create → Form and Create → Form Wizard (Plan 4 Task 4); Report and Report Wizard (Task 8).
registerCreateHandler('form:quick', quickFormHandler)
registerCreateHandler('form:wizard', formWizardHandler)
registerCreateHandler('report:quick', quickReportHandler)
registerCreateHandler('report:wizard', reportWizardHandler)

/** Placeholder for views not built yet. */
function PlaceholderView({ doc }: ViewProps) {
  const view = doc.kind === 'relationships' ? undefined : doc.view
  return <div data-testid="doc-body" data-doc-kind={doc.kind} data-doc-view={view} className="doc-placeholder" />
}

export function viewFor(doc: Doc): ComponentType<ViewProps> {
  return views[viewKey(doc)] ?? PlaceholderView
}

/**
 * Static contextual ribbon groups per view key, for commands that need nothing from inside the
 * view (they get the document and the app API). Commands that need view state (selected rows,
 * the query draft) are published by the view itself with `useRibbonGroups`.
 */
const contextualRibbon: Partial<Record<ViewKey, (doc: Doc, app: AppApi) => RibbonGroup[]>> = {}

export function ribbonGroupsFor(doc: Doc | null, app: AppApi): RibbonGroup[] {
  if (!doc) return []
  return contextualRibbon[viewKey(doc)]?.(doc, app) ?? []
}

// ---- shell ----------------------------------------------------------------------------------

export interface ShellProps {
  /** Content of the right-hand task sidebar (filled by Plan 3). */
  sidebar?: ReactNode
}

export function Shell(props: ShellProps) {
  const { state } = useApp()
  return (
    <ViewHostProvider activeId={state.activeId}>
      <QueryRunProvider>
        <ModalProvider>
          <ShellLayout {...props} />
        </ModalProvider>
      </QueryRunProvider>
    </ViewHostProvider>
  )
}

function ShellLayout({ sidebar }: ShellProps) {
  const app = useApp()
  const host = useViewHost()
  // While a modal (e.g. the Form Wizard) shows, the rest of the window is inert and Ctrl+S does nothing.
  const { modalOpen } = useModalHost()
  const active = app.state.docs.find((d) => d.id === app.state.activeId) ?? null

  const staticGroups = ribbonGroupsFor(active, app)
  const published = host.ribbonFor(active?.id ?? null)
  const invoke = (groupId: string, commandId: string) => {
    const fromStatic = staticGroups.find((g) => g.id === groupId)?.commands.find((c) => c.id === commandId)
    if (fromStatic) {
      if (!fromStatic.disabled) fromStatic.onClick()
    } else if (active) host.invoke(active.id, groupId, commandId)
  }

  // Ctrl+S saves the active document wherever focus is (e.g. on a ribbon button or the navigation
  // pane), as File → Save does, and never opens the browser's own Save Page box. A view that
  // handled the keys itself has already called preventDefault.
  const saveActive = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    saveActive.current = () => {
      if (modalOpen) return
      if (active && active.kind !== 'relationships' && !app.state.dialog && !app.state.menu) void host.handlersFor(active.id).onSave?.()
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return
      if (e.defaultPrevented) return
      e.preventDefault()
      // Not while a dialog or menu has the keys (its own Ctrl+S, if any, is its business).
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return
      saveActive.current?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="shell">
      <header className="title-bar" inert={modalOpen}>
        {APP_TITLE}
      </header>
      <Ribbon contextual={[...staticGroups, ...published]} invoke={invoke} inert={modalOpen} />
      <div className="shell-main" inert={modalOpen}>
        <NavPane />
        <main className="shell-documents">
          <DocumentTabs>
            {(doc) => {
              const View = viewFor(doc)
              // A view that throws shows a message in its own tab; the rest of the app carries on.
              return (
                <DocErrorBoundary key={`${doc.id}:${viewKey(doc)}`}>
                  <View doc={doc} />
                </DocErrorBoundary>
              )
            }}
          </DocumentTabs>
        </main>
        <aside className="task-sidebar" aria-label="Task sidebar">
          {sidebar}
        </aside>
      </div>
      <MenuHost />
      <ModalOutlet />
      <DialogHost />
    </div>
  )
}
