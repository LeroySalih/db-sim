// Report Wizard (Create → Report Wizard): one screen, not paged. Choose a table or query, move
// fields between Available and Selected, add up to two grouping levels (from the selected fields),
// up to two sort fields, summary options for number and currency fields, the layout, orientation
// and a title; Finish saves the report (`generateReport` + `saveReport`, name = title made unique)
// and opens it in Print Preview.
// Shown by the modal host (../ModalHost), which makes the rest of the window inert, keeps Tab
// inside, closes on Escape and gives focus back to the opener. While the report is being saved,
// Escape and Cancel do nothing.
import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { errorDialog, useApp } from '../../app/store'
import type { DocView, ObjectKind, ObjectRef } from '../../app/state'
import { uniqueObjectName } from '../../forms/generate'
import type { SortDir } from '../../model/types'
import {
  generateReportWithNotes,
  reportFields,
  summarisable,
  type GenerateReportOptions,
  type ReportLayout,
  type SummaryKind,
} from '../../reports/generate'
import type { Orientation } from '../../reports/paginate'
import { saveReport } from '../../workspace/reports'
import { checkObjectName } from '../../workspace/workspace'
import { FieldList } from '../forms/FormWizard'
import '../forms/forms.css'
import './reports.css'

interface Props {
  /** The table or query to start on (else the first table). */
  initial: ObjectRef | null
  /** Opens the new report through the shell (as the navigation pane does). */
  openObject: (kind: ObjectKind, name: string, view: DocView) => Promise<void>
  close: () => void
}

const MAX_GROUPS = 2
const SUMMARY_KINDS = ['Sum', 'Avg', 'Min', 'Max'] as const
const NONE = ''

type SortRow = { field: string; dir: SortDir }
const NO_SORT: SortRow[] = [
  { field: NONE, dir: 'asc' },
  { field: NONE, dir: 'asc' },
]
/** Row 1 empty: row 2 moves up when it is set, else both are cleared. */
const packSort = (s: SortRow[]): SortRow[] => (s[0].field !== NONE ? s : s[1].field !== NONE ? [s[1], NO_SORT[1]] : NO_SORT)

const sourceKey = (r: ObjectRef) => `${r.kind}:${r.name}`
const lower = (s: string) => s.toLowerCase()
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
const clamp = (i: number, n: number) => Math.max(0, Math.min(i, n - 1))

export function ReportWizard({ initial, openObject, close }: Props) {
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
  const [groupsRaw, setGroups] = useState<string[]>([])
  const [groupCur, setGroupCur] = useState(0)
  const [groupPick, setGroupPick] = useState(NONE)
  const [sortRaw, setSort] = useState<SortRow[]>(NO_SORT)
  const [sums, setSums] = useState<Record<string, SummaryKind[]>>({})
  const [countRows, setCountRows] = useState(false)
  const [layout, setLayout] = useState<ReportLayout>('stepped')
  const [orientation, setOrientation] = useState<Orientation>('portrait')
  const [title, setTitle] = useState(start?.name ?? '')
  const [titleEdited, setTitleEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const fieldInfo = useMemo(() => (source ? reportFields(ws, source.name) : []), [ws, source])
  const fields = fieldInfo.map((f) => f.name)
  const available = fields.filter((f) => !chosen.includes(f))

  // Grouping, sorting and summaries only ever use fields that are still selected.
  const groups = groupsRaw.filter((g) => chosen.includes(g))
  const groupChoices = chosen.filter((f) => !groups.includes(f))
  const pick = groupChoices.includes(groupPick) ? groupPick : (groupChoices[0] ?? NONE)
  const sortChoices = chosen.filter((f) => !groups.includes(f))
  const sort = sortRaw.map((s) => (sortChoices.includes(s.field) ? s : { ...s, field: NONE }))
  const numeric = fieldInfo.filter((f) => summarisable(f.type) && chosen.includes(f.name) && !groups.includes(f.name))

  const options = (name: string, typed: string): GenerateReportOptions => ({
    name,
    source: source?.name ?? '',
    fields: chosen,
    groups,
    sort: sort.filter((s) => s.field !== NONE),
    summaries: [
      ...numeric.map((f) => ({ field: f.name, kinds: sums[f.name] ?? [] })).filter((s) => s.kinds.length > 0),
      ...(countRows ? [{ field: '*', kinds: ['Count' as const] }] : []),
    ],
    layout,
    orientation,
    title: typed,
  })
  // Notes the generator would give now (e.g. the report will be made landscape), shown as a status line.
  const preview = source && chosen.length > 0 ? generateReportWithNotes(options('x', 'x'), ws).notes : []

  const titleId = useId()
  const ids = {
    source: useId(),
    avail: useId(),
    chosen: useId(),
    groups: useId(),
    groupPick: useId(),
    title: useId(),
    layout: useId(),
    orientation: useId(),
    sort: useId(),
  }
  const sourceRef = useRef<HTMLSelectElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    sourceRef.current?.focus()
  }, [])

  const changeSource = (key: string) => {
    const next = sources.find((s) => sourceKey(s) === key) ?? null
    setSource(next)
    setChosen([])
    setAvailCur(0)
    setChosenCur(0)
    setGroups([])
    setSums({})
    setSort(NO_SORT)
    setCountRows(false)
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
    setGroups((g) => g.filter((f) => f !== name))
    dropSort(name)
    setChosenCur(clamp(i, chosen.length - 1))
  }
  const removeAll = () => {
    setChosen([])
    setGroups([])
    setSort(NO_SORT)
    setChosenCur(0)
  }

  const addGroup = () => {
    if (pick === NONE || groups.length >= MAX_GROUPS) return
    setGroups([...groups, pick])
    // a grouped field is sorted by its group: its sort row goes
    dropSort(pick)
    setGroupCur(groups.length)
  }
  const removeGroup = (name = groups[clamp(groupCur, groups.length)]) => {
    if (name === undefined) return
    const i = groups.indexOf(name)
    setGroups(groups.filter((g) => g !== name))
    setGroupCur(clamp(i, groups.length - 1))
  }
  const moveGroup = (by: -1 | 1) => {
    const i = clamp(groupCur, groups.length)
    const j = i + by
    if (groups.length < 2 || j < 0 || j >= groups.length) return
    const next = [...groups]
    ;[next[i], next[j]] = [next[j], next[i]]
    setGroups(next)
    setGroupCur(j)
  }

  // Sort rows are kept packed: row 2 is used only when row 1 is, so nothing hidden comes back later.
  // Clearing row 1 clears row 2; a field that leaves (removed, or grouped) gives up its row.
  const setSortField = (i: number, field: string) =>
    setSort((s) => (i === 0 && field === NONE ? NO_SORT : packSort(s.map((x, k) => (k === i ? { ...x, field } : x)))))
  const dropSort = (field: string) => setSort((s) => packSort(s.map((x) => (x.field === field ? { ...x, field: NONE } : x))))
  const toggleSortDir = (i: number) => setSort((s) => s.map((x, k) => (k === i ? { ...x, dir: x.dir === 'asc' ? 'desc' : 'asc' } : x)))
  const toggleSum = (field: string, kind: SummaryKind) =>
    setSums((s) => {
      const kinds = s[field] ?? []
      return { ...s, [field]: kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind] }
    })

  const finish = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busyRef.current || !source || chosen.length === 0) return
    busyRef.current = true
    setBusy(true)
    const done = () => {
      busyRef.current = false
      setBusy(false)
    }
    const typed = title.trim() || source.name
    const state = getState()
    const name = uniqueObjectName(state.ws, typed, state.docs.flatMap((d) => (d.kind === 'relationships' ? [] : [d.name])))
    const problem = checkObjectName(state.ws, name)
    if (problem) {
      await confirm(errorDialog(problem))
      done()
      titleRef.current?.focus()
      titleRef.current?.select()
      return
    }
    // An empty title gives the report's name as its title (the generator's `||`).
    const { def } = generateReportWithNotes(options(name, title.trim()), state.ws)
    // A failed save shows its message (the op queue's message box); the wizard stays open.
    const r = await run((w) => saveReport(w, def))
    if (!r.ok) {
      done()
      return
    }
    close()
    await openObject('report', name, 'preview')
  }

  const cancel = () => {
    if (!busyRef.current) close()
  }

  // The modal host closes on Escape unless it is already handled: while saving, or while an input
  // method is composing text, Escape must not close the wizard.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (busyRef.current || e.nativeEvent.isComposing)) e.preventDefault()
  }

  return (
    <div className="dialog-backdrop">
      <div className="dialog form-wizard report-wizard" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <div className="dialog-title" id={titleId}>
          Report Wizard
        </div>
        <form className="form-wizard-body" onSubmit={(e) => void finish(e)}>
          <p className="form-wizard-intro">Which fields do you want on your report?</p>
          <div className="form-wizard-row">
            <label htmlFor={ids.source}>Tables/Queries</label>
            <select ref={sourceRef} id={ids.source} value={source ? sourceKey(source) : ''} onChange={(e) => changeSource(e.target.value)}>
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

          <div className="report-wizard-columns">
            <fieldset className="report-wizard-box">
              <legend>Do you want to add any grouping levels?</legend>
              <div className="report-wizard-grouping">
                <div className="form-wizard-row">
                  <label htmlFor={ids.groupPick}>Group by field</label>
                  <select id={ids.groupPick} value={pick} disabled={groupChoices.length === 0} onChange={(e) => setGroupPick(e.target.value)}>
                    {groupChoices.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="report-wizard-group-buttons">
                  <button type="button" aria-label="Add group" disabled={pick === NONE || groups.length >= MAX_GROUPS} onClick={addGroup}>
                    &gt;
                  </button>
                  <button type="button" aria-label="Remove group" disabled={groups.length === 0} onClick={() => removeGroup()}>
                    &lt;
                  </button>
                  <button type="button" aria-label="Move group up" disabled={groups.length < 2 || clamp(groupCur, groups.length) === 0} onClick={() => moveGroup(-1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Move group down"
                    disabled={groups.length < 2 || clamp(groupCur, groups.length) === groups.length - 1}
                    onClick={() => moveGroup(1)}
                  >
                    ↓
                  </button>
                </div>
                <FieldList
                  id={ids.groups}
                  label="Grouping levels"
                  items={groups}
                  current={clamp(groupCur, groups.length)}
                  onCurrent={setGroupCur}
                  onActivate={(name) => removeGroup(name)}
                  activateKey="Delete"
                />
              </div>
            </fieldset>

            <fieldset className="report-wizard-box">
              <legend>What sort order do you want for the records?</legend>
              {sort.map((s, i) => {
                const n = i + 1
                const fieldId = `${ids.sort}-${n}`
                const disabled = i > 0 && sort[i - 1].field === NONE
                return (
                  <div key={n} className="report-wizard-sort">
                    <label htmlFor={fieldId}>{`Sort field ${n}`}</label>
                    <select id={fieldId} value={s.field} disabled={disabled} onChange={(e) => setSortField(i, e.target.value)}>
                      <option value={NONE}>(none)</option>
                      {sortChoices
                        .filter((f) => f === s.field || !sort.some((o, k) => k !== i && o.field === f))
                        .map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                    </select>
                    <button type="button" aria-label={`Sort order ${n}`} disabled={disabled} onClick={() => toggleSortDir(i)}>
                      {s.dir === 'asc' ? 'Ascending' : 'Descending'}
                    </button>
                  </div>
                )
              })}
            </fieldset>
          </div>

          <fieldset className="report-wizard-box">
            <legend>Summary Options</legend>
            {numeric.length > 0 && (
              <table className="report-wizard-summary">
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    {SUMMARY_KINDS.map((k) => (
                      <th key={k} scope="col">
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {numeric.map((f) => (
                    <tr key={f.name}>
                      <th scope="row">{f.name}</th>
                      {SUMMARY_KINDS.map((k) => (
                        <td key={k}>
                          <input
                            type="checkbox"
                            aria-label={`${k} of ${f.name}`}
                            checked={(sums[f.name] ?? []).includes(k)}
                            onChange={() => toggleSum(f.name, k)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <label>
              <input type="checkbox" checked={countRows} onChange={(e) => setCountRows(e.target.checked)} />
              Count rows
            </label>
          </fieldset>

          <div className="report-wizard-columns">
            <fieldset className="form-wizard-layout">
              <legend>Layout</legend>
              <label>
                <input type="radio" name={ids.layout} checked={layout === 'stepped'} onChange={() => setLayout('stepped')} />
                Stepped
              </label>
              <label>
                <input type="radio" name={ids.layout} checked={layout === 'block'} onChange={() => setLayout('block')} />
                Block
              </label>
            </fieldset>
            <fieldset className="form-wizard-layout">
              <legend>Orientation</legend>
              <label>
                <input type="radio" name={ids.orientation} checked={orientation === 'portrait'} onChange={() => setOrientation('portrait')} />
                Portrait
              </label>
              <label>
                <input type="radio" name={ids.orientation} checked={orientation === 'landscape'} onChange={() => setOrientation('landscape')} />
                Landscape
              </label>
            </fieldset>
          </div>
          <p className="report-wizard-note" role="status">
            {preview.join(' ')}
          </p>

          <div className="form-wizard-row">
            <label htmlFor={ids.title}>What title do you want for your report?</label>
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
            <button type="button" onClick={cancel}>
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
