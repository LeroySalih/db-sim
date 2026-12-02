// The Show Table box of Query Design: tabs Tables / Queries / Both, pick one or more names, Add puts
// them in the query (the box stays open, as in Access), Close shuts it. Double-click or Enter on the
// list adds. The caller decides which queries are offered (never the query itself or one using it).
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

const TABS = ['Tables', 'Queries', 'Both'] as const
type Tab = (typeof TABS)[number]

interface Props {
  tables: string[]
  queries: string[]
  onAdd: (names: string[]) => void
  onClose: () => void
}

export function ShowTableDialog({ tables, queries, onAdd, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('Tables')
  const [chosen, setChosen] = useState<string[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLSelectElement>(null)
  const titleId = useId()
  const panelId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    list.current?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const names = tab === 'Tables' ? tables : tab === 'Queries' ? queries : [...tables, ...queries]

  const choose = (t: Tab) => {
    setTab(t)
    setChosen([])
  }

  const add = () => {
    if (chosen.length > 0) onAdd(chosen)
  }

  const onTabKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (d === 0) return
    e.preventDefault()
    const next = (i + d + TABS.length) % TABS.length
    choose(TABS[next])
    ref.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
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
    // Keep Tab within the box (only the selected tab is in the tab order).
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="tab"][aria-selected="true"], select, button:not([role="tab"])') ?? [])
      .filter((el) => !(el as HTMLButtonElement).disabled)
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog show-table qd-show-table" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Show Table
        </div>
        <div className="qd-show-tabs" role="tablist" aria-label="Show">
          {TABS.map((t, i) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === tab}
              aria-controls={panelId}
              tabIndex={t === tab ? 0 : -1}
              className="qd-show-tab"
              onClick={() => choose(t)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="show-table-body" role="tabpanel" id={panelId} aria-label={tab}>
          <select
            ref={list}
            multiple
            size={8}
            aria-label={tab}
            value={chosen}
            onChange={(e) => setChosen(Array.from(e.target.selectedOptions, (o) => o.value))}
            onDoubleClick={add}
          >
            {names.map((n) => (
              <option key={n} value={n}>
                {n}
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
