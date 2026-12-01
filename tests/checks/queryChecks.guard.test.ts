import { expect, test, vi } from 'vitest'
import { runChecks } from '../../src/checks/runChecks'
import type { Check } from '../../src/checks/types'
import type { GridColumn } from '../../src/model/types'
import { hiddenData, libraryModel, visibleData } from '../fixtures/library'

// A bug in misconception detection must never turn a plain fail into unsure.
vi.mock('../../src/checks/misconceptions', () => ({
  detectMisconceptions: () => Promise.reject(new Error('detector bug')),
}))

const col = (field: string, criteria: string[] = []): GridColumn => ({ table: 'tblBooks', field, show: true, criteria })

test('a failing query still fails when misconception detection throws', async () => {
  const check: Check = {
    id: 'q',
    kind: 'query',
    query: 'qryCheap',
    referenceSql: 'SELECT Title, Price FROM tblBooks WHERE Price < 10',
    referenceModel: libraryModel,
    visible: visibleData,
    hidden: hiddenData,
    orderMatters: false,
    columnOrderMatters: false,
  }
  const q = { name: 'qryCheap', sources: ['tblBooks'], joins: [], totals: false, columns: [col('Title'), col('Price', ['<12'])] }
  const [r] = await runChecks([check], { model: { ...structuredClone(libraryModel), queries: [q] }, data: structuredClone(visibleData) })
  expect(r).toMatchObject({
    status: 'fail',
    message: 'Your query returned 7 rows; the expected answer has 6. Check your criteria.',
    misconceptions: [],
  })
})
