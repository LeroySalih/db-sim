// The Property Sheet of Form Design view (Plan 4 Task 6). What it shows follows the selection:
// - the form (nothing selected, or the form selector): Record Source, Default View;
// - a section (its bar): Height;
// - one control: Name, Caption (labels), Control Source, Format, Font Bold/Italic/Size, Text
//   Align, Row Source (combo boxes), and a warning when its field is not in the Record Source;
// - several controls: the font properties, applied to all of them.
//
// The sheet never changes the form it is given: every change goes through the pure edits of
// src/forms/edit.ts and is passed to `onChange` (FormDesign's single change path). Text
// properties are edited locally and committed when the box is left or on Enter; drop-downs commit
// at once. A Name or Control Source that can't be used is reported and stays typed, uncommitted.
// `registerFlush` gives FormDesign a function that commits what is typed (before Save, a view
// switch, leaving the document).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { errorDialog, useApp } from '../../app/store'
import { parseExpression } from '../../dialect/parser'
import { INVALID_SYNTAX } from '../../exprs/evaluate'
import { findControl, setControl, setControlStyle, setDefaultView, setRecordSource, setSectionHeight } from '../../forms/edit'
import type { ControlStyle, FormControl, FormDef } from '../../model/types'
import { missingSourceMessage } from '../../workspace/forms'
import { FORMATS, formatRowSource, parseRowSource } from '../design/PropertySheet'
import { useIsActiveDoc } from '../viewHost'
import '../design/design.css'
import { SECTION_LABELS, type DesignSelection } from './ControlCanvas'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const NO_RECORD_SOURCE = 'Choose a Record Source first.'
export const unknownFieldMessage = (field: string, source: string) => `The Record Source '${source}' has no field named '${field}'.`
export const duplicateControlMessage = (name: string) => `There is already a control named '${name}' on this form.`
export const BLANK_CONTROL_NAME = 'A control must have a name.'
/** The warning for a bound control whose field the Record Source lacks (Task 1's formSourceProblem wording). */
export const missingFieldWarning = (c: FormControl, source: string) => `The field '${c.source}' used by the control '${c.name}' is not in '${source}'.`

const KIND_LABELS: Record<FormControl['kind'], string> = { label: 'Label', textbox: 'Text Box', checkbox: 'Check Box', combobox: 'Combo Box' }
const ALIGNS: [string, string][] = [
  ['', 'General'],
  ['left', 'Left'],
  ['center', 'Center'],
  ['right', 'Right'],
]
const YES_NO: [string, string][] = [
  ['no', 'No'],
  ['yes', 'Yes'],
]
const VIEWS: [FormDef['defaultView'], string][] = [
  ['single', 'Single Form'],
  ['continuous', 'Continuous Forms'],
]
/** Every named format (src/format/display.ts understands these), each once. */
const ALL_FORMATS = [...new Set(Object.values(FORMATS).flat())]

const lower = (s: string) => s.toLowerCase()

export interface ControlPropsProps {
  docId: string
  /** The form as it is now (what renders). */
  def: FormDef
  /** The latest form, for commits that run after an await. */
  getDef: () => FormDef
  selection: DesignSelection
  /** The Record Source's field names, or null when there is no source or it is missing. */
  fields: string[] | null
  tables: string[]
  queries: string[]
  onChange: (next: FormDef) => void
  registerFlush?: (flush: (() => Promise<boolean> | boolean) | null) => void
}

const selectionKey = (s: DesignSelection) => (s.kind === 'form' ? 'form' : s.kind === 'section' ? `section:${s.section}` : `controls:${s.ids.join(',')}`)

export function ControlProps(props: ControlPropsProps) {
  const { def, selection } = props
  const ids = selection.kind === 'controls' ? selection.ids.filter((id) => findControl(def, id)) : []
  const one = ids.length === 1 ? findControl(def, ids[0])?.control : undefined
  const type =
    selection.kind === 'form' || (selection.kind === 'controls' && ids.length === 0)
      ? 'Form'
      : selection.kind === 'section'
        ? 'Section'
        : one
          ? KIND_LABELS[one.kind]
          : 'Multiple selection'
  const title = selection.kind === 'section' ? SECTION_LABELS[selection.section] : one ? one.name : type === 'Form' ? def.name : ''
  return (
    <div className="fd-ps">
      <div className="fd-ps-type">{`Selection type: ${type}`}</div>
      {title && <div className="fd-ps-name">{title}</div>}
      {/* Keyed by what is selected: text typed but not committed belongs to its object. */}
      <Panel key={selectionKey(selection)} {...props} ids={ids} />
    </div>
  )
}

function Panel({ docId, def, getDef, selection, fields, tables, queries, onChange, registerFlush, ids }: ControlPropsProps & { ids: string[] }) {
  const { confirm } = useApp()
  const isActive = useIsActiveDoc(docId)
  const base = useId()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const editsRef = useRef(edits)
  editsRef.current = edits
  const activeRef = useRef(isActive)
  activeRef.current = isActive
  const ctx = useRef({ fields, ids })
  ctx.current = { fields, ids }
  /** Text refused once, so leaving the box again doesn't repeat the message (a flush does). */
  const refused = useRef<Record<string, string>>({})

  const endEdit = (key: string) =>
    setEdits((e) => {
      const { [key]: _gone, ...rest } = e
      return rest
    })
  const edit = (key: string, text: string) => {
    delete refused.current[key]
    setEdits((e) => ({ ...e, [key]: text }))
  }
  const apply = (next: FormDef) => {
    if (next !== getDef()) onChange(next)
  }
  const one = (): FormControl | undefined => (ctx.current.ids.length === 1 ? findControl(getDef(), ctx.current.ids[0])?.control : undefined)

  /** Reports `message` for `key`'s `text` once (always when forced), and keeps the text typed. */
  const refuse = async (key: string, text: string, message: string, force: boolean): Promise<false> => {
    if (!force && (!activeRef.current || refused.current[key] === text)) return false
    refused.current[key] = text
    await confirm(errorDialog(message))
    return false
  }

  // ---- commits (true when committed or unchanged; false when refused) ----

  const commitName = async (text: string, force = false): Promise<boolean> => {
    const c = one()
    if (!c) return true
    const name = text.trim()
    if (name === c.name) {
      endEdit('name')
      return true
    }
    if (name === '') return refuse('name', text, BLANK_CONTROL_NAME, force)
    const next = setControl(getDef(), c.id, { name })
    if (next === getDef()) return refuse('name', text, duplicateControlMessage(name), force)
    endEdit('name')
    apply(next)
    return true
  }

  const commitSource = async (text: string, force = false): Promise<boolean> => {
    const c = one()
    if (!c) return true
    const typed = text.trim()
    const f = getDef()
    let source: string | undefined
    if (typed === '') source = undefined
    else if (typed.startsWith('=')) {
      const section = findControl(f, c.id)?.section
      try {
        parseExpression(typed.slice(1), { aggregates: section !== 'detail' })
      } catch {
        // A ParseError, or anything else the parser objects to.
        return refuse('source', text, INVALID_SYNTAX, force)
      }
      source = typed
    } else {
      if (f.source.trim() === '') return refuse('source', text, NO_RECORD_SOURCE, force)
      const names = ctx.current.fields
      if (names === null) return refuse('source', text, missingSourceMessage(f.source), force)
      const field = names.find((n) => lower(n) === lower(typed))
      if (field === undefined) return refuse('source', text, unknownFieldMessage(typed, f.source), force)
      source = field
    }
    endEdit('source')
    if (source !== c.source) apply(setControl(f, c.id, { source }))
    return true
  }

  const commitCaption = (text: string): boolean => {
    const c = one()
    endEdit('caption')
    if (c && text !== (c.caption ?? '')) apply(setControl(getDef(), c.id, { caption: text }))
    return true
  }

  const commitRowSource = (text: string): boolean => {
    const c = one()
    endEdit('rowSource')
    if (!c) return true
    const values = parseRowSource(text)
    const next = values.length === 0 ? undefined : values
    if (JSON.stringify(next) !== JSON.stringify(c.rowSource)) apply(setControl(getDef(), c.id, { rowSource: next }))
    return true
  }

  const commitFontSize = (text: string): boolean => {
    endEdit('fontSize')
    const n = Math.round(Number(text))
    if (text.trim() === '') {
      apply(setControlStyle(getDef(), ctx.current.ids, { fontSize: undefined }))
      return true
    }
    if (!Number.isFinite(n) || n < 1 || n > 127) return true // not a size: the old one stays
    apply(setControlStyle(getDef(), ctx.current.ids, { fontSize: n }))
    return true
  }

  const commitHeight = (text: string): boolean => {
    endEdit('height')
    if (selection.kind !== 'section') return true
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n)) return true
    apply(setSectionHeight(getDef(), selection.section, n))
    return true
  }

  const commitKey = (key: string, text: string, force: boolean): boolean | Promise<boolean> => {
    switch (key) {
      case 'name':
        return commitName(text, force)
      case 'source':
        return commitSource(text, force)
      case 'caption':
        return commitCaption(text)
      case 'rowSource':
        return commitRowSource(text)
      case 'fontSize':
        return commitFontSize(text)
      case 'height':
        return commitHeight(text)
      default:
        return true
    }
  }

  /** Commits everything typed but not yet committed (Save, view switch, leaving the document). */
  const flush = (): Promise<boolean> | boolean => {
    const pending = Object.entries(editsRef.current)
    if (pending.length === 0) return true
    return (async () => {
      for (const [key, text] of pending) if (!(await commitKey(key, text, true))) return false
      return true
    })()
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => {
    registerFlush?.(() => flushRef.current())
    return () => registerFlush?.(null)
  }, [registerFlush])

  // ---- rows ----

  const row = (key: string, label: string, control: (id: string) => ReactNode) => {
    const id = `${base}-${key}`
    return (
      <div className="ps-row" key={key}>
        <label htmlFor={id} className="ps-label">
          {label}
        </label>
        <div className="ps-control">{control(id)}</div>
      </div>
    )
  }

  const textRow = (key: string, label: string, committed: string) =>
    row(key, label, (id) => (
      <input
        id={id}
        className="ps-input"
        value={edits[key] ?? committed}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => edit(key, e.target.value)}
        onBlur={(e) => {
          if (editsRef.current[key] !== undefined) void commitKey(key, e.currentTarget.value, false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void commitKey(key, e.currentTarget.value, true)
          } else if (e.key === 'Escape' && edits[key] !== undefined) {
            e.preventDefault()
            e.stopPropagation()
            delete refused.current[key]
            endEdit(key)
          }
        }}
      />
    ))

  const selectRow = (key: string, label: string, value: string, options: [string, string][], onPick: (v: string) => void, group?: ReactNode) =>
    row(key, label, (id) => (
      <select id={id} className="ps-select" value={value} onChange={(e) => onPick(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
        {group}
      </select>
    ))

  // ---- what is shown ----

  if (selection.kind === 'section') {
    return <>{textRow('height', 'Height', String(def[selection.section].height))}</>
  }

  if (ids.length === 0) {
    const missing = def.source !== '' && !tables.some((t) => lower(t) === lower(def.source)) && !queries.some((q) => lower(q) === lower(def.source))
    return (
      <>
        {row('recordSource', 'Record Source', (id) => (
          <select id={id} className="ps-select" value={def.source} onChange={(e) => apply(setRecordSource(getDef(), e.target.value))}>
            {(def.source === '' || missing) && <option value={def.source}>{def.source}</option>}
            {tables.length > 0 && (
              <optgroup label="Tables">
                {tables.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </optgroup>
            )}
            {queries.length > 0 && (
              <optgroup label="Queries">
                {queries.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        ))}
        {selectRow('defaultView', 'Default View', def.defaultView, VIEWS, (v) => apply(setDefaultView(getDef(), v as FormDef['defaultView'])))}
      </>
    )
  }

  const controls = ids.map((id) => findControl(def, id)!.control)
  const common = <K extends keyof ControlStyle>(k: K): ControlStyle[K] | undefined => {
    const v = controls[0].style?.[k]
    return controls.every((c) => c.style?.[k] === v) ? v : undefined
  }
  const styleRows = [
    selectRow('bold', 'Font Bold', common('bold') ? 'yes' : 'no', YES_NO, (v) => apply(setControlStyle(getDef(), ids, { bold: v === 'yes' }))),
    selectRow('italic', 'Font Italic', common('italic') ? 'yes' : 'no', YES_NO, (v) => apply(setControlStyle(getDef(), ids, { italic: v === 'yes' }))),
    textRow('fontSize', 'Font Size', String(common('fontSize') ?? '')),
    selectRow('align', 'Text Align', common('align') ?? '', ALIGNS, (v) =>
      apply(setControlStyle(getDef(), ids, { align: v === '' ? undefined : (v as ControlStyle['align']) })),
    ),
  ]
  if (controls.length > 1) return <>{styleRows}</>

  const c = controls[0]
  const bound = c.kind !== 'label' && c.source !== undefined && c.source !== '' && !c.source.startsWith('=')
  const lacksField = bound && fields !== null && !fields.some((f) => lower(f) === lower(c.source as string))
  const format = c.style?.format ?? ''
  const formats: [string, string][] = ['', ...(format && !ALL_FORMATS.includes(format) ? [format] : []), ...ALL_FORMATS].map((f) => [f, f])
  return (
    <>
      {lacksField && (
        <div role="alert" className="fd-ps-warning">
          {missingFieldWarning(c, def.source)}
        </div>
      )}
      {textRow('name', 'Name', c.name)}
      {c.kind === 'label' && textRow('caption', 'Caption', c.caption ?? '')}
      {c.kind !== 'label' && textRow('source', 'Control Source', c.source ?? '')}
      {(c.kind === 'textbox' || c.kind === 'combobox') &&
        selectRow('format', 'Format', format, formats, (v) => apply(setControlStyle(getDef(), [c.id], { format: v === '' ? undefined : v })))}
      {styleRows}
      {c.kind === 'combobox' && textRow('rowSource', 'Row Source', formatRowSource(c.rowSource ?? []))}
    </>
  )
}
