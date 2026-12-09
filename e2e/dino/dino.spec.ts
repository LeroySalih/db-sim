/// <reference lib="dom" />
// DINO sign-in against a fake DINO on localhost (never the real one): signed out is unchanged, sign
// in, class shown, work kept under the user and not visible after sign-out, a teacher's classes, sign out.
import { expect, test, type Page } from '@playwright/test'

const FAKE = 'http://localhost:5199'
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const account = (page: Page) => page.getByRole('group', { name: 'Account' })
const as = (who: object) => fetch(`${FAKE}/__set`, { method: 'POST', body: JSON.stringify(who) })

/** Sign-in lands on the progress page, which names the user; its "Open the simulator" goes back in. */
async function backFromProgress(page: Page, name: string) {
  await expect(page).toHaveURL('http://localhost:5174/progress') // the code is gone from the address bar
  await expect(page.getByRole('main').getByText(`Signed in as ${name}`, { exact: true })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Open the simulator' }).click()
  await expect(page).toHaveURL(/\/app$/)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e })
  await as({ sub: 'pupil-1', roles: ['pupil'], groups: ['10A'], pupils: [], name: 'Pupil One' })
})

test('signed out is unchanged, then sign in, keep work per user, sign out', async ({ page }) => {
  const dinoCalls: string[] = []
  page.on('request', (r) => { if (r.url().startsWith(FAKE)) dinoCalls.push(r.url()) })

  // Signed out: the site works as before; the only difference is the optional button.
  await page.goto('/app')
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible()
  await expect(account(page).getByRole('button', { name: 'Sign in with DINO' })).toBeVisible()
  expect(dinoCalls).toEqual([]) // nothing is sent to DINO until the pupil asks

  // Anonymous work: move to task 3.
  await sidebar(page).getByRole('button', { name: /^Task 3: / }).click()
  await expect(sidebar(page).getByText(/^Task 3 of /)).toBeVisible()

  // Sign in (the fake DINO redirects straight back with a code).
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await backFromProgress(page, 'Pupil One')
  await expect(account(page).getByText('Signed in as Pupil One', { exact: true })).toBeVisible()
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible() // the user's own workspace, not the anonymous one

  // Work as the user: one hint.
  await sidebar(page).getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
  await page.waitForTimeout(400) // autosave

  // It was saved under the user's own database, not the anonymous one.
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  expect(dbs).toContain('database-practice-u-pupil-1')

  // The name is display-only: it is nowhere in browser storage.
  const stored = await page.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })]
    for (const d of await indexedDB.databases()) {
      await new Promise<void>((resolve) => {
        const open = indexedDB.open(d.name!)
        open.onsuccess = () => {
          const db = open.result
          const names = [...db.objectStoreNames]
          if (!names.length) { db.close(); return resolve() }
          const tx = db.transaction(names, 'readonly')
          let left = names.length
          for (const n of names) {
            const all = tx.objectStore(n).getAll()
            all.onsuccess = () => { out.push(JSON.stringify(all.result)); if (--left === 0) { db.close(); resolve() } }
          }
        }
        open.onerror = () => resolve()
      })
    }
    return out.join('\n')
  })
  expect(stored).not.toMatch(/Pupil One|secret@school/)

  // A reload keeps the sign-in (refresh token) and the work.
  await page.reload()
  await expect(account(page).getByText('Signed in as Pupil One', { exact: true })).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()

  // Sign out: the anonymous workspace is back, untouched (task 3, no hint), and the user's work is not shown.
  await account(page).getByRole('button', { name: 'Sign out' }).click()
  await expect(account(page).getByRole('button', { name: 'Sign in with DINO' })).toBeVisible()
  await expect(page.getByText('Pupil One')).toHaveCount(0) // the name goes with the sign-out
  await expect(sidebar(page).getByText(/^Task 3 of /)).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toHaveCount(0)
  expect(await (await fetch(`${FAKE}/__log`)).json()).toContain('revoke')

  // Signing in again brings the user's work back.
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await backFromProgress(page, 'Pupil One')
  await expect(account(page).getByText('Signed in as Pupil One', { exact: true })).toBeVisible()
  await expect(sidebar(page).getByText(/^Hint 1 of /)).toBeVisible()
})

test('a teacher sees their classes with pupil counts', async ({ page }) => {
  await as({ sub: 'teacher-1', roles: ['teacher'], groups: ['10A', '11B'], pupils: ['p1', 'p2', 'p3'], name: 'Teacher Two' })
  await page.goto('/app')
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await backFromProgress(page, 'Teacher Two')
  await expect(account(page).getByText('Signed in as Teacher Two', { exact: true })).toBeVisible()
  await account(page).getByRole('button', { name: 'My classes' }).click()
  const panel = page.getByRole('region', { name: 'Your classes' })
  await expect(panel).toContainText('10A · ICT · Year 10 — 3 pupils')
  await expect(panel).toContainText('11B · ICT · Year 10 — 3 pupils')
})

test('a teacher with dozens of classes and a long name keeps a one-line title bar showing the name', async ({ page }) => {
  const groups = Array.from({ length: 40 }, (_, i) => `25-${10 + i}-DT`)
  const name = 'Leroy Salih-Montgomery-Featherstonehaugh the Third of Many Names'
  await as({ sub: 'teacher-2', roles: ['teacher', 'admin'], groups, pupils: [], name })
  await page.goto('/app')
  await account(page).getByRole('button', { name: 'Sign in with DINO' }).click()
  await backFromProgress(page, name)
  const who = account(page).getByText(`Signed in as ${name}`, { exact: true })
  await expect(who).toBeAttached()
  await expect(account(page)).not.toContainText('25-10-DT')
  const bar = await page.locator('.title-bar').boundingBox()
  expect(bar!.height).toBeLessThan(40)
  await expect(account(page).getByRole('button', { name: 'My classes' })).toBeVisible()
  await expect(account(page).getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('title-bar.png'), clip: { x: 0, y: 0, width: 1280, height: 60 } })
})

test('a refused sign-in leaves the site working with a plain message', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied&state=nope')
  await expect(account(page).getByText(/can't sign in|try again/)).toBeVisible()
  await expect(page).toHaveURL('http://localhost:5174/app')
  await expect(sidebar(page).getByText(/^Task 1 of /)).toBeVisible()
})

test('the landing page signs in to the progress page, or goes in without signing in', async ({ page }) => {
  await page.goto('/')
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Enter without signing in' })).toBeVisible()
  await main.getByRole('button', { name: 'Sign in with DINO' }).click()
  await expect(page).toHaveURL('http://localhost:5174/progress')
  await expect(main.getByText('You have completed 0 of')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'My progress' })).toHaveAttribute('aria-current', 'page')
  // A lesson title opens that lesson in the simulator, signed in.
  await main.getByRole('link', { name: /^Lesson 5: / }).click()
  await expect(account(page).getByText('Signed in as Pupil One', { exact: true })).toBeVisible()
  await expect(sidebar(page).getByText(/^Task 5 of /)).toBeVisible()

  // Back on the landing page, a signed-in pupil just carries on.
  await page.goto('/')
  await expect(main.getByText('Signed in as Pupil One')).toBeVisible()
  await expect(main.getByRole('link', { name: 'See your progress' })).toHaveAttribute('href', '/progress')
  await expect(main.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await main.getByRole('button', { name: 'Sign out' }).click()
  await main.getByRole('link', { name: 'Enter without signing in' }).click()
  await expect(page).toHaveURL('http://localhost:5174/app')
  await expect(account(page).getByRole('button', { name: 'Sign in with DINO' })).toBeVisible()
})
