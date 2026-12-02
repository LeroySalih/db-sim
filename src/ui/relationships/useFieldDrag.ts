// Turns pointer events into "a field was dragged onto a field of another table". A drag starts
// with the primary button on a field (spread `fieldProps(table, field)` on it), shows a ghost once
// the pointer has moved a few pixels, and on release over another table's field calls
// `onDropField(fromTable, fromField, toTable, toField)`. Releasing on the same table, on the field
// itself or anywhere else does nothing. Window listeners exist only while a drag is under way.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

export type DropFieldHandler = (fromTable: string, fromField: string, toTable: string, toField: string) => void

export interface DragGhost {
  table: string
  field: string
  /** Pointer position (viewport coordinates). */
  x: number
  y: number
}

const THRESHOLD = 3

function fieldAt(ev: PointerEvent): { table: string; field: string } | null {
  // A touch pointer stays captured by the element it started on, so look under the pointer.
  const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.clientX, ev.clientY) : null
  const start = hit ?? (ev.target instanceof Element ? ev.target : null)
  const el = start?.closest('[data-rel-field]')
  const table = el?.getAttribute('data-rel-table')
  const field = el?.getAttribute('data-rel-field')
  return table && field ? { table, field } : null
}

export function useFieldDrag(onDropField: DropFieldHandler) {
  const [ghost, setGhost] = useState<DragGhost | null>(null)
  const callback = useRef(onDropField)
  useLayoutEffect(() => {
    callback.current = onDropField
  })
  const stopCurrent = useRef<(() => void) | null>(null)
  useEffect(() => () => stopCurrent.current?.(), [])

  const begin = (table: string, field: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault() // no text selection or native drag
    e.currentTarget.focus()
    stopCurrent.current?.()
    const sx = e.clientX
    const sy = e.clientY
    let moved = false
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < THRESHOLD) return
      moved = true
      setGhost({ table, field, x: ev.clientX, y: ev.clientY })
    }
    const up = (ev: PointerEvent) => {
      stop()
      if (!moved) return
      const target = fieldAt(ev)
      if (target && target.table !== table) callback.current(table, field, target.table, target.field)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      stopCurrent.current = null
      setGhost(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    stopCurrent.current = stop
  }

  const fieldProps = (table: string, field: string) => ({
    'data-rel-table': table,
    'data-rel-field': field,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => begin(table, field, e),
  })

  return { ghost, fieldProps }
}
