/// <reference lib="dom" />
// UMS sign-in in a real browser, through the real sign-in server, against a fake Keycloak + UMS
// (never the real ones): sign in, work saved under the UMS person_id (a migrated DINO user id), no
// token in the page, reload keeps the sign-in, the group picker, a teacher's classes, sign out.
import { expect, test, type Page } from '@playwright/test'

const FAKE = 'http://localhost:5299'
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const account = (page: Page) => page.getByRole('group', { name: 'Account' })
const as = (persons: object[]) => fetch(`${FAKE}/__set`, { method: 'POST', body: JSON.stringify({ persons }) })
const fakeLog = async () => (await (await fetch(`${FAKE}/__log`)).json()) as string[]

const sara = { personId: 'dino-user-7', groupId: 'grp-1', groupName: 'Westfield School', caps: [{ r: 'pupil', school: 'sch-1', classes: ['cls-10A'] }], given: 'Sara', family: 'Ahmed' }
const noorTeacher = { personId: 'person-noor-w', groupId: 'grp-1', groupName: 'Westfield School', caps: [{ r: 'teacher', school: 'sch-1', classes: ['cls-7A'] }], given: 'Noor', family: 'Khan' }
const noorParent = { personId: 'person-noor-a', groupId: 'grp-2', groupName: 'Al Noor Academy', caps: [{ r: 'guardian', pupils: ['p-1'] }], given: 'Noor', family: 'Khan' }

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e })
  await as([sara])
})

test('a pupil signs in, works under their person id, reloads, and signs out', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost:5175') && !r.url().startsWith(FAKE)) outside.push(r.url()) })

  await page.goto('/app')
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible()
  await account(page).getByRole('button', { name: 'Sign in', exact: true }).click()
  // Sign-in lands on the progress page (no code in the address); its "Open the simulator" goes back in.
  await expect(page).toHaveURL('http://localhost:5175/progress')
  await expect(page.getByRole('main').getByText('Signed in as Sara Ahmed', { exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByText(/^You have completed 0 of \d+ lessons\.$/)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Open the simulator' }).click()
  await expect(account(page).getByText('Signed in as Sara Ahmed', { exact: true })).toBeVisible()
  // The tooltip names the pupil's classes (from UMS), never their ids.
  await expect(account(page).getByText('Signed in as Sara Ahmed', { exact: true })).toHaveAttribute('title', /Classes: 10A ICT/)
  expect(await account(page).getByText('Signed in as Sara Ahmed', { exact: true }).getAttribute('title')).not.toContain('cls-10A')

  await sidebar(page).getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
  await page.waitForTimeout(400) // autosave

  // Saved under the UMS person_id: for a migrated pupil that is their old DINO user id.
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  expect(dbs).toContain('database-practice-u-dino-user-7')

  // No token, no name in the page's storage; the session cookie is HttpOnly (not readable here).
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie)
  expect(stored).not.toMatch(/eyJ|kc-|Sara/)
  const cookies = await page.context().cookies()
  expect(cookies.find((c) => c.name === 'dbsim_session')).toMatchObject({ httpOnly: true, path: '/bff', sameSite: 'Lax' })

  await page.reload()
  await expect(account(page).getByText('Signed in as Sara Ahmed', { exact: true })).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()

  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await expect(account(page).getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.getByText('Sara Ahmed')).toHaveCount(0)
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toHaveCount(0)
  expect(await fakeLog()).toContain('logout') // the Keycloak session was ended
  await page.reload()
  await expect(account(page).getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  expect(outside).toEqual([])
})

test('an account in two groups picks one, sees its classes as a teacher, and switches', async ({ page }) => {
  await as([noorTeacher, noorParent])
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  // The progress page asks for the group first.
  await page.waitForURL('**/progress')
  await expect(page.getByRole('heading', { name: 'Which school or group?' })).toBeVisible()
  await page.getByRole('button', { name: /^Westfield School/ }).click()
  await expect(page.getByRole('main').getByText('Signed in as Noor Khan', { exact: true })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Open the simulator' }).click()
  await expect(account(page).getByText('Signed in as Noor Khan', { exact: true })).toBeVisible()

  await account(page).getByRole('button', { name: 'My classes' }).click()
  await expect(account(page).getByText('7A Computing')).toBeVisible()

  await account(page).getByRole('button', { name: 'Switch group' }).click()
  await account(page).getByRole('button', { name: /^Al Noor Academy/ }).click()
  // A different person in the other group: their own workspace, and no teacher panel.
  await expect(account(page).getByText('Signed in as Noor Khan', { exact: true })).toBeVisible()
  await expect(account(page).getByRole('button', { name: 'My classes' })).toHaveCount(0)
  expect((await fakeLog()).filter((x) => x.startsWith('context:'))).toEqual(expect.arrayContaining(['context:grp-1', 'context:grp-2']))
})
