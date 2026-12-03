// Datasheet view of a table: Access-style cell editing, record save on leaving a record,
// view-only sort, record delete. Data changes go through the headless record operations
// (validateField / insertRecord / updateRecord / deleteRecord) via the app's op queue.
//
// Keys and clicks are handled one at a time through a small local queue, because validating a
// cell or saving a record is asynchronous: anything the user does meanwhile waits its turn and
// then acts on the state as it is by then.
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import { editText, formatValue } from '../../format/display'
import type { CellValue, Field, Table } from '../../model/types'
import { deleteRecord, insertRecord, updateRecord, validateField } from '../../workspace/records'
import type { OpResult, Workspace } from '../../workspace/types'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc } from '../viewHost'
import { columnWidth } from './columnWidth'
import './datasheet.css'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const RECORD_GONE_MESSAGE = 'The record was changed or deleted after you started editing it.'

export const DELETE_RECORDS_MESSAGE =
  "You are about to delete 1 record(s). If you click Yes, you won't be able to undo this Delete operation. Are you sure you want to delete these records?"

/** A stored record (its index in the table's data), the new-record row, or (while a new record is
 *  being typed) the fresh blank row shown below it. */
type Rec = number | 'new' | 'blank'
type SortSpec = { field: string; dir: 'asc' | 'desc' } | null

interface Dirty {
  rec: number | 'new'
  /** The stored row being edited (found again by reference, never by its index, when saving). */
  row?: Row
  /** Validated text per field, with the value it converts to (for display). */
  values: Record<string, { text: string; value: CellValue }>
}

interface Ui {
  rec: Rec
  col: number
  /** `row`: the stored row the editor was opened on (see Dirty.row). */
  editor: { text: string; row?: Row } | null
  dirty: Dirty | null
  /** The whole record is selected (record selector clicked). */
  selected: boolean
  sort: SortSpec
}

/** Room in a column heading for the sort button. */
const HEADER_BUTTON = 18

type Row = Record<string, CellValue>

// ---- pure helpers ---------------------------------------------------------------------------

function compare(a: CellValue | undefined, b: CellValue | undefined): number {
  const na = a === null || a === undefined
  const nb = b === null || b === undefined
  if (na || nb) return na && nb ? 0 : na ? -1 : 1 // Nulls first, as Access sorts ascending
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.toLowerCase()
    const y = b.toLowerCase()
    return x < y ? -1 : x > y ? 1 : 0
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? -1 : 1 // Yes (-1) before No (0)
  return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0
}

/** Stored record indices in display order (the stored order is never changed). */
function orderOf(rows: Row[], sort: SortSpec): number[] {
  const idx = rows.map((_, i) => i)
  if (!sort) return idx
  const sign = sort.dir === 'asc' ? 1 : -1
  return idx.sort((i, j) => sign * compare(rows[i][sort.field], rows[j][sort.field]) || i - j)
}

const isPending = (ui: Ui) => ui.dirty?.rec === 'new' || (ui.editor !== null && ui.rec === 'new')

function viewRecs(rows: Row[], ui: Ui): Rec[] {
  const list: Rec[] = [...orderOf(rows, ui.sort), 'new']
  if (isPending(ui)) list.push('blank')
  return list
}

// ---- reading cells (pending edits first, then the stored value) ----
const dirtyFor = (u: Ui, rec: Rec) => (u.dirty && u.dirty.rec === rec ? u.dirty : null)
function valueOf(u: Ui, rec: Rec, f: Field, rows: Row[]): CellValue {
  const d = dirtyFor(u, rec)?.values[f.name]
  if (d) return d.value
  return typeof rec === 'number' ? (rows[rec]?.[f.name] ?? null) : null
}
function textOf(u: Ui, rec: Rec, f: Field, rows: Row[]): string {
  const d = dirtyFor(u, rec)?.values[f.name]
  if (d) return d.text
  return editText(f, valueOf(u, rec, f, rows))
}

const INITIAL: Ui = { rec: 0, col: 0, editor: null, dirty: null, selected: false, sort: null }

const printable = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) =>
  e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey

interface Key {
  key: string
  shift: boolean
  alt: boolean
  char: boolean
}

// ---- component ------------------------------------------------------------------------------

export function Datasheet({ doc }: ViewProps) {
  const app = useApp()
  const { state, run, confirm, dispatch } = app
  const tableName = doc.kind === 'relationships' ? '' : doc.name
  const isActive = useIsActiveDoc(doc.id)

  // `view` is what renders; `ui` is the same state for code that runs after an await.
  const [view, setView] = useState<Ui>(INITIAL)
  const ui = useRef<Ui>(view)
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const set = (patch: Partial<Ui>) => {
    ui.current = { ...ui.current, ...patch }
    setView(ui.current)
  }

  // Latest values for code that runs after an await.
  const wsRef = useRef(state.ws)
  const nameRef = useRef(tableName)
  const runRef = useRef(run)
  useLayoutEffect(() => {
    wsRef.current = state.ws
    nameRef.current = tableName
    runRef.current = run
  })

  const tableOf = (ws: Workspace): Table | undefined => ws.model.tables.find((t) => t.name === nameRef.current)
  const fieldsNow = () => tableOf(wsRef.current)?.fields ?? []
  const rowsNow = (): Row[] => wsRef.current.data[nameRef.current] ?? []
  /** The stored row an edit of `rec` starts from (its pending edit's row if there is one). */
  const rowOf = (s: Ui, rec: Rec): Row | undefined =>
    typeof rec === 'number' ? (dirtyFor(s, rec)?.row ?? rowsNow()[rec]) : undefined

  // ---- local queue ----
  const pending = useRef(0)
  const tail = useRef<Promise<void>>(Promise.resolve())
  const enqueue = (fn: () => Promise<unknown> | unknown) => {
    const go = async () => {
      try {
        await fn()
      } catch (e) {
        console.error(e)
      } finally {
        pending.current--
      }
    }
    pending.current++
    tail.current = pending.current === 1 ? go() : tail.current.then(go)
  }

  // Focus follows the active cell, but only after the user did something here, and never while
  // the document is hidden or a message box is showing.
  const wantFocus = useRef(false)
  const gridRef = useRef<HTMLTableElement>(null)
  useLayoutEffect(() => {
    if (!wantFocus.current || !isActive || state.dialog || state.menu) return
    wantFocus.current = false
    const g = gridRef.current
    const target =
      g?.querySelector<HTMLElement>('[data-editor]') ??
      g?.querySelector<HTMLElement>(ui.current.selected ? '[data-active-row] [role="rowheader"]' : '[data-active-cell]')
    target?.focus()
  })
  const focusSoon = () => {
    wantFocus.current = true
  }

  // ---- operations ----

  /** Validates the open cell editor. On failure shows the message and keeps the editor open. */
  async function commitCell(): Promise<boolean> {
    const s = ui.current
    if (!s.editor) return true
    const f = fieldsNow()[s.col]
    if (!f || s.rec === 'blank') {
      set({ editor: null })
      return true
    }
    if (s.editor.text === textOf(s, s.rec, f, rowsNow())) {
      set({ editor: null })
      focusSoon()
      return true
    }
    const r = await validateField(wsRef.current, nameRef.current, f.name, s.editor.text)
    if (!r.ok) {
      await confirm(errorDialog(r.message))
      focusSoon()
      bump()
      return false
    }
    const cur = ui.current
    const rec = cur.rec as number | 'new'
    const prev = dirtyFor(ui.current, rec)
    const values = { ...(prev?.values ?? {}), [f.name]: { text: s.editor.text, value: r.value } }
    set({ editor: null, dirty: { rec, row: prev?.row ?? s.editor.row, values } })
    // The editor goes away now: keep focus in the grid (not on the page) while the record saves.
    focusSoon()
    return true
  }

  /** Saves the record being edited. On failure the record stays in edit (the op queue shows why). */
  async function commitRecord(): Promise<boolean> {
    const d = ui.current.dirty
    if (!d) return true
    const texts = Object.fromEntries(Object.entries(d.values).map(([k, v]) => [k, v.text]))
    let failField: string | undefined
    let gone = false
    let at: number | null = null
    const table = nameRef.current
    const r = await run(async (ws) => {
      if (d.rec !== 'new') {
        // The record is found by reference: records may have moved or gone since editing began.
        at = indexOfRow(ws.data[table] ?? [], d)
        if (at < 0) {
          gone = true
          return { ok: false, message: RECORD_GONE_MESSAGE }
        }
      }
      const res = at === null ? await insertRecord(ws, table, texts) : await updateRecord(ws, table, at, texts)
      if (!res.ok) failField = (res as { field?: string }).field
      return res as OpResult
    })
    if (!r.ok) {
      if (gone) {
        // Nothing can be saved: drop the edit so the pupil isn't stuck on it.
        set({ dirty: null, editor: null, selected: false, rec: 'new' })
        focusSoon()
        return false
      }
      const i = failField === undefined ? -1 : fieldsNow().findIndex((f) => f.name === failField)
      set(i >= 0 ? { col: i, selected: false } : { selected: false })
      focusSoon()
      return false
    }
    wsRef.current = r.value
    const inserted = d.rec === 'new' ? (r.value.data[table] ?? []).length - 1 : null
    set({ dirty: null, rec: inserted ?? at ?? ui.current.rec })
    return true
  }

  /** Moves to `target`/`col`, validating the cell and saving the record when leaving it. */
  async function goTo(target: Rec, col: number): Promise<Rec | null> {
    if (!(await commitCell())) return null
    const s = ui.current
    if (target !== s.rec) {
      if (!(await commitRecord())) return null
      // Leaving a new record for the blank row below it: that row is now the new-record row.
      if (target === 'blank') target = 'new'
    }
    const n = fieldsNow().length
    set({ rec: target, col: Math.max(0, Math.min(col, n - 1)), selected: false })
    focusSoon()
    return target
  }

  async function moveBy(dRow: number, col: number) {
    if (!(await commitCell())) return
    const list = viewRecs(rowsNow(), ui.current)
    const i = list.indexOf(ui.current.rec)
    const j = Math.max(0, Math.min(list.length - 1, i + dRow))
    await goTo(list[j], col)
  }

  function openEditor(text?: string) {
    const s = ui.current
    const f = fieldsNow()[s.col]
    if (!f || f.type === 'AutoNumber' || f.type === 'YesNo' || s.rec === 'blank') return
    set({ editor: { text: text ?? textOf(s, s.rec, f, rowsNow()), row: rowOf(s, s.rec) }, selected: false })
    focusSoon()
  }

  async function toggle() {
    const s = ui.current
    const f = fieldsNow()[s.col]
    if (!f || f.type !== 'YesNo' || s.rec === 'blank') return
    const next = valueOf(s, s.rec, f, rowsNow()) !== true
    const rec = s.rec
    const prev = dirtyFor(ui.current, rec)
    const values = { ...(prev?.values ?? {}), [f.name]: { text: next ? 'Yes' : 'No', value: next } }
    set({ dirty: { rec, row: prev?.row ?? rowOf(s, rec), values } })
    if (rec !== 'new') await commitRecord() // Yes/No saves at once
  }

  async function deleteCurrent() {
    const s = ui.current
    if (s.rec === 'blank') return
    if (s.rec === 'new') {
      // A record not saved yet is simply abandoned.
      set({ dirty: null, editor: null, selected: false })
      focusSoon()
      return
    }
    const rec = s.rec
    const answer = await confirm({
      title: APP_TITLE,
      message: DELETE_RECORDS_MESSAGE,
      buttons: [
        { label: 'Yes', value: 'yes' },
        { label: 'No', value: 'no' },
      ],
      kind: 'warning',
    })
    focusSoon()
    if (answer !== 'yes') {
      bump()
      return
    }
    const before = viewRecs(rowsNow(), ui.current).indexOf(rec)
    const table = nameRef.current
    const r = await run((ws) => deleteRecord(ws, table, rec))
    if (!r.ok) {
      bump()
      return
    }
    wsRef.current = r.value
    const after = viewRecs(rowsNow(), { ...ui.current, dirty: null, editor: null })
    set({ dirty: null, editor: null, selected: false, rec: after[Math.min(before, after.length - 1)] })
  }

  async function handleKey(k: Key) {
    const s = ui.current
    const fields = fieldsNow()
    const last = fields.length - 1
    const f = fields[s.col]
    const next = () => (s.col < last ? moveBy(0, s.col + 1) : moveBy(1, 0))
    const prev = () => (s.col > 0 ? moveBy(0, s.col - 1) : moveBy(-1, last))
    if (s.editor) {
      if (k.key === 'Tab') return k.shift ? prev() : next()
      if (k.key === 'Enter') return next()
      if (k.key === 'ArrowUp') return moveBy(-1, s.col)
      if (k.key === 'ArrowDown') return moveBy(1, s.col)
      if (k.key === 'Escape') {
        set({ editor: null })
        focusSoon()
        return
      }
      // Typed while an earlier key was still being handled.
      if (k.char) set({ editor: { ...s.editor, text: s.editor.text + k.key } })
      else if (k.key === 'Backspace') set({ editor: { ...s.editor, text: s.editor.text.slice(0, -1) } })
      return
    }
    // Shift+Space selects the whole record (as in Access); Delete or the menu key then act on it.
    if (k.key === ' ' && k.shift) {
      if (s.rec === 'blank' || (s.rec === 'new' && !isPending(s))) return
      set({ selected: true })
      focusSoon()
      return
    }
    // Alt+Down opens the current column's sort menu, as the button in its header does.
    if (k.key === 'ArrowDown' && k.alt) {
      if (f) openSortMenu(f.name)
      return
    }
    if (k.key === 'ContextMenu' || (k.key === 'F10' && k.shift)) {
      if (s.selected) openRecordMenu(selectorRect())
      return
    }
    switch (k.key) {
      case 'Tab':
        return k.shift ? prev() : next()
      case 'Enter':
        return next()
      case 'ArrowRight':
        return moveBy(0, Math.min(last, s.col + 1))
      case 'ArrowLeft':
        return moveBy(0, Math.max(0, s.col - 1))
      case 'ArrowDown':
        return moveBy(1, s.col)
      case 'ArrowUp':
        return moveBy(-1, s.col)
      case 'Home':
        return moveBy(0, 0)
      case 'End':
        return moveBy(0, last)
      case 'F2':
        return openEditor()
      case 'Delete':
        if (s.selected) return deleteCurrent()
        return
      case 'Escape':
        // Second Escape in Access: undo the changes to the whole record.
        if (s.dirty) {
          set({ dirty: null, rec: s.rec === 'new' || s.rec === 'blank' ? 'new' : s.rec })
          focusSoon()
        }
        return
    }
    if (!f) return
    if (k.key === ' ' && f.type === 'YesNo') return toggle()
    if (!k.char || f.type === 'YesNo' || f.type === 'AutoNumber') return
    if (f.lookupValues?.length) {
      const match = f.lookupValues.find((v) => v.toLowerCase().startsWith(k.key.toLowerCase()))
      return openEditor(match)
    }
    openEditor(k.key)
  }

  // ---- events ----

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      // Ctrl+S saves the record (after anything already queued), as in Access.
      e.preventDefault()
      if (isActive) void commit()
      return
    }
    const busy = pending.current > 0
    const s = ui.current
    const k: Key = { key: e.key, shift: e.shiftKey, alt: e.altKey, char: printable(e) }
    // A key can reach the editor of the cell just left before React has removed it (fast typing
    // straight after Tab). It belongs to the current cell, so it is queued like any other key.
    const inCurrentEditor = (e.target as HTMLElement).dataset.editorPos === editorPos(s.rec, s.col)
    if (!busy && s.editor && inCurrentEditor) {
      const isSelect = (e.target as HTMLElement).tagName === 'SELECT'
      const command = ['Tab', 'Enter', 'Escape'].includes(e.key) || (!isSelect && ['ArrowUp', 'ArrowDown'].includes(e.key))
      if (!command) return // ordinary typing in the editor
    }
    if (!busy && !s.editor && !k.char && !HANDLED.has(e.key)) return
    e.preventDefault()
    enqueue(() => handleKey(k))
  }

  const onCellMouseDown = (e: MouseEvent, rec: Rec, col: number) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (target.closest('[data-editor]')) return // clicks inside the open editor
    e.preventDefault()
    const onBox = target.closest('[role="checkbox"]') !== null
    enqueue(async () => {
      const s = ui.current
      if (rec === s.rec && col === s.col) {
        if (s.editor) return
        set({ selected: false })
        focusSoon()
      } else if ((await goTo(rec, col)) === null) return
      if (onBox) await toggle()
    })
  }

  const onCellDoubleClick = (rec: Rec, col: number) => {
    enqueue(async () => {
      if (ui.current.editor) return
      if ((await goTo(rec, col)) !== null) openEditor()
    })
  }

  const selectRecord = (rec: Rec) =>
    new Promise<boolean>((resolve) => {
      enqueue(async () => {
        const target = await goTo(rec, ui.current.col)
        if (target === null) return resolve(false)
        set({ selected: target !== 'new' || isPending(ui.current) })
        focusSoon()
        resolve(true)
      })
    })

  const onSelectorMouseDown = (e: MouseEvent, rec: Rec) => {
    if (e.button !== 0) return
    e.preventDefault()
    void selectRecord(rec)
  }

  const onSelectorContextMenu = (e: MouseEvent, rec: Rec) => {
    e.preventDefault()
    const { clientX: x, clientY: y } = e
    void selectRecord(rec).then((ok) => {
      if (ok) openRecordMenu({ x, y })
    })
  }

  const selectorRect = () => {
    const r = gridRef.current?.querySelector('[data-active-row] [role="rowheader"]')?.getBoundingClientRect()
    return { x: r?.right ?? 0, y: r?.top ?? 0 }
  }

  function openRecordMenu({ x, y }: { x: number; y: number }) {
    dispatch({
      type: 'showMenu',
      menu: {
        x,
        y,
        label: 'Record',
        items: [{ label: 'Delete Record', disabled: ui.current.rec === 'new' && !isPending(ui.current), onSelect: () => enqueue(deleteCurrent) }],
      },
    })
  }

  // The menu takes focus; closing it gives focus back to where it was opened from (the header
  // button, or the active cell when opened with Alt+Down).
  function openSortMenu(field: string) {
    const button = Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[role="columnheader"]') ?? [])
      .find((h) => h.dataset.field === field)
      ?.querySelector('.ds-header-menu')
    const r = button?.getBoundingClientRect()
    const sortBy = (dir: 'asc' | 'desc') => () => {
      set({ sort: { field, dir } })
    }
    dispatch({
      type: 'showMenu',
      menu: {
        x: r?.left ?? 0,
        y: r?.bottom ?? 0,
        label: `Sort ${field}`,
        items: [
          { label: 'Sort A to Z', onSelect: sortBy('asc') },
          { label: 'Sort Z to A', onSelect: sortBy('desc') },
        ],
      },
    })
  }

  /** Saves the cell and record being typed, after anything already queued. False: it stays in edit. */
  const commit = (): boolean | Promise<boolean> => {
    const s = ui.current
    if (pending.current === 0 && !s.editor && !s.dirty) return true // nothing to save
    return new Promise<boolean>((resolve) => {
      enqueue(async () => resolve((await commitCell()) && (await commitRecord())))
    })
  }
  /** Set when the pupil closes the tab anyway: the unmount must not try to save again. */
  const discarded = useRef(false)

  // Leaving the datasheet (another tab, Home → View, closing it), Ctrl+S and File → Save all save
  // the record; leaving is refused if it can't be saved.
  useDocHandlers(doc.id, {
    onSave: commit,
    commit,
    canSwitchView: commit,
    discard: () => {
      discarded.current = true
      set({ dirty: null, editor: null })
    },
  })

  // Unmounting with a record being typed saves it (closing the tab normally commits first, so this
  // is a fallback). A failure is reported by the op queue.
  useEffect(
    () => () => {
      const s = ui.current
      const table = tableOf(wsRef.current)
      if (discarded.current || !table || s.rec === 'blank') return
      const texts: Record<string, string> = Object.fromEntries(Object.entries(s.dirty?.values ?? {}).map(([k, v]) => [k, v.text]))
      const f = table.fields[s.col]
      const rows = wsRef.current.data[table.name] ?? []
      if (s.editor && f && s.editor.text !== textOf(s, s.rec, f, rows)) texts[f.name] = s.editor.text
      if (!Object.keys(texts).length) return
      const rec = s.dirty?.rec ?? s.rec
      const row = s.dirty?.row ?? s.editor?.row
      const name = table.name
      void runRef.current(async (ws) => {
        if (!ws.model.tables.some((t) => t.name === name)) return { ok: true, value: ws }
        if (rec === 'new') return (await insertRecord(ws, name, texts)) as OpResult
        const at = indexOfRow(ws.data[name] ?? [], { rec, row })
        if (at < 0) return { ok: false, message: RECORD_GONE_MESSAGE }
        return (await updateRecord(ws, name, at, texts)) as OpResult
      })
    },
    [],
  )

  // ---- render ----

  const table = state.ws.model.tables.find((t) => t.name === tableName)
  if (!table) return <div data-testid="doc-body" data-doc-kind="table" data-doc-view="datasheet" className="datasheet" />
  const fields = table.fields
  const rows: Row[] = state.ws.data[table.name] ?? []
  const s = view
  const list = viewRecs(rows, s)
  // Keep the position valid if records or fields went away (e.g. a design change).
  const rec: Rec = typeof s.rec === 'number' && !rows[s.rec] ? 'new' : s.rec === 'blank' && !list.includes('blank') ? 'new' : s.rec
  const col = Math.max(0, Math.min(s.col, fields.length - 1))
  const position = list.indexOf(rec) + 1
  const count = rows.length + (isPending(s) ? 1 : 0)
  const editing = (r: Rec) => r === rec && (s.editor !== null || dirtyFor(s, r) !== null)

  const display = (r: Rec, f: Field): string => {
    if ((r === 'new' || r === 'blank') && f.type === 'AutoNumber') return '(AutoNumber)'
    if (r === 'blank') return ''
    return formatValue(f, valueOf(s, r, f, rows))
  }

  return (
    <div data-testid="doc-body" data-doc-kind="table" data-doc-view="datasheet" className="datasheet">
      <div className="ds-scroll">
        <table
          ref={gridRef}
          role="grid"
          aria-label={table.name}
          aria-rowcount={list.length + 1}
          aria-keyshortcuts="Alt+ArrowDown Shift+Space"
          className="ds-grid"
          onKeyDown={onKeyDown}
        >
          <colgroup>
            <col style={{ width: 24 }} />
            {fields.map((f) => (
              <col key={f.name} style={{ width: columnWidth(f.type, f.name, HEADER_BUTTON) }} />
            ))}
          </colgroup>
          <thead>
            <tr role="row">
              <td className="ds-corner" aria-hidden="true" />
              {fields.map((f) => {
                const sorted = s.sort?.field === f.name ? s.sort.dir : null
                return (
                  <th
                    key={f.name}
                    role="columnheader"
                    data-field={f.name}
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                    className="ds-header"
                  >
                    <span className="ds-header-name">{f.name}</span>
                    {sorted && <span className="ds-sort">{sorted === 'asc' ? '▲' : '▼'}</span>}
                    <button
                      type="button"
                      className="ds-header-menu"
                      tabIndex={-1}
                      aria-label={`Sort options for ${f.name}`}
                      aria-keyshortcuts="Alt+ArrowDown"
                      onClick={() => openSortMenu(f.name)}
                    >
                      ▾
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => {
              const current = r === rec
              const marker = editing(r) ? '✎' : r === 'new' || r === 'blank' ? (current ? '▸*' : '*') : current ? '▸' : ''
              return (
                <tr
                  key={typeof r === 'number' ? `r${r}` : r}
                  role="row"
                  aria-rowindex={i + 2}
                  aria-selected={current && s.selected ? true : undefined}
                  data-active-row={current ? '' : undefined}
                  data-tour={r === 'new' ? 'new-record' : undefined}
                  className={`ds-row${current ? ' current' : ''}${current && s.selected ? ' selected' : ''}${i % 2 ? ' alt' : ''}`}
                >
                  <th
                    role="rowheader"
                    className="ds-selector"
                    tabIndex={current && s.selected ? 0 : -1}
                    onMouseDown={(e) => onSelectorMouseDown(e, r)}
                    onContextMenu={(e) => onSelectorContextMenu(e, r)}
                  >
                    {marker}
                  </th>
                  {fields.map((f, c) => {
                    const active = current && c === col && !s.selected
                    const inEdit = active && s.editor !== null
                    const readOnly = f.type === 'AutoNumber'
                    return (
                      <td
                        key={f.name}
                        role="gridcell"
                        tabIndex={active && !inEdit ? 0 : -1}
                        aria-selected={active ? true : undefined}
                        aria-readonly={readOnly ? true : undefined}
                        data-active-cell={active ? '' : undefined}
                        className={`ds-cell ds-${f.type}${active ? ' active' : ''}${inEdit ? ' editing' : ''}`}
                        onMouseDown={(e) => onCellMouseDown(e, r, c)}
                        onDoubleClick={() => onCellDoubleClick(r, c)}
                      >
                        {inEdit && s.editor ? (
                          <CellEditor
                            field={f}
                            text={s.editor.text}
                            pos={editorPos(r, c)}
                            onChange={(text) => {
                              // Only the current cell's editor may change the text being typed.
                              const now = ui.current
                              if (now.editor && editorPos(now.rec, now.col) === editorPos(r, c)) set({ editor: { ...now.editor, text } })
                            }}
                          />
                        ) : f.type === 'YesNo' && r !== 'blank' ? (
                          <span
                            role="checkbox"
                            aria-checked={valueOf(s, r, f, rows) === true}
                            aria-label={f.name}
                            className="ds-check"
                          />
                        ) : (
                          display(r, f)
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="ds-navigator">{`Record: ${position} of ${count}`}</div>
    </div>
  )
}

/** Where the edited row is now: by reference (its stored index only for an edit without one). */
function indexOfRow(rows: Row[], d: { rec: number | 'new'; row?: Row }): number {
  if (d.row) return rows.indexOf(d.row)
  return typeof d.rec === 'number' && rows[d.rec] ? d.rec : -1
}

const HANDLED = new Set(['Tab', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'F2', 'Delete', 'Escape', 'ContextMenu', 'F10'])

/** Identifies which cell an editor belongs to (record and column). */
const editorPos = (rec: Rec, col: number) => `${rec}:${col}`

function CellEditor({ field, text, pos, onChange }: { field: Field; text: string; pos: string; onChange: (text: string) => void }) {
  if (field.lookupValues?.length) {
    const options = ['', ...field.lookupValues]
    if (!options.includes(text)) options.push(text)
    return (
      <select data-editor="" data-editor-pos={pos} aria-label={field.name} className="ds-editor" value={text} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  }
  return (
    <input
      data-editor="" data-editor-pos={pos}
      aria-label={field.name}
      className="ds-editor"
      value={text}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
