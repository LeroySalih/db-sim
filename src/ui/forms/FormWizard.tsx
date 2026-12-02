// Form Wizard (Create → Form Wizard): one screen, not paged. Choose a table or query, move fields
// between Available and Selected, pick Columnar or Tabular and a title; Finish saves the form
// (`generateForm` + `saveForm`, name = title made unique) and opens it in Form View.
// Shown by the modal host (../ModalHost), which makes the rest of the window inert, keeps Tab
// inside, closes on Escape and gives focus back to the opener.
import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { errorDialog, useApp } from '../../app/store'
import type { DocView, ObjectKind, ObjectRef } from '../../app/state'
import { generateForm, sourceFields, uniqueObjectName, type FormLayout } from '../../forms/generate'
import { saveForm } from '../../workspace/forms'
import { checkObjectName } from '../../workspace/workspace'
import './forms.css'

interface Props {
  /** The table or query to start on (else the first table). */
  initial: ObjectRef | null
  /** Opens the new form through the shell (as the navigation pane does). */
  openObject: (kind: ObjectKind, name: string, view: DocView) => Promise<void>
  close: () => void
}

const sourceKey = (r: ObjectRef) => `${r.kind}:${r.name}`
const lower = (s: string) => s.toLowerCase()
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export function FormWizard({ initial, openObject, close }: Props) {
  const { getState, run, confirm } = useApp()
  const ws = getState().ws
  const sources = useMemo<ObjectRef[]>(
    () => [
      ...[...ws.model.tables].sort(byName).map((t) => ({ kind: 'table' as const, name: t.name })),
      ...[...ws.model.queries].sort(byName).map((q) => ({ kind: 'query' as const, name: q.name })),
    ],
    [ws],
  )
  const start = (initial && sources.find((s) => s.kind === initial.kind && lower(s.name) === lower(initial.name))) ?? sources[0] ?? null

  const [source, setSource] = useState<ObjectRef | null>(start)
  const [chosen, setChosen] = useState<string[]>([])
  const [availCur, setAvailCur] = useState(0)
  const [chosenCur, setChosenCur] = useState(0)
  const [layout, setLayout] = useState<FormLayout>('columnar')
  const [title, setTitle] = useState(start?.name ?? '')
  const [titleEdited, setTitleEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  // Set at once (state updates later): while the form is being saved, Escape and Cancel do nothing.
  const busyRef = useRef(false)
  const setBusyNow = (b: boolean) => {
    busyRef.current = b
    setBusy(b)
  }

  const fields = useMemo(() => (source ? sourceFields(ws, source.name).map((f) => f.name) : []), [ws, source])
  const available = fields.filter((f) => !chosen.includes(f))

  const titleId = useId()
  const ids = { source: useId(), avail: useId(), chosen: useId(), title: useId(), layout: useId() }
  const sourceRef = useRef<HTMLSelectElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    sourceRef.current?.focus()
  }, [])

  const clamp = (i: number, n: number) => Math.max(0, Math.min(i, n - 1))

  const changeSource = (key: string) => {
    const next = sources.find((s) => sourceKey(s) === key) ?? null
    setSource(next)
    setChosen([])
    setAvailCur(0)
    setChosenCur(0)
    if (!titleEdited) setTitle(next?.name ?? '')
  }

  const addField = (name = available[clamp(availCur, available.length)]) => {
    if (name === undefined) return
    setChosen((c) => [...c, name])
    setChosenCur(chosen.length)
    setAvailCur(clamp(available.indexOf(name), available.length - 1))
  }
  const addAll = () => {
    setChosen((c) => [...c, ...available])
    setAvailCur(0)
  }
  const removeField = (name = chosen[clamp(chosenCur, chosen.length)]) => {
    if (name === undefined) return
    const i = chosen.indexOf(name)
    setChosen((c) => c.filter((f) => f !== name))
    setChosenCur(clamp(i, chosen.length - 1))
  }
  const removeAll = () => {
    setChosen([])
    setChosenCur(0)
  }

  const finish = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busyRef.current || !source || chosen.length === 0) return
    setBusyNow(true)
    const typed = title.trim() === '' ? source.name : title.trim()
    const state = getState()
    const openNames = state.docs.flatMap((d) => (d.kind === 'relationships' ? [] : [d.name]))
    const name = uniqueObjectName(state.ws, typed, openNames)
    const problem = checkObjectName(state.ws, name)
    if (problem) {
      await confirm(errorDialog(problem))
      setBusyNow(false)
      titleRef.current?.focus()
      titleRef.current?.select()
      return
    }
    const def = generateForm({ name, source: source.name, fields: chosen, layout, title: typed }, state.ws)
    const r = await run((w) => saveForm(w, def))
    if (!r.ok) {
      setBusyNow(false)
      return
    }
    close()
    await openObject('form', name, 'form')
  }

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog form-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          // The modal host closes on Escape unless it is handled: not while saving or composing text.
          if (e.key === 'Escape' && (busyRef.current || e.nativeEvent.isComposing)) e.preventDefault()
        }}
      >
        <div className="dialog-title" id={titleId}>
          Form Wizard
        </div>
        <form className="form-wizard-body" onSubmit={(e) => void finish(e)}>
          <p className="form-wizard-intro">Which fields do you want on your form?</p>
          <div className="form-wizard-row">
            <label htmlFor={ids.source}>Tables/Queries</label>
            <select
              ref={sourceRef}
              id={ids.source}
              value={source ? sourceKey(source) : ''}
              onChange={(e) => changeSource(e.target.value)}
            >
              {sources.map((s) => (
                <option key={sourceKey(s)} value={sourceKey(s)}>
                  {`${s.kind === 'table' ? 'Table' : 'Query'}: ${s.name}`}
                </option>
              ))}
            </select>
          </div>
          <div className="form-wizard-lists">
            <FieldList
              id={ids.avail}
              label="Available Fields"
              items={available}
              current={clamp(availCur, available.length)}
              onCurrent={setAvailCur}
              onActivate={(name) => addField(name)}
              activateKey="Enter"
            />
            <div className="form-wizard-moves">
              <button type="button" aria-label="Add field" disabled={available.length === 0} onClick={() => addField()}>
                &gt;
              </button>
              <button type="button" aria-label="Add all fields" disabled={available.length === 0} onClick={addAll}>
                &gt;&gt;
              </button>
              <button type="button" aria-label="Remove field" disabled={chosen.length === 0} onClick={() => removeField()}>
                &lt;
              </button>
              <button type="button" aria-label="Remove all fields" disabled={chosen.length === 0} onClick={removeAll}>
                &lt;&lt;
              </button>
            </div>
            <FieldList
              id={ids.chosen}
              label="Selected Fields"
              items={chosen}
              current={clamp(chosenCur, chosen.length)}
              onCurrent={setChosenCur}
              onActivate={(name) => removeField(name)}
              activateKey="Delete"
            />
          </div>
          <fieldset className="form-wizard-layout">
            <legend>What layout would you like for your form?</legend>
            <label>
              <input type="radio" name={ids.layout} checked={layout === 'columnar'} onChange={() => setLayout('columnar')} />
              Columnar
            </label>
            <label>
              <input type="radio" name={ids.layout} checked={layout === 'tabular'} onChange={() => setLayout('tabular')} />
              Tabular
            </label>
          </fieldset>
          <div className="form-wizard-row">
            <label htmlFor={ids.title}>What title do you want for your form?</label>
            <input
              ref={titleRef}
              id={ids.title}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setTitleEdited(true)
              }}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="dialog-buttons">
            <button type="button" onClick={() => !busyRef.current && close()}>
              Cancel
            </button>
            <button type="submit" disabled={chosen.length === 0 || busy}>
              Finish
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export interface FieldListProps {
  id: string
  label: string
  items: string[]
  current: number
  onCurrent: (i: number) => void
  /** Double-click, or `activateKey`, moves the item to the other list. */
  onActivate: (name: string) => void
  activateKey: 'Enter' | 'Delete'
}

/** A keyboard-usable list box: arrows/Home/End move the current item; double-click or the key moves it across. */
export function FieldList({ id, label, items, current, onCurrent, onActivate, activateKey }: FieldListProps) {
  const labelId = `${id}-label`
  const optionId = (i: number) => `${id}-opt-${i}`
  const onKeyDown = (e: KeyboardEvent) => {
    const n = items.length
    let next = -1
    if (e.key === 'ArrowDown') next = Math.min(current + 1, n - 1)
    else if (e.key === 'ArrowUp') next = Math.max(current - 1, 0)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Enter' || e.key === 'Delete') {
      // Enter never submits the wizard from a list.
      e.preventDefault()
      if (e.key === activateKey && n > 0) onActivate(items[current])
      return
    } else return
    e.preventDefault()
    if (n > 0) onCurrent(next)
  }
  return (
    <div className="form-wizard-list">
      <span id={labelId}>{`${label}:`}</span>
      <ul
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={items.length > 0 ? optionId(current) : undefined}
        onKeyDown={onKeyDown}
      >
        {items.map((name, i) => (
          <li
            key={name}
            id={optionId(i)}
            role="option"
            aria-selected={i === current}
            className={i === current ? 'current' : undefined}
            onClick={() => onCurrent(i)}
            onDoubleClick={() => onActivate(name)}
          >
            {name}
          </li>
        ))}
      </ul>
    </div>
  )
}
