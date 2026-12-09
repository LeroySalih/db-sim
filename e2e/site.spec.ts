// The landing, About and Lessons pages, their links, and the simulator's own address (/app).
// Sign-in is off on this dev server, so the landing page offers only the simulator; the signed-in
// version is in e2e/ums/ums.spec.ts.
import { expect, test } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('the landing page opens the simulator without a reload', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Database Practice')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Practise databases')
  const nav = page.getByRole('navigation', { name: 'Site' })
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'mr-salih.org' })).toHaveAttribute('href', 'https://www.mr-salih.org')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: /Back to mr-salih.org/ })).toHaveAttribute('href', 'https://www.mr-salih.org')

  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1))
  await page.getByRole('main').getByRole('link', { name: 'Open the simulator' }).click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('complementary', { name: 'Task sidebar' }).getByText(/^Task 1 of /)).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1) // no reload

  // The title bar leads back home; Back returns to the simulator.
  await page.getByRole('link', { name: 'Database Practice' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('complementary', { name: 'Task sidebar' })).toBeVisible()
})

test('About and Lessons have their own addresses and navigation', async ({ page }) => {
  await page.goto('/about')
  await expect(page).toHaveTitle('About · Database Practice')
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('main').getByRole('link', { name: 'Visit mr-salih.org' })).toHaveAttribute('href', 'https://www.mr-salih.org')

  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Lessons' }).click()
  await expect(page).toHaveURL(/\/lessons$/)
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Lessons' })).toHaveAttribute('aria-current', 'page')

  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Practise databases')
})

test('the site pages fit a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  for (const path of ['/', '/about', '/lessons']) {
    await page.goto(path)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})

test('the lessons page outlines every lesson and each opens in the simulator', async ({ page }) => {
  await page.goto('/lessons')
  await expect(page).toHaveTitle('Lessons · Database Practice')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 2, name: 'Guided practice' })).toBeVisible()
  const starts = main.getByRole('link', { name: /^Start lesson \d+: / })
  await expect(starts).toHaveCount(TOTAL_TASKS)
  await expect(main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /^Lesson \d+: Validate book prices$/ }) })).toContainText(
    'Validation rule and text',
  )

  // Lesson 7 opens task 7 (no reload), and the address keeps following the open task.
  await main.getByRole('link', { name: /^Start lesson 7: / }).click()
  await expect(page).toHaveURL(/\/app\?task=/)
  const sidebar = page.getByRole('complementary', { name: 'Task sidebar' })
  await expect(sidebar.getByText(`Task 7 of ${TOTAL_TASKS}`)).toBeVisible()
  await sidebar.getByRole('button', { name: /^Task 3: / }).click()
  await expect(sidebar.getByText(`Task 3 of ${TOTAL_TASKS}`)).toBeVisible()
  const url = page.url()
  await page.reload()
  expect(page.url()).toBe(url)
  await expect(page.getByRole('complementary', { name: 'Task sidebar' }).getByText(`Task 3 of ${TOTAL_TASKS}`)).toBeVisible()

  // A typed link opens its task directly; an unknown id opens the first task (nothing is kept in the
  // browser between visits).
  await page.goto('/lessons')
  const href = await page.getByRole('main').getByRole('link', { name: /^Start lesson 12: / }).getAttribute('href')
  await page.goto(href!)
  await expect(page.getByRole('complementary', { name: 'Task sidebar' }).getByText(`Task 12 of ${TOTAL_TASKS}`)).toBeVisible()
  await page.goto('/app?task=no-such-task')
  await expect(page.getByRole('complementary', { name: 'Task sidebar' }).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
})

test('the lessons page shows the course outline for pupils: five units, each lesson in two parts', async ({ page }) => {
  await page.goto('/lessons')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 2, name: 'What you will learn', exact: true })).toBeVisible()
  for (const [i, unit] of ['Tables', 'Relationships', 'Queries', 'Forms', 'Reports'].entries()) {
    await expect(main.getByRole('heading', { level: 2, name: `${i + 1}. ${unit}` })).toBeVisible()
  }
  const card = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Lesson 1\.4: Set a primary key/ }) })
  await expect(card).toContainText('Part 1: Walkthrough')
  await expect(card).toContainText('Part 2: On your own')
  await expect(card.getByRole('link', { name: 'Set the primary key' })).toHaveAttribute('href', /\/app\?task=t02$/)
  // Written for pupils: no review wording, lesson status badges, spec points or simulator notes.
  for (const text of [/propos/i, /New lesson/, /Rework a current task/, /Needs a simulator feature/, /Simulator needs/, /\bSpec\b/, /6\.2\.\d/]) {
    await expect(main.getByText(text)).toHaveCount(0)
  }
  await expect(main.getByRole('heading', { level: 2, name: 'Lessons you can open today' })).toBeVisible()
  // The intro describes learning databases, not the exam course.
  await expect(main.getByText(/iGCSE/i)).toHaveCount(0)
  await expect(main.locator('.lp-intro')).toContainText('Learn how a database works by building one')
})
