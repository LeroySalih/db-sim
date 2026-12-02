// The lower pane of Query Design: the design grid. Rows Field, Table, Total (only with Totals on),
// Sort, Show, Criteria and the "or" rows (always one blank "or" row below the last one used);
// one column per grid column plus blank columns to the right, each with a selector header.
//
// The grid holds no query state: every change goes through `edit(fn)` with a Task 12 function
// (src/workspace/queryEdit.ts). Text being typed (Field and criteria cells) is the parent's
// `editing` state, committed on blur, Enter or Tab and flushed by the parent before Save / Run /
// a view switch; Escape abandons it.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { DatabaseModel, GridColumn, QueryDef, SortDir, TotalKind } from '../../model/types'
import { ALIAS } from '../../query/compile'
import {
  fieldChoices,
  setColumnField,
  setShow,
  setSort,
  setTotal,
} from '../../workspace/queryEdit'

/** The cell being typed in: the Field row, or a criteria row (0 = Criteria, 1.. = or). */
export interface Editing {
  col: number
  row: 'field' | number
  text: string
}

/** Placed on each Field cell so a field dragged from a source box can be dropped on the column. */
export const GRID_DROP = '__grid__'

/** Blank columns shown at least (as in Access, the grid always has room to the right). */
const MIN_COLUMNS = 8

const TOTALS: [TotalKind, string][] = [
  ['GroupBy', 'Group By'],
  ['Sum', 'Sum'],
  ['Avg', 'Avg'],
  ['Min', 'Min'],
  ['Max', 'Max'],
  ['Count', 'Count'],
  ['Where', 'Where'],
]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const hasField = (c: GridColumn | undefined): c is GridColumn => c !== undefined && c.field.trim() !== ''

interface Props {
  q: QueryDef
  model: DatabaseModel
  editing: Editing | null
  onType: (col: number, row: 'field' | number, text: string) => void
  onCommit: () => void
  onCancelEdit: () => void
  /** Applies a Task 12 edit to the latest draft. */
  edit: (fn: (q: QueryDef) => QueryDef) => void
  /** A choice from the Field list: drops the typed text and sets the column's field. */
  onChooseField: (col: number, text: string) => void
  selectedCol: number | null
  onSelectCol: (col: number | null) => void
  onDeleteColumn: (col: number) => void
  onInsertColumn: (col: number) => void
  onMoveColumn: (from: number, to: number) => void
  onColumnMenu: (col: number, x: number, y: number) => void
}

export function QueryGrid(props: Props) {
  const { q, model, editing, onType, onCommit, onCancelEdit, edit, onChooseField, selectedCol, onSelectCol } = props
  const listId = useId()
  const gridRef = useRef<HTMLTableElement>(null)
  const [list, setList] = useState<{ col: number; active: number; x: number; y: number; width: number } | null>(null)

  const choices = fieldChoices(q, model)
  const multi = new Set(choices.map((c) => c.table.toLowerCase())).size > 1
  const options = choices.map((c) => {
    const star = c.field.endsWith('.*')
    return { label: star || !multi ? c.field : `${c.table}.${c.field}`, text: star ? c.field : `[${c.table}].[${c.field}]` }
  })

  const columnCount = Math.max(q.columns.length + 1, MIN_COLUMNS)
  const usedRows = Math.max(1, ...q.columns.map((c) => c.criteria.reduce((n, t, i) => (t.trim() !== '' ? i + 1 : n), 0)))
  const criteriaRows = Math.max(2, usedRows + 1)
  const cols = Array.from({ length: columnCount }, (_, i) => i)

  const textOf = (col: number, row: 'field' | number) => {
    if (editing && editing.col === col && editing.row === row) return editing.text
    const c = q.columns[col]
    if (!c) return ''
    return row === 'field' ? c.field : (c.criteria[row] ?? '')
  }

  // ---- Field combobox ----

  const openList = (col: number, input: HTMLElement, active = 0) => {
    const r = input.getBoundingClientRect()
    setList({ col, active, x: r.left, y: r.bottom, width: Math.max(r.width, 180) })
  }
  const closeList = () => setList(null)

  const choose = (col: number, i: number) => {
    const o = options[i]
    closeList()
    if (o) onChooseField(col, o.text)
  }

  const onFieldKeyDown = (col: number, e: KeyboardEvent<HTMLInputElement>) => {
    const open = list?.col === col ? list : null
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (options.length === 0) return
      e.preventDefault()
      if (!open) openList(col, e.currentTarget, e.key === 'ArrowUp' ? options.length - 1 : 0)
      else {
        const d = e.key === 'ArrowDown' ? 1 : -1
        setList({ ...open, active: (open.active + d + options.length) % options.length })
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open) choose(col, open.active)
      else onCommit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (open) closeList()
      else onCancelEdit()
    } else if (e.key === 'Tab') closeList()
  }

  // ---- column selectors ----

  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), [])

  const headerAt = (ev: PointerEvent): number | null => {
    const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.clientX, ev.clientY) : null
    const start = hit ?? (ev.target instanceof Element ? ev.target : null)
    const at = start?.closest('[data-col-header]')?.getAttribute('data-col-header')
    return at === null || at === undefined ? null : Number(at)
  }

  const onHeaderPointerDown = (col: number, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.currentTarget.focus()
    onSelectCol(col)
    stopDrag.current?.()
    if (col >= q.columns.length) return
    const sx = e.clientX
    let moved = false
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - sx) >= 3) moved = true
    }
    const up = (ev: PointerEvent) => {
      stop()
      if (!moved) return
      const to = headerAt(ev)
      if (to === null) return
      const target = Math.min(to, q.columns.length - 1)
      if (target !== col) props.onMoveColumn(col, target)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      stopDrag.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    stopDrag.current = stop
  }

  const focusHeader = (col: number) => gridRef.current?.querySelector<HTMLElement>(`[data-col-header="${col}"]`)?.focus()

  const onHeaderKeyDown = (col: number, e: KeyboardEvent<HTMLElement>) => {
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey
    if (e.key === 'Delete' && plain) {
      e.preventDefault()
      props.onDeleteColumn(col)
    } else if (e.key === 'Insert' && plain) {
      e.preventDefault()
      props.onInsertColumn(col)
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.ctrlKey || e.metaKey) && !e.altKey) {
      // Ctrl+Arrow moves the selected column.
      e.preventDefault()
      const to = col + (e.key === 'ArrowLeft' ? -1 : 1)
      if (col < q.columns.length && to >= 0 && to < q.columns.length) {
        props.onMoveColumn(col, to)
        onSelectCol(to)
        requestAnimationFrame(() => focusHeader(to))
      }
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && plain) {
      e.preventDefault()
      const to = col + (e.key === 'ArrowLeft' ? -1 : 1)
      if (to < 0 || to >= columnCount) return
      onSelectCol(to)
      focusHeader(to)
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      onSelectCol(col)
      const r = e.currentTarget.getBoundingClientRect()
      props.onColumnMenu(col, r.left, r.bottom)
    }
  }

  const onHeaderContextMenu = (col: number, e: MouseEvent<HTMLElement>) => {
    e.preventDefault()
    onSelectCol(col)
    props.onColumnMenu(col, e.clientX, e.clientY)
  }

  // ---- cells ----

  const tableCell = (col: number) => {
    const c = q.columns[col]
    if (!hasField(c)) return null
    if (c.table === undefined && ALIAS.test(c.field)) return null // calculated field: no table
    if (c.field.endsWith('*')) return <span className="qg-text">{c.table ?? ''}</span>
    const owners = choices.filter((x) => !x.field.endsWith('.*') && same(x.field, c.field)).map((x) => x.table)
    if (owners.length > 1) {
      return (
        <select
          aria-label="Table"
          className="qg-select"
          value={owners.find((o) => c.table !== undefined && same(o, c.table)) ?? ''}
          onChange={(e) => {
            const t = e.target.value
            if (t !== '') edit((x) => setColumnField(x, model, col, `[${t}].[${c.field}]`))
          }}
        >
          <option value="" />
          {owners.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )
    }
    return <span className="qg-text">{c.table ?? ''}</span>
  }

  const totalCell = (col: number) => {
    const c = q.columns[col]
    if (!hasField(c)) return null
    return (
      <select
        aria-label="Total"
        className="qg-select"
        value={c.total ?? 'GroupBy'}
        onChange={(e) => {
          const kind = e.target.value as TotalKind
          edit((x) => (kind === 'Where' ? setShow(setTotal(x, col, kind), col, false) : setTotal(x, col, kind)))
        }}
      >
        {TOTALS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    )
  }

  const sortCell = (col: number) => {
    const c = q.columns[col]
    if (!hasField(c)) return null
    return (
      <select
        aria-label="Sort"
        className="qg-select"
        value={c.sort ?? ''}
        onChange={(e) => {
          const v = e.target.value
          edit((x) => setSort(x, col, v === '' ? undefined : (v as SortDir)))
        }}
      >
        <option value="">(not sorted)</option>
        <option value="asc">Ascending</option>
        <option value="desc">Descending</option>
      </select>
    )
  }

  const showCell = (col: number) => {
    const c = q.columns[col]
    if (!hasField(c)) return null
    const where = q.totals && c.total === 'Where'
    return (
      <input
        type="checkbox"
        aria-label="Show"
        className="qg-check"
        checked={c.show && !where}
        disabled={where}
        onChange={(e) => {
          const on = e.target.checked
          edit((x) => setShow(x, col, on))
        }}
      />
    )
  }

  const fieldCell = (col: number) => {
    const open = list?.col === col
    return (
      <div className="qg-combo">
        <input
          role="combobox"
          aria-label="Field"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && list ? `${listId}-${list.active}` : undefined}
          aria-keyshortcuts="ArrowDown Alt+ArrowDown"
          className="qg-input"
          value={textOf(col, 'field')}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onType(col, 'field', e.target.value)}
          onKeyDown={(e) => onFieldKeyDown(col, e)}
          onBlur={() => {
            closeList()
            onCommit()
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          className="qg-drop"
          aria-label="Show field list"
          disabled={options.length === 0}
          onMouseDown={(e) => {
            e.preventDefault()
            const input = e.currentTarget.parentElement?.querySelector('input')
            if (!input) return
            input.focus()
            if (open) closeList()
            else openList(col, input)
          }}
        >
          ▾
        </button>
      </div>
    )
  }

  const criteriaCell = (col: number, row: number) => (
    <input
      aria-label={row === 0 ? 'Criteria' : 'or'}
      className="qg-input"
      value={textOf(col, row)}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => onType(col, row, e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          onCommit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          onCancelEdit()
        }
      }}
      onBlur={onCommit}
    />
  )

  type RowSpec = { name: string; label: string; render: (col: number) => ReactNode; dropTarget?: boolean }
  const rows: RowSpec[] = [
    { name: 'Field', label: 'Field:', render: fieldCell, dropTarget: true },
    { name: 'Table', label: 'Table:', render: tableCell },
    ...(q.totals ? [{ name: 'Total', label: 'Total:', render: totalCell }] : []),
    { name: 'Sort', label: 'Sort:', render: sortCell },
    { name: 'Show', label: 'Show:', render: showCell },
    ...Array.from({ length: criteriaRows }, (_, r) => ({
      name: r === 0 ? 'Criteria' : 'or',
      label: r === 0 ? 'Criteria:' : r === 1 ? 'or:' : '',
      render: (col: number) => criteriaCell(col, r),
    })),
  ]

  const focusCol = selectedCol ?? 0
  return (
    <>
      <table
        ref={gridRef}
        role="grid"
        aria-label="Query design grid"
        aria-rowcount={rows.length + 1}
        aria-colcount={columnCount + 1}
        className="qg-grid"
      >
        <thead>
          <tr role="row" aria-rowindex={1}>
            <td className="qg-corner" aria-hidden="true" />
            {cols.map((col) => (
              <th
                key={col}
                role="columnheader"
                aria-label={`Column ${col + 1}`}
                aria-colindex={col + 2}
                aria-selected={selectedCol === col}
                aria-keyshortcuts="Delete Insert Control+ArrowLeft Control+ArrowRight Shift+F10"
                tabIndex={col === focusCol ? 0 : -1}
                data-col-header={col}
                className={`qg-selector${selectedCol === col ? ' selected' : ''}`}
                onPointerDown={(e) => onHeaderPointerDown(col, e)}
                onKeyDown={(e) => onHeaderKeyDown(col, e)}
                onContextMenu={(e) => onHeaderContextMenu(col, e)}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={`${r.name}-${ri}`} role="row" aria-rowindex={ri + 2}>
              <th role="rowheader" aria-label={r.name} className="qg-rowheader">
                {r.label}
              </th>
              {cols.map((col) => (
                <td
                  key={col}
                  role="gridcell"
                  aria-colindex={col + 2}
                  className={`qg-cell${selectedCol === col ? ' selected' : ''}`}
                  {...(r.dropTarget ? { 'data-rel-table': GRID_DROP, 'data-rel-field': String(col) } : {})}
                >
                  {r.render(col)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {list && options.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Field list"
          className="qg-list"
          style={{ left: list.x, top: list.y, minWidth: list.width }}
        >
          {options.map((o, i) => (
            <li
              key={o.label}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === list.active}
              className={`qg-option${i === list.active ? ' active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(list.col, i)}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
