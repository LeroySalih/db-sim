/// <reference lib="dom" />
// Every built-in task's walkthrough (and every published lesson's), followed in a real browser the way a pupil would: only the thing
// inside the red ring is clicked or typed into. Each step must find a real element (the ring appears),
// the action must move the walkthrough on, and Check on the finished practice copy must pass.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
const card = (page: Page) => page.getByRole('region', { name: 'Walkthrough', exact: true })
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
    ['t01/priya', 't01/daniel', 't08/zainab', 't08/oliver', 'lesson:records-fields-and-tables-walkthrough/ayesha'].map((k) => [
      `${k}-save-record`,
      (page: Page) => page.keyboard.press('Tab'),
    ]),
  ),
  // The course lesson on referential integrity drags MemberID the same way as task 9.
  'lesson:referential-integrity-walkthrough/drag-MemberID': async (page: Page) => {
    const from = await ringCentre(page)
    const to = (await page.getByRole('list', { name: 'tblLoans fields' }).getByRole('listitem').filter({ hasText: 'MemberID' }).boundingBox())!
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 12, from.y + 6, { steps: 4 })
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 })
    await page.mouse.up()
  },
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

/** Follows a walkthrough from the practice-copy screen to its Check step, then presses Check, which must pass. */
async function follow(page: Page, key: string, steps: TourStep[]) {
  await sidebar(page).getByRole('button', { name: 'Show me', exact: true }).click()
  await card(page).getByRole('button', { name: 'Next' }).click() // the practice-copy screen

  const total = steps.length + 1
  let at = 1
  while (at < total) {
    const counter = card(page).getByText(/^Step \d+ of \d+$/)
    await expect(counter).not.toHaveText(`Step ${at} of ${total}`)
    at = Number((await counter.innerText()).split(' ')[1])
    const step = steps[at - 2]
    // The last step is Check, followed below.
    if (at === total) break
    await test.step(`${at}: ${step.id}`, () => perform(page, key, step))
  }
  await expect(card(page)).toHaveAttribute('data-phase', 'ready')
  const { x, y } = await ringCentre(page)
  await page.mouse.click(x, y)
  await expect(sidebar(page).getByText('All checks passed')).toBeVisible()
  await expect(card(page)).toContainText('That is the walkthrough')
}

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
    await follow(page, id, steps!)
    expect(errors).toEqual([])
  })
}

// Every published lesson (of a published unit) that has a walkthrough, read from the content files the
// way the build reads them, is followed the same way. A lesson's steps are plain JSON written through the
// authoring tools, so this is the only check that its targets really exist on the screen.
interface LessonFile { id: string; title: string; status: string; walkthrough?: TourStep[] }
const UNITS = resolve(import.meta.dirname, '../content/units')
const LESSONS: LessonFile[] = existsSync(UNITS)
  ? readdirSync(UNITS).flatMap((unit) => {
      const dir = join(UNITS, unit, 'lessons')
      const unitFile = join(UNITS, unit, 'unit.json')
      if (!existsSync(dir) || !existsSync(unitFile) || JSON.parse(readFileSync(unitFile, 'utf8')).status !== 'published') return []
      return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as LessonFile)
    }).filter((l) => l.status === 'published' && (l.walkthrough?.length ?? 0) > 0)
  : []

for (const lesson of LESSONS) {
  test(`Show me, lesson "${lesson.title}": every step finds its target, following them passes Check, and Done undoes it`, async ({ page }) => {
    test.setTimeout(90_000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/app')
    await expect(sidebar(page).getByText(`Task 1 of ${TOTAL_TASKS}`)).toBeVisible()
    await taskList(page).getByRole('button', { name: new RegExp(`^Task \\d+: ${lesson.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click()
    await expect(sidebar(page).getByRole('heading', { name: lesson.title })).toBeVisible()
    await follow(page, `lesson:${lesson.id}`, lesson.walkthrough!)

    // Done puts the pupil's own work back: the practice changes are gone, so Check no longer passes.
    await card(page).getByRole('button', { name: 'Done' }).click()
    await expect(card(page)).toBeHidden()
    await sidebar(page).getByRole('button', { name: 'Check', exact: true }).click()
    await expect(sidebar(page).getByText(/^0 of \d+ checks passed$/)).toBeVisible()
    expect(errors).toEqual([])
  })
}
