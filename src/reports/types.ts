// A report as Print Preview shows it: pages of placed bands whose controls carry their final text.
// Produced by buildReport (src/reports/build.ts); headless, no React or DOM.
import type { ControlStyle } from '../model/types'

/** A control with its text worked out. x, y, w, h are pixels relative to its band's top-left. */
export interface PlacedControl {
  id: string
  kind: 'label' | 'textbox' | 'line'
  x: number
  y: number
  w: number
  h: number
  /** Label caption, formatted text box value, '#Error' for an expression that failed; '' for a line. */
  text: string
  /** A copy of the control's style ({} when it has none). */
  style: ControlStyle
}

export type BandKind = 'reportHeader' | 'pageHeader' | 'groupHeader' | 'detail' | 'groupFooter' | 'pageFooter' | 'reportFooter'

/**
 * One printed section. `level` (Group Header/Footer only) is the index of the group in
 * `ReportDef.groups` (0 = outermost). Bands stack top to bottom in page order, starting at the top
 * margin; the Page Footer is the last band of every page and sits at the bottom margin.
 */
export interface PlacedBand {
  kind: BandKind
  level?: number
  height: number
  controls: PlacedControl[]
}

/** A4 at 96 dpi: portrait 794x1123, landscape 1123x794 (margins 48px on every side). */
export interface RenderedPage {
  /** 1-based. */
  number: number
  width: number
  height: number
  bands: PlacedBand[]
}

export interface RenderedReport {
  /** At least one page. */
  pages: RenderedPage[]
  /** Pupil-facing notes, each at most once (e.g. "This report is wider than the page."). */
  warnings: string[]
  /** Rows in the record source. */
  rowCount: number
}
