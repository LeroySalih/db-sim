/// <reference lib="dom" />
// The "Show me" walkthrough in a real browser: one walkthrough followed end to end for each of three
// built-in tasks (each ends with Check passing, so the steps are known to be right), and the cases where
// the target is not on screen, Back, Esc and reduced motion.
import { expect, test, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const ribbon = (page: Page) => page.getByRole('region', { name: 'Ribbon', exact: true })
const navPane = (page: Page) => page.getByRole('navigation', { name: 'Navigation Pane' })
const card = (page: Page) => page.getByRole('region', { name: 'Walkthrough' })
const tblLoansItem = (page: Page) => navPane(page).getByRole('listitem').filter({ hasText: /^tblLoans$/ })
const ring = (page: Page) => page.getByTestId('tour-ring')
const taskList = (page: Page) => sidebar(page).getByRole('list', { name: 'Tasks' }).or(sidebar(page).getByRole('group', { name: 'Tasks', exact: true }))

async function openTask(page: Page, n: number) {
  await page.goto('/app')
  await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
  if (n !== 1) {
    await taskList(page).getByRole('button', { name: new RegExp(`^Task ${n}: `) }).click()
    await expect(sidebar(page).getByText(`Task ${n} of ${TOTAL_TASKS}`)).toBeVisible()
  }
}

async function startTour(page: Page) {
  await sidebar(page).getByRole('button', { name: 'Show me', exact: true }).click()
  await expect(card(page)).toBeVisible()
  // The first screen says it is a practice copy; it is step 0 here (the helpers below count from the next one).
  await expect(card(page)).toContainText('practice copy')
  await card(page).getByRole('button', { name: 'Next' }).click()
}

/** The card says this (step number and a bit of the instruction). */
async function expectStep(page: Page, n: number, total: number, text: string | RegExp) {
  await expect(card(page)).toContainText(`Step ${n + 1} of ${total + 1}`)
  await expect(card(page)).toContainText(text)
}

/** The ring is around the element (within a few pixels). */
async function expectRingAround(page: Page, locator: ReturnType<Page['locator']>) {
  await expect(ring(page)).toBeVisible()
  await expect(async () => {
    const r = await ring(page).boundingBox()
    const t = await locator.first().boundingBox()
    expect(r && t).toBeTruthy()
    expect(Math.abs(r!.x - (t!.x - 4))).toBeLessThan(6)
    expect(Math.abs(r!.y - (t!.y - 4))).toBeLessThan(6)
    expect(Math.abs(r!.width - (t!.width + 8))).toBeLessThan(8)
  }).toPass()
}

/** Check on the practice copy passes (the steps are right); ending the walkthrough then undoes it all. */
async function finishWithCheck(page: Page) {
  await sidebar(page).getByRole('button', { name: 'Check', exact: true }).click()
  await expect(card(page)).toContainText('That is the walkthrough')
  await expect(sidebar(page).getByText('All checks passed')).toBeVisible()
  await card(page).getByRole('button', { name: 'Done' }).click()
  await expect(card(page)).toHaveCount(0)
  await expect(sidebar(page).getByText('The practice changes have been undone. Your work is back as it was.')).toBeVisible()
  await expect(sidebar(page).getByText('All checks passed')).toHaveCount(0)
}

test('Show me: primary key walkthrough passes Check on the practice copy', async ({ page }) => {
  await openTask(page, 2)
  await startTour(page)
  await expectStep(page, 1, 7, 'Right-click')
  await expectRingAround(page, tblLoansItem(page))

  await navPane(page).getByText('tblLoans', { exact: true }).click({ button: 'right' })
  await expectStep(page, 2, 7, 'Design View')
  await expectRingAround(page, page.getByRole('menuitem', { name: 'Design View' }))

  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expectStep(page, 3, 7, 'grey box')
  await expectRingAround(page, page.getByRole('grid', { name: 'Fields of tblLoans' }).getByRole('rowheader').first())

  await page.getByRole('grid', { name: 'Fields of tblLoans' }).getByRole('rowheader').first().click()
  await expectStep(page, 4, 7, 'Primary Key')
  await expectRingAround(page, ribbon(page).getByRole('button', { name: 'Primary Key', exact: true }))

  await ribbon(page).getByRole('button', { name: 'Primary Key', exact: true }).click()
  await expectStep(page, 5, 7, 'File')
  await ribbon(page).getByRole('tab', { name: 'File', exact: true }).click()
  await expectStep(page, 6, 7, 'Save')
  await ribbon(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expectStep(page, 7, 7, 'Check')
  await finishWithCheck(page)
})

test('Show me: create-a-table walkthrough passes Check on the practice copy, then everything it made is undone', async ({ page }) => {
  await openTask(page, 7)
  // The pupil's own earlier work: tblBooks open in its datasheet.
  await navPane(page).getByText('tblBooks', { exact: true }).dblclick()
  await expect(page.getByRole('grid', { name: 'tblBooks' })).toBeVisible()
  await startTour(page)
  const total = await card(page).getByText(/^Step 2 of \d+$/).innerText().then((t) => Number(t.split(' ').pop()) - 1)

  await expectStep(page, 1, total, 'Create')
  await ribbon(page).getByRole('tab', { name: 'Create', exact: true }).click()
  await expectStep(page, 2, total, 'Table Design')
  await ribbon(page).getByRole('button', { name: 'Table Design', exact: true }).click()

  await expectStep(page, 3, total, 'Field Name')
  await expect(card(page).locator('kbd')).toHaveText('AuthorID')
  const grid = page.getByRole('grid', { name: /^Fields of / }).filter({ visible: true })
  await grid.getByRole('textbox', { name: 'Field Name' }).first().fill('AuthorID')
  await page.keyboard.press('Tab')
  await expectStep(page, 4, total, 'AutoNumber')
  await grid.getByRole('combobox', { name: 'Data Type' }).first().selectOption({ label: 'AutoNumber' })
  await expectStep(page, 5, total, 'grey box')
  await grid.getByRole('rowheader').first().click()
  await expectStep(page, 6, total, 'Primary Key')
  await ribbon(page).getByRole('button', { name: 'Primary Key', exact: true }).click()
  // The other three fields, one step each: name, type and (for Short Text) size.
  const fields = [['AuthorName', 'Short Text', '50'], ['Country', 'Short Text', '30'], ['Born', 'Date/Time', '']] as const
  for (const [i, [name, type, size]] of fields.entries()) {
    await grid.getByRole('textbox', { name: 'Field Name' }).nth(i + 1).fill(name)
    await page.keyboard.press('Tab')
    await grid.getByRole('combobox', { name: 'Data Type' }).nth(i + 1).selectOption({ label: type })
    if (size) {
      const box = page.getByRole('region', { name: 'Field Properties' }).filter({ visible: true }).getByLabel('Field Size', { exact: true })
      await expect(card(page)).toContainText('Set Field Size')
      await box.fill(size)
      await page.keyboard.press('Enter')
      // The walkthrough sees the size before the pupil (here, the test) goes on to the next row.
      await expect(card(page)).not.toContainText('Set Field Size')
    }
  }

  await expectStep(page, 15, total, 'File')
  await ribbon(page).getByRole('tab', { name: 'File', exact: true }).click()
  await expectStep(page, 16, total, 'Save')
  await ribbon(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expectStep(page, 17, total, 'Table Name')
  await page.getByRole('dialog', { name: 'Save As' }).getByRole('textbox', { name: 'Table Name' }).fill('tblAuthors')
  await expectStep(page, 18, total, 'OK')
  await page.getByRole('dialog', { name: 'Save As' }).getByRole('button', { name: 'OK' }).click()
  await expectStep(page, 19, total, 'Check')
  // The table exists on the practice copy …
  await expect(navPane(page).getByText('tblAuthors', { exact: true })).toBeVisible()
  await finishWithCheck(page)
  // … and is gone afterwards; the pupil is back where they were (tblBooks open and active).
  await expect(navPane(page).getByText('tblAuthors', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'tblBooks', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tablist', { name: 'Documents' }).getByRole('tab')).toHaveCount(1)
  await expect(page.getByRole('grid', { name: 'tblBooks' })).toBeVisible()
  // Nothing was saved: after a reload there is still no tblAuthors, and no attempt was recorded.
  await page.reload()
  await expect(sidebar(page).getByText(`Task 7 of ${TOTAL_TASKS}`)).toBeVisible()
  await expect(navPane(page).getByText('tblAuthors', { exact: true })).toHaveCount(0)
  await expect(sidebar(page).getByText(`0 of ${TOTAL_TASKS} done`)).toBeVisible()
  await sidebar(page).getByRole('button', { name: 'Check', exact: true }).click()
  await expect(sidebar(page).getByText('0 of 6 checks passed')).toBeVisible()
})

test('Show me: query walkthrough passes Check on the practice copy', async ({ page }) => {
  await openTask(page, 10)
  await startTour(page)
  const total = await card(page).getByText(/^Step 2 of \d+$/).innerText().then((t) => Number(t.split(' ').pop()) - 1)
  await ribbon(page).getByRole('tab', { name: 'Create', exact: true }).click()
  await expectStep(page, 2, total, 'Query Design')
  await ribbon(page).getByRole('button', { name: 'Query Design', exact: true }).click()

  const dlg = page.getByRole('dialog', { name: 'Show Table' })
  await expectStep(page, 3, total, 'tblBooks')
  await dlg.getByRole('listbox', { name: 'Tables' }).selectOption('tblBooks')
  await expectStep(page, 4, total, 'Add')
  await dlg.getByRole('button', { name: 'Add' }).click()
  await expectStep(page, 5, total, 'Close')
  await dlg.getByRole('button', { name: 'Close' }).click()

  const grid = page.getByRole('grid', { name: 'Query design grid' })
  for (const [i, name] of ['Title', 'Author', 'Price', 'Genre'].entries()) {
    await expectStep(page, 6 + i, total, `column ${i + 1}`)
    await grid.getByRole('combobox', { name: 'Field' }).nth(i).fill(name)
    await page.keyboard.press('Tab')
  }
  await expectStep(page, 10, total, 'Criteria')
  await grid.getByRole('textbox', { name: 'Criteria' }).nth(3).fill('"Sci-Fi"')
  await page.keyboard.press('Enter')
  await expectStep(page, 11, total, 'untick')
  await grid.getByRole('checkbox', { name: 'Show' }).nth(3).uncheck()

  await expectStep(page, 12, total, 'File')
  await ribbon(page).getByRole('tab', { name: 'File', exact: true }).click()
  await ribbon(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expectStep(page, 14, total, 'Query Name')
  await page.getByRole('dialog', { name: 'Save As' }).getByRole('textbox', { name: 'Query Name' }).fill('qrySciFiBooks')
  await page.getByRole('dialog', { name: 'Save As' }).getByRole('button', { name: 'OK' }).click()
  await expectStep(page, 16, total, 'Check')
  await finishWithCheck(page)
})

test('Show me: when the target is not on screen it says so, then carries on when it appears', async ({ page }) => {
  await openTask(page, 2)
  // Hide tblLoans: collapse the Tables group.
  await navPane(page).getByRole('button', { name: 'Tables' }).click()
  await expect(navPane(page).getByText('tblLoans', { exact: true })).toHaveCount(0)
  await startTour(page)
  await expect(card(page)).toContainText('Open the Tables group')
  await expect(ring(page)).toHaveCount(0)
  // Close still works from here; open the group again and the walkthrough points at tblLoans.
  await navPane(page).getByRole('button', { name: 'Tables' }).click()
  await expect(card(page)).not.toContainText('Open the Tables group')
  await expectRingAround(page, tblLoansItem(page))
})

test('Show me: a target in another document tab is not pointed at until that tab is shown', async ({ page }) => {
  await openTask(page, 2)
  await startTour(page)
  await navPane(page).getByText('tblLoans', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  await expectStep(page, 3, 7, 'grey box')
  // Open another table: the design of tblLoans is hidden (but still mounted).
  await navPane(page).getByText('tblBooks', { exact: true }).dblclick()
  await expect(card(page)).toContainText('design of tblLoans is not open')
  await expect(ring(page)).toHaveCount(0)
  await page.getByRole('tab', { name: 'tblLoans', exact: true }).click()
  await expectRingAround(page, page.getByRole('grid', { name: 'Fields of tblLoans' }).getByRole('rowheader').first())
})

test('Show me: Back and Skip step work, Esc closes, focus returns to the button', async ({ page }) => {
  await openTask(page, 2)
  await startTour(page)
  await card(page).getByRole('button', { name: 'Back' }).click()
  await expect(card(page)).toContainText('practice copy')
  await expect(card(page).getByRole('button', { name: 'Back' })).toBeDisabled()
  await card(page).getByRole('button', { name: 'Next' }).click()
  await expectStep(page, 1, 7, 'Right-click')
  await card(page).getByRole('button', { name: 'Skip step' }).click()
  await expectStep(page, 2, 7, 'Design View')
  await card(page).getByRole('button', { name: 'Back' }).click()
  await expectStep(page, 1, 7, 'Right-click')
  // Hints are not used up by a walkthrough.
  await expect(sidebar(page).getByRole('button', { name: 'Hint', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(sidebar(page).getByRole('button', { name: 'Show me', exact: true })).toBeFocused()
})

test('Show me: reduced motion gives a still ring', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openTask(page, 2)
  await startTour(page)
  await expect(page.locator('.tour-layer')).toHaveAttribute('data-reduced-motion', 'true')
  const animation = await ring(page).evaluate((el) => getComputedStyle(el, '::after').animationName)
  expect(animation).toBe('none')
})

test('Show me: the ring pulses when motion is allowed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openTask(page, 2)
  await startTour(page)
  const animation = await ring(page).evaluate((el) => getComputedStyle(el, '::after').animationName)
  expect(animation).toBe('tour-pulse')
})
