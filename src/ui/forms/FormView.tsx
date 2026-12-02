// Form View of a saved form: the Form Header, the Detail section (one record, or every record
// stacked for a continuous form) and the Form Footer, with the record navigation bar.
//
// Data entry follows the datasheet (../datasheet/Datasheet.tsx) exactly: a control is validated with
// `validateField` when it is left (an invalid value keeps it in edit with the typed text), the record
// is saved with `insertRecord`/`updateRecord` when it is left (or on Ctrl+S / leaving the document),
// a check box saves at once, Esc undoes the control and then the record. The record being edited is
// always found again BY REFERENCE (its stored row object), never by a remembered index, so deletes
// and cascades elsewhere can't redirect the write. Keys and clicks go through a small local queue,
// because validating and saving are asynchronous.
//
// A form on a saved query is read-only. A missing source or bound field shows the message.
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import { evaluateRecordExpr, evaluateRowExpr, type EvalResult } from '../../exprs/evaluate'
import { resolveRecordSource } from '../../exprs/recordSource'
import { editText, formatValue } from '../../format/display'
import {
  columnIndex,
  formRecordSource,
  type FormSource,
  isAggregateExpr,
  recordsFromResult,
  storedIndex,
  tableRecords,
  type FormRecords,
  type Row,
} from '../../forms/recordSource'
import { formsOf, type CellValue, type Field, type FormControl, type FormDef } from '../../model/types'
import { sameName } from '../../workspace/forms'
import { deleteRecord, insertRecord, openDb, updateRecord, validateField } from '../../workspace/records'
import type { OpResult, Workspace } from '../../workspace/types'
import { DELETE_RECORDS_MESSAGE, RECORD_GONE_MESSAGE } from '../datasheet/Datasheet'
import { useQueryRunner } from '../query/queryRunner'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc } from '../viewHost'
import { ControlView } from './ControlView'
import './formView.css'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const READ_ONLY_QUERY_FORM = 'This form is read-only because it is based on a query.'
/** What a calculated control shows when its expression can't be worked out (Access's own text). */
export const CALC_ERROR = '#Error'

/** A record of the form: a stored row (by reference) or the new record. */
type RecKey = Row | 'new'

interface Editor {
  key: RecKey
  id: string
  text: string
  /** The text when the control was entered (Esc restores it). */
  orig: string
}

interface Dirty {
  key: RecKey
  /** Validated text per field, with the value it converts to (for display). */
  values: Record<string, { text: string; value: CellValue }>
}

interface Ui {
  /** The current record; null at first (then `pos`, the first record). */
  cur: RecKey | null
  /** Index of `cur` when it was last set: used when that row has gone (deleted or replaced elsewhere). */
  pos: number
  /** The control that has (or should get) the focus. */
  focus: string | null
  editor: Editor | null
  dirty: Dirty | null
}

const INITIAL: Ui = { cur: null, pos: 0, focus: null, editor: null, dirty: null }

interface Key {
  key: string
  shift: boolean
  char: boolean
}

const printable = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }) =>
  e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey

const isCalc = (c: FormControl) => (c.source ?? '').trim().startsWith('=')
const isBound = (c: FormControl) => c.kind !== 'label' && !!c.source && !isCalc(c)
const isStop = (c: FormControl) => c.kind !== 'label'

/** Display text of a calculated value, with the control's named format. */
function formatCalc(value: CellValue, format: string | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return formatValue({ name: '', type: 'Number', format }, value)
  if (typeof value === 'boolean') return formatValue({ name: '', type: 'YesNo', format }, value)
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return formatValue({ name: '', type: 'DateTime', format }, value)
  return value
}

const EMPTY: FormRecords = { columns: [], fields: [], rows: [] }

export function FormView({ doc }: ViewProps) {
  const app = useApp()
  const { state, run, confirm } = app
  const runner = useQueryRunner()
  const isActive = useIsActiveDoc(doc.id)
  const formName = doc.kind === 'relationships' ? '' : doc.name
  const draft = doc.kind === 'form' ? doc.draft : undefined
  const def: FormDef | undefined = draft ?? formsOf(state.ws.model).find((f) => sameName(f.name, formName))
  const source = def ? formRecordSource(state.ws, def) : null

  // `view` is what renders; `ui` is the same state for code that runs after an await.
  const [view, setView] = useState<Ui>(INITIAL)
  const ui = useRef<Ui>(view)
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const set = (patch: Partial<Ui>) => {
    ui.current = { ...ui.current, ...patch }
    setView(ui.current)
  }

  // A query source's rows (and the answers to its prompts), run when the form is shown.
  const [queried, setQueried] = useState<{ ws: Workspace; records: FormRecords; answers: Record<string, string>; stop?: true } | null>(null)

  // Latest values for code that runs after an await.
  const wsRef = useRef(state.ws)
  const defRef = useRef(def)
  const sourceRef = useRef(source)
  const queriedRef = useRef(queried)
  const runRef = useRef(run)
  useLayoutEffect(() => {
    wsRef.current = state.ws
    defRef.current = def
    sourceRef.current = source
    queriedRef.current = queried
    runRef.current = run
  })

  /** What the helpers below work on: the latest values (after an await), or this render's. */
  interface Ctx {
    def: FormDef | undefined
    src: FormSource | null
    recs: FormRecords
  }
  const recordsOf = (ws: Workspace, src: FormSource | null): FormRecords => {
    if (!src?.ok) return EMPTY
    if (src.kind === 'table') {
      const t = ws.model.tables.find((x) => x.name === src.table.name)
      return t ? tableRecords(ws, t) : EMPTY
    }
    return queriedRef.current?.records ?? EMPTY
  }
  const recordsNow = () => recordsOf(wsRef.current, sourceRef.current)
  const rowsNow = () => recordsNow().rows
  const ctxNow = (): Ctx => ({ def: defRef.current, src: sourceRef.current, recs: recordsNow() })

  const readOnly = (c: Ctx) => !c.src?.ok || c.src.readOnly
  const tableName = () => (sourceRef.current?.ok && sourceRef.current.kind === 'table' ? sourceRef.current.table.name : '')

  // ---- positions ----
  /** Highest index a record can have: the new record (after the stored ones) unless read-only. */
  const lastIndex = (rows: Row[], c: Ctx) => (readOnly(c) ? rows.length - 1 : rows.length)
  const clampIndex = (i: number, rows: Row[], c: Ctx) => Math.max(0, Math.min(i, lastIndex(rows, c)))
  const indexOf = (s: Ui, rows: Row[], c: Ctx): number => {
    if (s.cur === null) return clampIndex(s.pos, rows, c)
    if (s.cur === 'new') return readOnly(c) ? clampIndex(s.pos, rows, c) : rows.length
    const i = rows.indexOf(s.cur)
    return i >= 0 ? i : clampIndex(s.pos, rows, c)
  }
  const keyAt = (i: number, rows: Row[]): RecKey => (i >= 0 && i < rows.length ? rows[i] : 'new')
  const curKey = (s: Ui, rows: Row[] = rowsNow()): RecKey => keyAt(indexOf(s, rows, ctxNow()), rows)

  // ---- controls and values ----
  const controls = (): FormControl[] => {
    const d = defRef.current
    return d ? [...d.header.controls, ...d.detail.controls, ...d.footer.controls] : []
  }
  const controlById = (id: string) => controls().find((c) => c.id === id)
  const stops = (): FormControl[] => (defRef.current?.detail.controls ?? []).filter(isStop)
  const fieldOf = (ctl: FormControl | undefined, recs: FormRecords = recordsNow()): Field | null => {
    if (!ctl || !isBound(ctl)) return null
    const i = columnIndex(recs.columns, ctl.source as string)
    return i < 0 ? null : (recs.fields[i] ?? { name: recs.columns[i], type: 'ShortText' })
  }
  const columnOf = (ctl: FormControl, recs: FormRecords): string | null => {
    if (!isBound(ctl)) return null
    const i = columnIndex(recs.columns, ctl.source as string)
    return i < 0 ? null : recs.columns[i]
  }
  /** Can the pupil type into / change this control (a bound Detail control of an editable form)? */
  const editable = (ctl: FormControl | undefined, c: Ctx = ctxNow()): boolean => {
    if (!ctl || readOnly(c) || !isBound(ctl) || !c.def?.detail.controls.some((x) => x.id === ctl.id)) return false
    const f = fieldOf(ctl, c.recs)
    return !!f && f.type !== 'AutoNumber'
  }
  const dirtyFor = (s: Ui, key: RecKey) => (s.dirty && s.dirty.key === key ? s.dirty : null)
  const valueOf = (s: Ui, key: RecKey, column: string): CellValue => {
    const d = dirtyFor(s, key)?.values[column]
    if (d) return d.value
    return key === 'new' ? null : (key[column] ?? null)
  }
  const textOf = (s: Ui, key: RecKey, ctl: FormControl, recs: FormRecords = recordsNow()): string => {
    const col = columnOf(ctl, recs)
    const f = fieldOf(ctl, recs)
    if (!col || !f) return ''
    const d = dirtyFor(s, key)?.values[col]
    if (d) return d.text
    return editText(f, valueOf(s, key, col))
  }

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

  // Focus follows the current control, but only after the pupil did something here (or opened the
  // form), and never while the document is hidden or a message box or menu is showing.
  const wantFocus = useRef(true)
  const rootRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!wantFocus.current || !isActive || state.dialog || state.menu) return
    const rows = rowsNow()
    const s = ui.current
    const i = indexOf(s, rows, ctxNow())
    const id = s.focus ?? stops()[0]?.id
    const el = id === undefined ? null : rootRef.current?.querySelector<HTMLElement>(`[data-ctl="${i}:${id}"]`)
    if (!el) return
    wantFocus.current = false
    if (document.activeElement !== el) el.focus()
  })
  const focusSoon = () => {
    wantFocus.current = true
  }

  // ---- operations ----

  /** Validates the open editor. On failure shows the message and keeps the control in edit. */
  async function commitCell(): Promise<boolean> {
    const s = ui.current
    const ed = s.editor
    if (!ed) return true
    const ctl = controlById(ed.id)
    const f = fieldOf(ctl)
    if (!ctl || !f || !editable(ctl)) {
      set({ editor: null })
      return true
    }
    if (ed.text === textOf(s, ed.key, ctl)) {
      set({ editor: null })
      return true
    }
    const r = await validateField(wsRef.current, tableName(), f.name, ed.text)
    if (!r.ok) {
      await confirm(errorDialog(r.message))
      set({ focus: ed.id })
      focusSoon()
      bump()
      return false
    }
    const prev = dirtyFor(ui.current, ed.key)
    const values = { ...(prev?.values ?? {}), [f.name]: { text: ed.text, value: r.value } }
    set({ editor: null, dirty: { key: ed.key, values } })
    return true
  }

  /** Saves the record being edited. On failure it stays in edit (the op queue shows why). */
  async function commitRecord(): Promise<boolean> {
    const d = ui.current.dirty
    if (!d) return true
    const texts = Object.fromEntries(Object.entries(d.values).map(([k, v]) => [k, v.text]))
    const table = tableName()
    let failField: string | undefined
    let gone = false
    let at: number | null = null
    const r = await run(async (ws) => {
      if (d.key !== 'new') {
        // Found by reference: records may have moved or gone since editing began.
        at = storedIndex(ws.data[table] ?? [], d.key)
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
        set({ dirty: null, editor: null })
        focusSoon()
        return false
      }
      const ctl = failField === undefined ? undefined : stops().find((c) => fieldOf(c)?.name === failField)
      if (ctl) set({ focus: ctl.id, editor: null })
      focusSoon()
      return false
    }
    wsRef.current = r.value
    const rows = r.value.data[table] ?? []
    const index = at ?? rows.length - 1
    const saved = rows[index]
    const ed = ui.current.editor
    set({ dirty: null, cur: saved, pos: index, editor: ed && ed.key === d.key ? { ...ed, key: saved } : ed })
    return true
  }

  /**
   * Moves to the record `to(current index)` gives, validating the control and saving the record.
   * `focus` is the control to be current there; it is set in the same update as the record, so the
   * focus never lands for a moment on the old control of the new record (in a real browser that
   * focused, and opened for editing, the last control of the next record after Tab).
   */
  async function goToIndex(to: (i: number, rows: Row[]) => number, focus?: string | null): Promise<boolean> {
    if (!(await commitCell())) return false
    let rows = rowsNow()
    const target = keyAt(clampIndex(to(indexOf(ui.current, rows, ctxNow()), rows), rows, ctxNow()), rows)
    const here = curKey(ui.current, rows)
    // Leaving the record saves it. A typed-in new record is saved even when the move lands on the
    // new record again (New, or Next/Tab past the last control): Access then opens another blank one.
    if (target !== here || (here === 'new' && ui.current.dirty?.key === 'new')) {
      if (!(await commitRecord())) return false
    }
    rows = rowsNow()
    const i = clampIndex(to(indexOf(ui.current, rows, ctxNow()), rows), rows, ctxNow())
    set({ cur: keyAt(i, rows), pos: i, editor: null, ...(focus !== undefined ? { focus } : {}) })
    focusSoon()
    return true
  }

  /** Makes `id` on record `key` the current control (saving the record left), opening its editor. */
  async function focusControl(key: RecKey, id: string): Promise<boolean> {
    const s0 = ui.current
    if (s0.editor && s0.editor.key === key && s0.editor.id === id) return true
    if (!(await commitCell())) return false
    let rows = rowsNow()
    if (key !== curKey(ui.current, rows)) {
      if (key !== 'new' && !rows.includes(key)) return false
      if (!(await commitRecord())) return false
      rows = rowsNow()
    }
    // A save replaces the stored row: the current record is whatever it is now.
    const k = key === 'new' || rows.includes(key) ? key : curKey(ui.current, rows)
    const i = k === 'new' ? rows.length : rows.indexOf(k)
    const ctl = controlById(id)
    const s = ui.current
    const text = ctl ? textOf(s, k, ctl) : ''
    set({ cur: k, pos: i, focus: id, editor: editable(ctl) ? { key: k, id, text, orig: text } : null })
    focusSoon()
    return true
  }

  async function toggle(key: RecKey, id: string) {
    const ctl = controlById(id)
    if (!ctl || ctl.kind !== 'checkbox' || !editable(ctl)) return
    if (!(await focusControl(key, id))) return
    const s = ui.current
    const k = curKey(s)
    const f = fieldOf(ctl)
    if (!f) return
    const next = valueOf(s, k, f.name) !== true
    const prev = dirtyFor(s, k)
    set({ dirty: { key: k, values: { ...(prev?.values ?? {}), [f.name]: { text: next ? 'Yes' : 'No', value: next } } } })
    if (k !== 'new') await commitRecord() // Yes/No saves at once
  }

  async function choose(key: RecKey, id: string, text: string) {
    if (!(await focusControl(key, id))) return
    const ed = ui.current.editor
    if (!ed || ed.id !== id) return
    set({ editor: { ...ed, text } })
    await commitCell()
  }

  async function deleteCurrent() {
    if (readOnly(ctxNow())) return
    if (!(await commitCell())) return
    const s = ui.current
    const key = curKey(s)
    if (key === 'new') {
      // A record not saved yet is simply abandoned.
      set({ dirty: null, editor: null })
      focusSoon()
      return
    }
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
    const before = indexOf(ui.current, rowsNow(), ctxNow())
    const table = tableName()
    const r = await run((ws) => {
      const at = storedIndex(ws.data[table] ?? [], key)
      if (at < 0) return { ok: false, message: RECORD_GONE_MESSAGE }
      return deleteRecord(ws, table, at)
    })
    if (!r.ok) {
      bump()
      return
    }
    wsRef.current = r.value
    const rows = rowsNow()
    // The record number stays; after the last record, the new last one.
    const i = Math.max(0, Math.min(before, rows.length - 1))
    set({ dirty: null, editor: null, cur: keyAt(i, rows), pos: i })
  }

  async function handleKey(k: Key, key: RecKey, id: string) {
    const ctl = controlById(id)
    if (k.key === 'Escape') {
      const s = ui.current
      const ed = s.editor
      if (ed && ed.key === key && ed.id === id && ed.text !== ed.orig) {
        set({ editor: { ...ed, text: ed.orig } })
        return
      }
      if (s.dirty) {
        // Second Escape in Access: undo the changes to the whole record.
        const after: Ui = { ...s, dirty: null }
        const text = ed && ctl ? textOf(after, ed.key, ctl) : ''
        set({ dirty: null, editor: ed ? { ...ed, text, orig: text } : null })
      }
      return
    }
    if (k.key === 'Tab' || k.key === 'Enter' || k.key === 'PageDown' || k.key === 'PageUp') {
      const list = stops()
      const at = list.findIndex((c) => c.id === id)
      if (k.key === 'PageDown' || k.key === 'PageUp') {
        const d = k.key === 'PageDown' ? 1 : -1
        await goToIndex((i) => i + d, id)
        return
      }
      const back = k.shift
      if (at >= 0 && (back ? at > 0 : at < list.length - 1)) {
        await focusControl(key, list[at + (back ? -1 : 1)].id)
        return
      }
      // Past the last control: the next record (Access's "All Records" cycle).
      const target = back ? list[list.length - 1] : list[0]
      await goToIndex((i) => i + (back ? -1 : 1), target?.id ?? null)
      return
    }
    if (k.key === ' ' && ctl?.kind === 'checkbox') return toggle(key, id)
    if (!editable(ctl) || ctl?.kind !== 'textbox') return
    if (!(await focusControl(key, id))) return
    const ed = ui.current.editor
    if (!ed || ed.id !== id) return
    // Typed while an earlier key was still being handled.
    if (k.char) set({ editor: { ...ed, text: ed.text + k.key } })
    else if (k.key === 'Backspace') set({ editor: { ...ed, text: ed.text.slice(0, -1) } })
  }

  // ---- events ----

  const onControlKeyDown = (e: KeyboardEvent, key: RecKey, ctl: FormControl) => {
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return
    if (e.ctrlKey || e.metaKey || e.altKey) return // Ctrl+S: the shell calls onSave
    const busy = pending.current > 0
    const isSelect = ctl.kind === 'combobox'
    const command = ['Tab', 'Escape', 'PageUp', 'PageDown'].includes(e.key) || (!isSelect && e.key === 'Enter') || (ctl.kind === 'checkbox' && e.key === ' ')
    if (!command) {
      if (!busy) return // ordinary typing (or a read-only control ignoring it)
      if (!(printable(e) || e.key === 'Backspace') || ctl.kind !== 'textbox' || !editable(ctl)) return
    }
    e.preventDefault()
    const k: Key = { key: e.key, shift: e.shiftKey, char: printable(e) }
    enqueue(() => handleKey(k, key, ctl.id))
  }

  const onControlFocus = (key: RecKey, ctl: FormControl) => {
    const s = ui.current
    if (s.editor && s.editor.key === key && s.editor.id === ctl.id) return
    if (pending.current === 0 && s.focus === ctl.id && !s.editor && key === curKey(s) && !editable(ctl)) return
    enqueue(() => focusControl(key, ctl.id))
  }

  const onControlChange = (key: RecKey, ctl: FormControl, text: string) => {
    if (!editable(ctl)) return
    if (ctl.kind === 'combobox') {
      enqueue(() => choose(key, ctl.id, text))
      return
    }
    const s = ui.current
    if (s.editor && s.editor.key === key && s.editor.id === ctl.id) {
      set({ editor: { ...s.editor, text } })
      return
    }
    if (pending.current === 0 && !s.editor && key === curKey(s)) {
      const orig = textOf(s, key, ctl)
      set({ focus: ctl.id, editor: { key, id: ctl.id, text, orig } })
      return
    }
    enqueue(async () => {
      if (!(await focusControl(key, ctl.id))) return
      const ed = ui.current.editor
      if (ed && ed.id === ctl.id) set({ editor: { ...ed, text } })
    })
  }

  const nav = (to: (i: number, rows: Row[]) => number) => enqueue(() => goToIndex(to))

  /** Saves the control and record being typed, after anything already queued. False: it stays in edit. */
  const commit = (): boolean | Promise<boolean> => {
    const s = ui.current
    if (pending.current === 0 && !s.editor && !s.dirty) return true // nothing to save
    return new Promise<boolean>((resolve) => {
      enqueue(async () => resolve((await commitCell()) && (await commitRecord())))
    })
  }
  /** Set when the pupil closes the tab anyway: the unmount must not try to save again. */
  const discarded = useRef(false)

  // Leaving the form (another tab, Home → View, closing it), Ctrl+S and File → Save all save the
  // record; leaving is refused if it can't be saved.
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
      const table = tableName()
      if (discarded.current || !table || readOnly(ctxNow())) return
      const texts: Record<string, string> = Object.fromEntries(Object.entries(s.dirty?.values ?? {}).map(([k, v]) => [k, v.text]))
      const ed = s.editor
      const ctl = ed ? controlById(ed.id) : undefined
      const f = fieldOf(ctl)
      if (ed && ctl && f && ed.text !== textOf(s, ed.key, ctl)) texts[f.name] = ed.text
      if (!Object.keys(texts).length) return
      const key = s.dirty?.key ?? ed?.key ?? 'new'
      void runRef.current(async (ws) => {
        if (!ws.model.tables.some((t) => t.name === table)) return { ok: true, value: ws }
        if (key === 'new') return (await insertRecord(ws, table, texts)) as OpResult
        const at = storedIndex(ws.data[table] ?? [], key)
        if (at < 0) return { ok: false, message: RECORD_GONE_MESSAGE }
        return (await updateRecord(ws, table, at, texts)) as OpResult
      })
    },
    [],
  )

  // A query source runs (asking its parameters) when the form is shown, and again after the data
  // changed, with the same answers. Cancelling the prompts leaves the form without records.
  const queryDef = source?.ok && source.kind === 'query' ? source.query : null
  const mounted = useRef(true)
  const running = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!isActive || !queryDef || running.current) return
    if (queried && (queried.ws === state.ws || queried.stop)) return
    running.current = true
    const previous = queried
    void runner.start(queryDef, previous?.answers).then((r) => {
      running.current = false
      if (!mounted.current) return
      if (r.status === 'ok') setQueried({ ws: r.outcome.ws, records: recordsFromResult(r.outcome.cq, r.outcome.result), answers: r.outcome.answers })
      else if (r.status !== 'busy') setQueried({ ws: state.ws, records: previous?.records ?? EMPTY, answers: previous?.answers ?? {}, stop: true })
    })
  }, [isActive, queryDef, state.ws, queried, runner])

  // ---- render ----

  const regionLabel = `${formName}: Form View`
  if (!def || !source || !source.ok) {
    const message = !def ? `The form '${formName}' does not exist.` : source && !source.ok ? source.message : ''
    return (
      <section aria-label={regionLabel} data-testid="doc-body" data-doc-kind="form" data-doc-view="form" className="form-view">
        <p className="fv-problem" role="alert">
          {message}
        </p>
      </section>
    )
  }

  const recs = source.kind === 'table' ? tableRecords(state.ws, source.table) : (queried?.records ?? EMPTY)
  const rc: Ctx = { def, src: source, recs }
  const rows = recs.rows
  const s = view
  const ro = source.readOnly
  const index = indexOf(s, rows, rc)
  const hasRecord = index >= 0 && (index < rows.length || !ro)
  const current = keyAt(index, rows)
  const newPending = s.dirty?.key === 'new' || (s.editor?.key === 'new' && s.editor.text !== s.editor.orig)
  const count = rows.length + (newPending ? 1 : 0)
  const continuous = def.defaultView === 'continuous'
  /** Records shown in the Detail section, with their index. */
  const shown: { key: RecKey; i: number }[] = continuous
    ? [...rows.map((r, i) => ({ key: r as RecKey, i })), ...(ro ? [] : [{ key: 'new' as RecKey, i: rows.length }])]
    : hasRecord
      ? [{ key: current, i: index }]
      : []

  return (
    <FormBody
      ref={rootRef}
      label={regionLabel}
      def={def}
      recs={recs}
      ui={s}
      shown={shown}
      current={current}
      index={index}
      hasRecord={hasRecord}
      count={count}
      readOnly={ro}
      lastIndex={ro ? rows.length - 1 : rows.length}
      newPending={newPending}
      isActive={isActive}
      answers={queried?.answers ?? {}}
      textOf={(key, ctl) => textOf(s, key, ctl, recs)}
      valueOf={(key, col) => valueOf(s, key, col)}
      editableCtl={(ctl) => editable(ctl, rc)}
      onControlKeyDown={onControlKeyDown}
      onControlFocus={onControlFocus}
      onControlChange={onControlChange}
      onToggle={(key, ctl) => enqueue(() => toggle(key, ctl.id))}
      nav={nav}
      onNew={() => nav((_, r) => r.length)}
      onDelete={() => enqueue(deleteCurrent)}
    />
  )
}

// ---- rendering --------------------------------------------------------------------------------

interface BodyProps {
  ref: Ref<HTMLElement>
  label: string
  def: FormDef
  recs: FormRecords
  ui: Ui
  shown: { key: RecKey; i: number }[]
  current: RecKey
  index: number
  hasRecord: boolean
  count: number
  readOnly: boolean
  lastIndex: number
  newPending: boolean
  isActive: boolean
  answers: Record<string, string>
  textOf: (key: RecKey, ctl: FormControl) => string
  valueOf: (key: RecKey, column: string) => CellValue
  editableCtl: (ctl: FormControl) => boolean
  onControlKeyDown: (e: KeyboardEvent, key: RecKey, ctl: FormControl) => void
  onControlFocus: (key: RecKey, ctl: FormControl) => void
  onControlChange: (key: RecKey, ctl: FormControl, text: string) => void
  onToggle: (key: RecKey, ctl: FormControl) => void
  nav: (to: (i: number, rows: Row[]) => number) => void
  onNew: () => void
  onDelete: () => void
}

function FormBody(p: BodyProps) {
  const { def, recs, ui: s } = p
  const calc = useCalculated(p)

  const fieldFor = (ctl: FormControl): { field: Field; column: string } | null => {
    if (!isBound(ctl)) return null
    const i = columnIndex(recs.columns, ctl.source as string)
    if (i < 0) return null
    return { field: recs.fields[i] ?? { name: recs.columns[i], type: 'ShortText' }, column: recs.columns[i] }
  }

  const renderControl = (ctl: FormControl, key: RecKey, i: number, section: 'header' | 'detail' | 'footer') => {
    const pos = `${i}:${ctl.id}`
    if (ctl.kind === 'label') return <ControlView key={ctl.id} ctl={ctl} pos={pos} text="" readOnly />
    const handlers = {
      onFocus: () => p.onControlFocus(key, ctl),
      onKeyDown: (e: KeyboardEvent) => p.onControlKeyDown(e, key, ctl),
    }
    if (isCalc(ctl)) {
      const r = calc.get(calcKey(section, ctl, i))
      const text = !r ? '' : r.ok ? formatCalc(r.value, ctl.style?.format) : CALC_ERROR
      return <ControlView key={ctl.id} ctl={ctl} pos={pos} text={text} problem={r && !r.ok ? r.message : undefined} readOnly {...handlers} />
    }
    const bound = fieldFor(ctl)
    const editable = section === 'detail' && p.editableCtl(ctl)
    const value = bound ? p.valueOf(key, bound.column) : null
    if (ctl.kind === 'checkbox') {
      return (
        <ControlView key={ctl.id} ctl={ctl} pos={pos} text="" checked={value === true} readOnly={!editable} {...handlers} onToggle={() => p.onToggle(key, ctl)} />
      )
    }
    const ed = s.editor && s.editor.key === key && s.editor.id === ctl.id ? s.editor : null
    let text = ''
    if (ed) text = ed.text
    else if (bound) {
      const dirty = s.dirty && s.dirty.key === key ? s.dirty.values[bound.column] : undefined
      const field = ctl.style?.format ? { ...bound.field, format: ctl.style.format } : bound.field
      if (key === 'new' && bound.field.type === 'AutoNumber') text = '(New)'
      else if (ctl.kind === 'combobox') text = dirty ? dirty.text : p.textOf(key, ctl)
      else text = formatValue(field, dirty ? dirty.value : value)
    }
    return (
      <ControlView
        key={ctl.id}
        ctl={ctl}
        pos={pos}
        text={text}
        options={ctl.kind === 'combobox' ? (ctl.rowSource ?? bound?.field.lookupValues ?? []) : undefined}
        readOnly={!editable}
        {...handlers}
        onChange={(t) => p.onControlChange(key, ctl, t)}
      />
    )
  }

  const sectionStyle = (height: number) => ({ height, width: def.width })
  const position = p.hasRecord ? p.index + 1 : 0

  return (
    <section ref={p.ref} aria-label={p.label} data-testid="doc-body" data-doc-kind="form" data-doc-view="form" className="form-view">
      {p.readOnly && (
        <p className="fv-readonly" role="note">
          {READ_ONLY_QUERY_FORM}
        </p>
      )}
      <div className="fv-scroll">
        {def.header.height > 0 && (
          <div className="fv-section fv-header" style={sectionStyle(def.header.height)}>
            {p.hasRecord && def.header.controls.map((c) => renderControl(c, p.current, p.index, 'header'))}
            {!p.hasRecord && def.header.controls.filter((c) => c.kind === 'label').map((c) => renderControl(c, p.current, p.index, 'header'))}
          </div>
        )}
        <div className="fv-detail">
          {p.shown.map(({ key, i }) => (
            <div
              key={key === 'new' ? 'new' : `r${i}`}
              role="group"
              aria-label={`Record ${i + 1}`}
              className={`fv-section fv-record${i === p.index ? ' current' : ''}`}
              style={sectionStyle(def.detail.height)}
            >
              {def.detail.controls.map((c) => renderControl(c, key, i, 'detail'))}
            </div>
          ))}
        </div>
        {def.footer.height > 0 && (
          <div className="fv-section fv-footer" style={sectionStyle(def.footer.height)}>
            {def.footer.controls.map((c) => renderControl(c, p.current, p.index, 'footer'))}
          </div>
        )}
      </div>
      <Navigator
        position={position}
        count={p.count}
        atFirst={!p.hasRecord || p.index <= 0}
        atLast={!p.hasRecord || p.index >= p.lastIndex}
        atLastStored={!p.hasRecord || p.index === p.recs.rows.length - 1}
        canNew={!p.readOnly && !(p.current === 'new' && !p.newPending)}
        canDelete={!p.readOnly && p.hasRecord && (p.current !== 'new' || p.newPending)}
        nav={p.nav}
        onNew={p.onNew}
        onDelete={p.onDelete}
      />
    </section>
  )
}

function Navigator(props: {
  position: number
  count: number
  atFirst: boolean
  atLast: boolean
  atLastStored: boolean
  canNew: boolean
  canDelete: boolean
  nav: (to: (i: number, rows: Row[]) => number) => void
  onNew: () => void
  onDelete: () => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const { nav } = props
  return (
    <div role="toolbar" aria-label="Record navigation" className="fv-nav">
      <span className="fv-nav-label">Record:</span>
      <button type="button" aria-label="First record" title="First record" disabled={props.atFirst} onClick={() => nav(() => 0)}>
        |◀
      </button>
      <button type="button" aria-label="Previous record" title="Previous record" disabled={props.atFirst} onClick={() => nav((i) => i - 1)}>
        ◀
      </button>
      <input
        aria-label="Current Record"
        className="fv-nav-current"
        value={typed ?? String(props.position)}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={() => setTyped(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            const n = Number((typed ?? '').trim())
            setTyped(null)
            if (Number.isInteger(n) && n >= 1) nav(() => n - 1)
          } else if (e.key === 'Escape') setTyped(null)
        }}
      />
      <span className="fv-nav-count">{`of ${props.count}`}</span>
      <button type="button" aria-label="Next record" title="Next record" disabled={props.atLast} onClick={() => nav((i) => i + 1)}>
        ▶
      </button>
      <button type="button" aria-label="Last record" title="Last record" disabled={props.atLastStored} onClick={() => nav((_, rows) => rows.length - 1)}>
        ▶|
      </button>
      <button type="button" aria-label="New (blank) record" title="New (blank) record" disabled={!props.canNew} onClick={props.onNew}>
        ▶*
      </button>
      <button type="button" aria-label="Delete record" title="Delete record" disabled={!props.canDelete} onClick={props.onDelete}>
        ✕
      </button>
    </div>
  )
}

// ---- calculated controls ----------------------------------------------------------------------

const calcKey = (section: 'header' | 'detail' | 'footer', ctl: FormControl, i: number) =>
  section === 'detail' ? `${i}:${ctl.id}` : `${section}:${ctl.id}`

/**
 * Values of the calculated controls (`=...`): per displayed record with `evaluateRowExpr` (the
 * record's values as shown, so they follow edits), and Sum/Avg/Count/Min/Max in the Form Header and
 * Footer over all the source's records with `evaluateRecordExpr`. Worked out while the form shows.
 */
function useCalculated(p: BodyProps): Map<string, EvalResult> {
  const { state } = useApp()
  const [results, setResults] = useState<{ sig: string; ws: Workspace | null; map: Map<string, EvalResult> }>({ sig: '', ws: null, map: new Map() })
  const { def, recs } = p

  const rowValues = (key: RecKey): Row => Object.fromEntries(recs.columns.map((c) => [c, p.valueOf(key, c)]))
  const jobs: { id: string; expr: string; aggregate: boolean; row: Row | null }[] = []
  for (const [section, sec] of [['header', def.header], ['footer', def.footer]] as const) {
    if (sec.height <= 0) continue
    for (const c of sec.controls) {
      if (c.kind === 'label' || !isCalc(c)) continue
      const aggregate = isAggregateExpr(c.source as string)
      if (!aggregate && !p.hasRecord) continue
      jobs.push({ id: calcKey(section, c, p.index), expr: c.source as string, aggregate, row: aggregate ? null : rowValues(p.current) })
    }
  }
  for (const { key, i } of p.shown) {
    for (const c of def.detail.controls) {
      if (c.kind === 'label' || !isCalc(c)) continue
      jobs.push({ id: calcKey('detail', c, i), expr: c.source as string, aggregate: false, row: rowValues(key) })
    }
  }
  const sig = jobs.length ? JSON.stringify([def.source, p.answers, jobs]) : ''
  const ws = state.ws
  const active = p.isActive

  useEffect(() => {
    if (!active || !sig || (sig === results.sig && ws === results.ws)) return
    let cancelled = false
    void (async () => {
      const map = new Map<string, EvalResult>()
      const rs = resolveRecordSource(ws, def.source, p.answers)
      if (!rs.ok) {
        for (const j of jobs) map.set(j.id, { ok: false, message: rs.message })
      } else {
        const db = await openDb(ws)
        try {
          const ctx = { db, rs: rs.rs, answers: p.answers }
          for (const j of jobs) {
            map.set(j.id, j.aggregate ? await evaluateRecordExpr(ctx, j.expr, undefined, 'aggregate') : await evaluateRowExpr(ctx, j.expr, j.row ?? {}))
          }
        } finally {
          db.close()
        }
      }
      if (!cancelled) setResults({ sig, ws, map })
    })()
    return () => {
      cancelled = true
    }
    // `jobs` and `def` are summed up by `sig`; the workspace changes aggregates.
  }, [active, sig, ws])

  return results.map
}
