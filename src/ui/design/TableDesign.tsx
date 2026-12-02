// Table Design view: the field list (name and data type per row), primary keys, inserting and
// deleting rows, and Access's save prompts (Save As for a new table, the no-primary-key question,
// data-loss warnings for an existing one, "save first" before switching to Datasheet view).
//
// The design being edited lives here (rows of fields with stable ids, the key as row ids, and
// each row's saved name so renames keep their data). Every change is mirrored into the
// document's `draft` so the shell's close prompt appears; a successful save clears it.
// The workspace is only changed through createTable / applyDesign on the app's op queue.
//
// Field properties sit below the grid (PropertySheet is the default; tests may pass
// `renderPropertySheet`). The sheet gets the current row's field and an `onChange(field)` that
// replaces that field in the design (its name stays the row's name).
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import type { DataType, Field, Table } from '../../model/types'
import { applyDesign, planDesign, type DesignEdit } from '../../workspace/design'
import { checkObjectName, createTable } from '../../workspace/workspace'
import { DeleteRowsIcon, InsertRowsIcon, KeyIcon, ViewIcon } from '../icons'
import { SaveAsDialog } from '../SaveAsDialog'
import { PropertySheet, retypeField } from './PropertySheet'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc, useRibbonGroups } from '../viewHost'
import './design.css'

export const NO_PRIMARY_KEY_QUESTION =
  "There is no primary key defined. Although a primary key isn't required, it's highly recommended that every table have one. Do you want to create a primary key now?"
export const DELETE_FIELDS_QUESTION =
  'Do you want to permanently delete the selected field(s) and all the data in the field(s)?'
// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const SAVE_FIRST_QUESTION = 'You must save the table first. Do you want to save it now?'
export const NO_FIELDS_MESSAGE = 'You must add at least one field.'
export const DUPLICATE_FIELD_MESSAGE = 'Field names must be unique.'
const BLANK_FIELD_MESSAGE = 'You must enter a field name.'
const LONG_FIELD_MESSAGE = 'A field name can be no longer than 64 characters.'
const FORBIDDEN_FIELD_MESSAGE =
  'A field name cannot contain a period (.), exclamation mark (!), square brackets ([ ]) or a grave accent (`).'
const DATA_LOSS_START = 'Some data may be lost.'
const DATA_LOSS_END = 'Do you want to continue anyway?'
/** planDesign's warning for a deleted field (not repeated when confirmed as the row was deleted). */
const DELETED_FIELD_WARNING = 'You are about to permanently delete the field'

const FORBIDDEN = /[.![\]`]/

export const DATA_TYPES: [DataType, string][] = [
  ['ShortText', 'Short Text'],
  ['LongText', 'Long Text'],
  ['Number', 'Number'],
  ['Currency', 'Currency'],
  ['DateTime', 'Date/Time'],
  ['YesNo', 'Yes/No'],
  ['AutoNumber', 'AutoNumber'],
]

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const YES_NO_CANCEL = [...YES_NO, { label: 'Cancel', value: 'cancel' }]

/** Rows shown at least (blank rows below the fields, as in Access). */
const MIN_ROWS = 12

// ---- the design model -------------------------------------------------------------------------

interface DesignRow {
  uid: string
  field: Field
  /** The field's saved name, for a field of the saved table (renames keep its data). */
  orig?: string
}

interface Design {
  rows: DesignRow[]
  /** Row ids of the primary key. */
  key: string[]
}

interface Ui {
  design: Design
  /** Row ids selected with the row selectors. */
  selection: string[]
  anchor: number | null
  /** Index of the row holding the cursor. */
  current: number
  /** Text being typed into a Field Name cell, committed on leaving it. */
  editing: { index: number; text: string } | null
}

export interface PropertySheetProps {
  /** The current row's field, or null on a blank row. */
  field: Field | null
  /** Replaces the current row's field (its name is kept). */
  onChange: (field: Field) => void
  /** The current row is the table's only primary-key field. */
  soleKey?: boolean
}

export interface TableDesignProps extends ViewProps {
  renderPropertySheet?: (props: PropertySheetProps) => ReactNode
}

let uidSeq = 0
const newUid = () => `f${++uidSeq}`
const blankRow = (): DesignRow => ({ uid: newUid(), field: { name: '', type: 'ShortText' } })
const named = (r: DesignRow | undefined): r is DesignRow => r !== undefined && r.field.name !== ''

/**
 * Rows for `table`. A row's `orig` (its saved field) comes from `renames` (old → new, kept with the
 * document's draft so renames survive a remount), else from a saved field of the same name that
 * was not renamed away.
 */
function fromTable(table: Table, saved: Table | undefined, renames: Record<string, string> = {}): Design {
  const savedNames = new Set(saved?.fields.map((f) => f.name) ?? [])
  const renamedFrom = new Map(Object.entries(renames).map(([o, n]) => [n, o]))
  const origOf = (name: string): string | undefined => {
    const from = renamedFrom.get(name)
    if (from !== undefined) return savedNames.has(from) ? from : undefined
    return savedNames.has(name) && !Object.hasOwn(renames, name) ? name : undefined
  }
  const rows = table.fields.map((f) => ({ uid: newUid(), field: f, orig: origOf(f.name) }))
  return { rows, key: rows.filter((r) => table.primaryKey.includes(r.field.name)).map((r) => r.uid) }
}

function toTable(name: string, d: Design): Table {
  const rows = d.rows.filter(named)
  return { name, fields: rows.map((r) => r.field), primaryKey: rows.filter((r) => d.key.includes(r.uid)).map((r) => r.field.name) }
}

function renamesOf(d: Design): Record<string, string> {
  return Object.fromEntries(d.rows.filter((r) => r.orig !== undefined && r.orig !== r.field.name).map((r) => [r.orig, r.field.name]))
}

function nameProblem(rows: DesignRow[], index: number, name: string): string | null {
  if (name === '') return BLANK_FIELD_MESSAGE
  if (name.length > 64) return LONG_FIELD_MESSAGE
  if (FORBIDDEN.test(name)) return FORBIDDEN_FIELD_MESSAGE
  const lower = name.toLowerCase()
  if (rows.some((r, i) => i !== index && r.field.name.toLowerCase() === lower)) return DUPLICATE_FIELD_MESSAGE
  return null
}

/** The key Yes to the no-primary-key question gives: the selected rows, else an ID AutoNumber. */
function withPrimaryKey(d: Design, selection: string[]): Design {
  const selected = d.rows.filter((r) => named(r) && selection.includes(r.uid))
  if (selected.length > 0) return { ...d, key: selected.map((r) => r.uid) }
  const taken = (n: string) => d.rows.some((r) => r.field.name.toLowerCase() === n.toLowerCase())
  const id = d.rows.find((r) => r.field.name.toLowerCase() === 'id')
  if (id && id.field.type === 'AutoNumber') return { ...d, key: [id.uid] }
  let name = 'ID'
  for (let n = 1; taken(name); n++) name = `ID${n}`
  const row: DesignRow = { uid: newUid(), field: { name, type: 'AutoNumber' } }
  return { rows: [row, ...d.rows], key: [row.uid] }
}

function dataLossMessage(warnings: string[]): string {
  const items = warnings.map((w) => `• ${w.startsWith(DATA_LOSS_START) ? w.slice(DATA_LOSS_START.length).trim() : w}`)
  return `${DATA_LOSS_START}\n\n${items.join('\n')}\n\n${DATA_LOSS_END}`
}

// ---- component ----------------------------------------------------------------------------------

export function TableDesign({ doc, renderPropertySheet }: TableDesignProps) {
  const { state, run, confirm, dispatch } = useApp()
  const isActive = useIsActiveDoc(doc.id)
  const name = doc.kind === 'relationships' ? '' : doc.name
  const draft = doc.kind === 'table' ? doc.draft : undefined
  const draftRenames = doc.kind === 'table' ? doc.renames : undefined
  // A new table's name is only a placeholder: a saved table of that name is another table.
  const savedTable = doc.kind === 'table' && doc.isNew ? undefined : state.ws.model.tables.find((t) => t.name === name)

  // `ui` is what renders; `uiRef` is the same state for code that runs after an await.
  const [ui, setUi] = useState<Ui>(() => ({
    design: draft ? fromTable(draft, savedTable, draftRenames) : savedTable ? fromTable(savedTable, savedTable) : { rows: [], key: [] },
    selection: [],
    anchor: null,
    current: 0,
    editing: null,
  }))
  const uiRef = useRef(ui)
  const set = (patch: Partial<Ui>) => {
    uiRef.current = { ...uiRef.current, ...patch }
    setUi(uiRef.current)
  }

  const isNew = useRef(draft !== undefined && savedTable === undefined)
  const dirty = useRef(draft !== undefined)
  const saving = useRef(false)
  /** Saved fields whose deletion was confirmed in this Design session (their warning is not repeated). */
  const confirmedDeletes = useRef(new Set<string>())
  const latest = useRef({ ws: state.ws, name })
  useLayoutEffect(() => {
    latest.current = { ws: state.ws, name }
  })

  const [saveAs, setSaveAs] = useState<{ initial: string; resolve: (name: string | null) => void } | null>(null)
  const gridRef = useRef<HTMLTableElement>(null)
  /** The property sheet's "commit what is typed" function; saving runs it first. */
  const flushRef = useRef<(() => Promise<boolean> | boolean) | null>(null)
  const registerFlush = useCallback((f: (() => Promise<boolean> | boolean) | null) => {
    flushRef.current = f
  }, [])
  const flushPending = async () => (flushRef.current ? flushRef.current() : true)

  // With no unsaved changes, follow the saved design (e.g. after a save or a rename elsewhere).
  useEffect(() => {
    if (dirty.current || isNew.current || !savedTable) return
    if (JSON.stringify(toTable(savedTable.name, uiRef.current.design)) === JSON.stringify(savedTable)) return
    set({ design: fromTable(savedTable, savedTable), selection: [], anchor: null, editing: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedTable])

  /** Applies a design change and mirrors it into the document's draft. */
  const changeDesign = (design: Design, extra: Partial<Ui> = {}) => {
    set({ design, ...extra })
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: toTable(latest.current.name, design), renames: renamesOf(design) })
  }

  const markSaved = (table: Table) => {
    isNew.current = false
    dirty.current = false
    confirmedDeletes.current.clear()
    set({ design: fromTable(table, table), selection: [], anchor: null, editing: null })
  }

  // ---- editing ----

  /** Commits the Field Name being typed. A refused name is reported and the cell reverts. */
  async function commitName(): Promise<boolean> {
    const s = uiRef.current
    const e = s.editing
    if (!e) return true
    set({ editing: null })
    const text = e.text.trim()
    const rows = s.design.rows
    const old = rows[e.index]?.field.name ?? ''
    if (text === old) return true
    if (text === '' && old === '') return true
    const problem = nameProblem(rows, e.index, text)
    if (problem) {
      await confirm(errorDialog(problem))
      return false
    }
    const next = [...rows]
    while (next.length <= e.index) next.push(blankRow())
    const row = next[e.index]
    next[e.index] = { ...row, field: old === '' ? { name: text, type: row.field.type } : { ...row.field, name: text } }
    changeDesign({ ...uiRef.current.design, rows: next })
    return true
  }

  const changeType = (index: number, type: DataType) => {
    const d = uiRef.current.design
    const row = d.rows[index]
    if (!named(row) || row.field.type === type) return
    const field = retypeField(row.field, type) // properties that don't apply to the new type go
    changeDesign({ ...d, rows: d.rows.map((r, i) => (i === index ? { ...r, field } : r)) })
  }

  /** The property sheet's single change path: replaces the field of the row `uid` (name kept). */
  const changeField = (uid: string, field: Field) => {
    const d = uiRef.current.design
    const row = d.rows.find((r) => r.uid === uid)
    if (!named(row)) return // e.g. the row was deleted while a check was running
    const next = { ...row, field: { ...field, name: row.field.name } }
    changeDesign({ ...d, rows: d.rows.map((r) => (r.uid === uid ? next : r)) })
  }

  // ---- selection ----

  const selectRows = (index: number, mode: 'replace' | 'toggle' | 'extend') => {
    const s = uiRef.current
    const rows = s.design.rows
    const row = rows[index]
    if (!row) {
      set({ selection: [], anchor: null, current: index })
      return
    }
    if (mode === 'replace') set({ selection: [row.uid], anchor: index, current: index })
    else if (mode === 'toggle') {
      const has = s.selection.includes(row.uid)
      set({ selection: has ? s.selection.filter((u) => u !== row.uid) : [...s.selection, row.uid], anchor: index, current: index })
    } else {
      const a = s.anchor ?? index
      const [lo, hi] = a < index ? [a, index] : [index, a]
      set({ selection: rows.slice(lo, hi + 1).map((r) => r.uid), anchor: a, current: index })
    }
  }

  const clearSelection = () => {
    if (uiRef.current.selection.length > 0) set({ selection: [], anchor: null })
  }

  /** Rows a command acts on: the selected rows, else the current row. */
  const targetsOf = (s: Ui): DesignRow[] => {
    const selected = s.design.rows.filter((r) => s.selection.includes(r.uid))
    if (selected.length > 0) return selected
    const cur = s.design.rows[s.current]
    return cur ? [cur] : []
  }

  const focusName = (index: number) => {
    gridRef.current?.querySelector<HTMLInputElement>(`[data-row="${index}"] input[data-name]`)?.focus()
  }

  /**
   * Tab from a Field Name: focus that row's Data Type once it is rendered (a new row only gets the
   * box when its name is committed), or the next row's Field Name when the row is blank.
   */
  const typeFocus = useRef<number | null>(null)
  const [, rerender] = useReducer((x: number) => x + 1, 0)
  const focusTypeSoon = (index: number) => {
    typeFocus.current = index
    rerender()
  }
  useLayoutEffect(() => {
    const i = typeFocus.current
    if (i === null) return
    typeFocus.current = null
    const select = gridRef.current?.querySelector<HTMLElement>(`[data-row="${i}"] select`)
    if (select) select.focus()
    else focusName(i + 1)
  })

  // ---- commands ----

  async function togglePrimaryKey() {
    if (!(await commitName())) return
    const s = uiRef.current
    const ids = targetsOf(s)
      .filter(named)
      .map((r) => r.uid)
    if (ids.length === 0) return
    const same = ids.length === s.design.key.length && ids.every((id) => s.design.key.includes(id))
    changeDesign({ ...s.design, key: same ? [] : ids })
  }

  async function insertRows() {
    if (!(await commitName())) return
    const s = uiRef.current
    const indices = s.design.rows.flatMap((r, i) => (s.selection.includes(r.uid) ? [i] : []))
    const at = Math.min(indices.length > 0 ? Math.min(...indices) : s.current, s.design.rows.length)
    const rows = [...s.design.rows]
    rows.splice(at, 0, blankRow())
    changeDesign({ ...s.design, rows }, { selection: [], anchor: null, current: at })
  }

  async function deleteRows() {
    if (!(await commitName())) return
    const doomed = targetsOf(uiRef.current)
    if (doomed.length === 0) return
    const records = latest.current.ws.data[latest.current.name]?.length ?? 0
    if (!isNew.current && records > 0 && doomed.some((r) => r.orig !== undefined)) {
      const answer = await confirm({ title: APP_TITLE, message: DELETE_FIELDS_QUESTION, buttons: YES_NO, kind: 'warning' })
      if (answer !== 'yes') return
      for (const r of doomed) if (r.orig !== undefined) confirmedDeletes.current.add(r.orig)
    }
    const ids = new Set(doomed.map((r) => r.uid))
    const d = uiRef.current.design
    const rows = d.rows.filter((r) => !ids.has(r.uid))
    // The cursor row must still exist, or the property sheet and Primary Key aim at the wrong row.
    changeDesign(
      { rows, key: d.key.filter((k) => !ids.has(k)) },
      { selection: [], anchor: null, current: Math.max(0, Math.min(uiRef.current.current, rows.length - 1)) },
    )
  }

  function openRowMenu(x: number, y: number) {
    dispatch({
      type: 'showMenu',
      menu: {
        x,
        y,
        label: 'Field',
        items: [
          { label: 'Primary Key', onSelect: () => void togglePrimaryKey() },
          { label: 'Insert Rows', onSelect: () => void insertRows() },
          { label: 'Delete Rows', onSelect: () => void deleteRows() },
        ],
      },
    })
  }

  // ---- saving ----

  const askName = () =>
    new Promise<string | null>((resolve) => setSaveAs({ initial: latest.current.name, resolve }))

  async function saveNew(): Promise<boolean> {
    const tableName = await askName()
    if (tableName === null) return false
    let design = uiRef.current.design
    if (design.key.length === 0) {
      const answer = await confirm({ title: APP_TITLE, message: NO_PRIMARY_KEY_QUESTION, buttons: YES_NO_CANCEL, kind: 'warning' })
      if (answer !== 'yes' && answer !== 'no') return false
      if (answer === 'yes') {
        design = withPrimaryKey(design, uiRef.current.selection)
        changeDesign(design)
      }
    }
    const table = toTable(tableName, design)
    const r = await run((ws) => createTable(ws, table))
    if (!r.ok) return false
    markSaved(r.value.model.tables.find((t) => t.name === tableName) ?? table)
    dispatch({ type: 'setDraft', id: doc.id, draft: undefined, name: tableName })
    return true
  }

  async function saveExisting(): Promise<boolean> {
    const tableName = latest.current.name
    const design = uiRef.current.design
    const edit: DesignEdit = { table: tableName, edited: toTable(tableName, design), renames: renamesOf(design) }
    const plan = await planDesign(latest.current.ws, edit)
    if (plan.blockers.length > 0) {
      await confirm(errorDialog(plan.blockers.join('\n\n')))
      return false
    }
    // Only a deletion the user confirmed in this Design session is not asked about again.
    const confirmed = [...confirmedDeletes.current].map((n) => `${DELETED_FIELD_WARNING} '${n}'`)
    const warnings = plan.warnings.filter((w) => !confirmed.some((c) => w.startsWith(c)))
    if (warnings.length > 0) {
      const answer = await confirm({ title: APP_TITLE, message: dataLossMessage(warnings), buttons: YES_NO, kind: 'warning' })
      if (answer !== 'yes') return false
    }
    const r = await run((ws) => applyDesign(ws, edit))
    if (!r.ok) return false
    markSaved(r.value.model.tables.find((t) => t.name === tableName) ?? edit.edited)
    dispatch({ type: 'setDraft', id: doc.id, draft: undefined })
    return true
  }

  /** Saves the design. Resolves true only when it was saved (or there was nothing to save). */
  async function save(): Promise<boolean> {
    if (saving.current) return false
    saving.current = true
    try {
      if (!(await flushPending())) return false
      if (!(await commitName())) return false
      if (!dirty.current && !isNew.current) return true
      if (!uiRef.current.design.rows.some(named)) {
        await confirm(errorDialog(NO_FIELDS_MESSAGE))
        return false
      }
      return isNew.current ? await saveNew() : await saveExisting()
    } finally {
      saving.current = false
    }
  }

  /** Before leaving Design view: unsaved changes must be saved first. */
  async function canSwitchView(view: string): Promise<boolean> {
    if (view === 'design') return true
    if (!(await flushPending())) return false
    if (!(await commitName())) return false
    if (!dirty.current && !isNew.current) return true
    const answer = await confirm({ title: APP_TITLE, message: SAVE_FIRST_QUESTION, buttons: YES_NO, kind: 'question' })
    if (answer !== 'yes') return false
    return save()
  }

  const switchToDatasheet = async () => {
    if (await canSwitchView('datasheet')) dispatch({ type: 'setView', id: doc.id, view: 'datasheet' })
  }

  /** Leaving the document (another tab, closing it): the property or name being typed goes into the draft. */
  const commit = (): boolean | Promise<boolean> => {
    const flushed = flushRef.current ? flushRef.current() : true
    if (flushed === true && !uiRef.current.editing) return true // nothing being typed
    return (async () => (await flushed) && (await commitName()))()
  }

  useDocHandlers(doc.id, { onSave: save, canSwitchView, commit })

  const targets = targetsOf(ui).filter(named)
  useRibbonGroups(doc.id, [
    {
      id: 'views',
      label: 'Views',
      tab: 'Table Design',
      commands: [{ id: 'view', label: 'View', icon: <ViewIcon width={24} height={24} />, onClick: () => void switchToDatasheet() }],
    },
    {
      id: 'tools',
      label: 'Tools',
      tab: 'Table Design',
      commands: [
        {
          id: 'primaryKey',
          label: 'Primary Key',
          icon: <KeyIcon width={24} height={24} />,
          onClick: () => void togglePrimaryKey(),
          pressed: targets.length > 0 && targets.every((r) => ui.design.key.includes(r.uid)),
        },
        { id: 'insertRows', label: 'Insert Rows', icon: <InsertRowsIcon width={24} height={24} />, onClick: () => void insertRows() },
        { id: 'deleteRows', label: 'Delete Rows', icon: <DeleteRowsIcon width={24} height={24} />, onClick: () => void deleteRows() },
      ],
    },
  ])

  // ---- events ----

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!isActive) return
    // Keys inside the view's own dialog (Save As) are its own.
    if ((e.target as Element).closest('[role="dialog"]')) return
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    }
  }

  const rowCount = Math.max(ui.design.rows.length + 1, MIN_ROWS)

  const onGridKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement
    const at = target.closest('[data-row]')?.getAttribute('data-row')
    if (at === null || at === undefined) return
    const i = Number(at)
    const inName = target.hasAttribute('data-name')
    const plainMods = !e.ctrlKey && !e.metaKey && !e.altKey
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const s = uiRef.current
      const row = s.design.rows[i]
      if (!row || !s.selection.includes(row.uid)) selectRows(i, 'replace')
      const r = gridRef.current?.querySelector(`[data-row="${i}"] [role="rowheader"]`)?.getBoundingClientRect()
      openRowMenu(r?.right ?? 0, r?.top ?? 0)
    } else if (e.key === ' ' && e.shiftKey && plainMods) {
      e.preventDefault()
      selectRows(i, 'replace')
    } else if (e.key === 'Escape') {
      if (inName && uiRef.current.editing) {
        e.preventDefault()
        set({ editing: null })
      } else clearSelection()
    } else if (inName && e.key === 'Enter') {
      e.preventDefault()
      void commitName()
    } else if (inName && e.key === 'Tab' && !e.shiftKey && plainMods) {
      // Tab goes on to the row's Data Type. A new row only gets its Data Type box once the name is
      // committed, so commit first and then move focus (the browser would skip to the next row).
      e.preventDefault()
      void commitName().then((ok) => {
        if (ok) focusTypeSoon(i)
      })
    } else if (inName && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && plainMods) {
      const next = i + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0 || next >= rowCount) return
      e.preventDefault()
      focusName(next)
      if (e.shiftKey) {
        if (uiRef.current.anchor === null) set({ anchor: i })
        selectRows(next, 'extend')
      } else clearSelection()
    }
  }

  const onSelectorMouseDown = (e: MouseEvent, i: number) => {
    if (e.button !== 0) return
    e.preventDefault()
    focusName(i)
    selectRows(i, e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'extend' : 'replace')
  }

  const onSelectorContextMenu = (e: MouseEvent, i: number) => {
    e.preventDefault()
    focusName(i)
    const s = uiRef.current
    const row = s.design.rows[i]
    if (!row || !s.selection.includes(row.uid)) selectRows(i, 'replace')
    openRowMenu(e.clientX, e.clientY)
  }

  // ---- render ----

  const rows = ui.design.rows
  const currentRow = rows[ui.current]
  const sheetField = named(currentRow) ? currentRow.field : null
  const sheetUid = currentRow?.uid ?? ''

  return (
    <div data-testid="doc-body" data-doc-kind="table" data-doc-view="design" className="table-design" onKeyDown={onRootKeyDown}>
      <div className="td-top">
        <table
          ref={gridRef}
          role="grid"
          aria-label={`Fields of ${name}`}
          aria-multiselectable="true"
          aria-rowcount={rowCount + 1}
          aria-keyshortcuts="Shift+Space Shift+ArrowDown Shift+ArrowUp Shift+F10 Control+S"
          className="td-grid"
          onKeyDown={onGridKeyDown}
        >
          <colgroup>
            <col style={{ width: 24 }} />
            <col style={{ width: 220 }} />
            <col style={{ width: 160 }} />
          </colgroup>
          <thead>
            <tr role="row" aria-rowindex={1}>
              <td className="td-corner" aria-hidden="true" />
              <th role="columnheader" className="td-header">
                Field Name
              </th>
              <th role="columnheader" className="td-header">
                Data Type
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rowCount }, (_, i) => {
              const row = rows[i]
              const f = row?.field
              const hasName = named(row)
              const isKey = hasName && ui.design.key.includes(row.uid)
              const selected = row !== undefined && ui.selection.includes(row.uid)
              const current = i === ui.current
              const text = ui.editing?.index === i ? ui.editing.text : (f?.name ?? '')
              return (
                // Rows are keyed by position: inputs are controlled and focus stays at its place.
                <tr
                  key={i}
                  role="row"
                  aria-rowindex={i + 2}
                  aria-selected={selected ? true : undefined}
                  data-row={i}
                  className={`td-row${current ? ' current' : ''}${selected ? ' selected' : ''}`}
                  onFocus={() => {
                    if (uiRef.current.current !== i) set({ current: i })
                  }}
                >
                  <th
                    role="rowheader"
                    className="td-selector"
                    onMouseDown={(e) => onSelectorMouseDown(e, i)}
                    onContextMenu={(e) => onSelectorContextMenu(e, i)}
                  >
                    {isKey ? (
                      <>
                        <KeyIcon className="td-key" />
                        <span className="sr-only">Primary key</span>
                      </>
                    ) : current ? (
                      <span aria-hidden="true">▸</span>
                    ) : null}
                  </th>
                  <td role="gridcell" className="td-cell" onMouseDown={clearSelection}>
                    <input
                      data-name=""
                      aria-label="Field Name"
                      className="td-input"
                      value={text}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(e) => set({ editing: { index: i, text: e.target.value } })}
                      onBlur={() => void commitName()}
                    />
                  </td>
                  <td role="gridcell" className="td-cell" onMouseDown={clearSelection}>
                    {hasName && (
                      <select
                        aria-label="Data Type"
                        className="td-select"
                        value={row.field.type}
                        onChange={(e) => changeType(i, e.target.value as DataType)}
                      >
                        {DATA_TYPES.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <section className="td-properties" aria-label="Field Properties" data-slot="property-sheet">
        <div className="td-properties-title">Field Properties</div>
        {(renderPropertySheet ?? ((p) => <PropertySheet {...p} docId={doc.id} registerFlush={registerFlush} />))({
          field: sheetField,
          onChange: (f) => changeField(sheetUid, f),
          soleKey: named(currentRow) && ui.design.key.length === 1 && ui.design.key[0] === currentRow.uid,
        })}
      </section>
      {saveAs && (
        <SaveAsDialog
          label="Table Name"
          initial={saveAs.initial}
          validate={(n) => checkObjectName(latest.current.ws, n)}
          onDone={(n) => {
            setSaveAs(null)
            saveAs.resolve(n)
          }}
        />
      )}
    </div>
  )
}
