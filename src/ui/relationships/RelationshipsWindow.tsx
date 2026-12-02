// The Relationships window (Task 11). Tables shown are those with a box position in
// ws.layout.relationships (tables in a relationship get default positions, see withDefaultLayout);
// a line is drawn for every relationship whose two tables are shown.
// Boxes can be dragged by their title (or moved with the arrow keys); dragging a field onto a
// field of another box, or Enter on a field, opens Edit Relationships. A line is selected by
// clicking it; Delete removes it (after the Access question), double-click or Enter edits it.
// Every workspace change goes through useApp().run; nothing here mutates the workspace.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { DatabaseModel, Relationship } from '../../model/types'
import { APP_TITLE, useApp } from '../../app/store'
import { KeyIcon, RelationshipsIcon, TableIcon } from '../icons'
import type { ViewProps } from '../Shell'
import { useIsActiveDoc, useRibbonGroups } from '../viewHost'
import {
  addRelationship,
  deleteRelationship,
  editRelationship,
  isUniqueField,
  moveTableBox,
  relationshipKind,
} from '../../workspace/relationships'
import type { Op } from '../../app/state'
import type { Workspace } from '../../workspace/types'
import { EditRelationshipsDialog, type RelationshipDraft } from './EditRelationshipsDialog'
import { BOX_WIDTH, boxRect, kindSymbols, lineBetween, type Point, type Rect } from './geometry'
import { ShowTableDialog } from './ShowTableDialog'
import { useFieldDrag } from './useFieldDrag'
import './relationships.css'

export const DELETE_RELATIONSHIP_QUESTION =
  'Are you sure you want to permanently delete the selected relationship from your database?'

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
/** Gap between boxes placed by Show Table, and the margin of the first one. */
const GAP = 40
const MARGIN = 20
/** Arrow keys move a focused box by this much (1px with Shift). */
const KEY_STEP = 10

/** Tables shown in the window, in the order they were added. */
function shownTables(ws: Workspace): string[] {
  return Object.keys(ws.layout.relationships).filter((n) => ws.model.tables.some((t) => t.name === n))
}

/** Puts any of `tables` not yet shown to the right of the boxes already there. */
function placeTables(ws: Workspace, tables: string[]): Workspace {
  let next = ws
  for (const name of tables) {
    if (next.layout.relationships[name]) continue
    const shown = shownTables(next)
    const right = Math.max(MARGIN - GAP, ...shown.map((n) => next.layout.relationships[n].x + BOX_WIDTH))
    next = moveTableBox(next, name, { x: right + GAP, y: MARGIN })
  }
  return next
}

/** Tables that take part in a relationship, in the order they first appear in one. */
function relatedTables(ws: Workspace): string[] {
  const names: string[] = []
  for (const r of ws.model.relationships)
    for (const n of [r.oneTable, r.manyTable])
      if (!names.includes(n) && ws.model.tables.some((t) => t.name === n)) names.push(n)
  return names
}

/**
 * The workspace as the window shows it. When none of the tables in a relationship has a box
 * position yet (a workspace whose window was never laid out), they are placed left to right, so
 * existing relationships are visible as soon as the window opens. Pure and deterministic: the
 * positions are the same on every render, and the first change made in the window saves them.
 */
function withDefaultLayout(ws: Workspace): Workspace {
  const related = relatedTables(ws)
  if (related.length === 0 || related.some((n) => ws.layout.relationships[n])) return ws
  return placeTables(ws, related)
}

/**
 * Which way round a dropped pair goes: the side whose field is a primary key or unique is the
 * "one" side; when neither (or both) is, the dragged-from side is, as in Access.
 */
function orient(model: DatabaseModel, fromTable: string, fromField: string, toTable: string, toField: string): RelationshipDraft {
  const toFirst = isUniqueField(model, toTable, toField) && !isUniqueField(model, fromTable, fromField)
  const [oneTable, oneField, manyTable, manyField] = toFirst
    ? [toTable, toField, fromTable, fromField]
    : [fromTable, fromField, toTable, toField]
  return { oneTable, oneField, manyTable, manyField, enforceIntegrity: false, cascadeUpdate: false, cascadeDelete: false }
}

const relLabel = (r: Relationship) => `Relationship between ${r.oneTable}.${r.oneField} and ${r.manyTable}.${r.manyField}`

type Editing = { draft: RelationshipDraft; id?: string }

export function RelationshipsWindow({ doc }: ViewProps) {
  const { state, run, confirm } = useApp()
  const isActive = useIsActiveDoc(doc.id)
  const ws = useMemo(() => withDefaultLayout(state.ws), [state.ws])
  const model = ws.model
  const shown = shownTables(ws)
  // Every change made here starts from the laid-out workspace, so default positions are saved.
  const runHere = (op: Op) => run((w) => op(withDefaultLayout(w)))

  // A window with nothing to show opens Show Table when it opens (it is the active document then).
  const [showTable, setShowTable] = useState(() => isActive && shown.length === 0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [moving, setMoving] = useState<{ table: string; pos: Point } | null>(null)

  const posOf = (table: string): Point => (moving?.table === table ? moving.pos : ws.layout.relationships[table])
  const rects = new Map<string, Rect>()
  for (const name of shown) {
    const t = model.tables.find((x) => x.name === name)
    if (t) rects.set(name, boxRect(t, posOf(name)))
  }
  const visible = model.relationships.filter((r) => r.oneTable !== r.manyTable && rects.has(r.oneTable) && rects.has(r.manyTable))
  const selected = visible.find((r) => r.id === selectedId) ?? null

  // ---- actions ----

  const addTables = (tables: string[]) => void runHere((w) => ({ ok: true, value: placeTables(w, tables) }))

  const moveBox = (table: string, pos: Point) =>
    runHere((w) => ({ ok: true, value: moveTableBox(w, table, { x: Math.max(0, Math.round(pos.x)), y: Math.max(0, Math.round(pos.y)) }) }))

  const editExisting = (r: Relationship) => {
    const { id, ...draft } = r
    setEditing({ id, draft })
  }

  const newFromField = (table: string, field: string) => {
    const other = shown.find((n) => n !== table) ?? model.tables.find((t) => t.name !== table)?.name
    if (!other) return
    const fields = model.tables.find((t) => t.name === other)?.fields.map((f) => f.name) ?? []
    setEditing({ draft: orient(model, table, field, other, fields.includes(field) ? field : (fields[0] ?? '')) })
  }

  const submit = async (draft: RelationshipDraft): Promise<boolean> => {
    const id = editing?.id
    const r = id
      ? await runHere((w) => editRelationship(w, id, draft))
      : await runHere(async (w) => {
          const added = await addRelationship(w, draft)
          if (!added.ok) return added
          // A relationship made from the dialog's lists may name a table not shown yet.
          return { ok: true, value: placeTables(added.value.ws, [draft.oneTable, draft.manyTable]) }
        })
    if (r.ok) setEditing(null)
    return r.ok
  }

  const deleteSelected = async () => {
    if (!selected) return
    const id = selected.id
    const answer = await confirm({ title: APP_TITLE, message: DELETE_RELATIONSHIP_QUESTION, buttons: YES_NO, kind: 'warning' })
    if (answer !== 'yes') return
    const r = await runHere((w) => deleteRelationship(w, id))
    if (r.ok) setSelectedId((cur) => (cur === id ? null : cur))
  }

  const { ghost, fieldProps } = useFieldDrag((fromTable, fromField, toTable, toField) => {
    if (fromTable === toTable) return
    setEditing({ draft: orient(model, fromTable, fromField, toTable, toField) })
  })

  useRibbonGroups(doc.id, [
    {
      id: 'relationships',
      label: 'Relationships',
      tab: 'Relationship Design',
      commands: [
        { id: 'showTable', label: 'Show Table', icon: <TableIcon width={24} height={24} />, onClick: () => setShowTable(true) },
        {
          id: 'editRelationships',
          label: 'Edit Relationships',
          icon: <RelationshipsIcon width={24} height={24} />,
          disabled: !selected,
          onClick: () => {
            if (selected) editExisting(selected)
          },
        },
      ],
    },
  ])

  // ---- events ----

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!isActive || (e.target as Element).closest('[role="dialog"]')) return
    if (e.key === 'Delete' && selected) {
      e.preventDefault()
      void deleteSelected()
    }
  }

  // A box drag in progress: removes its window listeners (also on unmount, without committing).
  const stopBoxDrag = useRef<(() => void) | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopBoxDrag.current?.()
    }
  }, [])

  const startBoxDrag = (table: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    stopBoxDrag.current?.()
    ;(e.currentTarget.closest('.rel-box') as HTMLElement | null)?.focus()
    const origin = ws.layout.relationships[table]
    const sx = e.clientX
    const sy = e.clientY
    let last: Point | null = null
    const move = (ev: PointerEvent) => {
      last = { x: Math.max(0, origin.x + ev.clientX - sx), y: Math.max(0, origin.y + ev.clientY - sy) }
      setMoving({ table, pos: last })
    }
    const detach = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stopBoxDrag.current = null
    }
    const stop = () => {
      detach()
      const end = last
      const clear = () => {
        if (mounted.current) setMoving(null)
      }
      if (end) void moveBox(table, end).then(clear)
      else clear()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    stopBoxDrag.current = detach
  }

  const onBoxKeyDown = (table: string, e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    const step = e.shiftKey ? 1 : KEY_STEP
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const p = ws.layout.relationships[table]
    void moveBox(table, { x: p.x + d[0], y: p.y + d[1] })
  }

  const onFieldKeyDown = (table: string, field: string, e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    newFromField(table, field)
  }

  // ---- drawing ----

  let width = 0
  let height = 0
  for (const r of rects.values()) {
    width = Math.max(width, r.x + r.width + 80)
    height = Math.max(height, r.y + r.height + 40)
  }

  return (
    <div
      className="relationships-window"
      data-testid="doc-body"
      data-doc-kind="relationships"
      onKeyDown={onRootKeyDown}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as Element).classList.contains('rel-canvas')) setSelectedId(null)
      }}
    >
      <div className="rel-canvas" style={{ width, height }}>
        <svg className="rel-lines" width={width} height={height} aria-label="Relationship lines">
          {visible.map((r) => {
            const one = rects.get(r.oneTable)!
            const many = rects.get(r.manyTable)!
            const oneIdx = model.tables.find((t) => t.name === r.oneTable)!.fields.findIndex((f) => f.name === r.oneField)
            const manyIdx = model.tables.find((t) => t.name === r.manyTable)!.fields.findIndex((f) => f.name === r.manyField)
            const pts = lineBetween(one, Math.max(0, oneIdx), many, Math.max(0, manyIdx))
            const sym = kindSymbols(r, relationshipKind(model, r))
            const path = pts.map((p) => `${p.x},${p.y}`).join(' ')
            const dirA = Math.sign(pts[1].x - pts[0].x) || 1
            const dirB = Math.sign(pts[2].x - pts[3].x) || 1
            const isSel = r.id === selectedId
            return (
              <g
                key={r.id}
                className={`rel-line${isSel ? ' selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={relLabel(r)}
                aria-pressed={isSel}
                aria-keyshortcuts="Enter Delete"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  setSelectedId(r.id)
                }}
                onClick={(e) => {
                  setSelectedId(r.id)
                  e.currentTarget.focus()
                }}
                onFocus={() => setSelectedId(r.id)}
                onDoubleClick={() => editExisting(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    editExisting(r)
                  }
                }}
              >
                <polyline className="rel-line-hit" points={path} />
                <polyline className="rel-line-stroke" points={path} />
                {sym.one && (
                  <text className="rel-symbol" x={pts[0].x + dirA * 8} y={pts[0].y - 4} textAnchor="middle">
                    {sym.one}
                  </text>
                )}
                {sym.many && (
                  <text className="rel-symbol" x={pts[3].x + dirB * 8} y={pts[3].y - 4} textAnchor="middle">
                    {sym.many}
                  </text>
                )}
              </g>
            )
          })}
        </svg>

        {shown.map((name) => {
          const t = model.tables.find((x) => x.name === name)!
          const rect = rects.get(name)!
          return (
            <div
              key={name}
              className="rel-box"
              role="group"
              aria-label={name}
              aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
              tabIndex={0}
              style={{ left: rect.x, top: rect.y, width: rect.width }}
              onKeyDown={(e) => onBoxKeyDown(name, e)}
            >
              <div className="rel-box-title" onPointerDown={(e) => startBoxDrag(name, e)}>
                {name}
              </div>
              <ul className="rel-box-fields" aria-label={`${name} fields`}>
                {t.fields.map((f) => {
                  const pk = t.primaryKey.includes(f.name)
                  return (
                    <li
                      key={f.name}
                      className="rel-field"
                      tabIndex={0}
                      aria-keyshortcuts="Enter"
                      {...fieldProps(name, f.name)}
                      onKeyDown={(e) => onFieldKeyDown(name, f.name, e)}
                    >
                      <span className="rel-key">
                        {pk && (
                          <span role="img" aria-label="Primary key">
                            <KeyIcon />
                          </span>
                        )}
                      </span>
                      <span className="rel-field-name">{f.name}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>

      {ghost && (
        <div className="rel-drag-ghost" data-testid="drag-ghost" style={{ left: ghost.x + 12, top: ghost.y + 8 }}>
          {ghost.field}
        </div>
      )}

      {showTable && (
        <ShowTableDialog tables={model.tables.map((t) => t.name).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))} onAdd={addTables} onClose={() => setShowTable(false)} />
      )}
      {editing && (
        <EditRelationshipsDialog
          key={editing.id ?? 'new'}
          model={model}
          initial={editing.draft}
          existing={editing.id !== undefined}
          onSubmit={submit}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  )
}
