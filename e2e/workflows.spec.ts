// End-to-end workflows in a real browser, with real mouse and keyboard. Each test starts from a
// fresh page load (the app keeps nothing between loads), so the tests are independent.
import { expect, test, type Locator, type Page } from '@playwright/test'

const ORPHAN_MESSAGE = "You cannot add or change a record because a related record is required in table 'tblBooks'."

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const ribbonTab = (page: Page, name: string) => ribbon(page).getByRole('tab', { name, exact: true })
const ribbonButton = (page: Page, name: string) => ribbon(page).getByRole('button', { name, exact: true })

/** The open message box or dialog with this title. */
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true })

/** A table box's field in the Relationships window or the query design's top pane. */
const boxField = (page: Page, table: string, field: string) =>
  page.getByRole('group', { name: table, exact: true }).getByRole('list').getByRole('listitem').filter({ hasText: new RegExp(`^${field}$`) })

/** Data cell `col` (0-based, after the record selector) of a datasheet row. */
const cell = (row: Locator, col: number) => row.getByRole('gridcell').nth(col)

async function dragFieldOnto(page: Page, from: Locator, to: Locator) {
  const a = await from.boundingBox()
  const b = await to.boundingBox()
  if (!a || !b) throw new Error('field boxes are not on screen')
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 5, { steps: 5 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 })
  await page.mouse.up()
}

async function openFromNavPane(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText(name, { exact: true }).dblclick()
}

/** Create → Query Design, add tblBooks from Show Table and put Title, Genre and Price in the grid. */
async function newBooksQuery(page: Page) {
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Query Design').click()
  const show = dialog(page, 'Show Table')
  await expect(show).toBeVisible()
  await show.getByRole('listbox', { name: 'Tables' }).getByRole('option', { name: 'tblBooks', exact: true }).click()
  await show.getByRole('button', { name: 'Add' }).click()
  await show.getByRole('button', { name: 'Close' }).click()
  await expect(show).toBeHidden()
  for (const f of ['Title', 'Genre', 'Price']) await boxField(page, 'tblBooks', f).dblclick()
  const fields = page.getByRole('grid', { name: 'Query design grid' }).getByRole('combobox', { name: 'Field', exact: true })
  await expect(fields.nth(0)).toHaveValue('Title')
  await expect(fields.nth(1)).toHaveValue('Genre')
  await expect(fields.nth(2)).toHaveValue('Price')
}

/** The query results grid's data rows as arrays of cell texts. */
async function resultRows(page: Page, query: string): Promise<string[][]> {
  const grid = page.getByRole('grid', { name: query, exact: true })
  await expect(grid).toBeVisible()
  const rows = grid.getByRole('row')
  const out: string[][] = []
  for (let i = 1; i < (await rows.count()); i++) {
    const texts = await rows.nth(i).getByRole('gridcell').allInnerTexts()
    if (texts.every((t) => t.trim() === '')) continue // the empty row at the end, if any
    out.push(texts.map((t) => t.trim()))
  }
  return out
}

test('design a table and enter data', async ({ page }) => {
  await page.goto('/?start=library')
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Table Design').click()

  const design = page.getByRole('grid', { name: /^Fields of / })
  const names = design.getByRole('textbox', { name: 'Field Name' })
  const types = design.getByRole('combobox', { name: 'Data Type' })

  const fields: [string, string][] = [
    ['PupilID', 'AutoNumber'],
    ['Name', 'Short Text'],
    ['Born', 'Date/Time'],
  ]
  for (const [i, [name, type]] of fields.entries()) {
    await names.nth(i).click()
    await page.keyboard.type(name)
    await page.keyboard.press('Tab')
    // Tab from Field Name goes to the row's Data Type.
    await expect(types.nth(i)).toBeFocused()
    await types.nth(i).selectOption({ label: type })
  }

  // Name: Field Size 30.
  await names.nth(1).click()
  const size = page.getByRole('region', { name: 'Field Properties' }).getByLabel('Field Size', { exact: true })
  await size.click()
  await size.fill('30')
  await page.keyboard.press('Enter')
  await expect(size).toHaveValue('30')

  // PupilID is the key.
  await names.nth(0).click()
  await ribbonButton(page, 'Primary Key').click()
  await expect(design.getByRole('row').nth(1).getByText('Primary key')).toBeAttached()

  await page.keyboard.press('ControlOrMeta+s')
  const saveAs = dialog(page, 'Save As')
  await expect(saveAs).toBeVisible()
  await saveAs.getByRole('textbox', { name: 'Table Name' }).fill('tblPupils')
  await page.keyboard.press('Enter')
  await expect(saveAs).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Navigation Pane' }).getByText('tblPupils', { exact: true })).toBeVisible()

  // Table Design → View switches to Datasheet view.
  await ribbonButton(page, 'View').click()
  const sheet = page.getByRole('grid', { name: 'tblPupils', exact: true })
  await expect(sheet).toBeVisible()

  const first = sheet.getByRole('row').nth(1)
  await cell(first, 1).click()
  await page.keyboard.type('Ava Jones')
  await page.keyboard.press('Tab')
  await page.keyboard.type('03/02/2011')
  await page.keyboard.press('Tab') // last field: saves the record and moves to the new row
  await expect(cell(first, 2)).toHaveText('03/02/2011')
  await expect(cell(first, 0)).toHaveText('1')
  await expect(page.getByText('Record: 2 of 1')).toBeVisible()

  // An impossible date: the message box, and the cell stays in edit.
  await cell(first, 2).click()
  await page.keyboard.type('31/02/2011')
  await page.keyboard.press('Tab')
  const err = page.getByRole('dialog').filter({ hasText: "The value you entered isn't valid for this field." })
  await expect(err).toBeVisible()
  const editor = sheet.getByRole('textbox', { name: 'Born' })
  await expect(editor).toHaveValue('31/02/2011')
  await err.getByRole('button', { name: 'OK' }).click()
  await expect(err).toBeHidden()
  await expect(editor).toHaveValue('31/02/2011')
  await expect(editor).toBeFocused()
})

test('create a relationship with referential integrity', async ({ page }) => {
  await page.goto('/?start=library-norelationships')
  await ribbonTab(page, 'Database Tools').click()
  await ribbonButton(page, 'Relationships').click()

  const show = dialog(page, 'Show Table')
  await expect(show).toBeVisible()
  const list = show.getByRole('listbox', { name: 'Tables' })
  await list.getByRole('option', { name: 'tblBooks', exact: true }).click()
  await list.getByRole('option', { name: 'tblLoans', exact: true }).click({ modifiers: ['ControlOrMeta'] })
  await show.getByRole('button', { name: 'Add' }).click()
  await show.getByRole('button', { name: 'Close' }).click()
  await expect(show).toBeHidden()

  await dragFieldOnto(page, boxField(page, 'tblBooks', 'BookID'), boxField(page, 'tblLoans', 'BookID'))

  const edit = dialog(page, 'Edit Relationships')
  await expect(edit).toBeVisible()
  await expect(edit.getByRole('combobox', { name: 'Table/Query', exact: true })).toHaveValue('tblBooks')
  await expect(edit.getByRole('combobox', { name: 'Related Table/Query', exact: true })).toHaveValue('tblLoans')
  await expect(edit.getByText('One-To-Many')).toBeVisible()
  await edit.getByRole('checkbox', { name: 'Enforce Referential Integrity' }).check()
  await edit.getByRole('button', { name: 'Create' }).click()
  await expect(edit).toBeHidden()

  const line = page.getByRole('button', { name: 'Relationship between tblBooks.BookID and tblLoans.BookID' })
  await expect(line).toBeVisible()
  await expect(line).toContainText('∞')
  await expect(line).toContainText('1')

  // A loan of a book that doesn't exist is refused.
  await openFromNavPane(page, 'tblLoans')
  const sheet = page.getByRole('grid', { name: 'tblLoans', exact: true })
  await expect(sheet).toBeVisible()
  const newRow = sheet.getByRole('row').last()
  await expect(cell(newRow, 0)).toHaveText('(AutoNumber)')
  await cell(newRow, 1).click()
  await page.keyboard.type('999')
  await page.keyboard.press('Tab')
  await page.keyboard.type('1')
  await page.keyboard.press('ArrowDown') // leaving the record saves it
  const err = page.getByRole('dialog').filter({ hasText: ORPHAN_MESSAGE })
  await expect(err).toBeVisible()
  await expect(err.getByText(ORPHAN_MESSAGE, { exact: true })).toBeVisible()
  await err.getByRole('button', { name: 'OK' }).click()
  await expect(err).toBeHidden()
  await expect(page.getByText('Record: 11 of 11')).toBeVisible() // the record is still being edited
})

test('build and run a query', async ({ page }) => {
  await page.goto('/?start=library')
  await newBooksQuery(page)
  const grid = page.getByRole('grid', { name: 'Query design grid' })

  await grid.getByRole('textbox', { name: 'Criteria', exact: true }).nth(1).click()
  await page.keyboard.type('Sci-Fi')
  await page.keyboard.press('Enter')
  await grid.getByRole('combobox', { name: 'Sort', exact: true }).nth(2).selectOption({ label: 'Descending' })

  await ribbonButton(page, 'Run').click()
  const rows = await resultRows(page, 'Query1')
  expect(rows).toEqual([
    ['The Last Orbit', 'Sci-Fi', '£9.25'],
    ['Stars Over Leeds', 'Sci-Fi', '£8.50'],
  ])
})

test('parameter query', async ({ page }) => {
  await page.goto('/?start=library')

  // The library has no Fantasy books yet: add one in the datasheet.
  await openFromNavPane(page, 'tblBooks')
  const books = page.getByRole('grid', { name: 'tblBooks', exact: true })
  await expect(books).toBeVisible()
  const newRow = books.getByRole('row').last()
  await cell(newRow, 1).click()
  await page.keyboard.type('Dragon Road')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Kit Morgan')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Fantasy')
  await page.keyboard.press('Tab')
  await page.keyboard.type('10')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByText('Record: 12 of 11')).toBeVisible()

  await newBooksQuery(page)
  const grid = page.getByRole('grid', { name: 'Query design grid' })
  await grid.getByRole('textbox', { name: 'Criteria', exact: true }).nth(1).click()
  await page.keyboard.type('[Enter genre]')
  await page.keyboard.press('Enter')

  await ribbonButton(page, 'Run').click()
  const prompt = dialog(page, 'Enter Parameter Value')
  await expect(prompt).toBeVisible()
  const answer = prompt.getByRole('textbox', { name: 'Enter genre' })
  await expect(answer).toBeFocused()
  await page.keyboard.type('fantasy')
  await page.keyboard.press('Enter')
  await expect(prompt).toBeHidden()
  expect(await resultRows(page, 'Query1')).toEqual([['Dragon Road', 'Fantasy', '£10.00']])

  // Back to Design view, run again and Cancel: nothing runs, the design stays open.
  await ribbonTab(page, 'Home').click()
  await ribbonButton(page, 'View').click()
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expect(grid).toBeVisible()
  await ribbonButton(page, 'Run').click()
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(prompt).toBeHidden()
  await expect(grid).toBeVisible()
  await expect(page.getByRole('grid', { name: 'Query1', exact: true })).toBeHidden()
})
