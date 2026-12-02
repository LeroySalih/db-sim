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

/**
 * The control can be reached and is not clipped: once scrolled into view it lies wholly inside the
 * 1280×720 window, and the element at its middle is the control itself (nothing covers it).
 */
async function reachable(c: Locator, what: string) {
  await c.scrollIntoViewIfNeeded()
  const b = await c.boundingBox()
  expect(b, `${what} is rendered`).toBeTruthy()
  if (!b) return
  expect(b.x, `${what}: left edge`).toBeGreaterThanOrEqual(-0.5)
  expect(b.y, `${what}: top edge`).toBeGreaterThanOrEqual(-0.5)
  expect(b.x + b.width, `${what}: right edge`).toBeLessThanOrEqual(1280.5)
  expect(b.y + b.height, `${what}: bottom edge`).toBeLessThanOrEqual(720.5)
  const onTop = await c.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return hit !== null && (hit === el || el.contains(hit) || (el instanceof HTMLLabelElement && el.control === hit))
  })
  expect(onTop, `${what}: not covered`).toBe(true)
}

/** Every button of the ribbon's current tab, and the tabs themselves. */
async function ribbonReachable(page: Page) {
  const ribbon = page.getByRole('region', { name: 'Ribbon', exact: true })
  for (const b of await ribbon.getByRole('button').all()) await reachable(b, `ribbon button ${await b.innerText()}`)
  for (const t of await ribbon.getByRole('tab').all()) await reachable(t, `ribbon tab ${await t.innerText()}`)
}

async function wizardReport(page: Page) {
  await page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('tab', { name: 'Create' }).click()
  await page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('button', { name: 'Report Wizard' }).click()
  const wizard = page.getByRole('dialog', { name: 'Report Wizard' })
  await wizard.getByLabel('Tables/Queries').selectOption({ label: 'Table: tblBooks' })
  await wizard.getByRole('button', { name: 'Add all fields' }).click()
  await wizard.getByLabel('Group by field').selectOption('Genre')
  await wizard.getByRole('button', { name: 'Add group' }).click()
  await wizard.getByLabel('Sort field 1').selectOption('Title')
  await wizard.getByRole('checkbox', { name: 'Sum of Price' }).check()
  await wizard.getByRole('checkbox', { name: 'Count rows' }).check()
  // The wizard itself fits the window: every control can be reached.
  for (const c of await wizard.locator('button, input, select, [role="listbox"]').all()) await reachable(c, `Report Wizard ${await c.getAttribute('aria-label') ?? ''}`)
  await wizard.getByRole('button', { name: 'Finish' }).click()
  await expect(wizard).toBeHidden()
}

test('Form Design: ribbon, field list, toolbox, canvas and every property can be reached at 1280×720', async ({ page }) => {
  await page.goto('/?start=library')
  const ribbon = page.getByRole('region', { name: 'Ribbon', exact: true })
  await ribbon.getByRole('tab', { name: 'Create' }).click()
  await ribbon.getByRole('button', { name: 'Form Wizard' }).click()
  const wizard = page.getByRole('dialog', { name: 'Form Wizard' })
  await wizard.getByRole('button', { name: 'Add all fields' }).click()
  for (const c of await wizard.locator('button, input, select, [role="listbox"]').all()) await reachable(c, `Form Wizard ${await c.getAttribute('aria-label') ?? ''}`)
  await wizard.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('region', { name: 'tblBooks1: Form View' })).toBeVisible()
  // Form View: the record navigator.
  for (const c of await page.getByRole('toolbar', { name: 'Record navigation' }).locator('button, input').all()) await reachable(c, `navigator ${await c.getAttribute('aria-label')}`)

  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText('tblBooks1', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const design = page.getByRole('region', { name: 'tblBooks1: Design View' })
  await expect(design).toBeVisible()
  await ribbonReachable(page)
  for (const f of await design.getByRole('region', { name: 'Field List' }).getByRole('option').all()) await reachable(f, `field ${await f.innerText()}`)
  for (const kind of ['label', 'textbox', 'combobox', 'checkbox']) {
    for (const c of await design.locator(`.fd-control.fd-${kind}`).all()) await reachable(c, `canvas ${kind} ${await c.getAttribute('aria-label')}`)
  }
  // Every property of a text box, then of the form.
  await design.getByRole('option', { name: 'txtPrice' }).click()
  const sheet = design.getByRole('region', { name: 'Property Sheet' })
  const props = sheet.locator('input, select')
  expect(await props.count()).toBeGreaterThan(6)
  for (const p of await props.all()) await reachable(p, `property ${await p.getAttribute('id')}`)
  await design.getByRole('button', { name: 'Form selector' }).click()
  for (const p of await sheet.locator('input, select').all()) await reachable(p, `form property ${await p.getAttribute('id')}`)
})

test('Report Design: ribbon, bands, Group, Sort, and Total pane and property sheet can be reached at 1280×720', async ({ page }) => {
  await page.goto('/?start=library')
  await wizardReport(page)
  const name = 'tblBooks1'
  await expect(page.getByRole('region', { name: `${name}: Print Preview` })).toBeVisible()
  await page.getByRole('navigation', { name: 'Navigation Pane' }).getByText(name, { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Design View' }).click()
  const design = page.getByRole('region', { name: `${name}: Design View` })
  await expect(design).toBeVisible()
  await ribbonReachable(page)
  await page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('tab', { name: 'Page Setup' }).click()
  await ribbonReachable(page)
  await page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('tab', { name: 'Report Design' }).click()
  for (const bar of await design.locator('.fd-bar').all()) await reachable(bar, `band bar ${await bar.innerText()}`)
  // The Group, Sort, and Total pane, with a group and a sort.
  await page.getByRole('region', { name: 'Ribbon', exact: true }).getByRole('button', { name: 'Group & Sort' }).click()
  const pane = design.getByRole('region', { name: 'Group, Sort, and Total' })
  for (const c of await pane.locator('button, select').all()) await reachable(c, `pane ${await c.getAttribute('aria-label') ?? await c.innerText()}`)
  // Every property of a Detail text box.
  await design.getByRole('listbox', { name: 'Detail', exact: true }).getByRole('option', { name: 'txtTitle' }).click()
  const props = design.getByRole('region', { name: 'Property Sheet' }).locator('input, select')
  expect(await props.count()).toBeGreaterThan(6)
  for (const p of await props.all()) await reachable(p, `property ${await p.getAttribute('id')}`)
})

test('Print Preview: ribbon and page navigator can be reached; the page fits at Fit Page', async ({ page }) => {
  await page.goto('/?start=library')
  await wizardReport(page)
  const rp = page.getByRole('region', { name: 'tblBooks1: Print Preview' })
  await expect(rp.getByRole('group', { name: 'Page 1' })).toBeVisible()
  await ribbonReachable(page)
  for (const c of await rp.getByRole('toolbar', { name: 'Page navigation' }).locator('button, input').all()) await reachable(c, `page navigator ${await c.getAttribute('aria-label')}`)
  // Fit Page shows the whole page inside the page area.
  await fullyInside(rp.getByRole('group', { name: 'Page 1' }), rp.getByRole('document', { name: 'Report pages' }))
})

test('the Report and Form Wizards open at their full width with the title bar and Finish in view (no scrolling)', async ({ page }) => {
  await page.goto('/?start=library')
  const ribbon = page.getByRole('region', { name: 'Ribbon', exact: true })
  for (const [button, min] of [
    ['Report Wizard', 640],
    ['Form Wizard', 560],
  ] as const) {
    await ribbon.getByRole('tab', { name: 'Create' }).click()
    await ribbon.getByRole('button', { name: button }).click()
    const wizard = page.getByRole('dialog', { name: button })
    await expect(wizard).toBeVisible()
    // shell.css's .dialog { max-width: 520px } loads after the wizards' CSS: it used to win.
    expect((await wizard.boundingBox())!.width, `${button} width`).toBeGreaterThanOrEqual(min)
    const window = { x: 0, y: 0, width: 1280, height: 720 }
    for (const part of [wizard.getByText(button, { exact: true }), wizard.getByRole('button', { name: 'Finish' }), wizard.getByRole('button', { name: 'Cancel' })]) {
      const b = (await part.boundingBox())!
      expect(b.y, `${button}: top`).toBeGreaterThanOrEqual(window.y)
      expect(b.y + b.height, `${button}: bottom`).toBeLessThanOrEqual(window.height)
    }
    await wizard.getByRole('button', { name: 'Cancel' }).click()
    await expect(wizard).toBeHidden()
  }
})
