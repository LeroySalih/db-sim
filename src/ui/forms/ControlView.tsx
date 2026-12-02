// One control of a form in Form View, absolutely placed at its bounds: a label, a text box, a check
// box or a combo box. Presentational only: FormView owns the record, the editing state and the keys.
import type { CSSProperties, FocusEvent, KeyboardEvent } from 'react'
import type { FormControl } from '../../model/types'

export interface ControlViewProps {
  ctl: FormControl
  /** Identifies the control on its record (`<record index>:<control id>`), used to focus it. */
  pos: string
  /** Text shown in a text box or chosen in a combo box. */
  text: string
  checked?: boolean
  /** A combo box's choices (the current text is added when it is not one of them). */
  options?: string[]
  readOnly: boolean
  /** Why a calculated control shows #Error. */
  problem?: string
  onFocus?: (e: FocusEvent) => void
  onKeyDown?: (e: KeyboardEvent) => void
  onChange?: (text: string) => void
  onToggle?: () => void
}

export function controlStyle(ctl: Pick<FormControl, 'rect' | 'style'>): CSSProperties {
  const s = ctl.style ?? {}
  return {
    left: ctl.rect.x,
    top: ctl.rect.y,
    width: ctl.rect.w,
    height: ctl.rect.h,
    fontWeight: s.bold ? 700 : undefined,
    fontStyle: s.italic ? 'italic' : undefined,
    fontSize: s.fontSize,
    textAlign: s.align,
  }
}

export function ControlView(props: ControlViewProps) {
  const { ctl, pos, text, readOnly, onFocus, onKeyDown, onChange } = props
  const style = controlStyle(ctl)
  switch (ctl.kind) {
    case 'label':
      return (
        <span className="fv-control fv-label" style={style}>
          {ctl.caption ?? ''}
        </span>
      )
    case 'checkbox':
      return (
        <span
          role="checkbox"
          aria-checked={props.checked === true}
          aria-label={ctl.name}
          aria-readonly={readOnly ? true : undefined}
          tabIndex={0}
          data-ctl={pos}
          className="fv-control fv-check"
          style={style}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onClick={() => props.onToggle?.()}
        />
      )
    case 'combobox': {
      const options = ['', ...(props.options ?? [])]
      if (!options.includes(text)) options.push(text)
      return (
        <select
          aria-label={ctl.name}
          // A <select> has no read-only state: disable it so its list can't be opened and changed.
          disabled={readOnly}
          data-ctl={pos}
          className="fv-control fv-combo"
          style={style}
          value={text}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onChange={(e) => onChange?.(e.target.value)}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )
    }
    default:
      return (
        <input
          aria-label={ctl.name}
          readOnly={readOnly}
          title={props.problem}
          data-ctl={pos}
          className={`fv-control fv-text${readOnly ? ' readonly' : ''}`}
          style={style}
          value={text}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onChange={(e) => onChange?.(e.target.value)}
        />
      )
  }
}
