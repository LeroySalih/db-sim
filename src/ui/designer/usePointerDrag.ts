// A pointer drag for the designers (moving and resizing controls, dragging a field from the field
// list): after the pointer has moved 3px it reports each move, then the drop; a press without a
// move is a click. Window listeners exist only while a drag is under way, and are removed when the
// view unmounts.
import { useCallback, useEffect, useRef } from 'react'

export const DRAG_THRESHOLD = 3

export interface DragHandlers {
  /** Each move once the drag has started (deltas from the press). */
  onMove?: (dx: number, dy: number, ev: PointerEvent) => void
  /** The pointer was released after a drag. */
  onDrop: (dx: number, dy: number, ev: PointerEvent) => void
  /** The pointer was released without moving. */
  onClick?: () => void
  /** The drag ended, however (drop, click, cancel, unmount). */
  onStop?: () => void
}

/** Returns `start(pressEvent, handlers)`; starting a drag ends one still under way. */
export function usePointerDrag(): (press: { clientX: number; clientY: number }, h: DragHandlers) => void {
  const stopRef = useRef<(() => void) | null>(null)
  useEffect(() => () => stopRef.current?.(), [])
  return useCallback((press, h) => {
    stopRef.current?.()
    const sx = press.clientX
    const sy = press.clientY
    let moved = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx
      const dy = ev.clientY - sy
      if (!moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return
      moved = true
      h.onMove?.(dx, dy, ev)
    }
    const up = (ev: PointerEvent) => {
      stop()
      if (moved) h.onDrop(ev.clientX - sx, ev.clientY - sy, ev)
      else h.onClick?.()
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      stopRef.current = null
      h.onStop?.()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    stopRef.current = stop
  }, [])
}
