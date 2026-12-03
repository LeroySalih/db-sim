/// <reference lib="dom" />
// End-to-end checks of published lessons (Plan 5) in a real browser, on the sample lesson that
// scripts/seed-sample-lesson.ts made through the authoring tools (content/units/sample-primary-keys).
// Each test has a fresh browser context, so IndexedDB starts empty.
//
// Test-only content override: Vite's dev server serves each content file as a JavaScript module
// (`/content/units/…/<lesson>.json?import…`). Tests that need different content (an unsafe payload, an
// unpublished lesson) replace that one module with `page.route` before the page loads. Nothing in the
// app changes for tests, and a production build is unaffected (there is no override switch to leave on).
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

const UNIT_TITLE = 'Primary keys (sample)'
const LESSON_FILE = 'content/units/sample-primary-keys/lessons/choose-a-primary-key.json'
const LESSON_TASK_ID = 'lesson:choose-a-primary-key'
const readIfThere = (file: string) => {
  const p = resolve(import.meta.dirname, '..', file)
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>) : null
}
const LESSON = readIfThere(LESSON_FILE) ?? {}
const SAMPLE_PUBLISHED = LESSON.status === 'published' && readIfThere('content/units/sample-primary-keys/unit.json')?.status === 'published'

// These tests use the sample lesson. A teacher may unpublish or delete it once they have their own
// lessons; then they are skipped (every published lesson is still checked by npm test and tasks.spec.ts).
test.skip(!SAMPLE_PUBLISHED, 'the sample lesson (content/units/sample-primary-keys) is not published any more')

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const ribbonButton = (page: Page, name: string) => ribbon(page).getByRole('button', { name, exact: true })
const navPane = (page: Page) => page.getByRole('navigation', { name: 'Navigation Pane' })
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const taskGroups = (page: Page) => sidebar(page).getByRole('group', { name: 'Tasks', exact: true })
const unitGroup = (page: Page) => taskGroups(page).getByRole('group', { name: UNIT_TITLE, exact: true })
const lessonButton = (page: Page) => unitGroup(page).getByRole('button', { name: /^Task \d+: Choose a primary key/ })
const sideButton = (page: Page, name: string) => sidebar(page).getByRole('button', { name, exact: true })
const criteria = (page: Page) => sidebar(page).getByRole('list', { name: 'Success criteria' })
const criterion = (page: Page, text: string) => criteria(page).getByRole('listitem').filter({ hasText: text })
const lessonBody = (page: Page) => sidebar(page).locator('.lesson-body')

/** Replaces the sample lesson's module (as the dev server would serve it) with this lesson data. */
async function overrideLesson(page: Page, lesson: Record<string, unknown>) {
  await page.route(/\/content\/units\/sample-primary-keys\/lessons\/choose-a-primary-key\.json\?import/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: `export default ${JSON.stringify(lesson)};` }),
  )
}

async function openLesson(page: Page) {
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  await lessonButton(page).click()
  await expect(sidebar(page).getByRole('heading', { name: 'Choose a primary key' })).toBeVisible()
}

async function setKey(page: Page, table: string, field: string) {
  await navPane(page).getByText(table, { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const grid = page.getByRole('grid', { name: `Fields of ${table}` })
  await expect(grid).toBeVisible()
  await grid.getByRole('textbox', { name: 'Field Name' }).and(page.locator(`[value="${field}"]`)).click()
  await ribbonButton(page, 'Primary Key').click()
  await expect(grid.getByRole('row').nth(1).getByText('Primary key')).toBeAttached()
  await page.keyboard.press('ControlOrMeta+s')
}

/** The saved record of one task in IndexedDB (as the app wrote it), or null. */
async function savedTask(page: Page, taskId: string): Promise<{ passed: boolean; selfChecks?: string[] } | null> {
  return page.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('database-practice', 1)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['tasks'], 'readonly')
          const get = tx.objectStore('tasks').get(id)
          tx.oncomplete = () => {
            db.close()
            resolve((get.result as { passed: boolean; selfChecks?: string[] } | undefined) ?? null)
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    taskId,
  )
}

// No uncaught errors or console errors.
const pageErrors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
})
test.afterEach(({ page }) => {
  expect(pageErrors.get(page) ?? []).toEqual([])
})

test('the sample lesson is listed under its unit heading, after "Guided practice"', async ({ page }) => {
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  const headings = await taskGroups(page).getByRole('group').evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')))
  expect(headings[0]).toBe('Guided practice')
  expect(headings).toContain(UNIT_TITLE)
  await expect(lessonButton(page)).toBeVisible()
  await expect(lessonButton(page)).toHaveAttribute('data-task-id', LESSON_TASK_ID)
})

test('its text and picture render, and the criteria start "not checked yet"', async ({ page }) => {
  await openLesson(page)
  await expect(lessonBody(page).getByRole('heading', { name: 'What is a primary key?' })).toBeVisible()
  await expect(lessonBody(page)).toContainText('No two records can have the same value in it')
  await expect(lessonBody(page).getByRole('listitem').first()).toContainText('make BookID its primary key')
  const picture = lessonBody(page).getByRole('img', { name: /^tblLoans in Design view/ })
  await expect(picture).toBeVisible()
  await expect(picture).toHaveAttribute('src', /^\/lesson-assets\/[0-9a-f]{8}-primary-key-design-view\.png$/)
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(100)

  await expect(criterion(page, 'tblBooks has BookID as its primary key.')).toContainText('not checked yet')
  await expect(criterion(page, 'tblMembers has MemberID as its primary key.')).toContainText('not checked yet')
  await expect(criteria(page).getByRole('checkbox', { name: 'I can explain why a primary key must be unique and never empty.' })).not.toBeChecked()

  // The hints are the lesson's own.
  await sideButton(page, 'Hint').click()
  await expect(sidebar(page)).toContainText('Right-click the table in the Navigation Pane and choose Design View.')
})

test('doing the exercise and pressing Check ticks the criteria and the lesson; progress survives a reload', async ({ page }) => {
  await openLesson(page)
  await sideButton(page, 'Check').click()
  await expect(criterion(page, 'tblBooks has BookID as its primary key.')).toContainText('not passed')
  await expect(criterion(page, 'tblMembers has MemberID as its primary key.')).toContainText('not passed')

  // Half done: only the passing criterion ticks.
  await setKey(page, 'tblBooks', 'BookID')
  await sideButton(page, 'Check').click()
  await expect(criterion(page, 'tblBooks has BookID as its primary key.')).toContainText('passed')
  await expect(criterion(page, 'tblBooks has BookID as its primary key.')).not.toContainText('not passed')
  await expect(criterion(page, 'tblMembers has MemberID as its primary key.')).toContainText('not passed')
  await expect(lessonButton(page)).not.toHaveAccessibleName(/, done$/)

  await setKey(page, 'tblMembers', 'MemberID')
  await sideButton(page, 'Check').click()
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  for (const text of ['tblBooks has BookID as its primary key.', 'tblMembers has MemberID as its primary key.']) {
    await expect(criterion(page, text)).toContainText('passed')
    await expect(criterion(page, text)).not.toContainText('not passed')
  }
  await expect(lessonButton(page)).toHaveAccessibleName(/, done$/)
  await expect(lessonButton(page)).toContainText('✓')
  await expect(sidebar(page).getByText(`1 of ${TOTAL_TASKS} done`)).toBeVisible()
  await criteria(page).getByRole('checkbox', { name: /^I can explain why a primary key/ }).check()

  // Wait until the browser holds the result (saves are asynchronous), then reload.
  await expect
    .poll(async () => {
      const t = await savedTask(page, LESSON_TASK_ID)
      return t?.passed === true && (t.selfChecks ?? []).includes('explain')
    })
    .toBe(true)
  await page.reload()
  await expect(sidebar(page).getByRole('heading', { name: 'Choose a primary key' })).toBeVisible()
  await expect(lessonButton(page)).toHaveAccessibleName(/, done$/)
  await expect(sidebar(page).getByText(`1 of ${TOTAL_TASKS} done`)).toBeVisible()
  await expect(criteria(page).getByRole('checkbox', { name: /^I can explain why a primary key/ })).toBeChecked()
  // The pupil's work is kept: both keys are still set.
  await navPane(page).getByText('tblMembers', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expect(page.getByRole('grid', { name: 'Fields of tblMembers' }).getByRole('row').nth(1).getByText('Primary key')).toBeAttached()
})

test('script and event-handler payloads in a lesson file do not run, and the safe text still shows', async ({ page }) => {
  const payload = [
    '<p>Safe text stays.</p>',
    '<img src="x" onerror="window.__pwned = 1">',
    '<script>window.__pwned = 2</script>',
    '<a href="javascript:window.__pwned = 3">Click me</a>',
    '<svg onload="window.__pwned = 4"></svg>',
    '<iframe src="javascript:parent.__pwned = 5"></iframe>',
    '<p onclick="window.__pwned = 6">Press here</p>',
    '<img src="lesson-assets/none.png" onerror="window.__pwned = 7" alt="broken">',
  ].join('')
  await overrideLesson(page, { ...LESSON, bodyHtml: payload })
  await openLesson(page)
  await expect(lessonBody(page)).toContainText('Safe text stays.')
  // The javascript: address is removed; the words stay, and clicking them goes nowhere and runs nothing.
  await expect(lessonBody(page).locator('a[href]')).toHaveCount(0)
  const before = page.url()
  await lessonBody(page).getByText('Click me').click()
  expect(page.url()).toBe(before)
  await lessonBody(page).getByText('Press here').click()
  await page.waitForLoadState('load')
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
  expect(await lessonBody(page).evaluate((el) => el.innerHTML)).not.toMatch(/onerror|onload|onclick|<script|<iframe|javascript:/i)
})

test('an unpublished lesson is not shown, and its unit gets no heading', async ({ page }) => {
  await overrideLesson(page, { ...LESSON, status: 'draft' })
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS - 1}`)).toBeVisible()
  await expect(sidebar(page).getByRole('button', { name: /Choose a primary key/ })).toHaveCount(0)
  await expect(sidebar(page).getByRole('group', { name: UNIT_TITLE, exact: true })).toHaveCount(0)
})
