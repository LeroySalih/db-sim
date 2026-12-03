/// <reference lib="dom" />
// End-to-end task workflows (Plan 3) in a real browser. `/` opens the guided tasks. Each Playwright
// test has a fresh browser context, so IndexedDB starts empty and every test begins on task 1.
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const ribbonTab = (page: Page, name: string) => ribbon(page).getByRole('tab', { name, exact: true })
const ribbonButton = (page: Page, name: string) => ribbon(page).getByRole('button', { name, exact: true })
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true })
const navPane = (page: Page) => page.getByRole('navigation', { name: 'Navigation Pane' })

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
// One plain list, or (with published lessons) unit groups inside the group "Tasks". Counts in the sidebar
// count every task: the 19 built-in ones plus the published lessons in content/units (./taskCount).
const taskList = (page: Page) => sidebar(page).getByRole('list', { name: 'Tasks' }).or(sidebar(page).getByRole('group', { name: 'Tasks', exact: true }))
const taskButton = (page: Page, n: number) => taskList(page).getByRole('button', { name: new RegExp(`^Task ${n}: `) })
const sideButton = (page: Page, name: string | RegExp) => sidebar(page).getByRole('button', { name, exact: typeof name === 'string' })
const results = (page: Page) => sidebar(page).getByRole('list', { name: 'Check results' })

/** The app's own message box (title "Database Practice"). */
const appQuestion = (page: Page) => dialog(page, 'Database Practice')

async function openTasks(page: Page) {
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
}

async function selectTask(page: Page, n: number) {
  await taskButton(page, n).click()
  await expect(sidebar(page).getByText(`Task ${n} of ${TOTAL_TASKS}`)).toBeVisible()
}

async function check(page: Page) {
  await sideButton(page, 'Check').click()
}

async function openDesign(page: Page, table: string) {
  await navPane(page).getByText(table, { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expect(page.getByRole('grid', { name: `Fields of ${table}` })).toBeVisible()
}

const fieldRow = (page: Page, table: string, field: string) =>
  page.getByRole('grid', { name: `Fields of ${table}` }).getByRole('textbox', { name: 'Field Name' }).and(page.locator(`[value="${field}"]`))

const fieldProperty = (page: Page, label: string) => page.getByRole('region', { name: 'Field Properties' }).getByLabel(label, { exact: true })

async function setProperty(page: Page, label: string, value: string) {
  const box = fieldProperty(page, label)
  await box.click()
  await box.fill(value)
  await page.keyboard.press('Enter')
  await expect(box).toHaveValue(value)
}

/** What the app has saved in IndexedDB (read in the page, as the app wrote it). */
async function savedInBrowser(page: Page): Promise<{ meta: { currentTaskId?: string } | null; tasks: Record<string, { passed: boolean; hintsShown: number; json: string }> }> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('database-practice', 1)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['tasks', 'meta'], 'readonly')
          const all = tx.objectStore('tasks').getAll()
          const meta = tx.objectStore('meta').get('meta')
          tx.oncomplete = () => {
            const tasks: Record<string, { passed: boolean; hintsShown: number; json: string }> = {}
            for (const t of all.result as { taskId: string; passed: boolean; hintsShown: number }[]) {
              tasks[t.taskId] = { passed: t.passed, hintsShown: t.hintsShown, json: JSON.stringify(t) }
            }
            db.close()
            resolve({ meta: (meta.result as { currentTaskId?: string } | undefined) ?? null, tasks })
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
}

// No uncaught errors or console errors in any task workflow.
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

/** Data cell `col` (0-based, after the record selector) of a datasheet row. */
const cell = (row: Locator, col: number) => row.getByRole('gridcell').nth(col)

test('task 2: Check fails with the specific message, then passes once the key is set and saved', async ({ page }) => {
  await openTasks(page)
  await selectTask(page, 2)
  await check(page)
  await expect(results(page)).toContainText('tblLoans has no primary key; it should be LoanID.')
  await expect(sidebar(page).getByText('0 of 1 checks passed')).toBeVisible()

  await openDesign(page, 'tblLoans')
  await fieldRow(page, 'tblLoans', 'LoanID').click()
  await ribbonButton(page, 'Primary Key').click()
  await expect(page.getByRole('grid', { name: 'Fields of tblLoans' }).getByRole('row').nth(1).getByText('Primary key')).toBeAttached()
  await page.keyboard.press('ControlOrMeta+s')

  await check(page)
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  await expect(results(page)).toContainText('tblLoans has the right primary key.')
  await expect(taskButton(page, 2)).toHaveAccessibleName(/, done$/)
  await expect(taskButton(page, 2)).toContainText('✓')
  await expect(sidebar(page).getByText(`1 of ${TOTAL_TASKS} done`)).toBeVisible()
})

test('task 4: work is kept across a task switch and restored after a reload', async ({ page }) => {
  await openTasks(page)
  await selectTask(page, 4)
  await openDesign(page, 'tblBooks')
  await fieldRow(page, 'tblBooks', 'Price').click()
  await setProperty(page, 'Validation Rule', 'Between 0 And 50')
  await setProperty(page, 'Validation Text', 'Price must be between £0 and £50')
  await page.keyboard.press('ControlOrMeta+s')
  await check(page)
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  await expect(taskButton(page, 4)).toHaveAccessibleName(/, done$/)

  // Task 5 has its own workspace; going back to task 4 shows the work again.
  await selectTask(page, 5)
  await expect(page.getByRole('grid', { name: 'Fields of tblBooks' })).toBeHidden()
  await openDesign(page, 'tblBooks')
  await fieldRow(page, 'tblBooks', 'Price').click()
  await expect(fieldProperty(page, 'Validation Rule')).toHaveValue('')
  await selectTask(page, 4)
  await openDesign(page, 'tblBooks')
  await fieldRow(page, 'tblBooks', 'Price').click()
  await expect(fieldProperty(page, 'Validation Rule')).toHaveValue('Between 0 And 50')

  // Wait until the browser holds the work (saves are asynchronous), then reload.
  await expect
    .poll(async () => {
      const s = await savedInBrowser(page)
      return s.meta?.currentTaskId === 't04' && s.tasks.t04?.passed === true && s.tasks.t04.json.includes('Between 0 And 50')
    })
    .toBe(true)
  await page.reload()
  await expect(sidebar(page).getByText(`Task 4 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(sidebar(page).getByText(`1 of ${TOTAL_TASKS} done`)).toBeVisible()
  await expect(taskButton(page, 4)).toHaveAccessibleName(/, done$/)
  await openDesign(page, 'tblBooks')
  await fieldRow(page, 'tblBooks', 'Price').click()
  await expect(fieldProperty(page, 'Validation Rule')).toHaveValue('Between 0 And 50')
  await expect(fieldProperty(page, 'Validation Text')).toHaveValue('Price must be between £0 and £50')
})

test('an edit survives an immediate reload (the pagehide flush)', async ({ page }) => {
  await openTasks(page)
  await navPane(page).getByText('tblMembers', { exact: true }).dblclick()
  const first = page.getByRole('grid', { name: 'tblMembers', exact: true }).getByRole('row').nth(1)
  await cell(first, 1).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Zed')
  await page.keyboard.press('ArrowDown') // leaving the record saves it in the workspace
  await expect(cell(first, 1)).toHaveText('Zed')
  // The page may ask "Leave site?" while the change is still being saved: leave anyway (the worst
  // case), and prove the page really was reloaded.
  page.on('dialog', (d) => void (d.type() === 'beforeunload' ? d.accept() : d.dismiss()))
  await page.evaluate(() => Object.assign(window, { beforeReload: true }))
  await page.reload()
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  expect(await page.evaluate(() => 'beforeReload' in window)).toBe(false)
  await navPane(page).getByText('tblMembers', { exact: true }).dblclick()
  await expect(cell(page.getByRole('grid', { name: 'tblMembers', exact: true }).getByRole('row').nth(1), 1)).toHaveText('Zed')
})

test('task 10: an unsaved query gives the save message; the saved query passes', async ({ page }) => {
  await openTasks(page)
  await selectTask(page, 10)
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Query Design').click()
  const show = dialog(page, 'Show Table')
  await show.getByRole('listbox', { name: 'Tables' }).getByRole('option', { name: 'tblBooks', exact: true }).click()
  await show.getByRole('button', { name: 'Add' }).click()
  await show.getByRole('button', { name: 'Close' }).click()
  await expect(show).toBeHidden()
  const box = page.getByRole('group', { name: 'tblBooks', exact: true }).getByRole('list')
  for (const f of ['Title', 'Author', 'Price', 'Genre']) await box.getByRole('listitem').filter({ hasText: new RegExp(`^${f}$`) }).dblclick()
  const grid = page.getByRole('grid', { name: 'Query design grid' })
  await expect(grid.getByRole('combobox', { name: 'Field', exact: true }).nth(3)).toHaveValue('Genre')
  await grid.getByRole('textbox', { name: 'Criteria', exact: true }).nth(3).click()
  await page.keyboard.type('"Sci-Fi"')
  await page.keyboard.press('Enter')
  await grid.getByRole('checkbox', { name: 'Show', exact: true }).nth(3).uncheck()

  await check(page)
  await expect(sidebar(page).getByRole('status').filter({ hasText: 'Save your work first, then press Check.' })).toBeVisible()
  await expect(results(page)).toBeHidden()

  await page.keyboard.press('ControlOrMeta+s')
  const saveAs = dialog(page, 'Save As')
  await expect(saveAs).toBeVisible()
  await saveAs.getByRole('textbox', { name: 'Query Name' }).fill('qrySciFiBooks')
  await page.keyboard.press('Enter')
  await expect(saveAs).toBeHidden()
  await expect(navPane(page).getByText('qrySciFiBooks', { exact: true })).toBeVisible()

  await check(page)
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  await expect(taskButton(page, 10)).toHaveAccessibleName(/, done$/)
})

test('Hint reveals one at a time; Reset task asks and restores the start', async ({ page }) => {
  await openTasks(page)
  const hint = sideButton(page, 'Hint')
  await hint.click()
  await expect(sidebar(page).getByText('Hint 1 of 3')).toBeVisible()
  await expect(sidebar(page)).toContainText('Look for the blank row at the bottom of the datasheet.')
  await expect(sidebar(page)).not.toContainText('Leave MemberID alone.')
  await hint.click()
  await expect(sidebar(page).getByText('Hint 2 of 3')).toBeVisible()
  await expect(sidebar(page)).toContainText('Leave MemberID alone.')
  await hint.click()
  await expect(sidebar(page).getByText('Hint 3 of 3')).toBeVisible()
  await expect(hint).toBeDisabled()

  // Change the first member's name (left in edit: Reset commits it first, then asks).
  await navPane(page).getByText('tblMembers', { exact: true }).dblclick()
  const members = page.getByRole('grid', { name: 'tblMembers', exact: true })
  const first = members.getByRole('row').nth(1)
  const original = (await cell(first, 1).innerText()).trim()
  await cell(first, 1).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Zed')
  await sideButton(page, 'Reset task').click()
  await expect(appQuestion(page)).toContainText('Reset this task? Your changes to this task will be lost.')
  await appQuestion(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(appQuestion(page)).toBeHidden()
  await expect(cell(first, 1)).toHaveText('Zed')

  await sideButton(page, 'Reset task').click()
  await appQuestion(page).getByRole('button', { name: 'Yes' }).click()
  await expect(members).toBeHidden()
  await navPane(page).getByText('tblMembers', { exact: true }).dblclick()
  await expect(cell(page.getByRole('grid', { name: 'tblMembers', exact: true }).getByRole('row').nth(1), 1)).toHaveText(original)
  // Reset starts the hints again too.
  await expect(sidebar(page).getByText(/^Hint \d of 3$/)).toBeHidden()
  await expect(hint).toBeEnabled()
})

test('collapsing the sidebar widens the documents; expanding restores', async ({ page }) => {
  await openTasks(page)
  const docs = page.locator('main.shell-documents')
  const before = (await docs.boundingBox())!.width
  await sideButton(page, 'Hide task sidebar').click()
  await expect(sideButton(page, 'Show task sidebar')).toBeVisible()
  await expect.poll(async () => (await docs.boundingBox())!.width).toBeGreaterThan(before + 200)
  await sideButton(page, 'Show task sidebar').click()
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect.poll(async () => Math.round((await docs.boundingBox())!.width)).toBe(Math.round(before))
})

test('Export downloads the progress file and Import of that file restores progress', async ({ page }) => {
  await openTasks(page)
  await selectTask(page, 3)
  await sideButton(page, 'Hint').click()
  await expect(sidebar(page).getByText('Hint 1 of 3')).toBeVisible()

  const downloading = page.waitForEvent('download')
  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Export progress' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('database-practice-progress.json')
  const path = await download.path()
  const text = await readFile(path, 'utf8')
  expect(JSON.parse(text)).toMatchObject({ app: 'database-practice', currentTaskId: 't03' })

  // Reset everything, then import the file.
  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  await appQuestion(page).getByRole('button', { name: 'Yes' }).click()
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()

  const choosing = page.waitForEvent('filechooser')
  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Import progress…' }).click()
  const chooser = await choosing
  await chooser.setFiles(path)
  await expect(sidebar(page).getByText(`Task 3 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(sidebar(page).getByText('Hint 1 of 3')).toBeVisible()
  await expect(sidebar(page).getByText('Progress imported.')).toBeVisible()
})

test('a second tab says it is open elsewhere and saves nothing; the first tab keeps saving', async ({ page, context }) => {
  await openTasks(page)
  await sideButton(page, /^Hint/).click()
  await expect
    .poll(async () => (await savedInBrowser(page)).tasks.t01?.hintsShown)
    .toBe(1)
  const second = await context.newPage()
  await openTasks(second)
  await expect(sidebar(second).getByRole('status').filter({ hasText: 'Database Practice is open in another tab.' })).toBeVisible()
  await expect(sidebar(second).getByText('Hint 1 of 3')).toBeVisible() // it shows the saved work
  await sideButton(second, /^Hint/).click()
  await sideButton(second, /^Hint/).click()
  await expect(sidebar(second).getByText('Hint 3 of 3')).toBeVisible()
  expect((await savedInBrowser(second)).tasks.t01?.hintsShown).toBe(1) // not saved from the second tab
  // The first tab has no banner and still saves (its own count: 2, not the second tab's 3).
  await expect(sidebar(page).getByText('Database Practice is open in another tab.')).toBeHidden()
  await sideButton(page, /^Hint/).click()
  await expect
    .poll(async () => (await savedInBrowser(page)).tasks.t01?.hintsShown)
    .toBe(2)
  await second.close()
})
