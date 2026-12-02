// Lets the view of a document publish things the shell needs: its contextual ribbon groups
// (Tasks 9, 11, 13) and its save handler (used by the close prompt).
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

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
}

interface Entry {
  ribbon: RibbonGroup[]
  handlers: DocHandlers
}

interface ViewHostApi {
  publishRibbon: (docId: string, groups: RibbonGroup[]) => void
  publishHandlers: (docId: string, handlers: DocHandlers) => void
  unpublish: (docId: string) => void
  ribbonFor: (docId: string | null) => RibbonGroup[]
  handlersFor: (docId: string) => DocHandlers
  /** Runs a published command by id using the latest closure the view published. */
  invoke: (docId: string, groupId: string, commandId: string) => void
  version: number
}

const ViewHostContext = createContext<ViewHostApi | null>(null)

// The ribbon re-renders only when what it shows changes, not when a view re-renders with new closures.
const signature = (groups: RibbonGroup[]) =>
  JSON.stringify(groups, (k, v: unknown) => (typeof v === 'function' || k === 'icon' ? undefined : v))

export function ViewHostProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>())
  const [version, setVersion] = useState(0)
  const entry = (docId: string) => {
    let e = entries.current.get(docId)
    if (!e) entries.current.set(docId, (e = { ribbon: [], handlers: {} }))
    return e
  }

  const publishRibbon = useCallback((docId: string, groups: RibbonGroup[]) => {
    const e = entry(docId)
    const changed = signature(e.ribbon) !== signature(groups)
    e.ribbon = groups
    if (changed) setVersion((v) => v + 1)
  }, [])
  const publishHandlers = useCallback((docId: string, handlers: DocHandlers) => {
    entry(docId).handlers = handlers
  }, [])
  const unpublish = useCallback((docId: string) => {
    const had = (entries.current.get(docId)?.ribbon.length ?? 0) > 0
    entries.current.delete(docId)
    if (had) setVersion((v) => v + 1)
  }, [])
  const ribbonFor = useCallback((docId: string | null) => (docId ? (entries.current.get(docId)?.ribbon ?? []) : []), [])
  const handlersFor = useCallback((docId: string) => entries.current.get(docId)?.handlers ?? {}, [])
  const invoke = useCallback((docId: string, groupId: string, commandId: string) => {
    const cmd = entries.current
      .get(docId)
      ?.ribbon.find((g) => g.id === groupId)
      ?.commands.find((c) => c.id === commandId)
    if (cmd && !cmd.disabled) cmd.onClick()
  }, [])

  const api = useMemo(
    () => ({ publishRibbon, publishHandlers, unpublish, ribbonFor, handlersFor, invoke, version }),
    [publishRibbon, publishHandlers, unpublish, ribbonFor, handlersFor, invoke, version],
  )
  return <ViewHostContext.Provider value={api}>{children}</ViewHostContext.Provider>
}

export function useViewHost(): ViewHostApi {
  const api = useContext(ViewHostContext)
  if (!api) throw new Error('useViewHost must be used inside <ViewHostProvider>')
  return api
}

/**
 * Called by a document view on every render to show its contextual ribbon groups while it is
 * the active document, e.g. `useRibbonGroups(doc.id, [{ id: 'tools', label: 'Tools', tab: 'Table Design', commands: [...] }])`.
 */
export function useRibbonGroups(docId: string, groups: RibbonGroup[]) {
  const { publishRibbon, unpublish } = useViewHost()
  useLayoutEffect(() => {
    publishRibbon(docId, groups)
  })
  useLayoutEffect(() => () => unpublish(docId), [unpublish, docId])
}

/** Called by a document view to give the shell its save handler (used by the close prompt). */
export function useDocHandlers(docId: string, handlers: DocHandlers) {
  const { publishHandlers, unpublish } = useViewHost()
  useLayoutEffect(() => {
    publishHandlers(docId, handlers)
  })
  useLayoutEffect(() => () => unpublish(docId), [unpublish, docId])
}
