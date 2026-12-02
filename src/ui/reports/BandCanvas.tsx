// The Report Design canvas (Plan 4 Task 10): the report selector, then the report's bands stacked
// with Access's section names (Report Header, Page Header, Group Header (<field>), Detail, Group
// Footer (<field>), Page Footer, Report Footer), each a grid with its controls. The Report and Page
// Header/Footer are drawn only while shown; a group's header or footer only when it has one. A line
// marks the right edge of the page's printable width.
//
// Presentational: ReportDesign owns the report and the selection; the canvas itself is the shared
// ../designer/DesignCanvas. Right-clicking a section bar or grid opens the section menu
// (`onSectionMenu`).
import type { KeyboardEvent, MouseEvent } from 'react'
import type { ReportControl, ReportDef } from '../../model/types'
import { bandsOf, MAX_WIDTH, sectionsShown, usableWidth, type BandRef } from '../../reports/edit'
import { DesignCanvas, type SelectMode } from '../designer/DesignCanvas'

export type { SelectMode }

export type ReportSelection = { kind: 'report' } | { kind: 'section'; key: string } | { kind: 'controls'; ids: string[] }

/** Access's name for a band of `r`. */
export function bandLabel(r: ReportDef, ref: BandRef): string {
  if (typeof ref !== 'string') {
    const header = 'groupHeader' in ref
    const g = r.groups[header ? ref.groupHeader : ref.groupFooter]
    return `Group ${header ? 'Header' : 'Footer'} (${g?.field ?? ''})`
  }
  return { reportHeader: 'Report Header', pageHeader: 'Page Header', detail: 'Detail', pageFooter: 'Page Footer', reportFooter: 'Report Footer' }[ref]
}

/** The bands the designer shows. */
export function shownBands(r: ReportDef) {
  const report = sectionsShown(r, 'report')
  const page = sectionsShown(r, 'page')
  return bandsOf(r).filter(({ ref }) => {
    if (ref === 'reportHeader' || ref === 'reportFooter') return report
    if (ref === 'pageHeader' || ref === 'pageFooter') return page
    if (typeof ref === 'string') return true
    return 'groupHeader' in ref ? r.groups[ref.groupHeader]?.header === true : r.groups[ref.groupFooter]?.footer === true
  })
}

/** The width the canvas is drawn at: the page's printable width, or more when a control reaches further. */
export function canvasWidth(r: ReportDef): number {
  const right = Math.max(0, ...bandsOf(r).flatMap(({ band }) => band.controls.map((c) => c.rect.x + c.rect.w)))
  return Math.min(MAX_WIDTH, Math.max(usableWidth(r.page.orientation), right + 48))
}

function content(c: ReportControl) {
  switch (c.kind) {
    case 'label':
      return c.caption ?? ''
    case 'line':
      return null
    default:
      return <span className="fd-text">{c.source || 'Unbound'}</span>
  }
}

interface Props {
  def: ReportDef
  selection: ReportSelection
  missing: Set<string>
  onSelect: (id: string, mode: SelectMode) => void
  onSelectSection: (key: string) => void
  onSelectReport: () => void
  onDragEnd: (mode: 'move' | 'resize', ids: string[], dx: number, dy: number) => void
  onControlKey: (e: KeyboardEvent<HTMLElement>, id: string) => void
  onSectionMenu: (e: MouseEvent<HTMLElement>, ref: BandRef) => void
}

export function BandCanvas({ def, selection, missing, onSelect, onSelectSection, onSelectReport, onDragEnd, onControlKey, onSectionMenu }: Props) {
  const usable = usableWidth(def.page.orientation)
  return (
    <DesignCanvas
      width={canvasWidth(def)}
      selectorLabel="Report selector"
      objectSelected={selection.kind === 'report'}
      selectedSection={selection.kind === 'section' ? selection.key : null}
      selectedIds={selection.kind === 'controls' ? selection.ids : []}
      sections={shownBands(def).map(({ ref, key, band }) => ({
        key,
        label: bandLabel(def, ref),
        height: band.height,
        controls: band.controls,
        onContextMenu: (e: MouseEvent<HTMLElement>) => onSectionMenu(e, ref),
      }))}
      missing={missing}
      content={content}
      onSelect={onSelect}
      onSelectSection={onSelectSection}
      onSelectObject={onSelectReport}
      onDragEnd={onDragEnd}
      onControlKey={onControlKey}
      overlay={<div className="rd-page-edge" style={{ left: usable + 1 }} aria-hidden="true" title="Right margin of the page" />}
    />
  )
}
