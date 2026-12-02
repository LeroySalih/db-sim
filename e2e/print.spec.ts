/// <reference lib="dom" />
// Printing a report (Plan 4 Task 9's print.css) in a real browser. Print Preview prints with
// window.print(); here the print media is emulated instead (no print dialog), and Chromium's own PDF
// printing counts the sheets: one sheet per preview page, no blank trailing sheet, the @page size
// from the preview, and nothing but the pages on paper.
import { expect, test, type Locator, type Page } from '@playwright/test'

const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const ribbonTab = (page: Page, name: string) => ribbon(page).getByRole('tab', { name, exact: true })
const ribbonButton = (page: Page, name: string) => ribbon(page).getByRole('button', { name, exact: true })
const preview = (page: Page, name: string) => page.getByRole('region', { name: `${name}: Print Preview`, exact: true })

/** Report Wizard: tblBooks grouped by Genre, Sum of Price and Count rows, sorted by Title. */
async function groupedReport(page: Page): Promise<Locator> {
  await page.goto('/?start=library')
  await ribbonTab(page, 'Create').click()
  await ribbonButton(page, 'Report Wizard').click()
  const wizard = page.getByRole('dialog', { name: 'Report Wizard' })
  await wizard.getByLabel('Tables/Queries').selectOption({ label: 'Table: tblBooks' })
  const available = wizard.getByRole('listbox', { name: 'Available Fields' })
  for (const f of ['Title', 'Author', 'Genre', 'Price']) await available.getByRole('option', { name: f, exact: true }).dblclick()
  await wizard.getByLabel('Group by field').selectOption('Genre')
  await wizard.getByRole('button', { name: 'Add group' }).click()
  await wizard.getByLabel('Sort field 1').selectOption('Title')
  await wizard.getByRole('checkbox', { name: 'Sum of Price' }).check()
  await wizard.getByRole('checkbox', { name: 'Count rows' }).check()
  await wizard.getByLabel('What title do you want for your report?').fill('Books by genre')
  await wizard.getByRole('button', { name: 'Finish' }).click()
  const rp = preview(page, 'Books by genre')
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible()
  return rp
}

/** The @page rule the preview keeps in <style data-print-page>. */
const printPageRule = (page: Page) => page.evaluate(() => document.querySelector('style[data-print-page]')?.textContent ?? '')

/** Every page the preview has built (only the current one is shown on screen). */
const previewPages = (rp: Locator) => rp.locator('.rp-page').count()

/** Number of sheets in a PDF printed from the page as it is now (Chromium honours the @page size). */
async function pdfSheets(page: Page): Promise<{ sheets: number; sizes: string[] }> {
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
  const sizes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)].map((m) => `${Math.round(Number(m[1]))}x${Math.round(Number(m[2]))}`)
  return { sheets: (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length, sizes }
}

/** What is on show in print media: every visible element that is not a page or inside one. */
async function visibleOutsidePages(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const pages = [...document.querySelectorAll('.rp-page')]
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('.rp-page')) continue
      if (pages.some((p) => el.contains(p))) continue // a container of the pages
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      if (box.width === 0 || box.height === 0 || style.visibility === 'hidden' || style.display === 'none') continue
      if (el.closest('[hidden]')) continue
      out.push(`${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').replace(/\s+/g, '.')} "${(el.textContent ?? '').trim().slice(0, 30)}"`)
    }
    return out
  })
}

// A4 in PDF points (1/72 inch).
const A4_PORTRAIT = '595x842'
const A4_LANDSCAPE = '842x595'

test('print media shows only the report pages, one A4 sheet per preview page, portrait and landscape', async ({ page }) => {
  const rp = await groupedReport(page)
  // The preview keeps the @page rule for the browser's own Print command.
  await expect.poll(() => printPageRule(page)).toMatch(/size: A4 portrait/)
  const portraitPages = await previewPages(rp)
  // The page area has the focus (from the keyboard, so its focus ring shows on screen).
  await rp.getByRole('document', { name: 'Report pages' }).focus()
  await page.keyboard.press('PageDown')
  await expect(rp.getByRole('document', { name: 'Report pages' })).toBeFocused()

  await page.emulateMedia({ media: 'print' })
  expect(await visibleOutsidePages(page)).toEqual([])
  for (const name of ['Ribbon', 'Navigation Pane']) await expect(page.getByRole(name === 'Ribbon' ? 'region' : 'navigation', { name, exact: true })).toBeHidden()
  await expect(rp.getByRole('toolbar', { name: 'Page navigation' })).toBeHidden()
  // Every page prints (not only the one shown on screen), with no focus ring and no min-height.
  for (let i = 1; i <= portraitPages; i++) await expect(rp.getByRole('group', { name: `Page ${i}` })).toBeVisible()
  await expect(rp.getByRole('document', { name: 'Report pages' })).toHaveCSS('outline-style', 'none')
  await expect(page.locator('body')).toHaveCSS('min-height', '0px')
  // Nothing sticks out sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true)
  const portrait = await pdfSheets(page)
  expect(portrait.sheets, 'sheets = preview pages (no blank trailing sheet)').toBe(portraitPages)
  expect(new Set(portrait.sizes)).toEqual(new Set([A4_PORTRAIT]))

  // Landscape: a longer report; still one sheet per page, now A4 landscape.
  await page.emulateMedia({ media: 'screen' })
  await ribbonButton(page, 'Landscape').click()
  await expect.poll(() => printPageRule(page)).toMatch(/size: A4 landscape/)
  await expect.poll(() => previewPages(rp)).toBeGreaterThan(portraitPages)
  const landscapePages = await previewPages(rp)
  await page.emulateMedia({ media: 'print' })
  expect(await visibleOutsidePages(page)).toEqual([])
  const landscape = await pdfSheets(page)
  expect(landscape.sheets, 'sheets = preview pages (no blank trailing sheet)').toBe(landscapePages)
  expect(new Set(landscape.sizes)).toEqual(new Set([A4_LANDSCAPE]))
})

test('the controls of every printed page stay inside the page', async ({ page }) => {
  const rp = await groupedReport(page)
  await ribbonButton(page, 'Landscape').click()
  await expect(ribbonButton(page, 'Landscape')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => previewPages(rp)).toBeGreaterThan(1)
  await page.emulateMedia({ media: 'print' })
  const outside = await page.evaluate(() => {
    const out: string[] = []
    for (const p of document.querySelectorAll('.rp-page')) {
      const pb = p.getBoundingClientRect()
      for (const c of p.querySelectorAll('[data-ctl]')) {
        const b = c.getBoundingClientRect()
        if (b.left < pb.left - 0.5 || b.right > pb.right + 0.5 || b.top < pb.top - 0.5 || b.bottom > pb.bottom + 0.5) out.push(`${p.getAttribute('aria-label')}: ${c.textContent}`)
      }
    }
    return out
  })
  expect(outside).toEqual([])
})

test('a form or table in front prints normally (the report print rules do not apply)', async ({ page }) => {
  await groupedReport(page)
  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText('tblBooks', { exact: true }).dblclick()
  await expect(page.getByRole('grid', { name: 'tblBooks', exact: true })).toBeVisible()
  // The preview, now behind, drops its @page rule.
  await expect(page.locator('style[data-print-page]')).toHaveCount(0)
  await page.emulateMedia({ media: 'print' })
  await expect(ribbon(page)).toBeVisible()
  await expect(page.getByRole('grid', { name: 'tblBooks', exact: true })).toBeVisible()
})
