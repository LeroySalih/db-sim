// The Group, Sort, and Total pane of Report Design (Plan 4 Task 10), opened from the ribbon's
// Group & Sort under the design. One row per grouping level ("Group on <field>": the field, the
// order, with/without a header section, with/without a footer section, Up/Down/Delete) and per sort
// field ("Sort by <field>": the field, the order, Up/Down/Delete), then Add a group / Add a sort,
// which offer the Record Source's fields not used yet. At most two of each (a third is refused with
// a message). Turning a section off, or deleting a group, whose sections hold controls asks first:
// the controls go with the section.
//
// Every change goes through src/reports/edit.ts and `onChange` (ReportDesign's single change path).
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { errorDialog, useApp, APP_TITLE } from '../../app/store'
import type { ReportDef, SortDir } from '../../model/types'
import { addGroup, addSort, MAX_GROUPS, MAX_SORTS, moveGroup, moveSort, removeGroup, removeSort, setGroup, setSort, unknownFieldMessage } from '../../reports/edit'

// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const TOO_MANY_GROUPS = 'A report can have no more than two grouping levels.'
export const TOO_MANY_SORTS = 'A report can have no more than two sort fields.'
export const groupSectionsDeleted = (field: string) => `The Group Header and Footer sections of '${field}' and the controls in them will be deleted.`
/** Choose a field, when every field of the Record Source is already used at this kind of level. */
export const NO_MORE_FIELDS = 'Every field of the Record Source is already used here.'
export const groupSectionDeleted = (part: 'Header' | 'Footer', field: string) => `The Group ${part} section of '${field}' and the controls in it will be deleted.`

const OK_CANCEL = [
  { label: 'OK', value: 'ok' },
  { label: 'Cancel', value: 'cancel' },
]
const ORDERS: [SortDir, string][] = [
  ['asc', 'ascending'],
  ['desc', 'descending'],
]
const lower = (s: string) => s.toLowerCase()

interface Props {
  def: ReportDef
  /** The latest report, for changes made after a question. */
  getDef: () => ReportDef
  /** The Record Source's fields, or null when there are none to offer. */
  fields: string[] | null
  /** Why there are no fields (shown when Add a group / Add a sort is clicked). */
  noFieldsMessage: string
  onChange: (next: ReportDef) => void
  onClose: () => void
}

export function GroupSortPane({ def, getDef, fields, noFieldsMessage, onChange, onClose }: Props) {
  const { confirm } = useApp()
  const [choosing, setChoosing] = useState<'group' | 'sort' | null>(null)
  const addGroupRef = useRef<HTMLButtonElement>(null)
  const addSortRef = useRef<HTMLButtonElement>(null)
  const chooserRef = useRef<HTMLDivElement>(null)
  const focusAfter = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (choosing) chooserRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus()
  }, [choosing])
  useLayoutEffect(() => {
    const el = focusAfter.current
    focusAfter.current = null
    el?.focus()
  })

  const apply = (next: ReportDef) => {
    if (next !== getDef()) onChange(next)
  }
  const ask = async (message: string) => (await confirm({ title: APP_TITLE, message, buttons: OK_CANCEL, kind: 'warning' })) === 'ok'
  const holdsControls = (kind: 'header' | 'footer', i: number) => {
    const b = kind === 'header' ? getDef().groupHeaders[i] : getDef().groupFooters[i]
    return (b?.controls.length ?? 0) > 0
  }

  const startAdd = async (what: 'group' | 'sort') => {
    const r = getDef()
    if (what === 'group' && r.groups.length >= MAX_GROUPS) return void (await confirm(errorDialog(TOO_MANY_GROUPS)))
    if (what === 'sort' && r.sort.length >= MAX_SORTS) return void (await confirm(errorDialog(TOO_MANY_SORTS)))
    if (fields === null) return void (await confirm(errorDialog(noFieldsMessage)))
    setChoosing(what)
  }

  const used = choosing === 'group' ? def.groups.map((g) => g.field) : def.sort.map((s) => s.field)
  const offered = (fields ?? []).filter((f) => !used.some((u) => lower(u) === lower(f)))

  const pick = (field: string) => {
    const what = choosing
    setChoosing(null)
    focusAfter.current = what === 'group' ? addGroupRef.current : addSortRef.current
    if (what === 'group') apply(addGroup(getDef(), field))
    else if (what === 'sort') apply(addSort(getDef(), field))
  }

  const onChooserKey = (e: KeyboardEvent<HTMLElement>, field: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      pick(field)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      focusAfter.current = choosing === 'group' ? addGroupRef.current : addSortRef.current
      setChoosing(null)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const sib = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
      ;(sib as HTMLElement | null)?.focus()
    }
  }

  const toggleSection = async (i: number, kind: 'header' | 'footer', on: boolean) => {
    const g = getDef().groups[i]
    if (!g) return
    if (!on && holdsControls(kind, i) && !(await ask(groupSectionDeleted(kind === 'header' ? 'Header' : 'Footer', g.field)))) return
    apply(setGroup(getDef(), i, { [kind]: on }))
  }

  const deleteGroup = async (i: number) => {
    const g = getDef().groups[i]
    if (!g) return
    if ((holdsControls('header', i) || holdsControls('footer', i)) && !(await ask(groupSectionsDeleted(g.field)))) return
    focusAfter.current = addGroupRef.current
    apply(removeGroup(getDef(), i))
  }

  /** A level's Field choices: the source's fields less those the other levels of its kind use (picking one would be refused). */
  const fieldOptions = (current: string, others: string[]) => {
    const list = (fields ?? []).filter((f) => lower(f) === lower(current) || !others.some((o) => lower(o) === lower(f)))
    return list.some((f) => lower(f) === lower(current)) ? list : [current, ...list]
  }
  /** A level whose field is not in the Record Source (e.g. after the Record Source changed). */
  const missing = (field: string) =>
    fields !== null && !fields.some((f) => lower(f) === lower(field)) ? (
      <span role="alert" className="gs-missing">
        {unknownFieldMessage(field, def.source)}
      </span>
    ) : null

  const moveButtons = (i: number, n: number, move: (from: number, to: number) => void, remove: () => void) => (
    <span className="gs-buttons">
      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}>
        Up
      </button>
      <button type="button" aria-label="Move down" disabled={i === n - 1} onClick={() => move(i, i + 1)}>
        Down
      </button>
      <button type="button" aria-label="Delete" onClick={remove}>
        Delete
      </button>
    </span>
  )

  return (
    <section className="gs-pane" aria-label="Group, Sort, and Total">
      <div className="fd-pane-title gs-title">
        <span>Group, Sort, and Total</span>
        <button type="button" className="gs-close" aria-label="Close Group, Sort, and Total" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="gs-rows">
        {def.groups.map((g, i) => (
          <div key={`g${i}`} role="group" aria-label={`Group on ${g.field}`} className="gs-row">
            <span className="gs-lead">Group on</span>
            <select aria-label="Field" value={g.field} onChange={(e) => apply(setGroup(getDef(), i, { field: e.target.value }))}>
              {fieldOptions(g.field, def.groups.filter((_, j) => j !== i).map((o) => o.field)).map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select aria-label="Order" value={g.dir} onChange={(e) => apply(setGroup(getDef(), i, { dir: e.target.value as SortDir }))}>
              {ORDERS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            <select aria-label="Header section" value={g.header ? 'yes' : 'no'} onChange={(e) => void toggleSection(i, 'header', e.target.value === 'yes')}>
              <option value="yes">with a header section</option>
              <option value="no">without a header section</option>
            </select>
            <select aria-label="Footer section" value={g.footer ? 'yes' : 'no'} onChange={(e) => void toggleSection(i, 'footer', e.target.value === 'yes')}>
              <option value="yes">with a footer section</option>
              <option value="no">without a footer section</option>
            </select>
            {moveButtons(
              i,
              def.groups.length,
              (from, to) => apply(moveGroup(getDef(), from, to)),
              () => void deleteGroup(i),
            )}
            {missing(g.field)}
          </div>
        ))}
        {def.sort.map((s, i) => (
          <div key={`s${i}`} role="group" aria-label={`Sort by ${s.field}`} className="gs-row">
            <span className="gs-lead">Sort by</span>
            <select aria-label="Field" value={s.field} onChange={(e) => apply(setSort(getDef(), i, { field: e.target.value }))}>
              {fieldOptions(s.field, def.sort.filter((_, j) => j !== i).map((o) => o.field)).map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select aria-label="Order" value={s.dir} onChange={(e) => apply(setSort(getDef(), i, { dir: e.target.value as SortDir }))}>
              {ORDERS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            {moveButtons(
              i,
              def.sort.length,
              (from, to) => apply(moveSort(getDef(), from, to)),
              () => {
                focusAfter.current = addSortRef.current
                apply(removeSort(getDef(), i))
              },
            )}
            {missing(s.field)}
          </div>
        ))}
      </div>
      <div className="gs-add">
        <button ref={addGroupRef} type="button" onClick={() => void startAdd('group')}>
          Add a group
        </button>
        <button ref={addSortRef} type="button" onClick={() => void startAdd('sort')}>
          Add a sort
        </button>
      </div>
      {choosing && offered.length === 0 && (
        <p className="gs-chooser gs-none" role="status">
          {NO_MORE_FIELDS}
        </p>
      )}
      {choosing && offered.length > 0 && (
        <div ref={chooserRef} role="listbox" aria-label="Choose a field" className="gs-chooser">
          {offered.map((f) => (
            <div key={f} role="option" aria-selected={false} tabIndex={0} className="fd-field" onClick={() => pick(f)} onKeyDown={(e) => onChooserKey(e, f)}>
              {f}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
