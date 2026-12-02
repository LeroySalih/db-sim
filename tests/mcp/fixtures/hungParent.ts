// A stand-in for the server: starts a check whose reference SQL never finishes and prints the worker's
// pid, then waits. The test SIGKILLs this process and expects the worker's watchdog to end the worker.
import { createChecker } from '../../../mcp/checker'
import type { Lesson } from '../../../src/content/types'

const lesson = {
  id: 'hung', unitId: 'u', title: 'Hung', order: 1, status: 'draft', revision: 1, bodyHtml: '<p>x</p>', hints: [],
  exercise: {
    start: { scenario: 'library', relationships: true },
    successCriteria: [{ id: 'r', text: 'Rows.', checks: [{ id: 'c1', kind: 'query', query: 'q', orderMatters: false, columnOrderMatters: false,
      referenceSql: 'SELECT COUNT(*) FROM tblBooks a, tblBooks b, tblBooks c, tblBooks d, tblBooks e, tblBooks f, tblBooks g, tblBooks h' }] }],
  },
} as unknown as Lesson

const checker = createChecker({ timeoutMs: 120_000, memoryMb: 100_000 })
void checker.check(lesson, 'U').catch(() => {})
const timer = setInterval(() => {
  const pid = checker.pid()
  if (pid) { process.stdout.write(`worker ${pid}\n`); clearInterval(timer) }
}, 50)
setInterval(() => {}, 1000)
