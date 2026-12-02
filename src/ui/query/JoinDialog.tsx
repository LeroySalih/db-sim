// Keyboard route to a join in Query Design: from a field's menu, "Join to Field…" opens this box,
// which lists the fields of the other sources. OK makes the join (checked by the caller).
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

export interface JoinTarget {
  source: string
  field: string
}

interface Props {
  from: JoinTarget
  targets: JoinTarget[]
  onOk: (to: JoinTarget) => void
  onCancel: () => void
}

const key = (t: JoinTarget) => `${t.source}.${t.field}`

export function JoinDialog({ from, targets, onOk, onCancel }: Props) {
  const [value, setValue] = useState(targets[0] ? key(targets[0]) : '')
  const ref = useRef<HTMLDivElement>(null)
  const select = useRef<HTMLSelectElement>(null)
  const titleId = useId()
  const selectId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    select.current?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    const to = targets.find((t) => key(t) === value)
    if (to) onOk(to)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('select, button') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next]?.focus()
  }

  const label = `Join ${key(from)} to`
  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog qd-join-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Join to Field
        </div>
        <form onSubmit={submit}>
          <div className="qd-join-body">
            <label htmlFor={selectId}>{`${label}:`}</label>
            <select ref={select} id={selectId} aria-label={label} value={value} onChange={(e) => setValue(e.target.value)}>
              {targets.map((t) => (
                <option key={key(t)} value={key(t)}>
                  {key(t)}
                </option>
              ))}
            </select>
          </div>
          <div className="dialog-buttons">
            <button type="submit" disabled={targets.length === 0}>
              OK
            </button>
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
