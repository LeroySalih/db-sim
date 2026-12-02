// The Show Table box of the Relationships window: pick one or more tables, Add puts them in the
// window (the box stays open, as in Access), Close shuts it. Double-click or Enter on the list adds.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

interface Props {
  tables: string[]
  onAdd: (tables: string[]) => void
  onClose: () => void
}

export function ShowTableDialog({ tables, onAdd, onClose }: Props) {
  const [chosen, setChosen] = useState<string[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLSelectElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    list.current?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const add = () => {
    if (chosen.length > 0) onAdd(chosen)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key === 'Enter' && e.target === list.current) {
      e.preventDefault()
      add()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('select, button') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog show-table" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Show Table
        </div>
        <div className="show-table-body">
          <div className="show-table-heading" aria-hidden="true">
            Tables
          </div>
          <select
            ref={list}
            multiple
            size={8}
            aria-label="Tables"
            value={chosen}
            onChange={(e) => setChosen(Array.from(e.target.selectedOptions, (o) => o.value))}
            onDoubleClick={add}
          >
            {tables.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="dialog-buttons">
          <button type="button" onClick={add} disabled={chosen.length === 0}>
            Add
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
