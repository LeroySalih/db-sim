// Modal message box for the current DialogSpec. Focus moves into it and returns to the opener.
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useApp } from '../app/store'
import type { DialogSpec } from '../app/state'
import { DialogKindIcon } from './icons'

/**
 * The value Escape answers with: the Cancel button's, else the only button's (OK), else the
 * last button's (No in a Yes/No box).
 */
export function escapeValue(spec: DialogSpec): string {
  const cancel = spec.buttons.find((b) => b.label === 'Cancel')
  if (cancel) return cancel.value
  return spec.buttons[spec.buttons.length - 1]?.value ?? ''
}

export function DialogHost() {
  const { state, answerDialog } = useApp()
  if (!state.dialog) return null
  return <MessageBox key={dialogKey(state.dialog)} spec={state.dialog} onAnswer={answerDialog} />
}

// A fresh MessageBox (and so a fresh opener/focus cycle) for every dialog shown.
const keys = new WeakMap<DialogSpec, number>()
let nextKey = 0
function dialogKey(spec: DialogSpec) {
  let k = keys.get(spec)
  if (k === undefined) keys.set(spec, (k = ++nextKey))
  return k
}

function MessageBox({ spec, onAnswer }: { spec: DialogSpec; onAnswer: (value: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const msgId = useId()

  // Remember the opener at mount, give it focus back at unmount.
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => {
      if (opener && opener.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onAnswer(escapeValue(spec))
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [spec, onAnswer])

  // Keep Tab within the dialog.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLElement>('button') ?? [])
    if (buttons.length === 0) return
    const i = buttons.indexOf(document.activeElement as HTMLElement)
    const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : i === buttons.length - 1 ? 0 : i + 1
    e.preventDefault()
    buttons[next].focus()
  }

  return (
    <div className="dialog-backdrop">
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={msgId}
        onKeyDown={onKeyDown}
      >
        <div className="dialog-title" id={titleId}>
          {spec.title}
        </div>
        <div className="dialog-body">
          {spec.kind && (
            <span className="dialog-icon">
              <DialogKindIcon kind={spec.kind} />
            </span>
          )}
          <p className="dialog-message" id={msgId}>
            {spec.message}
          </p>
        </div>
        <div className="dialog-buttons">
          {spec.buttons.map((b) => (
            <button key={b.value} type="button" onClick={() => onAnswer(b.value)}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
