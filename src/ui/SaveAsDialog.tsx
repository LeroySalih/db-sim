// "Save As" box asking for the name of a new object (Task 9 tables; Task 13 can reuse it for
// queries). The name is checked by `validate`; a problem is shown in a message box and the box
// stays open. Focus moves into the box and returns to the opener when it closes.
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { errorDialog, useApp } from '../app/store'

interface Props {
  /** Label shown above the box, e.g. "Table Name". */
  label: string
  initial: string
  /** A message when the name can't be used, otherwise null. */
  validate: (name: string) => string | null
  /** Called with the accepted name, or null when cancelled. */
  onDone: (name: string | null) => void
}

export function SaveAsDialog({ label, initial, validate, onDone }: Props) {
  const { confirm } = useApp()
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const inputId = useId()

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    input.current?.focus()
    input.current?.select()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    const problem = validate(text)
    if (!problem) {
      onDone(text)
      return
    }
    setBusy(true)
    await confirm(errorDialog(problem))
    setBusy(false)
    input.current?.focus()
    input.current?.select()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (busy) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onDone(null)
      return
    }
    if (e.key !== 'Tab') return
    // Keep Tab within the box.
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('input, button') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <div className="dialog-backdrop">
      <div ref={ref} className="dialog save-as" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Save As
        </div>
        <form onSubmit={(e) => void submit(e)}>
          <div className="save-as-body">
            <label htmlFor={inputId}>{`${label}:`}</label>
            <input
              ref={input}
              id={inputId}
              aria-label={label}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="dialog-buttons">
            <button type="submit">OK</button>
            <button type="button" onClick={() => !busy && onDone(null)}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
