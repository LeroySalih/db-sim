// What Check found: a summary line, then each check with ✓ / ✗ / ? and its message, and any
// misconception messages under a failing check (only those that say something the check's own
// message doesn't already say). The sidebar's results area (role=status) announces it.
import { useEffect, useRef } from 'react'
import type { CheckResult } from '../../checks/types'
import { RUN_ERROR_ID, type TaskRun } from '../../tasks/run'

export const ALL_PASSED = 'All checks passed ✓'
export const SOME_UNSURE = "Some parts couldn't be checked."
export const passedCount = (passed: number, total: number) => `${passed} of ${total} checks passed`
export const couldNotCheck = (reason: string) => `We couldn't check this part: ${reason}`

const MARK: Record<CheckResult['status'], { sign: string; label: string }> = {
  pass: { sign: '✓', label: 'Passed' },
  fail: { sign: '✗', label: 'Not yet' },
  unsure: { sign: '?', label: "Couldn't check" },
}

/** Misconception messages worth listing under a result: not a repeat of the result's own message. */
export function extraMisconceptions(r: CheckResult): CheckResult['misconceptions'] {
  if (r.status === 'pass') return []
  const own = r.message.trim()
  return r.misconceptions.filter((m) => m.message.trim() !== own)
}

/** The text shown for one result: unsure checks say they couldn't be checked, except when the checks
 * could not run at all, whose message already says so. */
function resultText(r: CheckResult): string {
  return r.status === 'unsure' && r.checkId !== RUN_ERROR_ID ? couldNotCheck(r.message) : r.message
}

export function CheckResults({ run }: { run: TaskRun }) {
  const passed = run.results.filter((r) => r.status === 'pass').length
  const ref = useRef<HTMLDivElement>(null)
  // The sidebar may be scrolled: bring each new set of results into view.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [run])
  return (
    <div className="ts-results" ref={ref}>
      <p className={`ts-summary ${run.allPassed ? 'ts-summary-pass' : ''}`}>
        {run.allPassed ? ALL_PASSED : passedCount(passed, run.results.length)}
      </p>
      {run.hasUnsure && <p className="ts-summary-unsure">{SOME_UNSURE}</p>}
      <ul className="ts-result-list" aria-label="Check results" role="list">
        {run.results.map((r) => {
          const extra = extraMisconceptions(r)
          return (
            <li key={r.checkId} className={`ts-result ts-result-${r.status}`}>
              <span className="ts-mark" role="img" aria-label={MARK[r.status].label}>
                {MARK[r.status].sign}
              </span>
              <div className="ts-result-body">
                <span>{resultText(r)}</span>
                {extra.length > 0 && (
                  <ul className="ts-misconceptions">
                    {extra.map((m) => (
                      <li key={m.id}>{m.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
