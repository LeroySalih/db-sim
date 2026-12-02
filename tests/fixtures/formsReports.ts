import type { Band, FormDef, ReportDef } from '../../src/model/types'

export const band = (height = 24): Band => ({ height, controls: [] })

export const formDef = (over: Partial<FormDef> = {}): FormDef => ({
  name: 'frmBooks',
  source: 'tblBooks',
  defaultView: 'single',
  width: 480,
  header: { height: 40, controls: [{ id: 'h1', kind: 'label', name: 'lblTitle', caption: 'Books', rect: { x: 8, y: 8, w: 120, h: 24 } }] },
  detail: {
    height: 120,
    controls: [
      { id: 'c1', kind: 'textbox', name: 'Title', source: 'Title', rect: { x: 100, y: 8, w: 200, h: 24 } },
      { id: 'c2', kind: 'textbox', name: 'Price', source: 'Price', rect: { x: 100, y: 36, w: 100, h: 24 } },
    ],
  },
  footer: { height: 24, controls: [] },
  ...over,
})

export const reportDef = (over: Partial<ReportDef> = {}): ReportDef => ({
  name: 'rptBooks',
  source: 'tblBooks',
  groups: [{ field: 'Genre', dir: 'asc', header: true, footer: true }],
  sort: [{ field: 'Title', dir: 'asc' }],
  page: { orientation: 'portrait' },
  reportHeader: band(40),
  pageHeader: band(),
  groupHeaders: [band()],
  detail: { height: 24, controls: [{ id: 'd1', kind: 'textbox', name: 'Title', source: 'Title', rect: { x: 0, y: 0, w: 200, h: 20 } }] },
  groupFooters: [band()],
  pageFooter: band(),
  reportFooter: band(),
  ...over,
})
