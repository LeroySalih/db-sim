// Saving a query document's draft from its Datasheet or SQL view (Task 14), for the close prompt's
// Yes and Ctrl+S. A saved query is replaced in place; a new one asks for a name with Save As.
// Design view has its own save (QueryDesign.tsx), which also keeps its local editing state.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../../app/store'
import type { Doc } from '../../app/state'
import { saveQuery } from '../../workspace/queries'
import { checkObjectName } from '../../workspace/workspace'
import { SaveAsDialog } from '../SaveAsDialog'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function useQueryDraftSave(doc: Doc): { save: () => Promise<boolean>; dialog: ReactNode } {
  const { state, run, dispatch } = useApp()
  const latest = useRef({ doc, ws: state.ws })
  useLayoutEffect(() => {
    latest.current = { doc, ws: state.ws }
  })
  const saving = useRef(false)
  const [asking, setAsking] = useState<{ initial: string; resolve: (n: string | null) => void } | null>(null)

  const save = async (): Promise<boolean> => {
    const d = latest.current.doc
    if (d.kind !== 'query' || saving.current) return false
    if (!d.draft) return true
    saving.current = true
    try {
      const isNew = d.isNew === true || !latest.current.ws.model.queries.some((x) => same(x.name, d.name))
      if (!isNew) {
        const r = await run((ws) => saveQuery(ws, { ...d.draft!, name: d.name }, d.name))
        if (!r.ok) return false
        dispatch({ type: 'setDraft', id: d.id, draft: undefined })
        return true
      }
      const chosen = await new Promise<string | null>((resolve) => setAsking({ initial: d.name, resolve }))
      if (chosen === null) return false
      const r = await run((ws) => saveQuery(ws, { ...d.draft!, name: chosen }))
      if (!r.ok) return false
      dispatch({ type: 'setDraft', id: d.id, draft: undefined, name: chosen })
      return true
    } finally {
      saving.current = false
    }
  }

  const dialog = asking ? (
    <SaveAsDialog
      label="Query Name"
      initial={asking.initial}
      validate={(n) => checkObjectName(latest.current.ws, n)}
      onDone={(n) => {
        setAsking(null)
        asking.resolve(n)
      }}
    />
  ) : null

  return { save, dialog }
}
