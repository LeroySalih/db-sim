/// <reference types="node" />
// The teacher's review documents are generated from the task files and the real engine by
// scripts/generate-review-docs.ts. `npm run docs:review` (UPDATE_DOCS=1) rewrites them; otherwise
// this test fails when the committed files are out of date.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  ACCESS_TEST_LIST_PATH,
  SAMPLE_COUNT,
  TASK_CONTENT_PATH,
  TEST_LIST_TODAY,
  buildAccessTestListDoc,
  buildTaskContentDoc,
} from '../../scripts/generate-review-docs'

const update = process.env.UPDATE_DOCS === '1'

beforeAll(() => {
  // Date() in the test list is fixed so the document doesn't change from day to day.
  vi.useFakeTimers({ toFake: ['Date'], now: TEST_LIST_TODAY })
})
afterAll(() => {
  vi.useRealTimers()
})

async function compareOrWrite(path: string, build: () => Promise<string>) {
  const text = await build()
  if (update) {
    writeFileSync(path, text)
    return
  }
  expect(existsSync(path), `${path} is missing: run npm run docs:review`).toBe(true)
  expect(readFileSync(path, 'utf8'), 'review document is out of date: run npm run docs:review').toBe(text)
}

describe('teacher review documents', () => {
  it('task-content-for-review.md matches the task files', { timeout: 60_000 }, async () => {
    await compareOrWrite(TASK_CONTENT_PATH, buildTaskContentDoc)
  })

  it('access-test-list.md matches the engine', { timeout: 60_000 }, async () => {
    expect(SAMPLE_COUNT).toBeGreaterThanOrEqual(25)
    await compareOrWrite(ACCESS_TEST_LIST_PATH, buildAccessTestListDoc)
  })

  it('generation is deterministic', { timeout: 60_000 }, async () => {
    expect(await buildAccessTestListDoc()).toBe(await buildAccessTestListDoc())
  })
})
