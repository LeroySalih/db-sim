// SQL view of a query (Task 14): the Access SQL of the document's draft (or the saved query),
// read-only, in a monospace box. Dates are in US order (#m/d/yyyy#), as Access writes them. If
// the query does not compile, its message is shown in place of the SQL. Compiling runs nothing.
// Switching to Datasheet view from here runs the query first (see ./queryRunner).
import { useMemo, type KeyboardEvent } from 'react'
import { useApp } from '../../app/store'
import type { DocView } from '../../app/state'
import { prepareQuery } from '../../workspace/queryRun'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc } from '../viewHost'
import { useQueryRunner } from './queryRunner'
import { useQueryDraftSave } from './useQueryDraftSave'
import './results.css'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function SqlView({ doc }: ViewProps) {
  const { state } = useApp()
  const runner = useQueryRunner()
  const isActive = useIsActiveDoc(doc.id)
  const { save, dialog } = useQueryDraftSave(doc)

  const q = doc.kind === 'query' ? (doc.draft ?? state.ws.model.queries.find((x) => same(x.name, doc.name))) : undefined
  const prepared = useMemo(() => (q ? prepareQuery(state.ws, q) : null), [q, state.ws])
  const text = !prepared ? '' : prepared.ok ? prepared.cq.accessSql : prepared.message

  const canSwitchView = async (view: DocView): Promise<boolean> => {
    if (view !== 'datasheet' || !q) return true
    const r = await runner.start(q)
    if (r.status !== 'ok') return false
    runner.hand(doc.id, r.outcome)
    return true
  }
  useDocHandlers(doc.id, { onSave: save, canSwitchView })

  const onKeyDown = (e: KeyboardEvent) => {
    if (!isActive) return
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    }
  }

  return (
    <div data-testid="doc-body" data-doc-kind="query" data-doc-view="sql" className="sql-view" onKeyDown={onKeyDown}>
      <textarea
        className={`sql-text${prepared && !prepared.ok ? ' sql-error' : ''}`}
        aria-label="SQL"
        readOnly
        value={text}
        spellCheck={false}
      />
      {dialog}
    </div>
  )
}
