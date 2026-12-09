/// <reference lib="dom" />
// The progress page (/progress): each lesson's status from the saved work, and each title opens that
// lesson in the simulator. Sign-in is off on this dev server, so it shows the signed-out workspace's
// progress; the signed-in versions are in e2e/dino and e2e/ums.
import { expect, test, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const taskButton = (page: Page, n: number) =>
  sidebar(page).getByRole('list', { name: 'Tasks' }).or(sidebar(page).getByRole('group', { name: 'Tasks', exact: true })).getByRole('button', { name: new RegExp(`^Task ${n}: `) })
const ribbonButton = (page: Page, name: string) => page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('button', { name, exact: true })

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('completed and started lessons show on the progress page, and a title opens its lesson', async ({ page }) => {
  await page.goto('/progress')
  await expect(page).toHaveTitle('My progress · Database Practice')
  const main = page.getByRole('main')
  await expect(main.getByText(`You have completed 0 of ${TOTAL_TASKS} lessons.`)).toBeVisible()
  await expect(main.getByRole('heading', { level: 2, name: 'Guided practice' })).toBeVisible()

  // Complete task 2 (set tblLoans' primary key) and start task 3 (take a hint).
  await main.getByRole('link', { name: /^Lesson 2: .*\(Not started\)$/ }).click()
  await expect(page).toHaveURL(/\/app\?task=/)
  await expect(sidebar(page).getByText(`Task 2 of ${TOTAL_TASKS}`)).toBeVisible()
  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText('tblLoans', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await page.getByRole('grid', { name: 'Fields of tblLoans' }).getByRole('textbox', { name: 'Field Name' }).and(page.locator('[value="LoanID"]')).click()
  await ribbonButton(page, 'Primary Key').click()
  await page.keyboard.press('ControlOrMeta+s')
  await sidebar(page).getByRole('button', { name: 'Check', exact: true }).click()
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  await taskButton(page, 3).click()
  await sidebar(page).getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
  await page.waitForTimeout(400) // autosave

  await page.goto('/progress')
  await expect(main.getByText(`You have completed 1 of ${TOTAL_TASKS} lessons.`)).toBeVisible()
  await expect(main.getByRole('link', { name: /^Lesson 2: .*\(Completed\)$/ })).toBeVisible()
  await expect(main.getByRole('link', { name: /^Lesson 3: .*\(Started\)$/ })).toBeVisible()
  await expect(main.getByRole('link', { name: /^Lesson 4: .*\(Not started\)$/ })).toBeVisible()
  await expect(main.getByRole('progressbar', { name: 'Guided practice progress' })).toHaveAttribute('aria-valuenow', '1')
  await page.screenshot({ path: test.info().outputPath('progress-desktop.png'), fullPage: false })

  // A title opens that lesson in the simulator, without a reload.
  await main.getByRole('link', { name: /^Lesson 4: / }).click()
  await expect(sidebar(page).getByText(`Task 4 of ${TOTAL_TASKS}`)).toBeVisible()
})

test('the progress page fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await page.goto('/progress')
  await expect(page.getByRole('main').getByText(/You have completed/)).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('progress-phone.png'), fullPage: false })
})
