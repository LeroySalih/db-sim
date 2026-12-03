/// <reference lib="dom" />
// End-to-end forms and reports (Plan 4) in a real browser, with real mouse and keyboard. Each test
// starts from a fresh page (a fresh browser context, so IndexedDB starts empty). `?start=library`
// opens the plain workspace on the starter library; `/` opens the guided tasks.
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const ribbonTab = (page: Page, name: string) => ribbon(page).getByRole('tab', { name, exact: true })
const ribbonButton = (page: Page, name: string) => ribbon(page).getByRole('button', { name, exact: true })
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true })
/** The app's own message box (title "Database Practice"). */
const appMessage = (page: Page) => dialog(page, 'Database Practice')
const navPane = (page: Page) => page.getByRole('navigation', { name: 'Navigation Pane' })
const navItem = (page: Page, name: string) => navPane(page).getByText(name, { exact: true })

const formView = (page: Page, name: string) => page.getByRole('region', { name: `${name}: Form View`, exact: true })
const designView = (page: Page, name: string) => page.getByRole('region', { name: `${name}: Design View`, exact: true })
const preview = (page: Page, name: string) => page.getByRole('region', { name: `${name}: Print Preview`, exact: true })
const recordNav = (form: Locator) => form.getByRole('toolbar', { name: 'Record navigation' })
const pageNav = (rp: Locator) => rp.getByRole('toolbar', { name: 'Page navigation' })

const INVALID_VALUE = "The value you entered isn't valid for this field."

// No uncaught errors or console errors in any workflow.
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

/** Pounds as the Currency format shows them. */
const pounds = (n: number) => `£${n.toFixed(2)}`

type Book = { Genre: string; Price: number }

/**
 * The starter library's books, read in the page from the app's own module (the dev server serves
 * src/), so the expected totals come from the same data the app starts with.
 */
async function starterBooks(page: Page): Promise<Book[]> {
  return page.evaluate(async () => {
    const path = '/src/starter/library.ts'
    const mod = await import(/* @vite-ignore */ path)
    return mod.starterLibrary.data.tblBooks as Book[]
  })
}

/** Sum of Price and the number of books per Genre, genres A–Z. */
function genreTotals(books: Book[]): { genre: string; sum: number; count: number }[] {
  const by = new Map<string, { sum: number; count: number }>()
  for (const b of books) {
    const g = String(b.Genre)
    const t = by.get(g) ?? { sum: 0, count: 0 }
    t.sum += Number(b.Price)
    t.count += 1
    by.set(g, t)
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([genre, t]) => ({ genre, ...t }))
}

/** Every control's text on every page of a preview, in page and placing order. */
async function previewTexts(rp: Locator): Promise<string[]> {
  return rp.locator('.rp-page [data-ctl]').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))
}

/** Picks `fields` in a wizard's Available Fields list by double-clicking them. */
async function chooseFields(wizard: Locator, fields: string[]) {
  const available = wizard.getByRole('listbox', { name: 'Available Fields' })
  for (const f of fields) await available.getByRole('option', { name: f, exact: true }).dblclick()
  const chosen = wizard.getByRole('listbox', { name: 'Selected Fields' })
  await expect(chosen.getByRole('option')).toHaveText(fields)
}

async function openFormWizard(page: Page, source: string) {
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Form Wizard').click()
  const wizard = dialog(page, 'Form Wizard')
  await expect(wizard).toBeVisible()
  await wizard.getByLabel('Tables/Queries').selectOption({ label: `Table: ${source}` })
  return wizard
}

/** Report Wizard on tblBooks: Title, Author, Genre, Price grouped by Genre, Sum of Price (and Count rows), sorted by Title. */
async function genreReportWizard(page: Page, o: { title?: string; count?: boolean } = {}) {
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Report Wizard').click()
  const wizard = dialog(page, 'Report Wizard')
  await expect(wizard).toBeVisible()
  await wizard.getByLabel('Tables/Queries').selectOption({ label: 'Table: tblBooks' })
  await chooseFields(wizard, ['Title', 'Author', 'Genre', 'Price'])
  await wizard.getByLabel('Group by field').selectOption('Genre')
  await wizard.getByRole('button', { name: 'Add group' }).click()
  await expect(wizard.getByRole('listbox', { name: 'Grouping levels' }).getByRole('option')).toHaveText(['Genre'])
  await wizard.getByLabel('Sort field 1').selectOption('Title')
  await wizard.getByRole('checkbox', { name: 'Sum of Price' }).check()
  if (o.count) await wizard.getByRole('checkbox', { name: 'Count rows' }).check()
  if (o.title !== undefined) {
    const title = wizard.getByLabel('What title do you want for your report?')
    await title.fill(o.title)
  }
  await wizard.getByRole('button', { name: 'Finish' }).click()
  await expect(wizard).toBeHidden()
}

test('Form Wizard: a columnar form shows record 1; New saves a typed book; an invalid price stays in edit', async ({ page }) => {
  await page.goto('/?start=library')
  const wizard = await openFormWizard(page, 'tblBooks')
  await chooseFields(wizard, ['Title', 'Author', 'Price'])
  await wizard.getByRole('button', { name: 'Finish' }).click()
  await expect(wizard).toBeHidden()

  // The form is named after its title (tblBooks is taken by the table): tblBooks1.
  const form = formView(page, 'tblBooks1')
  await expect(form).toBeVisible()
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toHaveValue('The Silent Harbour')
  await expect(form.getByRole('textbox', { name: 'txtAuthor' })).toHaveValue('Ellis Grant')
  await expect(form.getByRole('textbox', { name: 'txtPrice' })).toHaveValue('£7.99')
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('1')
  await expect(recordNav(form)).toContainText('of 10')
  // The form takes the focus when it opens.
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toBeFocused()
  await expect(navPane(page).getByRole('list', { name: 'Forms' }).getByText('tblBooks1', { exact: true })).toBeVisible()

  // New: a blank record, typed with the keyboard, saved on navigating away.
  await recordNav(form).getByRole('button', { name: 'New (blank) record' }).click()
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('11')
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toHaveValue('')
  await form.getByRole('textbox', { name: 'txtTitle' }).click()
  await page.keyboard.type('Rivers of Light')
  await page.keyboard.press('Tab')
  await expect(form.getByRole('textbox', { name: 'txtAuthor' })).toBeFocused()
  await page.keyboard.type('Nia Cole')
  await page.keyboard.press('Tab')
  await page.keyboard.type('6.25')
  await recordNav(form).getByRole('button', { name: 'First record' }).click()
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('1')
  await expect(recordNav(form)).toContainText('of 11')

  await navItem(page, 'tblBooks').dblclick()
  const sheet = page.getByRole('grid', { name: 'tblBooks', exact: true })
  const row = sheet.getByRole('row').filter({ hasText: 'Rivers of Light' })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Nia Cole')
  await expect(row).toContainText('£6.25')

  // An invalid price: the message, then the control stays in edit with the typed text.
  await page.getByRole('tab', { name: 'tblBooks1', exact: true }).click()
  const price = form.getByRole('textbox', { name: 'txtPrice' })
  await price.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('cheap')
  await page.keyboard.press('Tab')
  await expect(appMessage(page)).toContainText(INVALID_VALUE)
  await appMessage(page).getByRole('button', { name: 'OK' }).click()
  await expect(appMessage(page)).toBeHidden()
  await expect(price).toBeFocused()
  await expect(price).toHaveValue('cheap')
  // Navigating is refused too while the value is wrong.
  await recordNav(form).getByRole('button', { name: 'Next record' }).click()
  await expect(appMessage(page)).toContainText(INVALID_VALUE)
  await appMessage(page).getByRole('button', { name: 'OK' }).click()
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('1')
  // Esc puts the old value back.
  await price.focus()
  await page.keyboard.press('Escape')
  await expect(price).toHaveValue('7.99') // still in edit: the stored value, unformatted
  // Tab past the last control goes to the first control of the next record (Price there is not
  // opened for editing: it shows formatted).
  await page.keyboard.press('Tab')
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('2')
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toBeFocused()
  await expect(price).toHaveValue('£8.50')
  await page.keyboard.press('Shift+Tab')
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('1')
  await expect(price).toBeFocused()
})

test('Report Wizard: grouped by Genre with Sum of Price; Print Preview shows the totals, pages and Landscape', async ({ page }) => {
  await page.goto('/?start=library')
  await genreReportWizard(page, { title: 'Books by genre', count: true })
  const rp = preview(page, 'Books by genre')
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible() // built
  await expect(pageNav(rp)).toContainText('Page:')

  // Every group header is followed by its own Sum of Price (and Count), as the starter data gives.
  const texts = await previewTexts(rp)
  const books = await starterBooks(page)
  expect(books.length).toBeGreaterThan(5)
  const totals = genreTotals(books)
  expect(texts).toContain('Books by genre')
  let at = 0
  for (const t of totals) {
    const header = texts.indexOf(t.genre, at)
    expect(header, `group header ${t.genre}`).toBeGreaterThanOrEqual(at)
    const sum = texts.indexOf('Sum', header)
    expect(texts[sum + 1], `Sum of Price for ${t.genre}`).toBe(pounds(t.sum))
    const count = texts.indexOf('Count', sum)
    expect(texts[count + 1], `Count for ${t.genre}`).toBe(String(t.count))
    at = count + 2
  }
  // The Report Footer's grand total.
  const grand = totals.reduce((a, t) => a + t.sum, 0)
  const lastSum = texts.lastIndexOf('Sum')
  expect(texts[lastSum + 1]).toBe(pounds(grand))
  expect(texts[texts.lastIndexOf('Count') + 1]).toBe(String(books.length))

  // Portrait: the whole report fits on one page. Landscape: the page is wider than it is tall, and
  // the same report needs more pages.
  const current = pageNav(rp).getByRole('textbox', { name: 'Current Page' })
  const pageCount = async () => Number((await pageNav(rp).locator('.rp-nav-count').innerText()).replace('of ', ''))
  const portrait = (await rp.getByRole('group', { name: 'Page 1' }).boundingBox())!
  expect(portrait.height).toBeGreaterThan(portrait.width)
  const portraitPages = await pageCount()
  await ribbonButton(page, 'Landscape').click()
  await expect(ribbonButton(page, 'Landscape')).toHaveAttribute('aria-pressed', 'true')
  await expect(rp.getByRole('group', { name: 'Page 1' })).toHaveClass(/landscape/)
  const landscape = (await rp.getByRole('group', { name: 'Page 1' }).boundingBox())!
  expect(landscape.width).toBeGreaterThan(landscape.height)
  await expect.poll(pageCount).toBeGreaterThan(portraitPages)
  const count = await pageCount()

  // A long report: Next page shows page 2.
  await expect(current).toHaveValue('1')
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible()
  await pageNav(rp).getByRole('button', { name: 'Next page' }).click()
  await expect(current).toHaveValue('2')
  await expect(rp.getByRole('group', { name: 'Page 2' })).toBeVisible()
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeHidden()
  await expect(rp.getByRole('group', { name: 'Page 2' })).toContainText(`Page 2 of ${count}`)
  // The focus goes back to the pages, so PageUp works straight away.
  await expect(rp.getByRole('document', { name: 'Report pages' })).toBeFocused()
  await page.keyboard.press('PageUp')
  await expect(current).toHaveValue('1')
})

/** Drags with the real mouse from the middle of `from` to a point inside `to` (offset from its top left). */
async function dragTo(page: Page, from: Locator, to: Locator, at: { x: number; y: number }) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 5, { steps: 4 })
  await page.mouse.move(b.x + at.x, b.y + at.y, { steps: 12 })
  await page.mouse.up()
}

test('Form Design: bound controls from the field list, a bold title, Save As, Form View and the close prompt', async ({ page }) => {
  await page.goto('/?start=library')
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Form Design').click()
  const design = designView(page, 'Form1')
  await expect(design).toBeVisible()
  const sheet = design.getByRole('region', { name: 'Property Sheet' })
  await sheet.getByLabel('Record Source').selectOption('tblBooks')
  const fields = design.getByRole('region', { name: 'Field List' }).getByRole('listbox', { name: 'Fields' })
  await expect(fields.getByText('Title', { exact: true })).toBeVisible()

  // Double-click adds a bound text box with its label; dragging adds one where it is dropped.
  await fields.getByText('Title', { exact: true }).dblclick()
  const detail = design.getByRole('listbox', { name: 'Detail', exact: true })
  await expect(detail.getByRole('option', { name: 'txtTitle' })).toBeVisible()
  await expect(detail.getByRole('option', { name: 'lblTitle' })).toHaveText('Title')
  await dragTo(page, fields.getByText('Price', { exact: true }), detail, { x: 24, y: 64 })
  const price = detail.getByRole('option', { name: 'txtPrice' })
  await expect(price).toBeVisible()
  const lbl = (await detail.getByRole('option', { name: 'lblPrice' }).boundingBox())!
  const det = (await detail.boundingBox())!
  // Dropped where the mouse let go (to the 4px grid).
  expect(Math.abs(lbl.x - (det.x + 24))).toBeLessThanOrEqual(4)
  expect(Math.abs(lbl.y - (det.y + 64))).toBeLessThanOrEqual(4)

  // A title label in the Form Header, captioned and made bold.
  await design.getByRole('button', { name: 'Form Header', exact: true }).click()
  await ribbonButton(page, 'Label').click()
  const header = design.getByRole('listbox', { name: 'Form Header', exact: true })
  const title = header.getByRole('option', { name: 'Label0' })
  await expect(title).toBeFocused()
  const caption = sheet.getByLabel('Caption')
  await caption.click()
  await caption.fill('Book details')
  await page.keyboard.press('Enter')
  await expect(title).toHaveText('Book details')
  await title.click()
  await ribbonButton(page, 'Bold').click()
  await expect(ribbonButton(page, 'Bold')).toHaveAttribute('aria-pressed', 'true')
  await expect(title).toHaveCSS('font-weight', '700')

  // Save As.
  await page.keyboard.press('ControlOrMeta+s')
  const saveAs = dialog(page, 'Save As')
  await expect(saveAs).toBeVisible()
  await expect(saveAs.getByRole('textbox', { name: 'Form Name' })).toHaveValue('Form1')
  await saveAs.getByRole('textbox', { name: 'Form Name' }).fill('frmBookDetails')
  await page.keyboard.press('Enter')
  await expect(saveAs).toBeHidden()
  await expect(designView(page, 'frmBookDetails')).toBeVisible()
  await expect(navPane(page).getByRole('list', { name: 'Forms' }).getByText('frmBookDetails', { exact: true })).toBeVisible()

  // Close it and reopen it from the Navigation Pane: Form View with the title and the record.
  await page.getByRole('button', { name: 'Close frmBookDetails' }).click()
  await expect(designView(page, 'frmBookDetails')).toBeHidden()
  await navPane(page).getByRole('list', { name: 'Forms' }).getByText('frmBookDetails', { exact: true }).dblclick()
  const form = formView(page, 'frmBookDetails')
  await expect(form).toBeVisible()
  await expect(form.getByText('Book details', { exact: true })).toHaveCSS('font-weight', '700')
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toHaveValue('The Silent Harbour')
  await expect(form.getByRole('textbox', { name: 'txtPrice' })).toHaveValue('£7.99')

  // Back to Design view, change something, close: the exact question; No closes without saving.
  await ribbonTab(page, 'Home').click()
  await ribbonButton(page, 'View').click()
  await page.getByRole('menu', { name: 'View' }).getByRole('menuitem', { name: 'Design View' }).click()
  const again = designView(page, 'frmBookDetails')
  await expect(again).toBeVisible()
  const pr = again.getByRole('listbox', { name: 'Detail', exact: true }).getByRole('option', { name: 'txtPrice' })
  const before = (await pr.boundingBox())!
  await pr.click()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await pr.boundingBox())!.x).toBeGreaterThan(before.x)
  await page.getByRole('button', { name: 'Close frmBookDetails' }).click()
  await expect(appMessage(page)).toContainText("Do you want to save changes to the design of form 'frmBookDetails'?")
  await appMessage(page).getByRole('button', { name: 'No' }).click()
  await expect(again).toBeHidden()
  await navPane(page).getByRole('list', { name: 'Forms' }).getByText('frmBookDetails', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expect((await designView(page, 'frmBookDetails').getByRole('option', { name: 'txtPrice' }).boundingBox())!.x).toBeCloseTo(before.x, 0)
})

test('Report Design: a group from the Group, Sort, and Total pane, a total, mouse move and keyboard resize, Save, Print Preview', async ({ page }) => {
  await page.goto('/?start=library')
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Report Design').click()
  const design = designView(page, 'Report1')
  await expect(design).toBeVisible()
  const sheet = design.getByRole('region', { name: 'Property Sheet' })
  await design.getByRole('button', { name: 'Report selector' }).click()
  await sheet.getByLabel('Record Source').selectOption('tblBooks')
  const fields = design.getByRole('region', { name: 'Field List' }).getByRole('listbox', { name: 'Fields' })
  await fields.getByText('Title', { exact: true }).dblclick()
  await fields.getByText('Price', { exact: true }).dblclick()
  const detail = design.getByRole('listbox', { name: 'Detail', exact: true })
  await expect(detail.getByRole('option', { name: 'txtPrice' })).toBeVisible()
  await expect(design.getByRole('listbox', { name: 'Page Header', exact: true }).getByRole('option', { name: 'lblPrice' })).toBeVisible()

  // Group on Genre with a footer, from the pane.
  await ribbonButton(page, 'Group & Sort').click()
  const pane = design.getByRole('region', { name: 'Group, Sort, and Total' })
  await pane.getByRole('button', { name: 'Add a group' }).click()
  await pane.getByRole('listbox', { name: 'Choose a field' }).getByRole('option', { name: 'Genre', exact: true }).click()
  const row = pane.getByRole('group', { name: 'Group on Genre' })
  await expect(row).toBeVisible()
  await row.getByRole('combobox', { name: 'Footer section' }).selectOption('yes')
  const groupHeader = design.getByRole('listbox', { name: 'Group Header (Genre)', exact: true })
  const groupFooter = design.getByRole('listbox', { name: 'Group Footer (Genre)', exact: true })
  await expect(groupHeader).toBeVisible()
  await expect(groupFooter).toBeVisible()

  // Genre dragged into the Group Header with the real mouse.
  await dragTo(page, fields.getByText('Genre', { exact: true }), groupHeader, { x: 120, y: 4 })
  await expect(groupHeader.getByRole('option', { name: 'txtGenre' })).toBeVisible()

  // A total in the Group Footer: a text box with =Sum([Price]).
  await design.getByRole('button', { name: 'Group Footer (Genre)', exact: true }).click()
  await ribbonButton(page, 'Text Box').click()
  const total = groupFooter.getByRole('option', { name: 'Text0' })
  await expect(total).toBeFocused()
  const source = sheet.getByLabel('Control Source')
  await source.click()
  await source.fill('=Sum([Price])')
  await page.keyboard.press('Enter')
  await expect(total).toHaveText('=Sum([Price])')
  await sheet.getByLabel('Format').selectOption('Currency')

  // Move the Detail's Price box with the mouse (it follows the 4px grid), then widen it by keyboard.
  const price = detail.getByRole('option', { name: 'txtPrice' })
  const p0 = (await price.boundingBox())!
  await page.mouse.move(p0.x + 10, p0.y + p0.height / 2)
  await page.mouse.down()
  await page.mouse.move(p0.x + 30, p0.y + p0.height / 2, { steps: 4 })
  await page.mouse.move(p0.x + 50, p0.y + p0.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await price.boundingBox())!.x - p0.x)).toBe(40)
  await expect(price).toBeFocused()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(async () => Math.round((await price.boundingBox())!.width - p0.width)).toBe(8)

  // Save As, then Print Preview from the ribbon's View.
  await page.keyboard.press('ControlOrMeta+s')
  const saveAs = dialog(page, 'Save As')
  await saveAs.getByRole('textbox', { name: 'Report Name' }).fill('rptByGenre')
  await page.keyboard.press('Enter')
  await expect(saveAs).toBeHidden()
  await expect(designView(page, 'rptByGenre')).toBeVisible()
  await ribbonTab(page, 'Report Design').click()
  await ribbonButton(page, 'View').click()
  const rp = preview(page, 'rptByGenre')
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible() // built
  const texts = await previewTexts(rp)
  let at = 0
  for (const t of genreTotals(await starterBooks(page))) {
    const header = texts.indexOf(t.genre, at)
    expect(header, `group header ${t.genre}`).toBeGreaterThanOrEqual(at)
    const sum = texts.indexOf(pounds(t.sum), header)
    expect(sum, `Sum of Price for ${t.genre}`).toBeGreaterThan(header)
    at = sum + 1
  }
})

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
// One plain list, or (with published lessons) unit groups inside the group "Tasks". Counts in the sidebar
// count every task: the 19 built-in ones plus the published lessons in content/units (./taskCount).
const taskList = (page: Page) => sidebar(page).getByRole('list', { name: 'Tasks' }).or(sidebar(page).getByRole('group', { name: 'Tasks', exact: true }))
const taskButton = (page: Page, n: number) => taskList(page).getByRole('button', { name: new RegExp(`^Task ${n}: `) })
const sideButton = (page: Page, name: string) => sidebar(page).getByRole('button', { name, exact: true })
const results = (page: Page) => sidebar(page).getByRole('list', { name: 'Check results' })

async function openTask(page: Page, n: number) {
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  await taskButton(page, n).click()
  await expect(sidebar(page).getByText(`Task ${n} of ${TOTAL_TASKS}`)).toBeVisible()
}

test('task 18: the Report Wizard report passes Check; a typed-in total fails with the typed-total feedback', async ({ page }) => {
  await openTask(page, 18)
  await genreReportWizard(page, { title: 'Books by genre', count: true })
  await expect(preview(page, 'Books by genre')).toBeVisible()
  await sideButton(page, 'Check').click()
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
  await expect(taskButton(page, 18)).toHaveAccessibleName(/, done$/)

  // Replace the Group Footer's Sum of Price by a number typed in (the Sci-Fi total read off the preview).
  await navPane(page).getByText('Books by genre', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const design = designView(page, 'Books by genre')
  await expect(design).toBeVisible()
  const footer = design.getByRole('listbox', { name: 'Group Footer (Genre)', exact: true })
  const sum = footer.getByRole('option', { name: 'txtGroup1SumPrice' })
  await expect(sum).toHaveText('=Sum([Price])')
  await sum.click()
  const source = design.getByRole('region', { name: 'Property Sheet' }).getByLabel('Control Source')
  await source.click()
  await source.fill('=48.47')
  await page.keyboard.press('Enter')
  await expect(sum).toHaveText('=48.47')
  await page.keyboard.press('ControlOrMeta+s')

  await sideButton(page, 'Check').click()
  await expect(results(page)).toContainText('The Group Footer for Genre should show the Sum of Price.')
  await expect(results(page)).toContainText(
    'A number typed into a report stays the same when the data changes. Use a calculated text box such as =Sum([Price]) so Access works the total out.',
  )
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeHidden()
})

/** The saved task workspaces in IndexedDB, as JSON per task id (read in the page, as the app wrote them). */
async function savedTasks(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, string>>((resolve, reject) => {
        const open = indexedDB.open('database-practice', 1)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['tasks'], 'readonly')
          const all = tx.objectStore('tasks').getAll()
          tx.oncomplete = () => {
            const out: Record<string, string> = {}
            for (const t of all.result as { taskId: string }[]) out[t.taskId] = JSON.stringify(t)
            db.close()
            resolve(out)
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
}

test('forms and reports are kept across a reload (IndexedDB) and carried by Export / Import', async ({ page }) => {
  await openTask(page, 16)
  // A quick form and a quick report on tblMembers (selected in the Navigation Pane).
  await navItem(page, 'tblMembers').click()
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Form').click()
  await expect(formView(page, 'tblMembers1')).toBeVisible()
  await navItem(page, 'tblMembers').click()
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Report').click()
  await expect(preview(page, 'tblMembers2')).toBeVisible()
  const forms = navPane(page).getByRole('list', { name: 'Forms' })
  const reports = navPane(page).getByRole('list', { name: 'Reports' })
  await expect(forms.getByText('tblMembers1', { exact: true })).toBeVisible()
  await expect(reports.getByText('tblMembers2', { exact: true })).toBeVisible()

  await expect.poll(async () => {
    const t16 = (await savedTasks(page)).t16 ?? ''
    return t16.includes('"tblMembers1"') && t16.includes('"tblMembers2"')
  }).toBe(true)
  await page.reload()
  await expect(sidebar(page).getByText(`Task 16 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(forms.getByText('tblMembers1', { exact: true })).toBeVisible()
  await expect(reports.getByText('tblMembers2', { exact: true })).toBeVisible()
  await forms.getByText('tblMembers1', { exact: true }).dblclick()
  await expect(formView(page, 'tblMembers1').getByRole('textbox', { name: 'txtFirstName' })).not.toHaveValue('')
  await reports.getByText('tblMembers2', { exact: true }).dblclick()
  await expect(preview(page, 'tblMembers2').getByRole('group', { name: 'Page 1' })).toBeVisible()

  // Export, Reset everything (the form and report go), Import: they come back.
  const downloading = page.waitForEvent('download')
  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Export progress' }).click()
  const path = await (await downloading).path()
  const text = await readFile(path, 'utf8')
  expect(text).toContain('tblMembers1')
  expect(text).toContain('tblMembers2')

  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  await appMessage(page).getByRole('button', { name: 'Yes' }).click()
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  await taskButton(page, 16).click()
  await expect(sidebar(page).getByText(`Task 16 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(forms.getByText('tblMembers1', { exact: true })).toBeHidden()

  const choosing = page.waitForEvent('filechooser')
  await sideButton(page, 'More').click()
  await page.getByRole('menuitem', { name: 'Import progress…' }).click()
  await (await choosing).setFiles(path)
  await expect(sidebar(page).getByText('Progress imported.')).toBeVisible()
  await expect(sidebar(page).getByText(`Task 16 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(forms.getByText('tblMembers1', { exact: true })).toBeVisible()
  await expect(reports.getByText('tblMembers2', { exact: true })).toBeVisible()
  await reports.getByText('tblMembers2', { exact: true }).dblclick()
  await expect(preview(page, 'tblMembers2').getByRole('group', { name: 'Page 1' })).toContainText('Amelia')
})

test('task 17: Form Wizard form with a combo box, formatted in Design view, a book entered in Form View; Check passes', async ({ page }) => {
  await openTask(page, 17)
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Form Wizard').click()
  const wizard = dialog(page, 'Form Wizard')
  await wizard.getByLabel('Tables/Queries').selectOption({ label: 'Table: tblBooks' })
  await chooseFields(wizard, ['Title', 'Author', 'Genre', 'Price'])
  await wizard.getByLabel('What title do you want for your form?').fill('Add a book')
  await wizard.getByRole('button', { name: 'Finish' }).click()
  const form = formView(page, 'Add a book')
  await expect(form.getByRole('combobox', { name: 'cboGenre' })).toBeVisible()

  // The wizard's title is bold 16 point: Check says to make it bigger.
  await sideButton(page, 'Check').click()
  await expect(results(page)).toContainText('On the form Add a book, make "Add a book" at least 20 point: its Font Size is 16.')

  // Design view: Font Size 20 on the title, Price right-aligned (ribbon), saved.
  await ribbonTab(page, 'Home').click()
  await ribbonButton(page, 'View').click()
  await page.getByRole('menu', { name: 'View' }).getByRole('menuitem', { name: 'Design View' }).click()
  const design = designView(page, 'Add a book')
  await design.getByRole('option', { name: 'Auto_Header0' }).click()
  const size = design.getByRole('region', { name: 'Property Sheet' }).getByLabel('Font Size')
  await size.click()
  await size.fill('20')
  await page.keyboard.press('Enter')
  await expect(design.getByRole('option', { name: 'Auto_Header0' })).toHaveCSS('font-size', '20px')
  await design.getByRole('option', { name: 'txtPrice' }).click()
  await ribbonButton(page, 'Align Right').click()
  await expect(design.getByRole('option', { name: 'txtPrice' })).toHaveCSS('text-align', 'right')
  await page.keyboard.press('ControlOrMeta+s')

  // Form View: a new record, the genre chosen from the combo box's list.
  await ribbonTab(page, 'Form Design').click()
  await ribbonButton(page, 'View').click()
  await expect(form).toBeVisible()
  await recordNav(form).getByRole('button', { name: 'New (blank) record' }).click()
  await form.getByRole('textbox', { name: 'txtTitle' }).click()
  await page.keyboard.type('The Clockwork Garden')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Mina Okafor')
  await page.keyboard.press('Tab')
  await expect(form.getByRole('combobox', { name: 'cboGenre' })).toBeFocused()
  await form.getByRole('combobox', { name: 'cboGenre' }).selectOption('Sci-Fi')
  await form.getByRole('textbox', { name: 'txtPrice' }).click()
  await page.keyboard.type('8.99')
  await expect(form.getByRole('textbox', { name: 'txtPrice' })).toHaveCSS('text-align', 'right')
  await page.keyboard.press('Tab') // past the last control: saved, and on to another new record
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toHaveValue('')
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toBeFocused()

  await sideButton(page, 'Check').click()
  await expect(sidebar(page).getByText('All checks passed ✓')).toBeVisible()
})

test('a Tabular (continuous) form: edit a record, move to another with the mouse, the datasheet shows the change', async ({ page }) => {
  await page.goto('/?start=library')
  const wizard = await openFormWizard(page, 'tblMembers')
  await chooseFields(wizard, ['FirstName', 'Surname', 'Year'])
  await wizard.getByRole('radio', { name: 'Tabular' }).check()
  await wizard.getByRole('button', { name: 'Finish' }).click()
  const form = formView(page, 'tblMembers1')
  const records = form.getByRole('group', { name: /^Record \d+$/ })
  await expect(records).toHaveCount(11) // ten members and the new record
  const third = form.getByRole('group', { name: 'Record 3' })
  await expect(third.getByRole('textbox', { name: 'txtSurname' })).toHaveValue('Brown')
  await third.getByRole('textbox', { name: 'txtSurname' }).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Browne')
  await page.keyboard.press('Tab')
  await expect(third.getByRole('textbox', { name: 'txtYear' })).toBeFocused()
  await form.getByRole('group', { name: 'Record 7' }).getByRole('textbox', { name: 'txtFirstName' }).click()
  await expect(recordNav(form).getByRole('textbox', { name: 'Current Record' })).toHaveValue('7')
  // The column labels stay at the top while the records scroll.
  const label = form.getByText('Surname', { exact: true })
  await form.getByRole('group', { name: 'Record 11' }).scrollIntoViewIfNeeded()
  await expect(label).toBeInViewport()

  await navItem(page, 'tblMembers').dblclick()
  const sheet = page.getByRole('grid', { name: 'tblMembers', exact: true })
  await expect(sheet.getByRole('row').nth(3)).toContainText('Browne')
})
