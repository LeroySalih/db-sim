// Create → Form (quick form) and Create → Form Wizard, registered by the shell as create handlers
// (see `registerCreateHandler` in ../commands).
import { errorDialog } from '../../app/store'
import { generateForm, sourceFields, uniqueObjectName } from '../../forms/generate'
import { saveForm } from '../../workspace/forms'
import type { CreateHandler } from '../commands'
import { FormWizard } from './FormWizard'

/** Drafted wording: Create → Form with no table or query selected and none open in a datasheet. */
export const QUICK_FORM_NO_SOURCE = 'Select a table or query in the Navigation Pane first, and then click Form.'

/** Create → Form Wizard: the wizard dialog, starting on the selected table or query. */
export const formWizardHandler: CreateHandler = (ctx) =>
  ctx.showModal((close) => <FormWizard initial={ctx.selected} openObject={ctx.openObject} close={close} />)

/**
 * Create → Form: a Columnar form of every field of the selected table or query (else the active
 * datasheet's), named after it (with a number added, since names are shared), saved and opened in Form View.
 */
export const quickFormHandler: CreateHandler = async (ctx) => {
  const sel = ctx.selected
  if (!sel) {
    await ctx.app.confirm(errorDialog(QUICK_FORM_NO_SOURCE))
    return
  }
  const state = ctx.app.getState()
  const openNames = state.docs.flatMap((d) => (d.kind === 'relationships' ? [] : [d.name]))
  const name = uniqueObjectName(state.ws, sel.name, openNames)
  const fields = sourceFields(state.ws, sel.name).map((f) => f.name)
  const def = generateForm({ name, source: sel.name, fields, layout: 'columnar', title: sel.name }, state.ws)
  const r = await ctx.app.run((ws) => saveForm(ws, def))
  if (!r.ok) return
  await ctx.openObject('form', name, 'form')
}
