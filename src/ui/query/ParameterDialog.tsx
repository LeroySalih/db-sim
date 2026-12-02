// "Enter Parameter Value" box (Task 14): one labelled box per parameter prompt, in the order the
// prompts first appear in the query. OK (or Enter) answers; a blank box answers Null, as in Access.
// Cancel (or Escape) runs nothing. Focus starts in the first box, Tab stays inside, and focus goes
// back to the opener when the box closes.
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

interface Props {
  prompts: string[]
  onSubmit: (answers: Record<string, string>) => void
  onCancel: () => void
}

export function ParameterDialog({ prompts, onSubmit, onCancel }: Props) {
  const [values, setValues] = useState<string[]>(() => prompts.map(() => ''))
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const baseId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.querySelector<HTMLInputElement>('input')?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    onSubmit(Object.fromEntries(prompts.map((p, i) => [p, values[i]])))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
      return
    }
    if (e.key !== 'Tab') return
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('input, button') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog qr-param-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Enter Parameter Value
        </div>
        <form onSubmit={submit}>
          <div className="qr-param-body">
            {prompts.map((p, i) => (
              <div key={p} className="qr-param">
                <label htmlFor={`${baseId}-${i}`}>{p}</label>
                <input
                  id={`${baseId}-${i}`}
                  aria-label={p}
                  value={values[i]}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const text = e.target.value
                    setValues((v) => v.map((x, j) => (j === i ? text : x)))
                  }}
                />
              </div>
            ))}
          </div>
          <div className="dialog-buttons">
            <button type="submit">OK</button>
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
