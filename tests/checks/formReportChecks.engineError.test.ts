// An unexpected report-engine failure must be 'unsure' ("couldn't check"), never a wrong 'fail'.
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/reports/build', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/reports/build')>()
  return { ...real, buildReport: vi.fn(async () => ({ ok: false as const, message: real.REPORT_FAILED })) }
})

const { runChecks } = await import('../../src/checks/runChecks')
const { generateReport } = await import('../../src/reports/generate')
const { taskHiddenData, taskLibraryModel, taskVisibleData } = await import('../../src/tasks/library')
const { newWorkspace } = await import('../../src/workspace/workspace')

describe('report result check when the engine fails', () => {
  it('is unsure, not fail', async () => {
    const ws = newWorkspace(structuredClone(taskLibraryModel), structuredClone(taskVisibleData))
    const rep = generateReport(
      { name: 'rptBooks', source: 'tblBooks', fields: ['Title', 'Price'], groups: [], sort: [], summaries: [{ field: 'Price', kinds: ['Count'] }], layout: 'stepped', orientation: 'portrait' },
      ws,
    )
    const [r] = await runChecks(
      [{ id: 'x', kind: 'report', source: 'tblBooks', result: { referenceModel: taskLibraryModel, visible: taskVisibleData, hidden: taskHiddenData, totals: [{ band: 'reportFooter', fn: 'Count', referenceSql: 'SELECT COUNT(*) FROM tblBooks' }] } }],
      { model: { ...ws.model, reports: [rep] }, data: ws.data },
    )
    expect([r.status, r.message]).toEqual(['unsure', "Couldn't check this report: The report could not be built."])
  })
})
