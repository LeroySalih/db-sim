// The Field Properties sheet of Table Design view: the properties of the current field, by data
// type, on a General tab, plus a Lookup tab (a Combo Box with a Value List row source).
//
// The sheet never changes the field it is given: every edit builds a copy and passes it to
// `onChange`, TableDesign's single change path. Text properties are edited locally and committed
// when the control is left (or on Enter); drop-downs commit at once. A Validation Rule is checked
// before it is committed; one that cannot be used is reported and stays editable, uncommitted.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { errorDialog, useApp } from '../../app/store'
import { AccessDb } from '../../engine/database'
import type { DataType, Field, Indexed, NumberSize } from '../../model/types'
import { validationRuleProblem } from '../../validation/value'
import { useIsActiveDoc } from '../viewHost'

type PropKey = 'fieldSize' | 'format' | 'inputMask' | 'defaultValue' | 'validationRule' | 'validationText' | 'required' | 'indexed'

/** The properties each data type has, in the order they are listed. */
export const PROPERTIES: Record<DataType, PropKey[]> = {
  ShortText: ['fieldSize', 'format', 'inputMask', 'defaultValue', 'validationRule', 'validationText', 'required', 'indexed'],
  LongText: ['format', 'defaultValue', 'validationRule', 'validationText', 'required'],
  Number: ['fieldSize', 'format', 'defaultValue', 'validationRule', 'validationText', 'required', 'indexed'],
  Currency: ['format', 'defaultValue', 'validationRule', 'validationText', 'required', 'indexed'],
  DateTime: ['format', 'inputMask', 'defaultValue', 'validationRule', 'validationText', 'required', 'indexed'],
  YesNo: ['format', 'defaultValue'],
  AutoNumber: ['format', 'indexed'],
}

const LABELS: Record<PropKey, string> = {
  fieldSize: 'Field Size',
  format: 'Format',
  inputMask: 'Input Mask',
  defaultValue: 'Default Value',
  validationRule: 'Validation Rule',
  validationText: 'Validation Text',
  required: 'Required',
  indexed: 'Indexed',
}

/** Named formats (the ones src/format/display.ts understands); other types take free text. */
export const FORMATS: Partial<Record<DataType, string[]>> = {
  Number: ['General Number', 'Fixed', 'Standard', 'Percent', 'Currency'],
  Currency: ['Currency', 'Fixed', 'Standard', 'Percent', 'General Number'],
  DateTime: ['General Date', 'Long Date', 'Medium Date', 'Short Date', 'Long Time', 'Medium Time', 'Short Time'],
  YesNo: ['Yes/No', 'True/False', 'On/Off'],
}

const NUMBER_SIZES: [NumberSize, string][] = [
  ['Byte', 'Byte'],
  ['Integer', 'Integer'],
  ['LongInteger', 'Long Integer'],
  ['Single', 'Single'],
  ['Double', 'Double'],
]
const INDEXED: [Indexed, string][] = [
  ['No', 'No'],
  ['YesDuplicates', 'Yes (Duplicates OK)'],
  ['YesNoDuplicates', 'Yes (No Duplicates)'],
]

const DEFAULT_TEXT_SIZE = 255
const DEFAULT_NUMBER_SIZE: NumberSize = 'LongInteger'
/** Types that can have a Combo Box lookup. */
const LOOKUP_TYPES: DataType[] = ['ShortText', 'Number']

/**
 * The field after its Data Type changes: properties that don't apply to the new type are dropped,
 * the rest are kept. Sizes belong to a type, and a format is kept only if it still makes sense.
 */
export function retypeField(field: Field, type: DataType): Field {
  if (field.type === type) return field
  const keep = PROPERTIES[type]
  const next: Field = { name: field.name, type }
  const out = next as unknown as Record<string, unknown>
  const from = field as unknown as Record<string, unknown>
  for (const key of keep) {
    if (key === 'fieldSize' || key === 'format') continue
    if (from[key] !== undefined) out[key] = from[key]
  }
  if (keep.includes('format') && field.format !== undefined) {
    const named = FORMATS[type]
    if (named ? named.includes(field.format) : FORMATS[field.type] === undefined) next.format = field.format
  }
  if (field.lookupValues && LOOKUP_TYPES.includes(type)) next.lookupValues = field.lookupValues
  return next
}

// ---- the lookup row source ----------------------------------------------------------------------

/** `"a";"b";"c"` (quotes optional, `;` separated, a quoted item may contain `;`) to its items. */
export function parseRowSource(text: string): string[] {
  const items: string[] = []
  let cur = ''
  let quoted = false
  const push = () => {
    const v = cur.trim()
    if (v !== '') items.push(v)
    cur = ''
  }
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    else if (ch === ';' && !quoted) push()
    else cur += ch
  }
  push()
  return items
}

export const formatRowSource = (values: string[]): string => values.map((v) => `"${v}"`).join(';')

// ---- component ----------------------------------------------------------------------------------

export interface FieldPropertySheetProps {
  /** The current row's field, or null on a blank row. */
  field: Field | null
  /** Replaces the current row's field. */
  onChange: (field: Field) => void
  /** The Table Design document this sheet belongs to (it only asks questions while it is active). */
  docId: string
  /** Gives the host a function that commits any text typed but not yet committed (false: refused). */
  registerFlush?: (flush: (() => Promise<boolean> | boolean) | null) => void
  /**
   * The field is the table's only primary-key field: Indexed shows Yes (No Duplicates) and can't be
   * changed, as in Access. (A composite key's fields show their own setting.)
   */
  soleKey?: boolean
}

type Tab = 'general' | 'lookup'
const TABS: [Tab, string][] = [
  ['general', 'General'],
  ['lookup', 'Lookup'],
]

export function PropertySheet({ field, onChange, docId, registerFlush, soleKey }: FieldPropertySheetProps) {
  const [tab, setTab] = useState<Tab>('general')
  const base = useId()
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ general: null, lookup: null })
  if (!field) return null

  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([t]) => t === tab)
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    setTab(TABS[to][0])
    tabRefs.current[TABS[to][0]]?.focus()
  }

  return (
    <div className="ps">
      <div role="tablist" className="ps-tabs" onKeyDown={onTabKey}>
        {TABS.map(([t, label]) => (
          <button
            key={t}
            ref={(el) => {
              tabRefs.current[t] = el
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`${base}-panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className={`ps-tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel-${tab}`} aria-labelledby={`${base}-tab-${tab}`} className="ps-panel">
        {/* Keyed by field name: text typed but not committed belongs to its field. */}
        <Panel
          key={`${field.name}/${tab}`}
          tab={tab}
          field={field}
          onChange={onChange}
          docId={docId}
          registerFlush={registerFlush}
          soleKey={soleKey}
        />
      </div>
    </div>
  )
}

function Panel({ tab, field, onChange, docId, registerFlush, soleKey }: FieldPropertySheetProps & { field: Field; tab: Tab }) {
  const { state, confirm } = useApp()
  const isActive = useIsActiveDoc(docId)
  const ids = useId()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const editsRef = useRef(edits)
  editsRef.current = edits
  const fieldRef = useRef(field)
  fieldRef.current = field
  const modelRef = useRef(state.ws.model)
  modelRef.current = state.ws.model
  const activeRef = useRef(isActive)
  activeRef.current = isActive
  /** A rule text that was refused, so leaving the control again doesn't repeat the message. */
  const refused = useRef<string | null>(null)

  /** Applies a change to a copy of the latest field. */
  const apply = (change: (f: Field) => void) => {
    const next: Field = { ...fieldRef.current }
    change(next)
    fieldRef.current = next // several changes in a row (a flush) build on each other
    onChange(next)
  }
  const endEdit = (key: string) =>
    setEdits((e) => {
      const { [key]: _gone, ...rest } = e
      return rest
    })
  const edit = (key: string, text: string) => setEdits((e) => ({ ...e, [key]: text }))
  const shown = (key: string, committed: string) => edits[key] ?? committed

  const setText = (key: 'format' | 'inputMask' | 'defaultValue' | 'validationText', text: string) => {
    endEdit(key)
    if (text === (fieldRef.current[key] ?? '')) return
    apply((f) => {
      if (text === '') delete f[key]
      else f[key] = text
    })
  }

  const setSize = (text: string) => {
    endEdit('fieldSize')
    const n = Math.floor(Number(text))
    if (text.trim() === '' || !Number.isFinite(n)) return // not a size: the old one stays
    const size = Math.min(DEFAULT_TEXT_SIZE, Math.max(1, n))
    apply((f) => {
      if (size === DEFAULT_TEXT_SIZE) delete f.fieldSize
      else f.fieldSize = size
    })
  }

  /** Checks and commits a rule. Resolves false when it was refused (`force`: even if hidden or already refused). */
  const setRule = async (text: string, force = false): Promise<boolean> => {
    const rule = text.trim()
    if (rule === (fieldRef.current.validationRule ?? '')) {
      endEdit('validationRule')
      return true
    }
    if (rule !== '') {
      if (!force && (!activeRef.current || refused.current === rule)) return false
      const db = await AccessDb.create(modelRef.current, {})
      let problem: string | null
      try {
        problem = validationRuleProblem(db, { ...fieldRef.current, validationRule: rule })
      } finally {
        db.close()
      }
      if (problem !== null) {
        refused.current = rule
        await confirm(errorDialog(`This validation rule can't be used: ${problem}`))
        return false
      }
    }
    refused.current = null
    endEdit('validationRule')
    apply((f) => {
      if (rule === '') delete f.validationRule
      else f.validationRule = rule
    })
    return true
  }

  const setRowSource = (text: string) => {
    endEdit('rowSource')
    const values = parseRowSource(text)
    if (JSON.stringify(values) === JSON.stringify(fieldRef.current.lookupValues ?? [])) return
    apply((f) => {
      f.lookupValues = values
    })
  }

  /** Commits everything typed but not yet committed, before the table is saved. */
  const flush = (): Promise<boolean> | boolean => (Object.keys(editsRef.current).length === 0 ? true : flushEdits())
  const flushEdits = async (): Promise<boolean> => {
    for (const [key, text] of Object.entries(editsRef.current)) {
      if (key === 'validationRule') {
        if (!(await setRule(text, true))) return false
      } else if (key === 'fieldSize') setSize(text)
      else if (key === 'rowSource') setRowSource(text)
      else setText(key as 'format' | 'inputMask' | 'defaultValue' | 'validationText', text)
    }
    return true
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => {
    registerFlush?.(() => flushRef.current())
    return () => registerFlush?.(null)
  }, [registerFlush])

  // ---- controls ----

  const row = (key: string, label: string, control: (id: string) => ReactNode) => {
    const id = `${ids}-${key}`
    return (
      <div className="ps-row" key={key}>
        <label htmlFor={id} className="ps-label">
          {label}
        </label>
        <div className="ps-control">{control(id)}</div>
      </div>
    )
  }

  const textInput = (key: string, id: string, committed: string, commit: (text: string) => unknown, type = 'text') => (
    <input
      id={id}
      type={type}
      className="ps-input"
      value={shown(key, committed)}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => {
        if (key === 'validationRule') refused.current = null
        edit(key, e.target.value)
      }}
      onBlur={(e) => void commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          void commit(e.currentTarget.value)
        } else if (e.key === 'Escape' && edits[key] !== undefined) {
          e.preventDefault()
          e.stopPropagation()
          refused.current = null
          endEdit(key)
        }
      }}
    />
  )

  const select = (id: string, value: string, options: [string, string][], onPick: (value: string) => void, disabled = false) => (
    <select id={id} className="ps-select" value={value} disabled={disabled} onChange={(e) => onPick(e.target.value)}>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  )

  const property = (key: PropKey) => {
    const label = LABELS[key]
    switch (key) {
      case 'fieldSize':
        return field.type === 'Number'
          ? row(key, label, (id) =>
              select(id, typeof field.fieldSize === 'string' ? field.fieldSize : DEFAULT_NUMBER_SIZE, NUMBER_SIZES, (v) =>
                apply((f) => {
                  if (v === DEFAULT_NUMBER_SIZE) delete f.fieldSize
                  else f.fieldSize = v as NumberSize
                }),
              ),
            )
          : row(key, label, (id) => (
              <input
                id={id}
                type="number"
                min={1}
                max={DEFAULT_TEXT_SIZE}
                className="ps-input"
                value={shown(key, String(typeof field.fieldSize === 'number' ? field.fieldSize : DEFAULT_TEXT_SIZE))}
                onChange={(e) => edit(key, e.target.value)}
                onBlur={(e) => setSize(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    setSize(e.currentTarget.value)
                  }
                }}
              />
            ))
      case 'format': {
        const named = FORMATS[field.type]
        if (!named) return row(key, label, (id) => textInput(key, id, field.format ?? '', (t) => setText('format', t)))
        const options: [string, string][] = ['', ...(field.format && !named.includes(field.format) ? [field.format] : []), ...named].map((n) => [n, n])
        return row(key, label, (id) =>
          select(id, field.format ?? '', options, (v) =>
            apply((f) => {
              if (v === '') delete f.format
              else f.format = v
            }),
          ),
        )
      }
      case 'inputMask':
      case 'defaultValue':
      case 'validationText':
        return row(key, label, (id) => textInput(key, id, field[key] ?? '', (t) => setText(key, t)))
      case 'validationRule':
        return row(key, label, (id) => textInput(key, id, field.validationRule ?? '', setRule))
      case 'required':
        return row(key, label, (id) =>
          select(id, field.required ? 'Yes' : 'No', [['Yes', 'Yes'], ['No', 'No']], (v) =>
            apply((f) => {
              if (v === 'Yes') f.required = true
              else delete f.required
            }),
          ),
        )
      case 'indexed':
        return row(key, label, (id) =>
          select(
            id,
            soleKey ? 'YesNoDuplicates' : (field.indexed ?? 'No'),
            INDEXED,
            (v) =>
              apply((f) => {
                if (v === 'No') delete f.indexed
                else f.indexed = v as Indexed
              }),
            soleKey,
          ),
        )
    }
  }

  if (tab === 'general') return <>{PROPERTIES[field.type].map(property)}</>

  // Lookup tab
  const canLookup = LOOKUP_TYPES.includes(field.type)
  const combo = field.lookupValues !== undefined
  return (
    <>
      {row('displayControl', 'Display Control', (id) =>
        select(
          id,
          combo ? 'Combo Box' : 'Text Box',
          canLookup ? [['Text Box', 'Text Box'], ['Combo Box', 'Combo Box']] : [['Text Box', 'Text Box']],
          (v) =>
            apply((f) => {
              if (v === 'Combo Box') f.lookupValues = f.lookupValues ?? []
              else delete f.lookupValues
            }),
        ),
      )}
      {combo && row('rowSourceType', 'Row Source Type', (id) => select(id, 'Value List', [['Value List', 'Value List']], () => {}))}
      {combo &&
        row('rowSource', 'Row Source', (id) =>
          textInput('rowSource', id, formatRowSource(field.lookupValues ?? []), setRowSource),
        )}
    </>
  )
}
