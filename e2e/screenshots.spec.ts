// Reference screenshots at 1280×720 for review (docs/superpowers/screenshots). Skipped unless
// SCREENSHOTS=1, so `npm run e2e` stays a test run:  SCREENSHOTS=1 npm run e2e -- screenshots
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to refresh the review screenshots')

const OUT = resolve(import.meta.dirname, '../docs/superpowers/screenshots')
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` })

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const nav = (page: Page) => page.getByRole('navigation', { name: 'Navigation Pane' })

test('review screenshots', async ({ page }) => {
  await page.goto('/?start=library')
  await expect(nav(page).getByText('tblBooks', { exact: true })).toBeVisible()
  await shot(page, '01-shell')

  await nav(page).getByText('tblBooks', { exact: true }).dblclick()
  await expect(page.getByRole('grid', { name: 'tblBooks', exact: true })).toBeVisible()
  await shot(page, '02-datasheet')

  await nav(page).getByText('tblBooks', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const names = page.getByRole('grid', { name: 'Fields of tblBooks' }).getByRole('textbox', { name: 'Field Name' })
  await names.nth(1).click()
  await expect(page.getByRole('region', { name: 'Field Properties' }).getByLabel('Field Size', { exact: true })).toHaveValue('100')
  await shot(page, '03-table-design')

  await ribbon(page).getByRole('tab', { name: 'Database Tools' }).click()
  await ribbon(page).getByRole('button', { name: 'Relationships', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Relationship between tblBooks/ })).toBeVisible()
  await shot(page, '04-relationships')

  await ribbon(page).getByRole('tab', { name: 'Create' }).click()
  await ribbon(page).getByRole('button', { name: 'Query Design' }).click()
  const show = page.getByRole('dialog', { name: 'Show Table' })
  await show.getByRole('option', { name: 'tblBooks', exact: true }).click()
  await show.getByRole('option', { name: 'tblLoans', exact: true }).click({ modifiers: ['ControlOrMeta'] })
  await show.getByRole('button', { name: 'Add' }).click()
  await show.getByRole('button', { name: 'Close' }).click()
  const books = page.getByRole('group', { name: 'tblBooks', exact: true })
  for (const f of ['Title', 'Genre', 'Price']) await books.getByText(f, { exact: true }).dblclick()
  await page.getByRole('group', { name: 'tblLoans', exact: true }).getByText('LoanDate', { exact: true }).dblclick()
  const grid = page.getByRole('grid', { name: 'Query design grid' })
  await grid.getByRole('textbox', { name: 'Criteria', exact: true }).nth(1).fill('"Mystery" Or "Sci-Fi"')
  await grid.getByRole('combobox', { name: 'Sort', exact: true }).nth(2).selectOption({ label: 'Descending' })
  await shot(page, '05-query-design')

  await ribbon(page).getByRole('button', { name: 'Run' }).click()
  await expect(page.getByRole('grid', { name: 'Query1', exact: true })).toBeVisible()
  await shot(page, '06-query-results')
})
