// Create → Report (quick report) and Create → Report Wizard, registered by the shell as create
// handlers (see `registerCreateHandler` in ../commands).
import { APP_TITLE, errorDialog } from '../../app/store'
import { uniqueObjectName } from '../../forms/generate'
import { generateReportWithNotes, reportFields } from '../../reports/generate'
import { saveReport } from '../../workspace/reports'
import type { CreateHandler } from '../commands'
import { ReportWizard } from './ReportWizard'

/** Drafted wording: Create → Report with no table or query selected and none open in a datasheet. */
export const QUICK_REPORT_NO_SOURCE = 'Select a table or query in the Navigation Pane first, and then click Report.'

/** Create → Report Wizard: the wizard dialog, starting on the selected table or query. */
export const reportWizardHandler: CreateHandler = (ctx) =>
  ctx.showModal((close) => <ReportWizard initial={ctx.selected} openObject={ctx.openObject} close={close} />)

/**
 * Create → Report: a Stepped, portrait report of every field of the selected table or query (else
 * the active datasheet's), no grouping, named after it (with a number added, since names are
 * shared), saved and opened in Print Preview. Too many columns for portrait make it landscape, and
 * the pupil is told so (the generator's note, in a message box) once the preview is open.
 */
export const quickReportHandler: CreateHandler = async (ctx) => {
  const sel = ctx.selected
  if (!sel) {
    await ctx.app.confirm(errorDialog(QUICK_REPORT_NO_SOURCE))
    return
  }
  const state = ctx.app.getState()
  const openNames = state.docs.flatMap((d) => (d.kind === 'relationships' ? [] : [d.name]))
  const name = uniqueObjectName(state.ws, sel.name, openNames)
  const fields = reportFields(state.ws, sel.name).map((f) => f.name)
  const { def, notes } = generateReportWithNotes(
    { name, source: sel.name, fields, groups: [], sort: [], summaries: [], layout: 'stepped', orientation: 'portrait', title: sel.name },
    state.ws,
  )
  const r = await ctx.app.run((ws) => saveReport(ws, def))
  if (!r.ok) return
  await ctx.openObject('report', name, 'preview')
  if (notes.length > 0) await ctx.app.confirm({ title: APP_TITLE, message: notes.join(' '), buttons: [{ label: 'OK', value: 'ok' }], kind: 'info' })
}
