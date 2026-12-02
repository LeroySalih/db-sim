// The design canvas shared by Form Design and Report Design (Plan 4 Tasks 6 and 10): the form or
// report selector, then each section as a bar (selects the section) and a grid on which the controls
// sit at their bounds. Each section's controls are a multi-select listbox; a control is an option
// that can take focus (Tab goes from one to the next, and selects it).
//
// Presentational: the designer owns the definition and the selection. The canvas reports clicks
// (`onSelect`), the end of a pointer move or resize (`onDragEnd`, in unsnapped pixels: the pure
// edits snap) and keys on a control (`onControlKey`). While a pointer drag is under way it shows the
// controls at their would-be place.
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { ControlStyle, Rect } from '../../model/types'
import { controlStyle } from '../forms/ControlView'
import { usePointerDrag } from './usePointerDrag'

export type SelectMode = 'replace' | 'toggle'

export interface CanvasControl {
  id: string
  kind: string
  name: string
  rect: Rect
  style?: ControlStyle
}

export interface CanvasSection<C extends CanvasControl> {
  /** Identifies the section (the drop target of a field: `data-fd-section`). */
  key: string
  label: string
  height: number
  controls: C[]
  /** The section's context menu (right-click on its bar or grid). */
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void
}

export interface DesignCanvasProps<C extends CanvasControl> {
  /** Width of the sections (pixels). */
  width: number
  /** Accessible name of the selector button ("Form selector", "Report selector"). */
  selectorLabel: string
  objectSelected: boolean
  selectedSection: string | null
  selectedIds: string[]
  sections: CanvasSection<C>[]
  /** Ids of bound controls whose field the Record Source does not have. */
  missing: Set<string>
  /** What a control shows inside its box. */
  content: (c: C) => ReactNode
  onSelect: (id: string, mode: SelectMode) => void
  onSelectSection: (key: string) => void
  onSelectObject: () => void
  onDragEnd: (mode: 'move' | 'resize', ids: string[], dx: number, dy: number) => void
  onControlKey: (e: KeyboardEvent<HTMLElement>, id: string) => void
  /** Drawn over the canvas (e.g. the page's right margin). */
  overlay?: ReactNode
}

interface Preview {
  mode: 'move' | 'resize'
  ids: string[]
  dx: number
  dy: number
}

export function DesignCanvas<C extends CanvasControl>(props: DesignCanvasProps<C>) {
  const { width, selectorLabel, objectSelected, selectedSection, selectedIds, sections, missing, content, onSelect, onSelectSection, onSelectObject, onDragEnd, onControlKey, overlay } =
    props
  const [preview, setPreview] = useState<Preview | null>(null)
  /** Set while a pointer press focuses a control, so its focus does not re-select it. */
  const pressing = useRef(false)
  const drag = usePointerDrag()

  const startDrag = (mode: Preview['mode'], ids: string[], e: ReactPointerEvent<HTMLElement>, onClick?: () => void) =>
    drag(e, {
      onMove: (dx, dy) => setPreview({ mode, ids, dx, dy }),
      onDrop: (dx, dy) => onDragEnd(mode, ids, dx, dy),
      onClick,
      onStop: () => setPreview(null),
    })

  const onControlPointerDown = (c: C, e: ReactPointerEvent<HTMLElement>) => {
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

  const shown = (c: C) => {
    const style = controlStyle(c)
    if (!preview || !preview.ids.includes(c.id)) return style
    const r = c.rect
    return preview.mode === 'move'
      ? { ...style, left: Math.max(0, r.x + preview.dx), top: Math.max(0, r.y + preview.dy) }
      : { ...style, width: Math.max(8, r.w + preview.dx), height: Math.max(8, r.h + preview.dy) }
  }

  return (
    <div className="fd-canvas" style={{ width: width + 2 }}>
      <button
        type="button"
        className={`fd-form-selector${objectSelected ? ' selected' : ''}`}
        aria-label={selectorLabel}
        aria-pressed={objectSelected}
        onClick={onSelectObject}
      />
      {sections.map((s) => {
        const barSelected = selectedSection === s.key
        return (
          <div key={s.key} className="fd-band">
            <button
              type="button"
              className={`fd-bar${barSelected ? ' selected' : ''}`}
              aria-pressed={barSelected}
              aria-haspopup={s.onContextMenu ? 'menu' : undefined}
              onClick={() => onSelectSection(s.key)}
              onContextMenu={s.onContextMenu}
            >
              {s.label}
            </button>
            <div
              role="listbox"
              aria-label={s.label}
              aria-multiselectable="true"
              data-fd-section={s.key}
              className="fd-section"
              style={{ height: s.height, width }}
              onPointerDown={(e) => {
                if (e.button === 0 && e.target === e.currentTarget) onSelectSection(s.key)
              }}
              onContextMenu={s.onContextMenu}
            >
              {s.controls.map((c) => {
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
      {overlay}
    </div>
  )
}
