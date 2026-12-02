// The Property Sheet of Report Design view (Plan 4 Task 10). What it shows follows the selection:
// - the report (nothing selected, or the report selector): Record Source (tables and queries);
// - a section (its bar): Height;
// - one control: Name, Caption (labels), Control Source (text boxes), Format (text boxes), Font
//   Bold/Italic/Size, Text Align, and a warning when its field is not in the Record Source;
// - several controls: the font properties, applied to all of them.
//
// Same pattern as Form Design's sheet (../forms/ControlProps): it never changes the report it is
// given; every change goes through src/reports/edit.ts and `onChange`. Text properties are committed
// when the box is left or on Enter (Escape reverts); drop-downs at once. A Name or Control Source
// that can't be used is reported and stays typed. `registerFlush` gives ReportDesign a function that
// commits what is typed (before Save, a view switch, leaving the document).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { errorDialog, useApp } from '../../app/store'
import type { ControlStyle, ReportControl, ReportDef } from '../../model/types'
import { checkControlSource, findControl, getBand, parseBandKey, setBandHeight, setControl, setControlStyle, setRecordSource } from '../../reports/edit'
import { FORMATS } from '../design/PropertySheet'
import { BLANK_CONTROL_NAME, NO_RECORD_SOURCE } from '../forms/ControlProps'
import { useIsActiveDoc } from '../viewHost'
import '../design/design.css'
import { bandLabel, type ReportSelection } from './BandCanvas'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const duplicateReportControlMessage = (name: string) => `There is already a control named '${name}' on this report.`

const KIND_LABELS: Record<ReportControl['kind'], string> = { label: 'Label', textbox: 'Text Box', line: 'Line' }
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
const ALL_FORMATS = [...new Set(Object.values(FORMATS).flat())]
const lower = (s: string) => s.toLowerCase()

export interface ReportPropsProps {
  docId: string
  def: ReportDef
  getDef: () => ReportDef
  selection: ReportSelection
  /** The Record Source's field names, or null when there is none or it can't be worked out. */
  fields: string[] | null
  /** The source query's parameter prompts. */
  prompts: string[]
  /** Why the fields can't be worked out (a missing or broken source), or null. */
  sourceProblem: string | null
  tables: string[]
  queries: string[]
  onChange: (next: ReportDef) => void
  registerFlush?: (flush: (() => Promise<boolean> | boolean) | null) => void
}

const selectionKey = (s: ReportSelection) => (s.kind === 'report' ? 'report' : s.kind === 'section' ? `section:${s.key}` : `controls:${s.ids.join(',')}`)

export function ReportProps(props: ReportPropsProps) {
  const { def, selection } = props
  const ids = selection.kind === 'controls' ? selection.ids.filter((id) => findControl(def, id)) : []
  const one = ids.length === 1 ? findControl(def, ids[0])?.control : undefined
  const sectionRef = selection.kind === 'section' ? parseBandKey(selection.key) : undefined
  const type =
    selection.kind === 'section' ? 'Section' : ids.length === 0 ? 'Report' : one ? KIND_LABELS[one.kind] : 'Multiple selection'
  const title = sectionRef ? bandLabel(def, sectionRef) : one ? one.name : type === 'Report' ? def.name : ''
  return (
    <div className="fd-ps">
      <div className="fd-ps-type">{`Selection type: ${type}`}</div>
      {title && <div className="fd-ps-name">{title}</div>}
      <Panel key={selectionKey(selection)} {...props} ids={ids} />
    </div>
  )
}

function Panel({ docId, def, getDef, selection, fields, prompts, sourceProblem, tables, queries, onChange, registerFlush, ids }: ReportPropsProps & { ids: string[] }) {
  const { confirm } = useApp()
  const isActive = useIsActiveDoc(docId)
  const base = useId()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const editsRef = useRef(edits)
  editsRef.current = edits
  const activeRef = useRef(isActive)
  activeRef.current = isActive
  const ctx = useRef({ fields, prompts, sourceProblem, ids })
  ctx.current = { fields, prompts, sourceProblem, ids }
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
  const apply = (next: ReportDef) => {
    if (next !== getDef()) onChange(next)
  }
  const one = (): ReportControl | undefined => (ctx.current.ids.length === 1 ? findControl(getDef(), ctx.current.ids[0])?.control : undefined)

  const refuse = async (key: string, text: string, message: string, force: boolean): Promise<false> => {
    if (!force && (!activeRef.current || refused.current[key] === text)) return false
    refused.current[key] = text
    await confirm(errorDialog(message))
    return false
  }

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
    if (next === getDef()) return refuse('name', text, duplicateReportControlMessage(name), force)
    endEdit('name')
    apply(next)
    return true
  }

  const commitSource = async (text: string, force = false): Promise<boolean> => {
    const c = one()
    if (!c) return true
    const f = getDef()
    const at = findControl(f, c.id)
    if (!at) return true
    const { fields: names, prompts: ps, sourceProblem: problem } = ctx.current
    let result = checkControlSource(text, { source: f.source, fields: names ?? [], prompts: ps, band: at.band })
    // Without the source's fields, only an expression that needs none can be checked.
    if (!result.ok && names === null) {
      result = { ok: false, message: f.source.trim() === '' ? NO_RECORD_SOURCE : (problem ?? NO_RECORD_SOURCE) }
    }
    if (!result.ok) return refuse('source', text, result.message, force)
    endEdit('source')
    if (result.source !== c.source) apply(setControl(f, c.id, { source: result.source }))
    return true
  }

  const commitCaption = (text: string): boolean => {
    const c = one()
    endEdit('caption')
    if (c && text !== (c.caption ?? '')) apply(setControl(getDef(), c.id, { caption: text }))
    return true
  }

  const commitFontSize = (text: string): boolean => {
    endEdit('fontSize')
    if (text.trim() === '') {
      apply(setControlStyle(getDef(), ctx.current.ids, { fontSize: undefined }))
      return true
    }
    const n = Math.round(Number(text))
    if (!Number.isFinite(n) || n < 1 || n > 127) return true
    apply(setControlStyle(getDef(), ctx.current.ids, { fontSize: n }))
    return true
  }

  const commitHeight = (text: string): boolean => {
    endEdit('height')
    const ref = selection.kind === 'section' ? parseBandKey(selection.key) : undefined
    const n = Number(text)
    if (!ref || text.trim() === '' || !Number.isFinite(n)) return true
    apply(setBandHeight(getDef(), ref, n))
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
      case 'fontSize':
        return commitFontSize(text)
      case 'height':
        return commitHeight(text)
      default:
        return true
    }
  }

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

  const selectRow = (key: string, label: string, value: string, options: [string, string][], onPick: (v: string) => void) =>
    row(key, label, (id) => (
      <select id={id} className="ps-select" value={value} onChange={(e) => onPick(e.target.value)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    ))

  if (selection.kind === 'section') {
    const ref = parseBandKey(selection.key)
    const band = ref && getBand(def, ref)
    return <>{band && textRow('height', 'Height', String(band.height))}</>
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
  const bound = c.kind === 'textbox' && c.source !== undefined && c.source !== '' && !c.source.startsWith('=')
  const lacksField = bound && fields !== null && !fields.some((f) => lower(f) === lower(c.source as string))
  const format = c.style?.format ?? ''
  const formats: [string, string][] = ['', ...(format && !ALL_FORMATS.includes(format) ? [format] : []), ...ALL_FORMATS].map((f) => [f, f])
  return (
    <>
      {lacksField && (
        <div role="alert" className="fd-ps-warning">
          {`The field '${c.source}' used by the control '${c.name}' is not in '${def.source}'.`}
        </div>
      )}
      {textRow('name', 'Name', c.name)}
      {c.kind === 'label' && textRow('caption', 'Caption', c.caption ?? '')}
      {c.kind === 'textbox' && textRow('source', 'Control Source', c.source ?? '')}
      {c.kind === 'textbox' && selectRow('format', 'Format', format, formats, (v) => apply(setControlStyle(getDef(), [c.id], { format: v === '' ? undefined : v })))}
      {c.kind !== 'line' && styleRows}
    </>
  )
}

