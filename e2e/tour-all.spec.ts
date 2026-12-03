/// <reference lib="dom" />
// Every built-in task's walkthrough, followed in a real browser the way a pupil would: only the thing
// inside the red ring is clicked or typed into. Each step must find a real element (the ring appears),
// the action must move the walkthrough on, and Check on the finished practice copy must pass.
import { expect, test, type Page } from '@playwright/test'
import { TOTAL_TASKS } from './taskCount.ts'

/** The parts of a step this follows (src/tour/types.ts). Loaded by a computed path so the e2e type check does not pull in the app's sources. */
interface TourStep {
  id: string
  target?: object
  typed?: string
  advance?: { on: 'click' | 'rightClick' | 'doubleClick' | 'input' | 'next' } | { on: 'when'; condition: { is: string | { value: string } } }
}
const TOURS: string = '../src/tasks/tours.ts'

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Task sidebar' })
const card = (page: Page) => page.getByRole('region', { name: 'Walkthrough' })
const ring = (page: Page) => page.getByTestId('tour-ring')
const taskList = (page: Page) => sidebar(page).getByRole('list', { name: 'Tasks' }).or(sidebar(page).getByRole('group', { name: 'Tasks', exact: true }))

/** The middle of the ringed element. */
async function ringCentre(page: Page) {
  const box = (await ring(page).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Actions a ring and a click cannot express: dragging one field onto another, and pressing Tab. */
const SPECIAL: Record<string, (page: Page) => Promise<void>> = {
  ...Object.fromEntries(
    ['BookID', 'MemberID'].map((field) => [
      `t09/drag-${field}`,
      async (page: Page) => {
        const from = await ringCentre(page)
        const to = (await page.getByRole('list', { name: 'tblLoans fields' }).getByRole('listitem').filter({ hasText: field }).boundingBox())!
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await page.mouse.move(from.x + 12, from.y + 6, { steps: 4 })
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 })
        await page.mouse.up()
      },
    ]),
  ),
  ...Object.fromEntries(
    ['t01/priya', 't01/daniel', 't08/zainab', 't08/oliver'].map((k) => [`${k}-save-record`, (page: Page) => page.keyboard.press('Tab')]),
  ),
}

async function perform(page: Page, task: string, step: TourStep) {
  const adv = step.advance ?? { on: step.target ? 'click' : 'next' }
  if (adv.on === 'next') {
    await card(page).getByRole('button', { name: /^(Next|Done)$/ }).click()
    return
  }
  // The step points at a real, visible element.
  await expect(card(page), `${task}/${step.id}: target on screen`).toHaveAttribute('data-phase', 'ready')
  await expect(ring(page), `${task}/${step.id}: ring`).toBeVisible()
  const special = SPECIAL[`${task}/${step.id}`]
  if (special) return special(page)
  const { x, y } = await ringCentre(page)
  if (adv.on === 'rightClick') return page.mouse.click(x, y, { button: 'right' })
  if (adv.on === 'doubleClick') return page.mouse.dblclick(x, y)

  const element = await page.evaluateHandle(([px, py]) => document.elementFromPoint(px, py), [x, y])
  const tag = await element.evaluate((el) => el?.tagName)
  const wanted = adv.on === 'when' && typeof adv.condition.is === 'object' ? adv.condition.is.value : undefined
  if (tag === 'SELECT' && wanted !== undefined) {
    await element.asElement()!.selectOption({ label: wanted })
    return
  }
  if (tag === 'OPTION') return page.mouse.click(x, y)
  await page.mouse.click(x, y)
  if (step.typed === undefined) return
  const editing = await page.evaluate(() => document.activeElement?.tagName === 'INPUT')
  if (editing) await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(step.typed)
  // "input" steps are done as soon as the text is there; the others are done by entering it.
  if (adv.on === 'when' && !step.id.endsWith('-email')) await page.keyboard.press('Tab')
}

const TASKS = Array.from({ length: 19 }, (_, i) => i + 1)

for (const n of TASKS) {
  const id = `t${String(n).padStart(2, '0')}`
  test(`Show me, task ${n}: every step finds its target and following them passes Check`, async ({ page }) => {
    test.setTimeout(90_000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const { tourFor } = (await import(TOURS)) as { tourFor: (task: { id: string }) => TourStep[] | null }
    const steps = tourFor({ id })
    expect(steps, `${id} has a walkthrough`).not.toBeNull()

    await page.goto('/app')
    await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
    if (n !== 1) await taskList(page).getByRole('button', { name: new RegExp(`^Task ${n}: `) }).click()
    await expect(sidebar(page).getByText(`Task ${n} of ${TOTAL_TASKS}`)).toBeVisible()
    await sidebar(page).getByRole('button', { name: 'Show me', exact: true }).click()
    await card(page).getByRole('button', { name: 'Next' }).click() // the practice-copy screen

    const total = steps!.length + 1
    let at = 1
    while (at < total) {
      const counter = card(page).getByText(/^Step \d+ of \d+$/)
      await expect(counter).not.toHaveText(`Step ${at} of ${total}`)
      at = Number((await counter.innerText()).split(' ')[1])
      const step = steps![at - 2]
      // The last step is Check, followed below.
      if (at === total) break
      await test.step(`${at}: ${step.id}`, () => perform(page, id, step))
    }
    await expect(card(page)).toHaveAttribute('data-phase', 'ready')
    const { x, y } = await ringCentre(page)
    await page.mouse.click(x, y)
    await expect(sidebar(page).getByText('All checks passed')).toBeVisible()
    await expect(card(page)).toContainText('That is the walkthrough')
    expect(errors).toEqual([])
  })
}
