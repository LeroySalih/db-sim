// Datasheet view of a query (Task 14): the query's result as a read-only datasheet (formatted UK
// values, column headings from the compiled column names, a record navigator, no new-record row).
//
// The query shown is the document's draft when there is one (an unsaved design), else the saved
// query. A successful run handed over by the route that switched here (see ./queryRunner) is
// shown first. Results are not cached: whenever this view is shown while the workspace differs
// from the one the result came from, it runs again (with the answers already given). A hidden
// view never runs, takes focus or handles keys. If a re-run fails, the error is shown and the
// document goes back to Design view.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useApp } from '../../app/store'
import { formatColumn } from '../../format/display'
import type { DataType, QueryDef } from '../../model/types'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc } from '../viewHost'
import { useQueryRunner, type RunOutcome } from './queryRunner'
import { useQueryDraftSave } from './useQueryDraftSave'
import '../datasheet/datasheet.css'
import './results.css'

const PAGE = 10
const WIDTHS: Partial<Record<DataType, number>> = { LongText: 220, Number: 90, Currency: 100, DateTime: 130, YesNo: 70, AutoNumber: 100 }
const RIGHT: DataType[] = ['Number', 'Currency', 'AutoNumber', 'DateTime']
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function QueryResults({ doc }: ViewProps) {
  const { state, dispatch } = useApp()
  const runner = useQueryRunner()
  const isActive = useIsActiveDoc(doc.id)
  const { save, dialog } = useQueryDraftSave(doc)
  useDocHandlers(doc.id, { onSave: save })

  const [shown, setShown] = useState<RunOutcome | null>(() => runner.peek(doc.id) ?? null)
  const [pos, setPos] = useState({ row: 0, col: 0 })
  const wantFocus = useRef(shown !== null)
  const running = useRef(false)
  const mounted = useRef(true)
  const gridRef = useRef<HTMLTableElement>(null)
  const latest = useRef({ doc, ws: state.ws, shown })
  useLayoutEffect(() => {
    latest.current = { doc, ws: state.ws, shown }
  })

  useEffect(() => {
    mounted.current = true
    runner.take(doc.id)
    return () => {
      mounted.current = false
    }
  }, [runner, doc.id])

  const queryNow = (): QueryDef | undefined => {
    const { doc: d, ws } = latest.current
    if (d.kind !== 'query') return undefined
    return d.draft ?? ws.model.queries.find((x) => same(x.name, d.name))
  }

  // Run when shown and there is no result yet, or the workspace changed since the last run.
  useEffect(() => {
    if (!isActive || running.current) return
    if (shown && shown.ws === state.ws) return
    const q = queryNow()
    if (!q) return
    running.current = true
    const previous = shown
    void runner.start(q, previous?.answers).then((r) => {
      running.current = false
      if (!mounted.current) return
      if (r.status === 'ok') {
        if (!previous) wantFocus.current = true
        setShown(r.outcome)
      } else if (r.status !== 'busy') dispatch({ type: 'setView', id: doc.id, view: 'design' })
    })
    // queryNow reads the latest doc and workspace through a ref.
  },[isActive, state.ws, shown, runner, dispatch, doc.id])

  const rows = shown?.result.rows ?? []
  const columns = shown?.result.columns ?? []
  const fields = shown?.cq.columnFields ?? []
  const types = shown?.cq.columnTypes ?? []
  const count = rows.length
  const row = Math.min(pos.row, Math.max(0, count - 1))
  const col = Math.min(pos.col, Math.max(0, columns.length - 1))

  // Focus follows the current cell after a fresh result or a key, only while visible and unobstructed.
  useLayoutEffect(() => {
    if (!wantFocus.current || !isActive || state.dialog || state.menu) return
    wantFocus.current = false
    gridRef.current?.querySelector<HTMLElement>('[data-active-cell]')?.focus()
  })

  const move = (r: number, c: number) => {
    wantFocus.current = true
    setPos({ row: Math.max(0, Math.min(r, count - 1)), col: Math.max(0, Math.min(c, columns.length - 1)) })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!isActive) return
    const ctrl = e.ctrlKey || e.metaKey
    let target: [number, number] | null = null
    switch (e.key) {
      case 'ArrowDown':
        target = [row + 1, col]
        break
      case 'ArrowUp':
        target = [row - 1, col]
        break
      case 'ArrowRight':
        target = [row, col + 1]
        break
      case 'ArrowLeft':
        target = [row, col - 1]
        break
      case 'PageDown':
        target = [row + PAGE, col]
        break
      case 'PageUp':
        target = [row - PAGE, col]
        break
      case 'Home':
        target = ctrl ? [0, 0] : [row, 0]
        break
      case 'End':
        target = ctrl ? [count - 1, columns.length - 1] : [row, columns.length - 1]
        break
      case 'Tab': {
        const i = row * columns.length + col + (e.shiftKey ? -1 : 1)
        if (i < 0 || i >= count * columns.length) return // let focus leave the grid
        target = [Math.floor(i / columns.length), i % columns.length]
        break
      }
      default:
        return
    }
    e.preventDefault()
    move(target[0], target[1])
  }

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!isActive) return
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    }
  }

  return (
    <div data-testid="doc-body" data-doc-kind="query" data-doc-view="datasheet" className="datasheet query-results" onKeyDown={onRootKeyDown}>
      <div className="ds-scroll">
        {shown && (
          <table
            ref={gridRef}
            role="grid"
            aria-label={doc.kind === 'query' ? doc.name : ''}
            aria-readonly="true"
            aria-rowcount={count + 1}
            aria-colcount={columns.length}
            className="ds-grid"
            onKeyDown={onKeyDown}
          >
            <colgroup>
              <col style={{ width: 24 }} />
              {columns.map((c, i) => (
                <col key={`${c}-${i}`} style={{ width: (fields[i] && WIDTHS[fields[i]!.type]) || 150 }} />
              ))}
            </colgroup>
            <thead>
              <tr role="row" aria-rowindex={1}>
                <td className="ds-corner" aria-hidden="true" />
                {columns.map((c, i) => (
                  <th key={`${c}-${i}`} role="columnheader" className="ds-header">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((values, r) => {
                const current = r === row
                return (
                  <tr key={r} role="row" aria-rowindex={r + 2} className={`ds-row${current ? ' current' : ''}${r % 2 ? ' alt' : ''}`}>
                    <th role="rowheader" className="ds-selector" aria-label={`Record ${r + 1}`}>
                      {current ? '▸' : ''}
                    </th>
                    {values.map((v, c) => {
                      const field = fields[c]
                      const active = current && c === col
                      const right = field ? RIGHT.includes(field.type) : typeof v === 'number'
                      return (
                        <td
                          key={c}
                          role="gridcell"
                          tabIndex={active ? 0 : -1}
                          aria-selected={active ? true : undefined}
                          data-active-cell={active ? '' : undefined}
                          className={`ds-cell qr-cell${right ? ' qr-right' : ''}${field?.type === 'YesNo' ? ' ds-YesNo' : ''}${active ? ' active' : ''}`}
                          onMouseDown={() => move(r, c)}
                        >
                          {field?.type === 'YesNo' && typeof v === 'boolean' ? (
                            <span role="checkbox" aria-checked={v} aria-readonly="true" aria-label={columns[c]} className="ds-check" />
                          ) : (
                            formatColumn(columns[c], v, field, types[c])
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="ds-navigator">{`Record: ${count === 0 ? 0 : row + 1} of ${count}`}</div>
      {dialog}
    </div>
  )
}
