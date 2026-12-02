// The Edit Relationships box: the two tables and fields, Enforce Referential Integrity with its
// two cascade options, the detected Relationship Type, and Create (new) or OK (existing) / Cancel.
// A failed Create is reported by the caller (an error message box) and the box stays open.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { DatabaseModel, Relationship } from '../../model/types'
import { relationshipKind } from '../../workspace/relationships'
import { kindLabel } from './geometry'

export type RelationshipDraft = Omit<Relationship, 'id'>

export const SAME_TABLE_MESSAGE = 'Choose two different tables.'

interface Props {
  model: DatabaseModel
  initial: RelationshipDraft
  /** Editing an existing relationship: the tables and fields are fixed and the button is OK. */
  existing?: boolean
  /** Resolve true when it was saved (the box then closes). */
  onSubmit: (draft: RelationshipDraft) => Promise<boolean>
  onCancel: () => void
}

const fieldsOf = (model: DatabaseModel, table: string) => model.tables.find((t) => t.name === table)?.fields.map((f) => f.name) ?? []

export function EditRelationshipsDialog({ model, initial, existing = false, onSubmit, onCancel }: Props) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.querySelector<HTMLElement>('select:not(:disabled), input:not(:disabled), button:not(:disabled)')?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const set = (patch: Partial<RelationshipDraft>) => setDraft((d) => ({ ...d, ...patch }))

  // Changing a table picks the field with the other side's field name, else its first field.
  const pickField = (table: string, match: string) => {
    const fields = fieldsOf(model, table)
    return fields.includes(match) ? match : (fields[0] ?? '')
  }

  const kind = relationshipKind(model, draft)
  // The window draws a line only between two different tables, so a table can't relate to itself.
  const sameTable = draft.oneTable === draft.manyTable

  const submit = async () => {
    if (busy || sameTable) return
    setBusy(true)
    const ok = await onSubmit(draft)
    if (!ok) setBusy(false)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('select:not(:disabled), input:not(:disabled), button:not(:disabled)') ?? [])
    if (items.length === 0) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next].focus()
  }

  const tableNames = model.tables.map((t) => t.name)
  const select = (label: string, value: string, options: string[], onChange: (v: string) => void) => (
    <select aria-label={label} value={value} disabled={existing} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  )

  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog edit-relationships" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Edit Relationships
        </div>
        <div className="edit-rel-body">
          <div className="edit-rel-grid">
            <span className="edit-rel-heading" aria-hidden="true">
              Table/Query:
            </span>
            <span className="edit-rel-heading" aria-hidden="true">
              Related Table/Query:
            </span>
            {select('Table/Query', draft.oneTable, tableNames, (t) => set({ oneTable: t, oneField: pickField(t, draft.manyField) }))}
            {select('Related Table/Query', draft.manyTable, tableNames, (t) =>
              set({ manyTable: t, manyField: pickField(t, draft.oneField) }),
            )}
            {select('Table/Query field', draft.oneField, fieldsOf(model, draft.oneTable), (f) => set({ oneField: f }))}
            {select('Related Table/Query field', draft.manyField, fieldsOf(model, draft.manyTable), (f) => set({ manyField: f }))}
          </div>
          <label className="edit-rel-check">
            <input
              type="checkbox"
              checked={draft.enforceIntegrity}
              onChange={(e) =>
                set(e.target.checked ? { enforceIntegrity: true } : { enforceIntegrity: false, cascadeUpdate: false, cascadeDelete: false })
              }
            />
            Enforce Referential Integrity
          </label>
          <label className="edit-rel-check edit-rel-cascade">
            <input
              type="checkbox"
              checked={draft.cascadeUpdate}
              disabled={!draft.enforceIntegrity}
              onChange={(e) => set({ cascadeUpdate: e.target.checked })}
            />
            Cascade Update Related Fields
          </label>
          <label className="edit-rel-check edit-rel-cascade">
            <input
              type="checkbox"
              checked={draft.cascadeDelete}
              disabled={!draft.enforceIntegrity}
              onChange={(e) => set({ cascadeDelete: e.target.checked })}
            />
            Cascade Delete Related Records
          </label>
          {sameTable && (
            <p className="edit-rel-problem" role="status">
              {SAME_TABLE_MESSAGE}
            </p>
          )}
          <div className="edit-rel-type">
            <span>Relationship Type:</span> <span className="edit-rel-kind">{kindLabel(kind)}</span>
          </div>
        </div>
        <div className="dialog-buttons">
          <button type="button" onClick={() => void submit()} disabled={sameTable}>
            {existing ? 'OK' : 'Create'}
          </button>
          <button type="button" onClick={() => !busy && onCancel()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
