// Form Design view (Plan 4 Task 6): the canvas with its three sections (./ControlCanvas), the
// field list (the Record Source's fields: double-click, Enter or drag one onto a section to add a
// label and a bound control), the property sheet (./ControlProps) and the Form Design ribbon tab
// (View; Add Existing Fields; the toolbox: Label, Text Box, Check Box, Combo Box; Bold, Italic,
// Align; Delete).
//
// The form being edited (a FormDef, whose control ids identify controls across remounts) lives
// here and every change is mirrored into the document's `draft`, so the shell's close prompt
// appears; a successful save clears it. All editing goes through the pure functions of
// src/forms/edit.ts; the workspace is only changed by saveForm on the app's op queue. Ctrl+Z undoes
// the last edit (one level). Keys are handled on this view's own elements, only while it is the
// active document; Ctrl+S is ignored inside a dialog. A property being typed is committed before
// Save, a view switch and leaving the document (`flushPending`).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { APP_TITLE, errorDialog, useApp } from '../../app/store'
import {
  addControl,
  allControls,
  deleteControl,
  findControl,
  moveControl,
  nextFreeY,
  resizeControl,
  setControlStyle,
  setSectionHeight,
  type SectionKey,
} from '../../forms/edit'
import { sourceFields, type SourceField } from '../../forms/generate'
import type { ControlStyle, FormControlKind, FormDef } from '../../model/types'
import { formsOf } from '../../model/types'
import { emptyForm, missingSourceMessage, saveForm, sourceExists } from '../../workspace/forms'
import { checkObjectName } from '../../workspace/workspace'
import { followRenames, sourceRenames } from '../../designer/renames'
import { usePointerDrag } from '../designer/usePointerDrag'
import { ViewIcon } from '../icons'
import { SaveAsDialog } from '../SaveAsDialog'
import type { ViewProps } from '../Shell'
import { useDocHandlers, useIsActiveDoc, useRibbonGroups, type RibbonCommand } from '../viewHost'
import { ControlCanvas, type DesignSelection, type SelectMode } from './ControlCanvas'
import { ControlProps, NO_RECORD_SOURCE, unknownFieldMessage } from './ControlProps'
import './formDesign.css'

export { NO_RECORD_SOURCE, unknownFieldMessage }
// Drafted wording (see docs/superpowers/plans/ui-wording-for-review.md).
export const SAVE_FORM_FIRST = 'You must save the form first. Do you want to save it now?'
export const NO_SOURCE_FIELD_LIST = 'This form has no Record Source. Choose one in the Property Sheet.'

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
]
const STEP = 4
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const FIELD_X = 16

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })
const savedFormOf = (forms: FormDef[], name: string) => forms.find((f) => same(f.name, name))
const isTextEntry = (el: Element) => el.closest('input, textarea, select') !== null

interface Ui {
  def: FormDef
  sel: DesignSelection
}

/** The kind of control a field gets: a Yes/No field a check box, a lookup field a combo box. */
const kindFor = (f: SourceField): FormControlKind => (f.type === 'YesNo' ? 'checkbox' : f.lookupValues ? 'combobox' : 'textbox')

export function FormDesign({ doc }: ViewProps) {
  const { state, run, confirm, dispatch } = useApp()
  const isActive = useIsActiveDoc(doc.id)
  const name = doc.kind === 'form' ? doc.name : ''
  const docDraft = doc.kind === 'form' ? doc.draft : undefined
  const isNewDoc = doc.kind === 'form' && doc.isNew === true
  const model = state.ws.model
  // A new form's name is only a placeholder: a saved form of that name is another form.
  const saved = isNewDoc ? undefined : savedFormOf(formsOf(model), name)

  // `ui` is what renders; `uiRef` is the same state for code that runs after an await.
  const [ui, setUiState] = useState<Ui>(() => ({ def: docDraft ?? saved ?? emptyForm('', name), sel: { kind: 'form' } }))
  const uiRef = useRef(ui)
  const setUi = (next: Ui) => {
    uiRef.current = next
    setUiState(next)
  }
  const [showFields, setShowFields] = useState(true)
  const dirty = useRef(docDraft !== undefined)
  const saving = useRef(false)
  /** One level of undo: the form and selection before the last edit. */
  const undoRef = useRef<Ui | null>(null)
  const latest = useRef({ ws: state.ws, name, isNewDoc, isActive })
  useLayoutEffect(() => {
    latest.current = { ws: state.ws, name, isNewDoc, isActive }
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const [saveAs, setSaveAs] = useState<{ initial: string; resolve: (name: string | null) => void } | null>(null)

  /** The property sheet's "commit what is typed" function. */
  const flushRef = useRef<(() => Promise<boolean> | boolean) | null>(null)
  const registerFlush = useCallback((f: (() => Promise<boolean> | boolean) | null) => {
    flushRef.current = f
  }, [])
  const flushPending = async () => (flushRef.current ? flushRef.current() : true)

  // With no unsaved changes, follow the saved form (e.g. its source table renamed elsewhere).
  useEffect(() => {
    if (dirty.current || !saved) return
    if (JSON.stringify(uiRef.current.def) === JSON.stringify(saved)) return
    setUi({ def: saved, sel: uiRef.current.sel })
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

  // ---- changing the form ----

  const getDef = () => uiRef.current.def

  /** Applies a change (undoable) and mirrors it into the document's draft. */
  const change = (def: FormDef, sel: DesignSelection = uiRef.current.sel) => {
    if (def === uiRef.current.def) {
      if (sel !== uiRef.current.sel) setUi({ ...uiRef.current, sel })
      return
    }
    undoRef.current = uiRef.current
    const named = { ...def, name: latest.current.name }
    setUi({ def: named, sel })
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: named })
  }

  const undo = () => {
    const prev = undoRef.current
    if (!prev) return
    undoRef.current = null
    const named = { ...prev.def, name: latest.current.name }
    setUi({ def: named, sel: prev.sel })
    dirty.current = true
    dispatch({ type: 'setDraft', id: doc.id, draft: named })
    focusControlSoon(prev.sel.kind === 'controls' ? (prev.sel.ids[0] ?? null) : null)
  }

  const selectedIds = (): string[] => {
    const s = uiRef.current.sel
    return s.kind === 'controls' ? s.ids.filter((id) => findControl(uiRef.current.def, id)) : []
  }
  const setSel = (sel: DesignSelection) => setUi({ ...uiRef.current, sel })

  const select = (id: string, mode: SelectMode) => {
    const ids = selectedIds()
    if (mode === 'replace') setSel({ kind: 'controls', ids: [id] })
    else setSel({ kind: 'controls', ids: ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id] })
  }

  /** The section new controls go to: the selected section, the first selected control's, else Detail. */
  const targetSection = (): SectionKey => {
    const s = uiRef.current.sel
    if (s.kind === 'section') return s.section
    const first = selectedIds()[0]
    return (first && findControl(uiRef.current.def, first)?.section) || 'detail'
  }

  /** Adds a control (a field gives a label + bound control) at `at`, or below the section's last control. */
  const add = (kind: FormControlKind, opts: { field?: SourceField; section?: SectionKey; at?: { x: number; y: number } } = {}) => {
    const section = opts.section ?? targetSection()
    let f = uiRef.current.def
    let at = opts.at
    if (!at) {
      const y = nextFreeY(f, section)
      f = setSectionHeight(f, section, Math.max(f[section].height, y + 24 + 8))
      at = { x: FIELD_X, y }
    }
    const field = opts.field
    const next = addControl(f, section, kind, at, field ? { field: field.name, ...(field.lookupValues ? { rowSource: field.lookupValues } : {}) } : {})
    const added = next[section].controls[next[section].controls.length - 1]
    change(next, { kind: 'controls', ids: [added.id] })
    focusControlSoon(added.id)
  }

  const addField = (field: SourceField, section?: SectionKey, at?: { x: number; y: number }) => add(kindFor(field), { field, section, at })

  const moveSelected = (dx: number, dy: number, ids = selectedIds()) => {
    change(ids.reduce((f, id) => moveControl(f, id, dx, dy), uiRef.current.def))
  }
  const resizeSelected = (dw: number, dh: number, ids = selectedIds()) => {
    change(ids.reduce((f, id) => resizeControl(f, id, dw, dh), uiRef.current.def))
  }
  const deleteSelected = () => {
    const ids = selectedIds()
    if (ids.length === 0) return
    change(
      ids.reduce((f, id) => deleteControl(f, id), uiRef.current.def),
      { kind: 'form' },
    )
    focusControlSoon(null)
  }
  const styleSelected = (patch: Partial<ControlStyle>) => {
    const ids = selectedIds()
    if (ids.length > 0) change(setControlStyle(uiRef.current.def, ids, patch))
  }

  // ---- saving and switching views ----

  const askName = () => new Promise<string | null>((resolve) => setSaveAs({ initial: latest.current.name, resolve }))

  /** Saves the form. Resolves true only when it was saved (or there was nothing to save). */
  async function save(): Promise<boolean> {
    if (saving.current) return false
    saving.current = true
    try {
      if (!(await flushPending())) return false
      const isNew = latest.current.isNewDoc
      if (!dirty.current && !isNew) return true
      const def = uiRef.current.def
      if (def.source.trim() === '') {
        await confirm(errorDialog(NO_RECORD_SOURCE))
        return false
      }
      if (isNew) {
        const chosen = await askName()
        if (chosen === null) return false
        const r = await run((ws) => saveForm(ws, { ...uiRef.current.def, name: chosen }))
        if (!r.ok) return false
        dirty.current = false
        setUi({ ...uiRef.current, def: savedFormOf(formsOf(r.value.model), chosen) ?? { ...uiRef.current.def, name: chosen } })
        dispatch({ type: 'setDraft', id: doc.id, draft: undefined, name: chosen })
        return true
      }
      const current = latest.current.name
      const r = await run((ws) => saveForm(ws, { ...uiRef.current.def, name: current }, current))
      if (!r.ok) return false
      dirty.current = false
      setUi({ ...uiRef.current, def: savedFormOf(formsOf(r.value.model), current) ?? uiRef.current.def })
      dispatch({ type: 'setDraft', id: doc.id, draft: undefined })
      return true
    } finally {
      saving.current = false
    }
  }

  /** Before Form View: what is typed is committed, and unsaved changes must be saved first. */
  async function canSwitchView(view: string): Promise<boolean> {
    if (view === 'design') return true
    if (!(await flushPending())) return false
    if (!dirty.current && !latest.current.isNewDoc) return true
    const answer = await confirm({ title: APP_TITLE, message: SAVE_FORM_FIRST, buttons: YES_NO, kind: 'question' })
    if (answer !== 'yes') return false
    return save()
  }

  const switchToFormView = async () => {
    if (await canSwitchView('form')) dispatch({ type: 'setView', id: doc.id, view: 'form' })
  }

  /** Leaving the document (another tab, closing it): the property being typed goes into the draft. */
  const commit = (): boolean | Promise<boolean> => (flushRef.current ? flushRef.current() : true)

  useDocHandlers(doc.id, { onSave: save, canSwitchView, commit })

  // ---- the ribbon ----

  const ids = ui.sel.kind === 'controls' ? ui.sel.ids.filter((id) => findControl(ui.def, id)) : []
  const chosen = ids.map((id) => findControl(ui.def, id)!.control)
  const allHave = (test: (s: ControlStyle) => boolean) => chosen.length > 0 && chosen.every((c) => test(c.style ?? {}))
  const noneSelected = chosen.length === 0
  const align = (value: ControlStyle['align'], label: string, id: string): RibbonCommand => ({
    id,
    label,
    disabled: noneSelected,
    pressed: allHave((s) => s.align === value),
    onClick: () => styleSelected({ align: allHave((s) => s.align === value) ? undefined : value }),
  })
  useRibbonGroups(doc.id, [
    {
      id: 'views',
      label: 'Views',
      tab: 'Form Design',
      commands: [{ id: 'view', label: 'View', icon: <ViewIcon width={24} height={24} />, onClick: () => void switchToFormView() }],
    },
    {
      id: 'tools',
      label: 'Tools',
      tab: 'Form Design',
      commands: [{ id: 'fields', label: 'Add Existing Fields', pressed: showFields, onClick: () => setShowFields((v) => !v) }],
    },
    {
      id: 'controls',
      label: 'Controls',
      tab: 'Form Design',
      commands: [
        { id: 'label', label: 'Label', onClick: () => add('label') },
        { id: 'textbox', label: 'Text Box', onClick: () => add('textbox') },
        { id: 'checkbox', label: 'Check Box', onClick: () => add('checkbox') },
        { id: 'combobox', label: 'Combo Box', onClick: () => add('combobox') },
      ],
    },
    {
      id: 'font',
      label: 'Font',
      tab: 'Form Design',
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
      tab: 'Form Design',
      commands: [{ id: 'delete', label: 'Delete', disabled: noneSelected, onClick: deleteSelected }],
    },
  ])

  // ---- keys (this view's own elements only, and only while active) ----

  const onRootKeyDown = (e: KeyboardEvent) => {
    if (!latest.current.isActive) return
    // Keys inside the view's own dialog (Save As) are its own.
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
      setSel({ kind: 'form' })
    }
  }

  // ---- the field list ----

  const def = ui.def
  const hasSource = def.source.trim() !== ''
  const exists = hasSource && sourceExists(model, def.source)
  const fields = exists ? sourceFields(state.ws, def.source) : []
  const fieldNames = exists ? fields.map((f) => f.name) : null
  const missing = new Set(
    fieldNames === null
      ? []
      : allControls(def)
          .filter(({ control: c }) => c.kind !== 'label' && c.source && !c.source.startsWith('=') && !fieldNames.some((n) => same(n, c.source as string)))
          .map(({ control }) => control.id),
  )

  const [ghost, setGhost] = useState<{ field: string; x: number; y: number } | null>(null)
  const drag = usePointerDrag()
  const beginFieldDrag = (field: SourceField, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    drag(e, {
      onMove: (_dx, _dy, ev) => setGhost({ field: field.name, x: ev.clientX, y: ev.clientY }),
      onStop: () => setGhost(null),
      onDrop: (_dx, _dy, ev) => {
        if (!latest.current.isActive) return
        // Look under the pointer (a touch pointer stays captured by the element it started on).
        const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.clientX, ev.clientY) : null
        const start = hit ?? (ev.target instanceof Element ? ev.target : null)
        const sectionEl = start?.closest<HTMLElement>('[data-fd-section]')
        if (!sectionEl || !rootRef.current?.contains(sectionEl)) return
        const r = sectionEl.getBoundingClientRect()
        addField(field, sectionEl.getAttribute('data-fd-section') as SectionKey, { x: ev.clientX - r.left, y: ev.clientY - r.top })
      },
    })
  }

  const onFieldKeyDown = (field: SourceField, e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      addField(field)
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
      data-doc-kind="form"
      data-doc-view="design"
      className="form-design"
      tabIndex={-1}
      aria-keyshortcuts="Control+S Control+Z Delete Shift+ArrowRight"
      onKeyDown={onRootKeyDown}
    >
      <div className="fd-canvas-wrap">
        <ControlCanvas
          def={def}
          selection={ui.sel}
          missing={missing}
          onSelect={select}
          onSelectSection={(section) => setSel({ kind: 'section', section })}
          onSelectForm={() => setSel({ kind: 'form' })}
          onDragEnd={(mode, dragIds, dx, dy) => (mode === 'move' ? moveSelected(dx, dy, dragIds) : resizeSelected(dx, dy, dragIds))}
          onControlKey={onControlKey}
        />
      </div>
      <div className="fd-side">
        {showFields && (
          <section className="fd-fields" aria-label="Field List">
            <div className="fd-pane-title">Field List</div>
            {!hasSource ? (
              <p className="fd-note">{NO_SOURCE_FIELD_LIST}</p>
            ) : !exists ? (
              <p role="alert" className="fd-note fd-problem">
                {missingSourceMessage(def.source)}
              </p>
            ) : (
              <div role="listbox" aria-label="Fields" className="fd-field-list">
                {fields.map((f) => (
                  <div
                    key={f.name}
                    role="option"
                    aria-selected={false}
                    tabIndex={0}
                    className="fd-field"
                    onDoubleClick={() => addField(f)}
                    onKeyDown={(e) => onFieldKeyDown(f, e)}
                    onPointerDown={(e) => beginFieldDrag(f, e)}
                  >
                    {f.name}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        <section className="fd-sheet" aria-label="Property Sheet">
          <div className="fd-pane-title">Property Sheet</div>
          <ControlProps
            docId={doc.id}
            def={def}
            getDef={getDef}
            selection={ui.sel}
            fields={fieldNames}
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
          label="Form Name"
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
