// Layout checks at 1280×720 for problems found in the browser that jsdom cannot see (it does no
// layout): controls must be on screen without scrolling.
import { expect, test, type Locator, type Page } from '@playwright/test'

async function fullyInside(inner: Locator, outer: Locator) {
  const a = await inner.boundingBox()
  const b = await outer.boundingBox()
  expect(a && b, 'both boxes are rendered').toBeTruthy()
  if (!a || !b) return
  expect(a.y, 'top edge').toBeGreaterThanOrEqual(b.y - 0.5)
  expect(a.y + a.height, 'bottom edge').toBeLessThanOrEqual(b.y + b.height + 0.5)
  expect(a.x + a.width, 'right edge').toBeLessThanOrEqual(b.x + b.width + 0.5)
}

async function openDesign(page: Page, table: string) {
  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText(table, { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
}

test('datasheet headings stay on one line with their sort button', async ({ page }) => {
  await page.goto('/?start=library')
  for (const table of ['tblBooks', 'tblLoans', 'tblMembers']) {
    await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText(table, { exact: true }).dblclick()
    const grid = page.getByRole('grid', { name: table, exact: true })
    const bodyCell = await grid.getByRole('row').nth(1).getByRole('gridcell').first().boundingBox()
    for (const h of await grid.getByRole('columnheader').all()) {
      const box = await h.boundingBox()
      expect(box!.height, `${table} heading height`).toBeLessThanOrEqual(bodyCell!.height + 1)
      // The whole name shows to the left of the sort button.
      const field = (await h.getAttribute('data-field'))!
      const name = await h.getByText(field, { exact: true }).boundingBox()
      const button = await h.getByRole('button', { name: `Sort options for ${field}` }).boundingBox()
      expect(name!.x + name!.width, `${table}.${field} name clear of its sort button`).toBeLessThanOrEqual(button!.x + 0.5)
    }
  }
})

test('every General field property is visible without scrolling', async ({ page }) => {
  await page.goto('/?start=library')
  for (const [table, field] of [
    ['tblBooks', 1], // Short Text
    ['tblLoans', 1], // Number
    ['tblLoans', 3], // Date/Time
  ] as const) {
    await openDesign(page, table)
    await page.getByRole('grid', { name: `Fields of ${table}` }).getByRole('textbox', { name: 'Field Name' }).nth(field).click()
    const sheet = page.getByRole('region', { name: 'Field Properties' })
    const panel = sheet.getByRole('tabpanel', { name: 'General' })
    const controls = panel.locator('input, select')
    expect(await controls.count()).toBeGreaterThan(3)
    for (const c of await controls.all()) await fullyInside(c, sheet)
  }
})
