// @vitest-environment jsdom
// "Show me" works on a practice copy: whatever is done during it is undone when it ends, however it ends,
// and nothing about it is ever saved, counted or recorded.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryStore, type Store } from '../../src/storage'
import { taskSet } from '../../src/tasks'
import { TaskApp } from '../../src/ui/tasks/TaskApp'
import { AUTOSAVE_MS, PRACTICE_UNDONE, TaskProvider, useTasks, type TasksApi } from '../../src/ui/tasks/TaskProvider'

type User = ReturnType<typeof userEvent.setup>
const N = taskSet.tasks.length

function Probe({ probe }: { probe: { api: TasksApi | null } }) {
  probe.api = useTasks()
  return null
}

const sidebar = () => screen.getByRole('complementary', { name: 'Task sidebar' })
const card = () => screen.queryByRole('region', { name: 'Walkthrough' })
const nav = () => screen.getByRole('navigation', { name: 'Navigation Pane' })
const tabNames = () => within(screen.getByRole('tablist', { name: 'Documents' })).getAllByRole('tab').map((t) => t.textContent)
const activeTab = () => within(screen.getByRole('tablist', { name: 'Documents' })).getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent
const firstNames = (grid: HTMLElement) =>
  within(grid).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('gridcell')[1].textContent)

beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    /* none */
  }
})

async function mount(store: Store = createMemoryStore(true)) {
  const user = userEvent.setup()
  const probe: { api: TasksApi | null } = { api: null }
  const r = render(
    <TaskProvider taskSet={taskSet} store={store}>
      <TaskApp />
      <Probe probe={probe} />
    </TaskProvider>,
  )
  await waitFor(() => expect(screen.getByRole('complementary', { name: 'Task sidebar' }).querySelector('.ts')).not.toBeNull())
  return { user, probe, store, ...r }
}

async function pick(user: User, n: number) {
  const list = within(sidebar()).queryByRole('list', { name: 'Tasks' }) ?? within(sidebar()).getByRole('group', { name: 'Tasks' })
  await user.click(within(list).getByRole('button', { name: new RegExp(`^Task ${n}: `) }))
  await within(sidebar()).findByText(`Task ${n} of ${N}`)
}

const open = async (user: User, table: string) => {
  await user.dblClick(within(nav()).getByText(table, { exact: true }))
  return screen.findByRole('grid', { name: table })
}

/** The pupil's own earlier work: two tabs, the second active, with a half-typed edit in it. */
async function earlierWork(user: User) {
  await open(user, 'tblBooks')
  const grid = await open(user, 'tblMembers')
  const cell = within(within(grid).getAllByRole('row')[1]).getAllByRole('gridcell')[1]
  await user.click(cell)
  await user.keyboard('Zed') // not committed yet
  return grid
}

const saved = async (store: Store) => JSON.stringify(await store.load())

async function startTour(user: User) {
  await user.click(within(sidebar()).getByRole('button', { name: 'Show me' }))
  await screen.findByRole('region', { name: 'Walkthrough' })
}

/** Practice changes: a new tab, an edit in the data, a Check and a hint click. */
async function practise(user: User) {
  await open(user, 'tblLoans')
  await user.click(screen.getByRole('tab', { name: 'tblMembers' }))
  const grid = screen.getByRole('grid', { name: 'tblMembers' })
  const cell = within(within(grid).getAllByRole('row')[2]).getAllByRole('gridcell')[1]
  await user.click(cell)
  await user.keyboard('Practice{Tab}')
  expect(firstNames(screen.getByRole('grid', { name: 'tblMembers' }))).toContain('Practice')
  expect(tabNames()).toContain('tblLoans')
  await user.click(within(sidebar()).getByRole('button', { name: 'Check' }))
  await within(sidebar()).findByText(/checks passed|All checks passed/)
}

async function endHow(user: User, how: 'finish' | 'close' | 'esc') {
  if (how === 'esc') await user.keyboard('{Escape}')
  else if (how === 'close') await user.click(screen.getByRole('button', { name: 'Close walkthrough' }))
  else {
    for (let i = 0; i < 40 && !screen.queryByText(/That is the walkthrough/); i++) await user.click(screen.getByRole('button', { name: /Skip step|Next|Done/ }))
    await user.click(screen.getByRole('button', { name: 'Done' }))
  }
  await waitFor(() => expect(card()).toBeNull())
}

describe.each(['finish', 'close', 'esc'] as const)('Show me practice copy: ended by %s', (how) => {
  it('undoes the practice changes and puts the pupil back where they were, saving and recording nothing', async () => {
    const { user, probe, store } = await mount()
    await pick(user, 2)
    await earlierWork(user)
    const before = tabNames()
    expect(before).toEqual(['tblBooks', 'tblMembers'])
    expect(activeTab()).toBe('tblMembers')

    await startTour(user)
    // The first screen says it is a practice copy.
    expect(card()).toHaveTextContent('practice copy')
    expect(card()).toHaveTextContent('Step 1 of')
    const start = probe.api!.session
    const wsAtStart = start.tasks.t02.workspace // the half-typed edit was committed first
    const persistedAtStart = await saved(store)
    expect(persistedAtStart).toContain('Zed')

    await practise(user)
    await act(async () => void (await new Promise((r) => setTimeout(r, AUTOSAVE_MS * 3 + 100))))
    // During: nothing recorded, nothing saved, the session is untouched.
    const during = probe.api!.session
    expect(during.tasks.t02.workspace).toBe(wsAtStart)
    expect(during.tasks.t02.hintsShown).toBe(0)
    expect(during.tasks.t02.passed).toBe(false)
    expect(during.events).toHaveLength(0)
    expect(await saved(store)).toBe(persistedAtStart)
    expect(within(sidebar()).getByRole('button', { name: 'Hint' })).toBeDisabled()

    await endHow(user, how)

    // After: the same tabs, the same active tab, the same data; the note says so.
    await within(sidebar()).findByText(PRACTICE_UNDONE)
    expect(tabNames()).toEqual(before)
    expect(activeTab()).toBe('tblMembers')
    const names = firstNames(screen.getByRole('grid', { name: 'tblMembers' }))
    expect(names[0]).toBe('Zed')
    expect(names).not.toContain('Practice')
    const after = probe.api!.session
    expect(after.tasks.t02.workspace).toBe(wsAtStart)
    expect(after.tasks.t02.hintsShown).toBe(0)
    expect(after.tasks.t02.passed).toBe(false)
    expect(after.events).toHaveLength(0)
    expect(after.currentTaskId).toBe('t02')
    await act(async () => void (await new Promise((r) => setTimeout(r, AUTOSAVE_MS * 3 + 100))))
    expect(await saved(store)).toBe(persistedAtStart)
    expect(probe.api!.practising).toBe(false)
    // And it can be done again.
    expect(within(sidebar()).getByRole('button', { name: 'Show me' })).toBeEnabled()
  })
})

describe('Show me practice copy: other ways out', () => {
  it('switching task drops the practice copy and the task is as it was when the pupil comes back', async () => {
    const { user, probe, store } = await mount()
    await pick(user, 2)
    await earlierWork(user)
    await startTour(user)
    const wsAtStart = probe.api!.session.tasks.t02.workspace
    const persistedAtStart = await saved(store)
    await practise(user)
    await pick(user, 3) // no "unsaved changes" question: the practice copy is simply dropped
    await waitFor(() => expect(card()).toBeNull())
    expect(probe.api!.practising).toBe(false)
    expect(probe.api!.session.events).toHaveLength(0)
    await act(async () => void (await new Promise((r) => setTimeout(r, AUTOSAVE_MS * 3 + 100))))
    await pick(user, 2)
    expect(probe.api!.session.tasks.t02.workspace).toBe(wsAtStart)
    expect(JSON.stringify((await store.load())!.tasks.t02)).toBe(JSON.stringify(JSON.parse(persistedAtStart).tasks.t02))
    expect(firstNames(await open(user, 'tblMembers'))).not.toContain('Practice')
  })

  it('signing out (the provider goes away) mid-walkthrough leaves only the pre-walkthrough work saved', async () => {
    const store = createMemoryStore(true)
    const { user, store: s, unmount } = await mount(store)
    await pick(user, 2)
    await earlierWork(user)
    await startTour(user)
    const persistedAtStart = await saved(s)
    await practise(user)
    unmount()
    await new Promise((r) => setTimeout(r, AUTOSAVE_MS * 3 + 100))
    expect(await saved(s)).toBe(persistedAtStart)
    // The next load (a new provider on the same store) shows the earlier work, not the practice.
    const again = await mount(store)
    await within(sidebar()).findByText(`Task 2 of ${N}`)
    expect(firstNames(await open(again.user, 'tblMembers'))).not.toContain('Practice')
    expect(firstNames(screen.getByRole('grid', { name: 'tblMembers' }))[0]).toBe('Zed')
  })

  it('Check during the walkthrough shows a result but records no attempt', async () => {
    const { user, probe } = await mount()
    await pick(user, 2)
    await startTour(user)
    await user.click(within(sidebar()).getByRole('button', { name: 'Check' }))
    await within(sidebar()).findByText(/checks passed/)
    expect(probe.api!.session.events).toHaveLength(0)
    expect(probe.api!.session.tasks.t02.passed).toBe(false)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(card()).toBeNull())
    expect(within(sidebar()).queryByText(/checks passed/)).toBeNull() // the practice result is cleared
  })
})
