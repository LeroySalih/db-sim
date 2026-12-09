/// <reference lib="dom" />
// The progress page (/progress). Progress is the signed-in pupil's work saved on the db-sim server;
// nothing is kept in the browser, so signed out (sign-in is off on this dev server) the page only
// points to the lessons. The signed-in version, with each lesson's status, is in e2e/ums.
import { expect, test } from '@playwright/test'

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('signed out, the progress page says to sign in and links to the lessons', async ({ page }) => {
  await page.goto('/progress')
  await expect(page).toHaveTitle('My progress · Database Practice')
  const main = page.getByRole('main')
  await expect(main.getByText('Sign in to see which lessons you have completed.')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Sign in' })).toHaveCount(0) // sign-in is off here
  await expect(main.getByRole('link', { name: /^Lesson \d+: / })).toHaveCount(0)
  await main.getByRole('link', { name: 'See all lessons' }).click()
  await expect(page).toHaveTitle('Lessons · Database Practice')
})

test('the progress page fits a phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await page.goto('/progress')
  await expect(page.getByRole('main').getByText(/Sign in to see/)).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('progress-phone.png'), fullPage: false })
})
