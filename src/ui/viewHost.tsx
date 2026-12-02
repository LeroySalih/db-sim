// Lets the view of a document publish things the shell needs: its contextual ribbon groups
// (Tasks 9, 11, 13) and its handlers (save for the close prompt, a check before Home → View).
//
// Every open document's view stays mounted; inactive ones are hidden (so local state such as a
// cell being edited survives a tab switch). Only the ACTIVE document's ribbon groups and handlers
// are live: the shell ignores whatever an inactive view publishes. A hidden view must not take
// focus or react to global keys (Ctrl+S, Delete…): check `useIsActiveDoc(doc.id)` before doing so.
// Before the active document changes (tab click or keys, opening or creating an object, closing a
// tab) the shell awaits its `commit` handler, and stays when it resolves false.
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { DocView } from '../app/state'

export interface RibbonCommand {
  id: string
  label: string
  /** Optional 24px icon (plain inline SVG from icons.tsx). */
  icon?: ReactNode
  onClick: () => void
  disabled?: boolean
  /** For toggle buttons (e.g. Totals, Primary Key): shown pressed. */
  pressed?: boolean
}

export interface RibbonGroup {
  id: string
  /** Group caption shown under the buttons. */
  label: string
  /** Ribbon tab the group appears on. Defaults to a contextual tab named 'Design'. */
  tab?: string
  commands: RibbonCommand[]
}

export interface DocHandlers {
  /** Saves the document's draft. Resolve true when it was saved (the tab may then close). */
  onSave?: () => Promise<boolean> | boolean
  /**
   * Asked before Home → View switches this document to `view`. Resolve false to stay
   * (e.g. Task 9's "save the table first" question answered No).
   */
  canSwitchView?: (view: DocView) => Promise<boolean> | boolean
  /**
   * Commits what is being typed before the pupil leaves the document (another tab, the navigation
   * pane, closing it, Plan 3's Check/autosave): a datasheet saves its record, a design view flushes
   * the cell being typed into its draft. Resolve false to stay (the message has been shown).
   */
  commit?: () => Promise<boolean> | boolean
  /** Drops anything `commit` could not save (the pupil chose to close anyway). */
  discard?: () => void
}

interface Entry {
  ribbon: RibbonGroup[]
  handlers: DocHandlers
  /** A save of this document still running (Ctrl+S, File → Save): commitActive waits for it. */
  saving: Promise<unknown> | null
}

interface ViewHostApi {
  publishRibbon: (docId: string, groups: RibbonGroup[]) => void
  publishHandlers: (docId: string, handlers: DocHandlers) => void
  unpublish: (docId: string) => void
  /** The groups published by `docId`'s view, or none when it is not the active document. */
  ribbonFor: (docId: string | null) => RibbonGroup[]
  /** The handlers published by `docId`'s view, or none when it is not the active document. */
  handlersFor: (docId: string) => DocHandlers
  /**
   * The handlers published by `docId`'s view whether or not it is active. Shell-internal: only for
   * a user-initiated shell command aimed at that document (e.g. the navigation pane changing the
   * view of an open document, or closing a tab). Views and ribbon commands use `handlersFor`.
   */
  handlersOf: (docId: string) => DocHandlers
  /**
   * Commits the active document (its `commit` handler), after any save of it that is still running
   * (so e.g. Check straight after Ctrl+S sees the saved design). Resolves false when it could not,
   * and the pupil must stay on it. Every change of active document goes through this (see ./commands).
   */
  commitActive: () => Promise<boolean>
  /** Runs a published command of the active document by id, using the latest closure. */
  invoke: (docId: string, groupId: string, commandId: string) => void
  activeId: string | null
  version: number
}

const ViewHostContext = createContext<ViewHostApi | null>(null)

// The ribbon re-renders only when what it shows changes, not when a view re-renders with new closures.
const signature = (groups: RibbonGroup[]) =>
  JSON.stringify(groups, (k, v: unknown) => (typeof v === 'function' || k === 'icon' ? undefined : v))

export function ViewHostProvider({ activeId, children }: { activeId: string | null; children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>())
  const active = useRef(activeId)
  useLayoutEffect(() => {
    active.current = activeId
  }, [activeId])
  const [version, setVersion] = useState(0)
  const entry = (docId: string) => {
    let e = entries.current.get(docId)
    if (!e) entries.current.set(docId, (e = { ribbon: [], handlers: {}, saving: null }))
    return e
  }
  const live = (docId: string | null) => (docId !== null && docId === active.current ? entries.current.get(docId) : undefined)

  const publishRibbon = useCallback((docId: string, groups: RibbonGroup[]) => {
    const e = entry(docId)
    const changed = signature(e.ribbon) !== signature(groups)
    e.ribbon = groups
    if (changed) setVersion((v) => v + 1)
  }, [])
  const publishHandlers = useCallback((docId: string, handlers: DocHandlers) => {
    const e = entry(docId)
    const onSave = handlers.onSave
    // Saves are tracked so commitActive can wait for one that is still running.
    e.handlers = onSave
      ? {
          ...handlers,
          onSave: () => {
            const result = onSave()
            if (!(result instanceof Promise)) return result
            const p = result.finally(() => {
              if (e.saving === p) e.saving = null
            })
            e.saving = p
            return p
          },
        }
      : handlers
  }, [])
  const unpublish = useCallback((docId: string) => {
    const had = (entries.current.get(docId)?.ribbon.length ?? 0) > 0
    entries.current.delete(docId)
    if (had) setVersion((v) => v + 1)
  }, [])
  // Read during render by the shell: compare against the prop, which is current for this render.
  const ribbonFor = useCallback(
    (docId: string | null) => (docId !== null && docId === activeId ? (entries.current.get(docId)?.ribbon ?? []) : []),
    [activeId],
  )
  const handlersFor = useCallback((docId: string) => live(docId)?.handlers ?? {}, [])
  const handlersOf = useCallback((docId: string) => entries.current.get(docId)?.handlers ?? {}, [])
  const commitActive = useCallback(async () => {
    const saving = live(active.current)?.saving
    if (saving) await saving.catch(() => {})
    const commit = live(active.current)?.handlers.commit
    return commit ? await commit() : true
  }, [])
  const invoke = useCallback((docId: string, groupId: string, commandId: string) => {
    const cmd = live(docId)
      ?.ribbon.find((g) => g.id === groupId)
      ?.commands.find((c) => c.id === commandId)
    if (cmd && !cmd.disabled) cmd.onClick()
  }, [])

  const api = useMemo(
    () => ({ publishRibbon, publishHandlers, unpublish, ribbonFor, handlersFor, handlersOf, commitActive, invoke, activeId, version }),
    [publishRibbon, publishHandlers, unpublish, ribbonFor, handlersFor, handlersOf, commitActive, invoke, activeId, version],
  )
  return <ViewHostContext.Provider value={api}>{children}</ViewHostContext.Provider>
}

export function useViewHost(): ViewHostApi {
  const api = useContext(ViewHostContext)
  if (!api) throw new Error('useViewHost must be used inside <ViewHostProvider>')
  return api
}

/** True while `docId` is the active document (its view is visible). */
export function useIsActiveDoc(docId: string): boolean {
  return useViewHost().activeId === docId
}

/**
 * Called by a document view on every render to give its contextual ribbon groups, shown while it
 * is the active document, e.g.
 * `useRibbonGroups(doc.id, [{ id: 'tools', label: 'Tools', tab: 'Table Design', commands: [...] }])`.
 */
export function useRibbonGroups(docId: string, groups: RibbonGroup[]) {
  const { publishRibbon, unpublish } = useViewHost()
  useLayoutEffect(() => {
    publishRibbon(docId, groups)
  })
  useLayoutEffect(() => () => unpublish(docId), [unpublish, docId])
}

/** Called by a document view on every render to give the shell its handlers (live while active). */
export function useDocHandlers(docId: string, handlers: DocHandlers) {
  const { publishHandlers, unpublish } = useViewHost()
  useLayoutEffect(() => {
    publishHandlers(docId, handlers)
  })
  useLayoutEffect(() => () => unpublish(docId), [unpublish, docId])
}
