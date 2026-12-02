// @vitest-environment jsdom
// Check results: the run-error message is shown as is, and a misconception that repeats the check's
// own message is not listed a second time.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CheckResult } from '../../../src/checks/types'
import { RUN_ERROR_ID, type TaskRun } from '../../../src/tasks/run'
import { CheckResults } from '../../../src/ui/tasks/CheckResults'

const runOf = (results: CheckResult[]): TaskRun => ({
  results,
  allPassed: results.length > 0 && results.every((r) => r.status === 'pass'),
  hasUnsure: results.some((r) => r.status === 'unsure'),
  event: {
    taskSetId: 'x',
    taskSetVersion: 1,
    taskId: 't01',
    timestamp: '2026-12-02T10:00:00.000Z',
    passed: false,
    failedCheckIds: [],
    unsureCheckIds: [],
    misconceptionIds: [],
  },
})

const list = () => screen.getByRole('list', { name: 'Check results' })

describe('CheckResults', () => {
  it('shows the run-error message as is (not prefixed "We couldn\'t check this part:")', () => {
    const msg = 'Something went wrong while checking this task. Your work is safe — try Check again.'
    render(<CheckResults run={runOf([{ checkId: RUN_ERROR_ID, status: 'unsure', message: msg, misconceptions: [] }])} />)
    const row = within(list()).getAllByRole('listitem')[0]
    expect(row).toHaveTextContent(msg)
    expect(row).not.toHaveTextContent("We couldn't check this part")
  })

  it('other unsure checks keep the prefix', () => {
    render(<CheckResults run={runOf([{ checkId: 'c1', status: 'unsure', message: 'The rule could not be read.', misconceptions: [] }])} />)
    expect(list()).toHaveTextContent("We couldn't check this part: The rule could not be read.")
  })

  it('a misconception with the same text as the check message is not shown twice', () => {
    const msg = 'Your query only works on the data you can see.'
    render(
      <CheckResults
        run={runOf([
          {
            checkId: 'c1',
            status: 'fail',
            message: msg,
            misconceptions: [
              { id: 'visible-only', message: ` ${msg} ` },
              { id: 'other', message: 'Use a criterion, not the rows you can see.' },
            ],
          },
        ])}
      />,
    )
    expect(screen.getAllByText(msg)).toHaveLength(1)
    const extra = list().querySelector('.ts-misconceptions')!
    expect(within(extra as HTMLElement).getAllByRole('listitem')).toHaveLength(1)
    expect(extra).toHaveTextContent('Use a criterion, not the rows you can see.')
  })

  it('no misconception list when every misconception repeats the message', () => {
    const msg = 'Your query only works on the data you can see.'
    render(<CheckResults run={runOf([{ checkId: 'c1', status: 'fail', message: msg, misconceptions: [{ id: 'm', message: msg }] }])} />)
    expect(screen.getAllByText(msg)).toHaveLength(1)
    expect(list().querySelector('.ts-misconceptions')).toBeNull()
  })
})
