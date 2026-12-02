// Report Design view (Plan 4 Task 10): the report's bands (./BandCanvas), the field list (the Record
// Source's fields: double-click, Enter or drag one onto a band to add a bound text box: in Detail
// with its label in the Page Header, as the Stepped layout; elsewhere with its label beside it), the
// property sheet (./ReportProps), the Group, Sort, and Total pane (./GroupSortPane), the section
// menu (show or hide the Report and Page Header/Footer), and the Report Design and Page Setup ribbon
// tabs (View; Group & Sort; Add Existing Fields; Label, Text Box, Line; Bold, Italic, Align; Delete;
// Portrait, Landscape). A control past the right margin of the page shows the engine's
// "This report is wider than the page." here too.
//
// Same shell plumbing as Form Design (../forms/FormDesign): the report being edited lives here and
// every change is mirrored into the document's draft (the close prompt), cleared by a successful
// save; all editing goes through the pure functions of src/reports/edit.ts and the workspace only
// changes through saveReport on the app's op queue. Ctrl+Z undoes the last change (one level). Keys
// are handled on this view's own elements and only while it is the active document; Ctrl+S is
// ignored inside a dialog. A property being typed is committed before Save, a view switch and
// leaving the document. Unsaved changes follow a rename of their table or query.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import { followRenames, sourceRenames } from '../../designer/renames'
import { resolveRecordSource } from '../../exprs/recordSource'
import type { ControlStyle, ReportControlKind, ReportDef } from '../../model/types'
import { reportsOf } from '../../model/types'
import {
  addControl,
  allControls,
  bandKey,
  deleteControl,
  findControl,
  getBand,
  moveControl,
  nextFreeX,
  nextFreeY,
  parseBandKey,
  resizeControl,
  sectionsShown,
  setBandHeight,
  setControlStyle,
  setOrientation,
  showSections,
  usableWidth,
  type BandRef,
} from '../../reports/edit'
import { widerThanPage, WIDER_THAN_PAGE } from '../../reports/paginate'
import { missingSourceMessage, sourceExists } from '../../workspace/forms'
import { emptyReport, saveReport } from '../../workspace/reports'
import { checkObjectName } from '../../workspace/workspace'
import { usePointerDrag } from '../designer/usePointerDrag'
import { NO_RECORD_SOURCE } from '../forms/ControlProps'
import { ViewIcon } from '../icons'
import { SaveAsDialog } from '../SaveAsDialog'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc, useRibbonGroups, type RibbonCommand } from '../viewHost'
import { BandCanvas, shownBands, type ReportSelection, type SelectMode } from './BandCanvas'
import { GroupSortPane } from './GroupSortPane'
import { ReportProps } from './ReportProps'
import '../forms/formDesign.css'
import './reportDesign.css'

export { NO_RECORD_SOURCE }
// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const SAVE_REPORT_FIRST = 'You must save the report first. Do you want to save it now?'
export const NO_SOURCE_FIELD_LIST = 'This report has no Record Source. Choose one in the Property Sheet.'
export const sectionsDeleted = (which: 'report' | 'page') =>
  `The ${which === 'report' ? 'Report' : 'Page'} Header and Footer sections and the controls in them will be deleted.`
export const sectionMenuItem = (show: boolean, which: 'report' | 'page') => `${show ? 'Show' : 'Hide'} ${which === 'report' ? 'Report' : 'Page'} Header/Footer`

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const OK_CANCEL = [
  { label: 'OK', value: 'ok' },
  { label: 'Cancel', value: 'cancel' },
]
const STEP = 4
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
const savedReportOf = (reports: ReportDef[], name: string) => reports.find((r) => same(r.name, name))
const isTextEntry = (el: Element) => el.closest('input, textarea, select') !== null

interface Ui {
  def: ReportDef
  sel: ReportSelection
}

/** The selection with controls and sections that no longer exist dropped. */
function validSelection(def: ReportDef, sel: ReportSelection): ReportSelection {
  if (sel.kind === 'section') {
    const ref = parseBandKey(sel.key)
    return ref && shownBands(def).some((b) => b.key === sel.key) ? sel : { kind: 'report' }
  }
  if (sel.kind === 'controls') {
    const ids = sel.ids.filter((id) => findControl(def, id))
    return ids.length === sel.ids.length ? sel : ids.length === 0 ? { kind: 'report' } : { kind: 'controls', ids }
  }
  return sel
}

export function ReportDesign({ doc }: ViewProps) {
  const { state, run, confirm, dispatch } = useApp()
  const isActive = useIsActiveDoc(doc.id)
  const name = doc.kind === 'report' ? doc.name : ''
  const docDraft = doc.kind === 'report' ? doc.draft : undefined
  const isNewDoc = doc.kind === 'report' && doc.isNew === true
  const model = state.ws.model
  const saved = isNewDoc ? undefined : savedReportOf(reportsOf(model), name)

  const [ui, setUiState] = useState<Ui>(() => ({ def: docDraft ?? saved ?? emptyReport('', name), sel: { kind: 'report' } }))
  const uiRef = useRef(ui)
  const setUi = (next: Ui) => {
    uiRef.current = next
    setUiState(next)
  }
  const [showFields, setShowFields] = useState(true)
  const [showGroups, setShowGroups] = useState(false)
  const dirty = useRef(docDraft !== undefined)
  const saving = useRef(false)
  const undoRef = useRef<Ui | null>(null)
  const latest = useRef({ ws: state.ws, name, isNewDoc, isActive })
  useLayoutEffect(() => {
    latest.current = { ws: state.ws, name, isNewDoc, isActive }
  })
  const rootRef = useRef<HTMLElement>(null)
  const [saveAs, setSaveAs] = useState<{ initial: string; resolve: (name: string | null) => void } | null>(null)

  const flushRef = useRef<(() => Promise<boolean> | boolean) | null>(null)
  const registerFlush = useCallback((f: (() => Promise<boolean> | boolean) | null) => {
    flushRef.current = f
  }, [])
  const flushPending = async () => (flushRef.current ? flushRef.current() : true)

  // With no unsaved changes, follow the saved report (e.g. its source table renamed elsewhere).
  useEffect(() => {
    if (dirty.current || !saved) return
    if (JSON.stringify(uiRef.current.def) === JSON.stringify(saved)) return
    setUi({ def: saved, sel: validSelection(saved, uiRef.current.sel) })
  }, [saved])

  // Unsaved changes follow a rename of the table or query they use (and so does the undo step).
  const prevModel = useRef(model)
  useEffect(() => {
    const renames = sourceRenames(prevModel.current, model)
    prevModel.current = model
    if (renames.size === 0) return
    if (undoRef.current) undoRef.current = { ...undoRef.current, def: followRenames(undoRef.current.def, renames) }
    if (!dirty.current) return
    const def = followRenames(uiRef.current.def, renames)
    if (def === uiRef.current.def) return
    setUi({ ...uiRef.current, def })
    dispatch({ type: 'setDraft', id: doc.id, draft: def })
  }, [model, dispatch, doc.id])

  // ---- focus (only after a user action, and only while this document is active) ----

  const focusTarget = useRef<string | null>(null)
  const focusControlSoon = (id: string | null) => {
    focusTarget.current = id ?? ''
  }
  useLayoutEffect(() => {
    const id = focusTarget.current
    if (id === null) return
    focusTarget.current = null
    if (!latest.current.isActive) return
    const el = id === '' ? null : rootRef.current?.querySelector<HTMLElement>(`[data-ctl-id="${id.replace(/["\\]/g, '\\$&')}"]`)
    ;(el ?? rootRef.current)?.focus()
  })

  // ---- changing the report ----

  const getDef = () => uiRef.current.def

  /** Applies a change (undoable) and mirrors it into the document's draft. */
  const change = (def: ReportDef, sel: ReportSelection = uiRef.current.sel) => {
    if (def === uiRef.current.def) {
      if (sel !== uiRef.current.sel) setUi({ ...uiRef.current, sel })
      return
    }
    undoRef.current = uiRef.current
    const named = { ...def, name: latest.current.name }
    setUi({ def: named, sel: validSelection(named, sel) })
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: named })
  }

  const undo = () => {
    const prev = undoRef.current
    if (!prev) return
    undoRef.current = null
    const named = { ...prev.def, name: latest.current.name }
    setUi({ def: named, sel: validSelection(named, prev.sel) })
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: named })
    focusControlSoon(prev.sel.kind === 'controls' ? (prev.sel.ids[0] ?? null) : null)
  }

  const selectedIds = (): string[] => {
    const s = uiRef.current.sel
    return s.kind === 'controls' ? s.ids.filter((id) => findControl(uiRef.current.def, id)) : []
  }
  const setSel = (sel: ReportSelection) => setUi({ ...uiRef.current, sel })
  const select = (id: string, mode: SelectMode) => {
    const ids = selectedIds()
    if (mode === 'replace') setSel({ kind: 'controls', ids: [id] })
    else setSel({ kind: 'controls', ids: ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id] })
  }

  /** Where new controls go: the selected band, the first selected control's band, else Detail. */
  const targetBand = (): BandRef => {
    const s = uiRef.current.sel
    if (s.kind === 'section') return parseBandKey(s.key) ?? 'detail'
    const first = selectedIds()[0]
    return (first && findControl(uiRef.current.def, first)?.band) || 'detail'
  }

  /**
   * Adds a control (a field gives a bound text box and its label) at `at`, or else after the
   * band's last control: to its right while there is room on the page, otherwise on a new line.
   */
  const add = (kind: ReportControlKind, opts: { field?: string; band?: BandRef; at?: { x: number; y: number } } = {}) => {
    const ref = opts.band ?? targetBand()
    let r = uiRef.current.def
    if (!getBand(r, ref)) return
    const stepped = opts.field !== undefined && ref === 'detail' && sectionsShown(r, 'page')
    let at = opts.at
    if (!at) {
      const width = opts.field !== undefined ? (stepped ? 140 : 248) : kind === 'label' ? 80 : 120
      const x = nextFreeX(r, ref)
      if (x + width <= usableWidth(r.page.orientation)) at = { x, y: ref === 'detail' && stepped ? 0 : 4 }
      else {
        const y = nextFreeY(r, ref)
        r = setBandHeight(r, ref, Math.max(getBand(r, ref)!.height, y + 24))
        at = { x: 0, y }
      }
    }
    const next = addControl(r, ref, kind, at, opts.field !== undefined ? { field: opts.field, label: stepped ? 'pageHeader' : 'beside' } : {})
    const band = getBand(next, ref)!
    const added = band.controls[band.controls.length - 1]
    change(next, { kind: 'controls', ids: [added.id] })
    focusControlSoon(added.id)
  }

  const moveSelected = (dx: number, dy: number, ids = selectedIds()) => change(ids.reduce((f, id) => moveControl(f, id, dx, dy), uiRef.current.def))
  const resizeSelected = (dw: number, dh: number, ids = selectedIds()) => change(ids.reduce((f, id) => resizeControl(f, id, dw, dh), uiRef.current.def))
  const deleteSelected = () => {
    const ids = selectedIds()
    if (ids.length === 0) return
    change(
      ids.reduce((f, id) => deleteControl(f, id), uiRef.current.def),
      { kind: 'report' },
    )
    focusControlSoon(null)
  }
  const styleSelected = (patch: Partial<ControlStyle>) => {
    const ids = selectedIds()
    if (ids.length > 0) change(setControlStyle(uiRef.current.def, ids, patch))
  }

  const toggleSections = async (which: 'report' | 'page') => {
    const r = uiRef.current.def
    const show = !sectionsShown(r, which)
    const [h, f] = which === 'report' ? [r.reportHeader, r.reportFooter] : [r.pageHeader, r.pageFooter]
    if (!show && h.controls.length + f.controls.length > 0) {
      const answer = await confirm({ title: APP_TITLE, message: sectionsDeleted(which), buttons: OK_CANCEL, kind: 'warning' })
      if (answer !== 'ok') return
    }
    change(showSections(uiRef.current.def, which, show))
  }

  const openSectionMenu = (e: MouseEvent<HTMLElement>, ref: BandRef) => {
    e.preventDefault()
    if (!latest.current.isActive) return
    setSel({ kind: 'section', key: bandKey(ref) })
    const r = uiRef.current.def
    // From the keyboard (the menu key, Shift+F10) there is no pointer: open below the element.
    const box = e.currentTarget.getBoundingClientRect()
    const fromKeys = e.clientX === 0 && e.clientY === 0
    dispatch({
      type: 'showMenu',
      menu: {
        x: fromKeys ? box.left : e.clientX,
        y: fromKeys ? box.top + Math.min(box.height, 24) : e.clientY,
        label: 'Section',
        items: (['report', 'page'] as const).map((which) => ({
          label: sectionMenuItem(!sectionsShown(r, which), which),
          onSelect: () => void toggleSections(which),
        })),
      },
    })
  }

  // ---- saving and switching views ----

  const askName = () => new Promise<string | null>((resolve) => setSaveAs({ initial: latest.current.name, resolve }))

  /** Saves the report. Resolves true only when it was saved (or there was nothing to save). */
  async function save(): Promise<boolean> {
    if (saving.current) return false
    saving.current = true
    try {
      if (!(await flushPending())) return false
      const isNew = latest.current.isNewDoc
      if (!dirty.current && !isNew) return true
      if (uiRef.current.def.source.trim() === '') {
        await confirm(errorDialog(NO_RECORD_SOURCE))
        return false
      }
      if (isNew) {
        const chosen = await askName()
        if (chosen === null) return false
        const r = await run((ws) => saveReport(ws, { ...uiRef.current.def, name: chosen }))
        if (!r.ok) return false
        dirty.current = false
        setUi({ ...uiRef.current, def: savedReportOf(reportsOf(r.value.model), chosen) ?? { ...uiRef.current.def, name: chosen } })
        dispatch({ type: 'setDraft', id: doc.id, draft: undefined, name: chosen })
        return true
      }
      const current = latest.current.name
      const r = await run((ws) => saveReport(ws, { ...uiRef.current.def, name: current }, current))
      if (!r.ok) return false
      dirty.current = false
      setUi({ ...uiRef.current, def: savedReportOf(reportsOf(r.value.model), current) ?? uiRef.current.def })
      dispatch({ type: 'setDraft', id: doc.id, draft: undefined })
      return true
    } finally {
      saving.current = false
    }
  }

  /** Before Print Preview: what is typed is committed, and unsaved changes must be saved first. */
  async function canSwitchView(view: string): Promise<boolean> {
    if (view === 'design') return true
    if (!(await flushPending())) return false
    if (!dirty.current && !latest.current.isNewDoc) return true
    const answer = await confirm({ title: APP_TITLE, message: SAVE_REPORT_FIRST, buttons: YES_NO, kind: 'question' })
    if (answer !== 'yes') return false
    return save()
  }

  const switchToPreview = async () => {
    if (await canSwitchView('preview')) dispatch({ type: 'setView', id: doc.id, view: 'preview' })
  }

  const commit = (): boolean | Promise<boolean> => (flushRef.current ? flushRef.current() : true)

  useDocHandlers(doc.id, { onSave: save, canSwitchView, commit })

  // ---- the record source ----

  const def = ui.def
  const hasSource = def.source.trim() !== ''
  const exists = hasSource && sourceExists(model, def.source)
  const resolved = useMemo(() => (exists ? resolveRecordSource(state.ws, def.source) : null), [exists, state.ws, def.source])
  const fieldNames = resolved?.ok ? resolved.rs.columns : null
  const prompts = resolved?.ok ? resolved.rs.prompts : []
  const sourceProblem = !hasSource ? null : !exists ? missingSourceMessage(def.source) : resolved && !resolved.ok ? resolved.message : null
  const missing = new Set(
    fieldNames === null
      ? []
      : allControls(def)
          .filter(({ control: c }) => c.kind === 'textbox' && c.source && !c.source.startsWith('=') && !fieldNames.some((n) => same(n, c.source as string)))
          .map(({ control }) => control.id),
  )
  const wide = widerThanPage(
    allControls(def).map(({ control }) => control.rect),
    def.page.orientation,
  )

  // ---- the ribbon ----

  const ids = ui.sel.kind === 'controls' ? ui.sel.ids.filter((id) => findControl(def, id)) : []
  const chosen = ids.map((id) => findControl(def, id)!.control)
  const allHave = (test: (s: ControlStyle) => boolean) => chosen.length > 0 && chosen.every((c) => test(c.style ?? {}))
  const noneSelected = chosen.length === 0
  const align = (value: ControlStyle['align'], label: string, id: string): RibbonCommand => ({
    id,
    label,
    disabled: noneSelected,
    pressed: allHave((s) => s.align === value),
    onClick: () => styleSelected({ align: allHave((s) => s.align === value) ? undefined : value }),
  })
  const orientation = (value: ReportDef['page']['orientation'], label: string): RibbonCommand => ({
    id: value,
    label,
    pressed: def.page.orientation === value,
    onClick: () => change(setOrientation(uiRef.current.def, value)),
  })
  useRibbonGroups(doc.id, [
    {
      id: 'views',
      label: 'Views',
      tab: 'Report Design',
      commands: [{ id: 'view', label: 'View', icon: <ViewIcon width={24} height={24} />, onClick: () => void switchToPreview() }],
    },
    {
      id: 'grouping',
      label: 'Grouping & Totals',
      tab: 'Report Design',
      commands: [{ id: 'groupSort', label: 'Group & Sort', pressed: showGroups, onClick: () => setShowGroups((v) => !v) }],
    },
    {
      id: 'tools',
      label: 'Tools',
      tab: 'Report Design',
      commands: [{ id: 'fields', label: 'Add Existing Fields', pressed: showFields, onClick: () => setShowFields((v) => !v) }],
    },
    {
      id: 'controls',
      label: 'Controls',
      tab: 'Report Design',
      commands: [
        { id: 'label', label: 'Label', onClick: () => add('label') },
        { id: 'textbox', label: 'Text Box', onClick: () => add('textbox') },
        { id: 'line', label: 'Line', onClick: () => add('line') },
      ],
    },
    {
      id: 'font',
      label: 'Font',
      tab: 'Report Design',
      commands: [
        {
          id: 'bold',
          label: 'Bold',
          disabled: noneSelected,
          pressed: allHave((s) => s.bold === true),
          onClick: () => styleSelected({ bold: !allHave((s) => s.bold === true) }),
        },
        {
          id: 'italic',
          label: 'Italic',
          disabled: noneSelected,
          pressed: allHave((s) => s.italic === true),
          onClick: () => styleSelected({ italic: !allHave((s) => s.italic === true) }),
        },
        align('left', 'Align Left', 'alignLeft'),
        align('center', 'Center', 'alignCenter'),
        align('right', 'Align Right', 'alignRight'),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      tab: 'Report Design',
      commands: [{ id: 'delete', label: 'Delete', disabled: noneSelected, onClick: deleteSelected }],
    },
    {
      id: 'pageLayout',
      label: 'Page Layout',
      tab: 'Page Setup',
      commands: [orientation('portrait', 'Portrait'), orientation('landscape', 'Landscape')],
    },
  ])

  // ---- keys (this view's own elements only, and only while active) ----

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!latest.current.isActive) return
    if ((e.target as Element).closest('[role="dialog"]')) return
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey
    if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
    } else if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z' && !isTextEntry(e.target as Element)) {
      e.preventDefault()
      undo()
    }
  }

  const onControlKey = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (!latest.current.isActive || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target !== e.currentTarget) return
    if (!selectedIds().includes(id)) select(id, 'replace')
    const arrow = ARROWS[e.key]
    if (arrow) {
      e.preventDefault()
      if (e.shiftKey) resizeSelected(arrow[0] * STEP, arrow[1] * STEP)
      else moveSelected(arrow[0] * STEP, arrow[1] * STEP)
    } else if (e.key === 'Delete') {
      e.preventDefault()
      deleteSelected()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setSel({ kind: 'report' })
    }
  }

  // ---- the field list ----

  const [ghost, setGhost] = useState<{ field: string; x: number; y: number } | null>(null)
  const drag = usePointerDrag()
  const beginFieldDrag = (field: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    drag(e, {
      onMove: (_dx, _dy, ev) => setGhost({ field, x: ev.clientX, y: ev.clientY }),
      onStop: () => setGhost(null),
      onDrop: (_dx, _dy, ev) => {
        if (!latest.current.isActive) return
        const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.clientX, ev.clientY) : null
        const start = hit ?? (ev.target instanceof Element ? ev.target : null)
        const bandEl = start?.closest<HTMLElement>('[data-fd-section]')
        if (!bandEl || !rootRef.current?.contains(bandEl)) return
        const ref = parseBandKey(bandEl.getAttribute('data-fd-section') ?? '')
        if (!ref) return
        const r = bandEl.getBoundingClientRect()
        add('textbox', { field, band: ref, at: { x: ev.clientX - r.left, y: ev.clientY - r.top } })
      },
    })
  }

  const onFieldKeyDown = (field: string, e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      add('textbox', { field })
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const sib = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
      ;(sib as HTMLElement | null)?.focus()
    }
  }

  const tables = model.tables.map((t) => t.name).sort(byName)
  const queries = model.queries.map((q) => q.name).sort(byName)

  return (
    <section
      ref={rootRef}
      aria-label={`${name}: Design View`}
      data-testid="doc-body"
      data-doc-kind="report"
      data-doc-view="design"
      className="form-design report-design"
      tabIndex={-1}
      aria-keyshortcuts="Control+S Control+Z Delete Shift+ArrowRight"
      onKeyDown={onRootKeyDown}
    >
      <div className="rd-main">
        {wide && (
          <p role="status" className="rd-warning">
            {WIDER_THAN_PAGE}
          </p>
        )}
        <div className="fd-canvas-wrap">
          <BandCanvas
            def={def}
            selection={ui.sel}
            missing={missing}
            onSelect={select}
            onSelectSection={(key) => setSel({ kind: 'section', key })}
            onSelectReport={() => setSel({ kind: 'report' })}
            onDragEnd={(mode, dragIds, dx, dy) => (mode === 'move' ? moveSelected(dx, dy, dragIds) : resizeSelected(dx, dy, dragIds))}
            onControlKey={onControlKey}
            onSectionMenu={openSectionMenu}
          />
        </div>
        {showGroups && (
          <GroupSortPane
            def={def}
            getDef={getDef}
            fields={fieldNames}
            noFieldsMessage={sourceProblem ?? NO_RECORD_SOURCE}
            onChange={(next) => change(next)}
            onClose={() => setShowGroups(false)}
          />
        )}
      </div>
      <div className="fd-side">
        {showFields && (
          <section className="fd-fields" aria-label="Field List">
            <div className="fd-pane-title">Field List</div>
            {!hasSource ? (
              <p className="fd-note">{NO_SOURCE_FIELD_LIST}</p>
            ) : sourceProblem !== null || fieldNames === null ? (
              <p role="alert" className="fd-note fd-problem">
                {sourceProblem}
              </p>
            ) : (
              <div role="listbox" aria-label="Fields" className="fd-field-list">
                {fieldNames.map((f) => (
                  <div
                    key={f}
                    role="option"
                    aria-selected={false}
                    tabIndex={0}
                    className="fd-field"
                    onDoubleClick={() => add('textbox', { field: f })}
                    onKeyDown={(e) => onFieldKeyDown(f, e)}
                    onPointerDown={(e) => beginFieldDrag(f, e)}
                  >
                    {f}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        <section className="fd-sheet" aria-label="Property Sheet">
          <div className="fd-pane-title">Property Sheet</div>
          <ReportProps
            docId={doc.id}
            def={def}
            getDef={getDef}
            selection={ui.sel}
            fields={fieldNames}
            prompts={prompts}
            sourceProblem={sourceProblem}
            tables={tables}
            queries={queries}
            onChange={(next) => change(next)}
            registerFlush={registerFlush}
          />
        </section>
      </div>
      {ghost && (
        <div className="fd-ghost" style={{ left: ghost.x + 8, top: ghost.y + 8 }} aria-hidden="true">
          {ghost.field}
        </div>
      )}
      {saveAs && (
        <SaveAsDialog
          label="Report Name"
          initial={saveAs.initial}
          validate={(n) => checkObjectName(latest.current.ws, n)}
          onDone={(n) => {
            setSaveAs(null)
            saveAs.resolve(n)
          }}
        />
      )}
    </section>
  )
}
