/// <reference lib="dom" />
// DINO sign-in against a fake DINO on localhost (never the real one): signed out is unchanged, sign
// in, class shown, work kept under the user and not visible after sign-out, a teacher's classes, sign out.
import { expect, test, type Page } from '@playwright/test'

const FAKE = 'http://localhost:5199'
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const account = (page: Page) => page.getByRole('group', { name: 'Account' })
const as = (who: object) => fetch(`${FAKE}/__set`, { method: 'POST', body: JSON.stringify(who) })

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e })
  await as({ sub: 'pupil-1', roles: ['pupil'], groups: ['10A'], pupils: [] })
})

test('signed out is unchanged, then sign in, keep work per user, sign out', async ({ page }) => {
  const dinoCalls: string[] = []
  page.on('request', (r) => { if (r.url().startsWith(FAKE)) dinoCalls.push(r.url()) })

  // Signed out: the site works as before; the only difference is the optional button.
  await page.goto('/')
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible()
  await expect(account(page).getByRole('button', { name: 'Sign in with DINO' })).toBeVisible()
  expect(dinoCalls).toEqual([]) // nothing is sent to DINO until the pupil asks

  // Anonymous work: move to task 3.
  await sidebar(page).getByRole('button', { name: /^Task 3: / }).click()
  await expect(sidebar(page).getByText(/^Task 3 of /)).toBeVisible()

  // Sign in (the fake DINO redirects straight back with a code).
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await expect(account(page).getByText('Signed in · 10A')).toBeVisible()
  await expect(page).toHaveURL('http://localhost:5174/') // the code is gone from the address bar
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible() // the user's own workspace, not the anonymous one

  // Work as the user: one hint.
  await sidebar(page).getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
  await page.waitForTimeout(400) // autosave

  // It was saved under the user's own database, not the anonymous one.
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  expect(dbs).toContain('database-practice-u-pupil-1')

  // A reload keeps the sign-in (refresh token) and the work.
  await page.reload()
  await expect(account(page).getByText('Signed in · 10A')).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()

  // Sign out: the anonymous workspace is back, untouched (task 3, no hint), and the user's work is not shown.
  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await expect(account(page).getByRole('button', { name: 'Sign in with DINO' })).toBeVisible()
  await expect(sidebar(page).getByText(/^Task 3 of /)).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toHaveCount(0)
  expect(await (await fetch(`${FAKE}/__log`)).json()).toContain('revoke')

  // Signing in again brings the user's work back.
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await expect(account(page).getByText('Signed in · 10A')).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
})

test('a teacher sees their classes with pupil counts', async ({ page }) => {
  await as({ sub: 'teacher-1', roles: ['teacher'], groups: ['10A', '11B'], pupils: ['p1', 'p2', 'p3'] })
  await page.goto('/')
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await expect(account(page).getByText('Signed in · teacher')).toBeVisible()
  await account(page).getByRole('button', { name: 'My classes' }).click()
  const panel = page.getByRole('region', { name: 'Your classes' })
  await expect(panel).toContainText('10A · ICT · Year 10 — 3 pupils')
  await expect(panel).toContainText('11B · ICT · Year 10 — 3 pupils')
})

test('a refused sign-in leaves the site working with a plain message', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied&state=nope')
  await expect(account(page).getByText(/can't sign in|try again/)).toBeVisible()
  await expect(page).toHaveURL('http://localhost:5174/')
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible()
})
