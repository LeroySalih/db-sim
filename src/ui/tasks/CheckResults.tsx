// What Check found: a summary line, then each check with ✓ / ✗ / ? and its message, and any
// misconception messages under a failing check.
import { useEffect, useRef } from 'react'
import type { CheckResult } from '../../checks/types'
import type { TaskRun } from '../../tasks/run'

export const ALL_PASSED = 'All checks passed ✓'
export const SOME_UNSURE = "Some parts couldn't be checked."
export const passedCount = (passed: number, total: number) => `${passed} of ${total} checks passed`
export const couldNotCheck = (reason: string) => `We couldn't check this part: ${reason}`

const MARK: Record<CheckResult['status'], { sign: string; label: string }> = {
  pass: { sign: '✓', label: 'Passed' },
  fail: { sign: '✗', label: 'Not yet' },
  unsure: { sign: '?', label: "Couldn't check" },
}

export function CheckResults({ run }: { run: TaskRun }) {
  const passed = run.results.filter((r) => r.status === 'pass').length
  const ref = useRef<HTMLDivElement>(null)
  // The sidebar may be scrolled: bring each new set of results into view.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [run])
  return (
    <div className="ts-results" role="status" ref={ref}>
      <p className={`ts-summary ${run.allPassed ? 'ts-summary-pass' : ''}`}>
        {run.allPassed ? ALL_PASSED : passedCount(passed, run.results.length)}
      </p>
      {run.hasUnsure && <p className="ts-summary-unsure">{SOME_UNSURE}</p>}
      <ul className="ts-result-list" aria-label="Check results" role="list">
        {run.results.map((r) => (
          <li key={r.checkId} className={`ts-result ts-result-${r.status}`}>
            <span className="ts-mark" role="img" aria-label={MARK[r.status].label}>
              {MARK[r.status].sign}
            </span>
            <div className="ts-result-body">
              <span>{r.status === 'unsure' ? couldNotCheck(r.message) : r.message}</span>
              {r.status !== 'pass' && r.misconceptions.length > 0 && (
                <ul className="ts-misconceptions">
                  {r.misconceptions.map((m) => (
                    <li key={m.id}>{m.message}</li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
