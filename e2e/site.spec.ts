// The landing, About and Lessons pages, their links, and the simulator's own address (/app).
// Sign-in is off on this dev server, so the landing page offers only the simulator; the DINO
// version is in e2e/dino/dino.spec.ts.
import { expect, test } from '@playwright/test'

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
