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

test('review screenshots: forms and reports', async ({ page }) => {
  await page.goto('/?start=library')
  await ribbon(page).getByRole('tab', { name: 'Create' }).click()
  await expect(ribbon(page).getByRole('button', { name: 'Report Wizard' })).toBeVisible()
  await shot(page, '07-create-tab')

  // Form View of a Form Wizard form (columnar, every tblBooks field).
  await ribbon(page).getByRole('button', { name: 'Form Wizard' }).click()
  const fw = page.getByRole('dialog', { name: 'Form Wizard' })
  await fw.getByRole('button', { name: 'Add all fields' }).click()
  await fw.getByLabel('What title do you want for your form?').fill('Books')
  await fw.getByRole('button', { name: 'Finish' }).click()
  const form = page.getByRole('region', { name: 'Books: Form View' })
  await expect(form.getByRole('textbox', { name: 'txtTitle' })).toHaveValue('The Silent Harbour')
  await shot(page, '08-form-view')

  // Form Design of the same form, the Price text box selected.
  await nav(page).getByText('Books', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const fd = page.getByRole('region', { name: 'Books: Design View' })
  await fd.getByRole('option', { name: 'txtPrice' }).click()
  await expect(fd.getByRole('region', { name: 'Property Sheet' }).getByLabel('Control Source')).toHaveValue('Price')
  await shot(page, '09-form-design')

  // A grouped report from the Report Wizard: Print Preview, then Report Design with the pane open.
  await ribbon(page).getByRole('tab', { name: 'Create' }).click()
  await ribbon(page).getByRole('button', { name: 'Report Wizard' }).click()
  const rw = page.getByRole('dialog', { name: 'Report Wizard' })
  for (const f of ['Title', 'Author', 'Genre', 'Price']) await rw.getByRole('listbox', { name: 'Available Fields' }).getByRole('option', { name: f, exact: true }).dblclick()
  await rw.getByLabel('Group by field').selectOption('Genre')
  await rw.getByRole('button', { name: 'Add group' }).click()
  await rw.getByLabel('Sort field 1').selectOption('Title')
  await rw.getByRole('checkbox', { name: 'Sum of Price' }).check()
  await rw.getByLabel('What title do you want for your report?').fill('Books by genre')
  await shot(page, '10-report-wizard')
  await rw.getByRole('button', { name: 'Finish' }).click()
  const rp = page.getByRole('region', { name: 'Books by genre: Print Preview' })
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible()
  await shot(page, '11-print-preview-grouped')
  await ribbon(page).getByRole('button', { name: '100%' }).click()
  await shot(page, '12-print-preview-100')

  await nav(page).getByText('Books by genre', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const rd = page.getByRole('region', { name: 'Books by genre: Design View' })
  await ribbon(page).getByRole('button', { name: 'Group & Sort' }).click()
  await expect(rd.getByRole('region', { name: 'Group, Sort, and Total' })).toBeVisible()
  await rd.getByRole('option', { name: 'txtGroup1SumPrice' }).click()
  await shot(page, '13-report-design')
})
