// The Form Design canvas (Plan 4 Task 6): the form selector, then each section (Form Header,
// Detail, Form Footer) as a bar (selects the section) and a grid on which the controls sit at
// their bounds. Each section's controls are a multi-select listbox; a control is an option that
// can take focus (Tab goes from one to the next, and selects it).
//
// Presentational: FormDesign owns the form and the selection. The canvas reports clicks
// (`onSelect`), the end of a pointer move or resize (`onDragEnd`, in unsnapped pixels: the pure
// edits snap) and keys on a control (`onControlKey`). While a pointer drag is under way it shows
// the controls at their would-be place; window listeners exist only during a drag.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { SECTIONS, type SectionKey } from '../../forms/edit'
import type { FormControl, FormDef } from '../../model/types'
import { controlStyle } from './ControlView'

export const SECTION_LABELS: Record<SectionKey, string> = { header: 'Form Header', detail: 'Detail', footer: 'Form Footer' }

export type DesignSelection = { kind: 'form' } | { kind: 'section'; section: SectionKey } | { kind: 'controls'; ids: string[] }

export type SelectMode = 'replace' | 'toggle'

interface Props {
  def: FormDef
  selection: DesignSelection
  /** Ids of bound controls whose field the Record Source does not have. */
  missing: Set<string>
  onSelect: (id: string, mode: SelectMode) => void
  onSelectSection: (section: SectionKey) => void
  onSelectForm: () => void
  onDragEnd: (mode: 'move' | 'resize', ids: string[], dx: number, dy: number) => void
  onControlKey: (e: KeyboardEvent<HTMLElement>, id: string) => void
}

interface Preview {
  mode: 'move' | 'resize'
  ids: string[]
  dx: number
  dy: number
}

const THRESHOLD = 3

/** What a control shows in Design view: a label its caption, a bound control its Control Source. */
function content(c: FormControl) {
  switch (c.kind) {
    case 'label':
      return c.caption ?? ''
    case 'checkbox':
      return <span className="fd-check" aria-hidden="true" />
    case 'combobox':
      return (
        <>
          <span className="fd-text">{c.source || 'Unbound'}</span>
          <span className="fd-arrow" aria-hidden="true">
            ▾
          </span>
        </>
      )
    default:
      return <span className="fd-text">{c.source || 'Unbound'}</span>
  }
}

export function ControlCanvas({ def, selection, missing, onSelect, onSelectSection, onSelectForm, onDragEnd, onControlKey }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const selectedIds = selection.kind === 'controls' ? selection.ids : []
  /** Set while a pointer press focuses a control, so its focus does not re-select it. */
  const pressing = useRef(false)
  const stopDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => stopDrag.current?.(), [])

  const startDrag = (mode: Preview['mode'], ids: string[], e: ReactPointerEvent<HTMLElement>, onClickOnly?: () => void) => {
    stopDrag.current?.()
    const sx = e.clientX
    const sy = e.clientY
    let moved = false
    const delta = (ev: PointerEvent) => ({ dx: ev.clientX - sx, dy: ev.clientY - sy })
    const move = (ev: PointerEvent) => {
      const { dx, dy } = delta(ev)
      if (!moved && Math.abs(dx) + Math.abs(dy) < THRESHOLD) return
      moved = true
      setPreview({ mode, ids, dx, dy })
    }
    const up = (ev: PointerEvent) => {
      stop()
      if (!moved) {
        onClickOnly?.()
        return
      }
      const { dx, dy } = delta(ev)
      onDragEnd(mode, ids, dx, dy)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      stopDrag.current = null
      setPreview(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    stopDrag.current = stop
  }

  const onControlPointerDown = (c: FormControl, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey
    const wasSelected = selectedIds.includes(c.id)
    let ids: string[]
    if (toggle) {
      onSelect(c.id, 'toggle')
      ids = wasSelected ? selectedIds.filter((i) => i !== c.id) : [...selectedIds, c.id]
    } else if (wasSelected) {
      ids = selectedIds // keep the group, so it moves together
    } else {
      onSelect(c.id, 'replace')
      ids = [c.id]
    }
    pressing.current = true
    e.currentTarget.focus()
    pressing.current = false
    if (!ids.includes(c.id)) return
    // A plain click on one of several selected controls selects just it (once the button is up).
    startDrag('move', ids, e, !toggle && wasSelected && selectedIds.length > 1 ? () => onSelect(c.id, 'replace') : undefined)
  }

  const onHandlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    startDrag('resize', selectedIds, e)
  }

  const shown = (c: FormControl) => {
    const style = controlStyle(c)
    if (!preview || !preview.ids.includes(c.id)) return style
    const r = c.rect
    return preview.mode === 'move'
      ? { ...style, left: Math.max(0, r.x + preview.dx), top: Math.max(0, r.y + preview.dy) }
      : { ...style, width: Math.max(8, r.w + preview.dx), height: Math.max(8, r.h + preview.dy) }
  }

  return (
    <div className="fd-canvas" style={{ width: def.width + 2 }}>
      <button
        type="button"
        className={`fd-form-selector${selection.kind === 'form' ? ' selected' : ''}`}
        aria-label="Form selector"
        aria-pressed={selection.kind === 'form'}
        onClick={onSelectForm}
      />
      {SECTIONS.map((s) => {
        const section = def[s]
        const label = SECTION_LABELS[s]
        const barSelected = selection.kind === 'section' && selection.section === s
        return (
          <div key={s} className="fd-band">
            <button
              type="button"
              className={`fd-bar${barSelected ? ' selected' : ''}`}
              aria-pressed={barSelected}
              onClick={() => onSelectSection(s)}
            >
              {label}
            </button>
            <div
              role="listbox"
              aria-label={label}
              aria-multiselectable="true"
              data-fd-section={s}
              className="fd-section"
              style={{ height: section.height, width: def.width }}
              onPointerDown={(e) => {
                if (e.button === 0 && e.target === e.currentTarget) onSelectSection(s)
              }}
            >
              {section.controls.map((c) => {
                const selected = selectedIds.includes(c.id)
                return (
                  <div
                    key={c.id}
                    role="option"
                    aria-label={c.name}
                    aria-selected={selected}
                    tabIndex={0}
                    data-ctl-id={c.id}
                    title={c.name}
                    className={`fd-control fd-${c.kind}${selected ? ' selected' : ''}${missing.has(c.id) ? ' fd-missing' : ''}`}
                    style={shown(c)}
                    onPointerDown={(e) => onControlPointerDown(c, e)}
                    onFocus={() => {
                      if (!pressing.current && !selectedIds.includes(c.id)) onSelect(c.id, 'replace')
                    }}
                    onKeyDown={(e) => onControlKey(e, c.id)}
                  >
                    {content(c)}
                    {selected && <span className="fd-handle" data-testid="resize-handle" aria-hidden="true" onPointerDown={onHandlePointerDown} />}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
