// The Form Design canvas (Plan 4 Task 6): the form selector, then each section (Form Header,
// Detail, Form Footer) as a bar (selects the section) and a grid on which the controls sit at
// their bounds. Each section's controls are a multi-select listbox; a control is an option that
// can take focus (Tab goes from one to the next, and selects it).
//
// Presentational: FormDesign owns the form and the selection. The canvas itself (selection, pointer
// move and resize with a live preview, keys) is the shared ../designer/DesignCanvas.
import type { KeyboardEvent } from 'react'
import { SECTIONS, type SectionKey } from '../../forms/edit'
import type { FormControl, FormDef } from '../../model/types'
import { DesignCanvas, type SelectMode } from '../designer/DesignCanvas'

export type { SelectMode }

export const SECTION_LABELS: Record<SectionKey, string> = { header: 'Form Header', detail: 'Detail', footer: 'Form Footer' }

export type DesignSelection = { kind: 'form' } | { kind: 'section'; section: SectionKey } | { kind: 'controls'; ids: string[] }

interface Props {
  def: FormDef
  selection: DesignSelection
  /** Ids of bound controls whose field the Record Source does not have. */
  missing: Set<string>
  onSelect: (id: string, mode: SelectMode) => void
  onSelectSection: (section: SectionKey) => void
  onSelectForm: () => void
  onDragEnd: (mode: 'move' | 'resize', ids: string[], dx: number, dy: number) => void
  onControlKey: (e: KeyboardEvent<HTMLElement>, id: string) => void
}

/** What a control shows in Design view: a label its caption, a bound control its Control Source. */
function content(c: FormControl) {
  switch (c.kind) {
    case 'label':
      return c.caption ?? ''
    case 'checkbox':
      return <span className="fd-check" aria-hidden="true" />
    case 'combobox':
      return (
        <>
          <span className="fd-text">{c.source || 'Unbound'}</span>
          <span className="fd-arrow" aria-hidden="true">
            ▾
          </span>
        </>
      )
    default:
      return <span className="fd-text">{c.source || 'Unbound'}</span>
  }
}

export function ControlCanvas({ def, selection, missing, onSelect, onSelectSection, onSelectForm, onDragEnd, onControlKey }: Props) {
  return (
    <DesignCanvas
      width={def.width}
      selectorLabel="Form selector"
      objectSelected={selection.kind === 'form'}
      selectedSection={selection.kind === 'section' ? selection.section : null}
      selectedIds={selection.kind === 'controls' ? selection.ids : []}
      sections={SECTIONS.map((s) => ({ key: s, label: SECTION_LABELS[s], height: def[s].height, controls: def[s].controls }))}
      missing={missing}
      content={content}
      onSelect={onSelect}
      onSelectSection={(key) => onSelectSection(key as SectionKey)}
      onSelectObject={onSelectForm}
      onDragEnd={onDragEnd}
      onControlKey={onControlKey}
    />
  )
}
