// Query Design view (Task 13): the source boxes and join lines on top, the design grid below,
// the Query Design ribbon tab (Results: View, Run; Query Setup: Show Table, Insert Columns,
// Delete Columns; Show/Hide: Totals), Show Table, and saving the query.
//
// The query being edited (a QueryDef) lives here and every change is mirrored into the document's
// `draft`, so the shell's close prompt appears; a successful save clears it. All editing goes
// through the pure Task 12 functions (src/workspace/queryEdit.ts); the workspace is only changed
// by saveQuery (src/workspace/queries.ts) on the app's op queue. Box positions are view state only.
//
// Run (ribbon, Ctrl+Enter) and View → Datasheet / SQL View call `switchView`: `canSwitchView`
// flushes the cell being typed (so the draft is complete) and, for Datasheet view, runs the query
// first (Task 14, ./queryRunner): an error or Cancel on the prompts keeps Design view. Only then
// is setView dispatched. Home → View uses the same `canSwitchView`.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import type { DocView, MenuItem } from '../../app/state'
import type { DatabaseModel, QueryDef } from '../../model/types'
import { joinFieldsCompatible, querySourceChoices, saveQuery } from '../../workspace/queries'
import {
  addFieldFromList,
  addJoin,
  addSource,
  addStarFromList,
  cleanQuery,
  deleteColumn,
  emptyQuery,
  fieldChoices,
  insertColumn,
  moveColumn,
  removeJoin,
  removeSource,
  setColumnField,
  setCriteria,
  setTotalsRow,
} from '../../workspace/queryEdit'
import { KeyIcon, QueryIcon, TableIcon, ViewIcon } from '../icons'
import { BOX_PADDING, BOX_WIDTH, HEADER_HEIGHT, ROW_HEIGHT, lineBetween, type Point, type Rect } from '../relationships/geometry'
import { useFieldDrag } from '../relationships/useFieldDrag'
import { SaveAsDialog } from '../SaveAsDialog'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc, useRibbonGroups } from '../viewHost'
import { checkObjectName } from '../../workspace/workspace'
import { JoinDialog, type JoinTarget } from './JoinDialog'
import { GRID_DROP, QueryGrid, type Editing } from './QueryGrid'
import { ShowTableDialog } from './ShowTableDialog'
import { useQueryRunner } from './queryRunner'
import '../relationships/relationships.css'
import './query.css'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const JOIN_TYPE_MISMATCH = "You can't join fields of different data types."
export const DELETE_JOIN_QUESTION = 'Are you sure you want to delete the join?'

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const VIEW_LABELS: [DocView, string][] = [
  ['datasheet', 'Datasheet View'],
  ['design', 'Design View'],
  ['sql', 'SQL View'],
]
const GAP = 40
const MARGIN = 20
const KEY_STEP = 10

type Join = QueryDef['joins'][number]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
const joinLabel = (j: Join) => `Join between ${j.leftTable}.${j.leftField} and ${j.rightTable}.${j.rightField}`
const sameJoin = (a: Join, b: Join) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Box positions per document id, so they survive a switch to Datasheet view and back (the view
 * remounts). Ids are never reused, and an entry is a few numbers, so entries are not removed.
 */
const layouts = new Map<string, Record<string, Point>>()

/** Each source's columns, `*` first, as the field lists show them. */
function sourceBoxes(q: QueryDef, model: DatabaseModel): { name: string; fields: string[]; keys: string[] }[] {
  const choices = fieldChoices(q, model)
  return q.sources.map((s) => {
    const own = choices.filter((c) => same(c.table, s))
    const name = own[0]?.table ?? s
    const table = model.tables.find((t) => same(t.name, s))
    return { name, fields: ['*', ...own.filter((c) => !c.field.endsWith('.*')).map((c) => c.field)], keys: table?.primaryKey ?? [] }
  })
}

/** Gives every source without a position one to the right of the boxes already placed. */
function placeMissing(positions: Record<string, Point>, sources: string[]): Record<string, Point> {
  const next = { ...positions }
  for (const s of sources) {
    if (next[s]) continue
    const right = Math.max(MARGIN - GAP, ...Object.values(next).map((p) => p.x + BOX_WIDTH))
    next[s] = { x: right + GAP, y: MARGIN }
  }
  return next
}

const savedQuery = (model: DatabaseModel, name: string) => model.queries.find((x) => same(x.name, name))

export function QueryDesign({ doc }: ViewProps) {
  const { state, run, confirm, dispatch } = useApp()
  const runner = useQueryRunner()
  const isActive = useIsActiveDoc(doc.id)
  const name = doc.kind === 'query' ? doc.name : ''
  const docDraft = doc.kind === 'query' ? doc.draft : undefined
  const model = state.ws.model
  // A new query's name is only a placeholder: a saved query of that name is another query.
  const isNewDoc = doc.kind === 'query' && doc.isNew === true
  const saved = isNewDoc ? undefined : savedQuery(model, name)

  // `q` is what renders; `qRef` is the same query for code that runs after an await.
  const [q, setQ] = useState<QueryDef>(() => docDraft ?? saved ?? emptyQuery(name))
  const qRef = useRef(q)
  const dirty = useRef(docDraft !== undefined)
  const saving = useRef(false)
  const latest = useRef({ ws: state.ws, name, isNewDoc })
  useLayoutEffect(() => {
    latest.current = { ws: state.ws, name, isNewDoc }
  })

  const [editing, setEditingState] = useState<Editing | null>(null)
  const editingRef = useRef<Editing | null>(null)
  const setEditing = (e: Editing | null) => {
    editingRef.current = e
    setEditingState(e)
  }

  const [showTable, setShowTable] = useState(() => isActive && q.sources.length === 0)
  const [joining, setJoining] = useState<JoinTarget | null>(null)
  const [selectedCol, setSelectedCol] = useState<number | null>(null)
  const [selectedJoin, setSelectedJoin] = useState<Join | null>(null)
  const [saveAs, setSaveAs] = useState<{ initial: string; resolve: (name: string | null) => void } | null>(null)
  const [positions, setPositionsState] = useState<Record<string, Point>>(() => placeMissing(layouts.get(doc.id) ?? {}, q.sources))
  const setPositions = (p: Record<string, Point>) => {
    layouts.set(doc.id, p)
    setPositionsState(p)
  }

  // With no unsaved changes, follow the saved query (e.g. after a rename elsewhere).
  useEffect(() => {
    if (dirty.current || !saved) return
    if (JSON.stringify(cleanQuery(qRef.current)) === JSON.stringify(saved)) return
    qRef.current = saved
    setQ(saved)
  }, [saved])

  // ---- changing the query ----

  /** Applies a change and mirrors it into the document's draft. */
  const change = (next: QueryDef) => {
    const named = { ...next, name: latest.current.name }
    qRef.current = named
    setQ(named)
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: named })
  }
  const edit = (fn: (q: QueryDef) => QueryDef) => {
    const next = fn(qRef.current)
    if (next !== qRef.current) change(next)
  }
  const modelNow = () => latest.current.ws.model

  /** Commits the cell being typed. Returns true (a typed cell is never refused). */
  const commitEdit = (): boolean => {
    const e = editingRef.current
    if (!e) return true
    setEditing(null)
    const cur = qRef.current.columns[e.col]
    const stored = !cur ? '' : e.row === 'field' ? cur.field : (cur.criteria[e.row] ?? '')
    if (e.text === stored) return true
    const m = modelNow()
    if (e.row === 'field') edit((x) => setColumnField(x, m, e.col, e.text))
    else {
      const row = e.row
      edit((x) => setCriteria(e.col >= x.columns.length ? setColumnField(x, m, e.col, '') : x, e.col, row, e.text))
    }
    return true
  }
  /** What Save, Run and a view switch call first, so a half-typed cell is not lost. */
  const flushPending = (): boolean => commitEdit()

  const addSources = (names: string[]) => {
    const m = modelNow()
    edit((x) => names.reduce((acc, n) => addSource(acc, m, n), x))
    setPositions(placeMissing(layouts.get(doc.id) ?? positions, qRef.current.sources))
  }

  const addField = (source: string, field: string) => {
    commitEdit()
    const m = modelNow()
    edit((x) => (field === '*' ? addStarFromList(x, m, source) : addFieldFromList(x, m, source, field)))
  }

  const dropOnColumn = (source: string, field: string, col: number) => {
    commitEdit()
    const m = modelNow()
    const text = field === '*' ? `${source}.*` : `[${source}].[${field}]`
    edit((x) => {
      const taken = col < x.columns.length && x.columns[col].field.trim() !== ''
      return setColumnField(taken ? insertColumn(x, col) : x, m, col, text)
    })
  }

  const makeJoin = async (from: JoinTarget, to: JoinTarget) => {
    if (from.field === '*' || to.field === '*' || same(from.source, to.source)) return
    if (!joinFieldsCompatible(modelNow(), from.source, from.field, to.source, to.field)) {
      await confirm(errorDialog(JOIN_TYPE_MISMATCH))
      return
    }
    edit((x) => addJoin(x, { leftTable: from.source, leftField: from.field, rightTable: to.source, rightField: to.field }))
  }

  const deleteJoin = async (j: Join) => {
    const answer = await confirm({ title: APP_TITLE, message: DELETE_JOIN_QUESTION, buttons: YES_NO, kind: 'warning' })
    if (answer !== 'yes') return
    const i = qRef.current.joins.findIndex((x) => sameJoin(x, j))
    if (i !== -1) edit((x) => removeJoin(x, i))
    setSelectedJoin(null)
  }

  const deleteSource = (source: string) => {
    commitEdit()
    edit((x) => removeSource(x, source))
    const rest = { ...positions }
    delete rest[source]
    setPositions(rest)
  }

  const deleteCol = (col: number) => {
    commitEdit()
    edit((x) => deleteColumn(x, col))
    setSelectedCol(null)
  }
  const insertCol = (col: number) => {
    commitEdit()
    edit((x) => insertColumn(x, Math.min(col, x.columns.length)))
  }
  const moveCol = (from: number, to: number) => {
    commitEdit()
    edit((x) => moveColumn(x, from, to))
    setSelectedCol(to)
  }

  const openColumnMenu = (col: number, x: number, y: number) =>
    dispatch({
      type: 'showMenu',
      menu: {
        x,
        y,
        label: 'Column',
        items: [
          { label: 'Insert Columns', onSelect: () => insertCol(col) },
          { label: 'Delete Columns', onSelect: () => deleteCol(col), disabled: col >= qRef.current.columns.length },
        ],
      },
    })

  const openFieldMenu = (source: string, field: string, x: number, y: number) =>
    dispatch({
      type: 'showMenu',
      menu: {
        x,
        y,
        label: `${source}.${field}`,
        items: [
          { label: 'Add to Grid', onSelect: () => addField(source, field) },
          {
            label: 'Join to Field…',
            disabled: field === '*' || qRef.current.sources.length < 2,
            onSelect: () => setJoining({ source, field }),
          },
        ],
      },
    })

  const { ghost, fieldProps } = useFieldDrag((fromTable, fromField, toTable, toField) => {
    if (toTable === GRID_DROP) dropOnColumn(fromTable, fromField, Number(toField))
    else void makeJoin({ source: fromTable, field: fromField }, { source: toTable, field: toField })
  })

  // ---- saving and switching views ----

  const askName = () => new Promise<string | null>((resolve) => setSaveAs({ initial: latest.current.name, resolve }))

  /** Saves the query. Resolves true only when it was saved (or there was nothing to save). */
  async function save(): Promise<boolean> {
    if (saving.current) return false
    saving.current = true
    try {
      if (!flushPending()) return false
      const current = latest.current.name
      const isNew = latest.current.isNewDoc || !savedQuery(latest.current.ws.model, current)
      if (!dirty.current && !isNew) return true
      if (isNew) {
        const chosen = await askName()
        if (chosen === null) return false
        const r = await run((ws) => saveQuery(ws, { ...qRef.current, name: chosen }))
        if (!r.ok) return false
        dirty.current = false
        qRef.current = { ...qRef.current, name: chosen }
        setQ(qRef.current)
        dispatch({ type: 'setDraft', id: doc.id, draft: undefined, name: chosen })
        return true
      }
      const r = await run((ws) => saveQuery(ws, { ...qRef.current, name: current }, current))
      if (!r.ok) return false
      dirty.current = false
      dispatch({ type: 'setDraft', id: doc.id, draft: undefined })
      return true
    } finally {
      saving.current = false
    }
  }

  /**
   * Before leaving Design view the typed cell is committed, so the draft the next view reads is
   * complete. Datasheet view runs the query first and is refused on an error or Cancel.
   */
  async function canSwitchView(view: DocView): Promise<boolean> {
    if (view === 'design') return true
    if (!flushPending()) return false
    if (view !== 'datasheet') return true
    const r = await runner.start(qRef.current)
    if (r.status !== 'ok') return false
    runner.hand(doc.id, r.outcome)
    return true
  }

  async function switchView(view: DocView) {
    if (view === 'design') return
    if (!(await canSwitchView(view))) return
    dispatch({ type: 'setView', id: doc.id, view })
  }

  /** Run: shows the results in Datasheet view. */
  const onRun = () => void switchView('datasheet')

  const openViewMenu = () => {
    const r = (document.activeElement as HTMLElement | null)?.getBoundingClientRect()
    const items: MenuItem[] = VIEW_LABELS.map(([v, label]) => ({ label, onSelect: () => void switchView(v) }))
    dispatch({ type: 'showMenu', menu: { x: r?.left ?? 0, y: r?.bottom ?? 0, items, label: 'View' } })
  }

  // Leaving the document (another tab, closing it) first puts the cell being typed into the draft.
  useDocHandlers(doc.id, { onSave: save, canSwitchView, commit: flushPending })

  useRibbonGroups(doc.id, [
    {
      id: 'results',
      label: 'Results',
      tab: 'Query Design',
      commands: [
        { id: 'view', label: 'View', icon: <ViewIcon width={24} height={24} />, onClick: openViewMenu },
        { id: 'run', label: 'Run', icon: <QueryIcon width={24} height={24} />, onClick: onRun },
      ],
    },
    {
      id: 'setup',
      label: 'Query Setup',
      tab: 'Query Design',
      commands: [
        { id: 'showTable', label: 'Show Table', icon: <TableIcon width={24} height={24} />, onClick: () => setShowTable(true) },
        { id: 'insertColumns', label: 'Insert Columns', onClick: () => insertCol(selectedCol ?? 0) },
        {
          id: 'deleteColumns',
          label: 'Delete Columns',
          disabled: selectedCol === null || selectedCol >= q.columns.length,
          onClick: () => {
            if (selectedCol !== null) deleteCol(selectedCol)
          },
        },
      ],
    },
    {
      id: 'showHide',
      label: 'Show/Hide',
      tab: 'Query Design',
      commands: [
        {
          id: 'totals',
          label: 'Totals',
          pressed: q.totals,
          onClick: () => {
            commitEdit()
            edit((x) => setTotalsRow(x, !x.totals))
          },
        },
      ],
    },
  ])

  // ---- top pane: boxes and lines ----

  const boxes = useMemo(() => sourceBoxes(q, model), [q, model])
  const [moving, setMoving] = useState<{ source: string; pos: Point } | null>(null)
  const posOf = (source: string, i: number): Point =>
    moving?.source === source ? moving.pos : (positions[source] ?? { x: MARGIN + i * (BOX_WIDTH + GAP), y: MARGIN })
  const rects = new Map<string, Rect>()
  boxes.forEach((b, i) => {
    const p = posOf(b.name, i)
    rects.set(b.name.toLowerCase(), { ...p, width: BOX_WIDTH, height: HEADER_HEIGHT + b.fields.length * ROW_HEIGHT + BOX_PADDING })
  })
  const boxOf = (s: string) => boxes.find((b) => same(b.name, s))

  const stopBoxDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopBoxDrag.current?.(), [])

  const startBoxDrag = (source: string, i: number, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    stopBoxDrag.current?.()
    ;(e.currentTarget.closest('.qd-box') as HTMLElement | null)?.focus()
    const origin = posOf(source, i)
    const sx = e.clientX
    const sy = e.clientY
    let last: Point | null = null
    const move = (ev: PointerEvent) => {
      last = { x: Math.max(0, origin.x + ev.clientX - sx), y: Math.max(0, origin.y + ev.clientY - sy) }
      setMoving({ source, pos: last })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stopBoxDrag.current = null
      if (last) setPositions({ ...(layouts.get(doc.id) ?? positions), [source]: last })
      setMoving(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    stopBoxDrag.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }

  const onBoxKeyDown = (source: string, i: number, e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Delete') {
      e.preventDefault()
      deleteSource(source)
      return
    }
    const step = e.shiftKey ? 1 : KEY_STEP
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const p = posOf(source, i)
    setPositions({ ...positions, [source]: { x: Math.max(0, p.x + d[0]), y: Math.max(0, p.y + d[1]) } })
  }

  const onFieldKeyDown = (source: string, field: string, e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      addField(source, field)
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      e.stopPropagation()
      const r = e.currentTarget.getBoundingClientRect()
      openFieldMenu(source, field, r.right, r.top)
    }
  }

  const onFieldContextMenu = (source: string, field: string, e: MouseEvent) => {
    e.preventDefault()
    openFieldMenu(source, field, e.clientX, e.clientY)
  }

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!isActive) return
    // Keys inside the view's own dialogs (Show Table, Join Properties, Save As) are theirs.
    if ((e.target as Element).closest('[role="dialog"]')) return
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
      e.preventDefault()
      onRun()
    }
  }

  let width = 0
  let height = 0
  for (const r of rects.values()) {
    width = Math.max(width, r.x + r.width + 80)
    height = Math.max(height, r.y + r.height + 40)
  }

  const joinTargets = (from: JoinTarget): JoinTarget[] =>
    boxes.filter((b) => !same(b.name, from.source)).flatMap((b) => b.fields.filter((f) => f !== '*').map((f) => ({ source: b.name, field: f })))

  const queryChoices = querySourceChoices(model, name).sort(byName)
  const tableChoices = model.tables.map((t) => t.name).sort(byName)

  return (
    <div
      data-testid="doc-body"
      data-doc-kind="query"
      data-doc-view="design"
      className="query-design"
      aria-keyshortcuts="Control+Enter Control+S"
      onKeyDown={onRootKeyDown}
    >
      <div
        className="qd-top"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget || (e.target as Element).classList.contains('qd-canvas')) setSelectedJoin(null)
        }}
      >
        <div className="qd-canvas" style={{ width, height }}>
          <svg className="rel-lines" width={width} height={height} aria-label="Join lines">
            {q.joins.map((j) => {
              const a = rects.get(j.leftTable.toLowerCase())
              const b = rects.get(j.rightTable.toLowerCase())
              const ai = boxOf(j.leftTable)?.fields.findIndex((f) => same(f, j.leftField)) ?? -1
              const bi = boxOf(j.rightTable)?.fields.findIndex((f) => same(f, j.rightField)) ?? -1
              if (!a || !b) return null
              const pts = lineBetween(a, Math.max(0, ai), b, Math.max(0, bi))
              const path = pts.map((p) => `${p.x},${p.y}`).join(' ')
              const isSel = selectedJoin !== null && sameJoin(selectedJoin, j)
              return (
                <g
                  key={joinLabel(j)}
                  className={`rel-line${isSel ? ' selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-label={joinLabel(j)}
                  aria-pressed={isSel}
                  aria-keyshortcuts="Delete"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    setSelectedJoin(j)
                  }}
                  onClick={(e) => {
                    setSelectedJoin(j)
                    e.currentTarget.focus()
                  }}
                  onFocus={() => setSelectedJoin(j)}
                  onDoubleClick={() => void deleteJoin(j)}
                  onKeyDown={(e) => {
                    if (e.key === 'Delete') {
                      e.preventDefault()
                      e.stopPropagation()
                      void deleteJoin(j)
                    }
                  }}
                >
                  <polyline className="rel-line-hit" points={path} />
                  <polyline className="rel-line-stroke" points={path} />
                </g>
              )
            })}
          </svg>

          {boxes.map((b, i) => {
            const rect = rects.get(b.name.toLowerCase())!
            return (
              <div
                key={b.name}
                className="rel-box qd-box"
                role="group"
                aria-label={b.name}
                aria-keyshortcuts="Delete ArrowLeft ArrowRight ArrowUp ArrowDown"
                tabIndex={0}
                style={{ left: rect.x, top: rect.y, width: rect.width }}
                onKeyDown={(e) => onBoxKeyDown(b.name, i, e)}
              >
                <div className="rel-box-title" onPointerDown={(e) => startBoxDrag(b.name, i, e)}>
                  {b.name}
                </div>
                <ul className="rel-box-fields" aria-label={`${b.name} fields`}>
                  {b.fields.map((f) => (
                    <li
                      key={f}
                      className="rel-field"
                      tabIndex={0}
                      aria-keyshortcuts="Enter Shift+F10"
                      {...fieldProps(b.name, f)}
                      onDoubleClick={() => addField(b.name, f)}
                      onKeyDown={(e) => onFieldKeyDown(b.name, f, e)}
                      onContextMenu={(e) => onFieldContextMenu(b.name, f, e)}
                    >
                      <span className="rel-key">
                        {b.keys.includes(f) && (
                          <span role="img" aria-label="Primary key">
                            <KeyIcon />
                          </span>
                        )}
                      </span>
                      <span className="rel-field-name">{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </div>

      <div className="qd-bottom">
        <QueryGrid
          q={q}
          model={model}
          editing={editing}
          onType={(col, row, text) => setEditing({ col, row, text })}
          onCommit={() => void commitEdit()}
          onCancelEdit={() => setEditing(null)}
          edit={edit}
          onChooseField={(col, text) => {
            setEditing(null)
            const m = modelNow()
            edit((x) => setColumnField(x, m, col, text))
          }}
          selectedCol={selectedCol}
          onSelectCol={setSelectedCol}
          onDeleteColumn={deleteCol}
          onInsertColumn={insertCol}
          onMoveColumn={moveCol}
          onColumnMenu={openColumnMenu}
        />
      </div>

      {ghost && (
        <div className="rel-drag-ghost" data-testid="drag-ghost" style={{ left: ghost.x + 12, top: ghost.y + 8 }}>
          {ghost.field}
        </div>
      )}
      {showTable && (
        <ShowTableDialog tables={tableChoices} queries={queryChoices} onAdd={addSources} onClose={() => setShowTable(false)} />
      )}
      {joining && (
        <JoinDialog
          from={joining}
          targets={joinTargets(joining)}
          onOk={(to) => {
            const from = joining
            setJoining(null)
            void makeJoin(from, to)
          }}
          onCancel={() => setJoining(null)}
        />
      )}
      {saveAs && (
        <SaveAsDialog
          label="Query Name"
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
