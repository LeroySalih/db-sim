// @vitest-environment jsdom
// Task sidebar (Plan 3, Task 9): task list, instructions, Check / Hint / Reset, progress, saving,
// export / import, and the per-task workspace remount.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildExport, createMemoryStore, type AcquireWriterLock, type SavedTask, type Store } from '../../../src/storage'
import { taskById, taskSet } from '../../../src/tasks'
import { runTaskChecks } from '../../../src/tasks/run'
import { baseSnapshot, startWorkspace } from '../../../src/tasks/snapshot'
import { TaskApp } from '../../../src/ui/tasks/TaskApp'
import { AUTOSAVE_MAX_WAIT_MS, AUTOSAVE_MS, TaskProvider, useTasks, type TasksApi } from '../../../src/ui/tasks/TaskProvider'
import type { Workspace } from '../../../src/workspace/types'
import { fixtures } from '../../tasks/fixtures/batchA'

type User = ReturnType<typeof userEvent.setup>

/** Tasks in the app's set: the 19 built-in tasks plus any published lessons (content/units). */
const N = taskSet.tasks.length

/** A memory store that records calls and can be made to fail. */
function spyStore(available = true) {
  const inner = createMemoryStore(available)
  const ctl = { failSaves: false, saveTaskCalls: 0 }
  const store: Store = {
    available,
    load: () => inner.load(),
    saveTask: async (t) => {
      ctl.saveTaskCalls++
      if (ctl.failSaves) throw new Error('QuotaExceededError')
      return inner.saveTask(t)
    },
    saveMeta: async (m) => {
      if (ctl.failSaves) throw new Error('QuotaExceededError')
      return inner.saveMeta(m)
    },
    clearTask: (id) => inner.clearTask(id),
    clearAll: () => inner.clearAll(),
  }
  return { store, ctl }
}

async function seed(store: Store, taskId: string, workspace: Workspace, extra: Partial<SavedTask> = {}) {
  await store.saveTask({ taskId, workspace, hintsShown: 0, passed: false, lastModified: '2026-12-01T10:00:00.000Z', ...extra })
  await store.saveMeta({ currentTaskId: taskId, events: [], taskSetId: taskSet.id, taskSetVersion: taskSet.version })
}

/** Lets a test reach the task layer's API directly (always the latest render's copy). */
type Probe = { api: TasksApi | null }
function ProbeApi({ probe }: { probe: Probe }) {
  probe.api = useTasks()
  return null
}

async function mount(store: Store, opts: { probe?: Probe; writerLock?: AcquireWriterLock } = {}) {
  const user = userEvent.setup()
  const r = render(
    <TaskProvider taskSet={taskSet} store={store} writerLock={opts.writerLock}>
      <TaskApp />
      {opts.probe && <ProbeApi probe={opts.probe} />}
    </TaskProvider>,
  )
  const aside = await screen.findByRole('complementary', { name: 'Task sidebar' })
  await waitFor(() => expect(aside.querySelector('.ts')).not.toBeNull())
  return { user, ...r }
}

const sidebar = () => screen.getByRole('complementary', { name: 'Task sidebar' })
const sb = () => within(sidebar())
/** The task list: one plain list, or (with published lessons) unit groups inside a group named "Tasks". */
const taskList = () => sb().queryByRole('list', { name: 'Tasks' }) ?? sb().getByRole('group', { name: 'Tasks' })
const taskButton = (n: number) => within(taskList()).getByRole('button', { name: new RegExp(`^Task ${n}: `) })
const dialog = () => screen.findByRole('dialog', { name: 'Database Practice' })
const answer = async (user: User, button: string) => user.click(within(await dialog()).getByRole('button', { name: button }))

async function selectTask(user: User, n: number) {
  await user.click(taskButton(n))
  await sb().findByText(`Task ${n} of ${N}`)
}

async function openTable(user: User, table: string) {
  const nav = screen.getByRole('navigation', { name: 'Navigation Pane' })
  await user.dblClick(within(nav).getByText(table, { exact: true }))
  return screen.findByRole('grid', { name: table })
}

// Datasheet helpers (the new-record row is last).
const dataRows = (grid: HTMLElement) => within(grid).getAllByRole('row').slice(1)
const colIndex = (grid: HTMLElement, field: string) =>
  within(grid).getAllByRole('columnheader').findIndex((h) => h.getAttribute('data-field') === field)
const cell = (grid: HTMLElement, r: number, field: string) => within(dataRows(grid)[r]).getAllByRole('gridcell')[colIndex(grid, field)]

const FIRST = baseSnapshot().data.tblMembers[0].FirstName as string

/** Changes the first member's FirstName in the open tblMembers datasheet (left in edit mode, not saved). */
async function typeFirstName(user: User, value: string) {
  const grid = await openTable(user, 'tblMembers')
  await user.click(cell(grid, 0, 'FirstName'))
  await user.keyboard(`${value}{Tab}`)
}

async function firstNameShown(user: User) {
  const grid = await openTable(user, 'tblMembers')
  return cell(grid, 0, 'FirstName').textContent
}

beforeEach(() => {
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
})
afterEach(() => vi.restoreAllMocks())

describe('task sidebar', () => {
  it(`shows task 1 instructions and "Task 1 of ${N}"`, async () => {
    const { store } = spyStore()
    await mount(store)
    expect(sb().getByText(`Task 1 of ${N}`)).toBeInTheDocument()
    expect(sb().getByText(`0 of ${N} done`)).toBeInTheDocument()
    expect(sb().getByRole('heading', { name: 'Enter new members' })).toBeInTheDocument()
    expect(sidebar()).toHaveTextContent('Two new pupils have joined the library.')
    expect(within(taskList()).getAllByRole('listitem')).toHaveLength(N)
    // N is the 19 built-in tasks plus every lesson task (tests/content/publishedLessons.test.ts checks
    // those are exactly the published lesson files), so a lesson that silently drops out is caught.
    expect(N).toBe(19 + taskSet.tasks.filter((t) => t.lesson).length)
    expect(taskButton(1)).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('navigation', { name: 'Navigation Pane' })).toHaveTextContent('tblMembers')
  })

  it("selecting a task switches the workspace to that task's snapshot", async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await selectTask(user, 2)
    await typeFirstName(user, 'Zed')
    await selectTask(user, 3)
    expect(screen.queryByRole('grid')).toBeNull() // tabs of the previous task are closed
    expect(await firstNameShown(user)).toBe(FIRST)
    await selectTask(user, 2)
    expect(await firstNameShown(user)).toBe('Zed')
  })

  it('Check runs and shows a failing check message', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await selectTask(user, 2)
    await user.click(sb().getByRole('button', { name: 'Check' }))
    const expected = await runTaskChecks(taskById('t02')!, startWorkspace(taskById('t02')!))
    const results = await sb().findByRole('list', { name: 'Check results' })
    expect(results).toHaveTextContent(expected.results[0].message)
    expect(results).toHaveTextContent('✗')
    expect(sb().getByText('0 of 1 checks passed')).toBeInTheDocument()
    await waitFor(async () => expect((await store.load())?.events).toHaveLength(1))
  })

  it('a passing fixture shows all passed and the list gets a tick', async () => {
    const { store } = spyStore()
    const t02 = taskById('t02')!
    const start = startWorkspace(t02)
    await seed(store, 't02', { ...start, ...fixtures.t02.correct(start) })
    const { user } = await mount(store)
    expect(sb().getByText(`Task 2 of ${N}`)).toBeInTheDocument()
    expect(taskButton(2)).not.toHaveAccessibleName(/done/)
    await user.click(sb().getByRole('button', { name: 'Check' }))
    expect(await sb().findByText('All checks passed ✓')).toBeInTheDocument()
    expect(taskButton(2)).toHaveAccessibleName(/done$/)
    expect(taskButton(2)).toHaveTextContent('✓')
    expect(sb().getByText(`1 of ${N} done`)).toBeInTheDocument()
  })

  it('unsure result shows the "couldn\'t check" wording', async () => {
    const { store } = spyStore()
    const t04 = taskById('t04')!
    const ws = startWorkspace(t04)
    ws.model.tables.find((t) => t.name === 'tblBooks')!.fields.find((f) => f.name === 'Price')!.validationRule = '>>>'
    await seed(store, 't04', ws)
    const { user } = await mount(store)
    await user.click(sb().getByRole('button', { name: 'Check' }))
    const results = await sb().findByRole('list', { name: 'Check results' })
    expect(results).toHaveTextContent(/We couldn't check this part: /)
    expect(results).toHaveTextContent('?')
    expect(sb().getByText("Some parts couldn't be checked.")).toBeInTheDocument()
  })

  it('Check commits a half-typed datasheet record first', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    const grid = await openTable(user, 'tblMembers')
    const last = dataRows(grid).length - 1
    await user.click(cell(grid, last, 'FirstName'))
    await user.keyboard('Priya')
    await user.click(cell(grid, last, 'Surname'))
    await user.keyboard('Nair')
    await user.click(cell(grid, last, 'Year'))
    await user.keyboard('9')
    await user.click(cell(grid, last, 'Email'))
    await user.keyboard('priya.nair@stmarks.example') // still typing: nothing saved yet
    await user.click(sb().getByRole('button', { name: 'Check' }))
    const results = await sb().findByRole('list', { name: 'Check results' })
    expect(results).not.toHaveTextContent('Priya Nair is not in tblMembers')
    expect(results).toHaveTextContent('Daniel Reid is not in tblMembers')
    expect(sb().getByText('1 of 3 checks passed')).toBeInTheDocument()
  })

  it('Check with an unsaved query tells the pupil to save, and switching asks first', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await selectTask(user, 10)
    await user.click(screen.getByRole('tab', { name: 'Create' }))
    await user.click(screen.getByRole('button', { name: 'Query Design' }))
    const show = await screen.findByRole('dialog', { name: 'Show Table' })
    await user.selectOptions(within(show).getByRole('listbox', { name: 'Tables' }), ['tblBooks'])
    await user.click(within(show).getByRole('button', { name: 'Add' }))
    await user.click(within(show).getByRole('button', { name: 'Close' }))
    await screen.findByRole('group', { name: 'tblBooks' })
    await user.click(sb().getByRole('button', { name: 'Check' }))
    expect(await sb().findByText('Save your work first, then press Check.')).toBeInTheDocument()
    expect(sb().queryByRole('list', { name: 'Check results' })).toBeNull()
    expect((await store.load())?.events ?? []).toHaveLength(0)
    // Switching task with the unsaved design asks first; No stays.
    await user.click(taskButton(1))
    expect(await dialog()).toHaveTextContent('You have unsaved changes in this task. Switch anyway?')
    await answer(user, 'No')
    expect(sb().getByText(`Task 10 of ${N}`)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'tblBooks' })).toBeInTheDocument()
    await user.click(taskButton(1))
    await answer(user, 'Yes')
    expect(await sb().findByText(`Task 1 of ${N}`)).toBeInTheDocument()
  })

  it('Hint reveals one hint at a time and disables at the end', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    const hints = taskById('t01')!.hints
    const hint = () => sb().getByRole('button', { name: /^Hint/ })
    expect(sidebar()).not.toHaveTextContent('Look for the blank row')
    await user.click(hint())
    expect(await sb().findByText('Hint 1 of 3')).toBeInTheDocument()
    expect(sidebar()).toHaveTextContent(hints[0])
    expect(sidebar()).not.toHaveTextContent(hints[1].replace(/\*\*/g, ''))
    await user.click(hint())
    await user.click(hint())
    expect(await sb().findByText('Hint 3 of 3')).toBeInTheDocument()
    expect(hint()).toBeDisabled()
    await waitFor(async () => expect((await store.load())?.tasks.t01?.hintsShown).toBe(3))
  })

  it('Reset task asks first and restores the snapshot; Cancel keeps work', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await typeFirstName(user, 'Zed')
    await user.click(sb().getByRole('button', { name: 'Reset task' }))
    expect(await dialog()).toHaveTextContent('Reset this task? Your changes to this task will be lost.')
    await answer(user, 'Cancel')
    expect(await firstNameShown(user)).toBe('Zed')
    await user.click(sb().getByRole('button', { name: 'Reset task' }))
    await answer(user, 'Yes')
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull())
    expect(await firstNameShown(user)).toBe(FIRST)
    await waitFor(async () => expect((await store.load())?.tasks.t01).toBeUndefined())
  })

  it('Reset task commits pending input first and stays put when the commit fails', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    const grid = await openTable(user, 'tblMembers')
    await user.click(cell(grid, 0, 'Year'))
    await user.keyboard('{Control>}a{/Control}abc') // not a number: the commit is refused
    await user.click(sb().getByRole('button', { name: 'Reset task' }))
    const err = await screen.findByRole('dialog')
    expect(err).toHaveTextContent("The value you entered isn't valid for this field.")
    expect(err).not.toHaveTextContent('Reset this task?')
    await user.click(within(err).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Nothing was reset: the half-typed value is still being edited.
    expect(screen.getByRole('textbox', { name: 'Year' })).toHaveValue('abc')
    // A good value commits, then the question is asked.
    await user.keyboard('{Control>}a{/Control}8')
    await user.click(sb().getByRole('button', { name: 'Reset task' }))
    expect(await dialog()).toHaveTextContent('Reset this task?')
    await answer(user, 'Cancel')
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Year' })).toBeNull())
    expect(cell(await openTable(user, 'tblMembers'), 0, 'Year')).toHaveTextContent('8')
  })

  it('Export commits pending input first; a failed commit exports nothing', async () => {
    const blobs: Blob[] = []
    Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => (blobs.push(b), 'blob:progress')), revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { store } = spyStore()
    const { user } = await mount(store)
    const grid = await openTable(user, 'tblMembers')
    await user.click(cell(grid, 0, 'Year'))
    await user.keyboard('{Control>}a{/Control}abc')
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Export progress' }))
    const err = await screen.findByRole('dialog')
    expect(err).toHaveTextContent("The value you entered isn't valid for this field.")
    await user.click(within(err).getByRole('button', { name: 'OK' }))
    expect(blobs).toHaveLength(0)
    // Half-typed but valid: committed, then in the file.
    await user.keyboard('{Control>}a{/Control}12')
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Export progress' }))
    await waitFor(() => expect(blobs).toHaveLength(1))
    const file = JSON.parse(await blobs[0].text())
    expect(JSON.stringify(file)).toContain('"Year":12')
  })

  it('a save starts every write at once (on pagehide there is no later turn to start the next one)', async () => {
    // Regression (found in Chromium): a reload straight after an edit lost the work, because the
    // flush awaited each write before starting the next.
    const { store } = spyStore()
    const started: string[] = []
    const hang = () => new Promise<void>(() => {})
    const hanging: Store = {
      ...store,
      saveTask: async (t) => (started.push(`task:${t.taskId}`), hang()),
      saveMeta: async () => (started.push('meta'), hang()),
    }
    const { user } = await mount(hanging)
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await waitFor(() => expect(started).toEqual(expect.arrayContaining(['task:t01', 'meta'])))
  })

  it('Reset everything clears progress after confirmation', async () => {
    const { store } = spyStore()
    const t02 = taskById('t02')!
    await seed(store, 't02', startWorkspace(t02), { passed: true, passedAt: '2026-12-01T10:00:00.000Z', hintsShown: 2 })
    const { user } = await mount(store)
    expect(sb().getByText(`1 of ${N} done`)).toBeInTheDocument()
    expect(sb().getByText('Hint 2 of 3')).toBeInTheDocument()
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Reset everything' }))
    expect(await dialog()).toHaveTextContent('Reset everything?')
    await answer(user, 'Cancel')
    expect(sb().getByText(`1 of ${N} done`)).toBeInTheDocument()
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Reset everything' }))
    await answer(user, 'Yes')
    expect(await sb().findByText(`0 of ${N} done`)).toBeInTheDocument()
    expect(sb().getByText(`Task 1 of ${N}`)).toBeInTheDocument()
    await waitFor(async () => expect((await store.load())?.tasks ?? {}).toEqual({}))
  })

  it('sidebar collapses and expands by keyboard, and remembers it', async () => {
    const { store } = spyStore()
    const { user, unmount } = await mount(store)
    const hide = sb().getByRole('button', { name: 'Hide task sidebar' })
    expect(hide).toHaveAttribute('aria-expanded', 'true')
    hide.focus()
    await user.keyboard('{Enter}')
    const show = await sb().findByRole('button', { name: 'Show task sidebar' })
    expect(show).toHaveAttribute('aria-expanded', 'false')
    expect(sb().queryByRole('button', { name: 'Check' })).toBeNull()
    expect(sidebar().querySelector('.ts')).toHaveClass('ts-collapsed')
    unmount()
    await mount(store)
    const again = sb().getByRole('button', { name: 'Show task sidebar' })
    again.focus()
    await user.keyboard(' ')
    expect(await sb().findByRole('button', { name: 'Check' })).toBeInTheDocument()
    expect(sidebar().querySelector('.ts')).not.toHaveClass('ts-collapsed')
  })

  it('storage unavailable shows the warning banner', async () => {
    const { store } = spyStore(false)
    await mount(store)
    expect(sb().getByText("Your work couldn't be loaded from your school account, so changes here won't be saved. Use Export progress to keep your work, and reload the page to try again.")).toBeInTheDocument()
  })

  it('a failed save shows the "couldn\'t save" warning and the app keeps working', async () => {
    const { store, ctl } = spyStore()
    const { user } = await mount(store)
    ctl.failSaves = true
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    expect(await sb().findByRole('alert')).toHaveTextContent("We couldn't save your latest changes.")
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    expect(await sb().findByText('Hint 2 of 3')).toBeInTheDocument()
    await selectTask(user, 2)
    expect(sb().getByText(`Task 2 of ${N}`)).toBeInTheDocument()
    ctl.failSaves = false
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await waitFor(() => expect(sb().queryByText("We couldn't save your latest changes.")).toBeNull())
    const saved = await store.load()
    expect(saved?.tasks.t01?.hintsShown).toBe(2) // the failed task was saved on the retry
    expect(saved?.tasks.t02?.hintsShown).toBe(1)
  })

  it('Export produces a file and Import of a valid file restores progress', async () => {
    let blob: Blob | null = null
    let downloadName = ''
    Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => ((blob = b), 'blob:progress')), revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download
    })
    const first = spyStore()
    const { user, unmount } = await mount(first.store)
    await selectTask(user, 3)
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await sb().findByText('Hint 1 of 3')
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Export progress' }))
    await waitFor(() => expect(blob).not.toBeNull())
    expect(downloadName).toBe('database-practice-progress.json')
    const text = await blob!.text()
    expect(JSON.parse(text)).toMatchObject({ app: 'database-practice', currentTaskId: 't03' })
    unmount()

    const second = spyStore()
    const { user: user2 } = await mount(second.store)
    expect(sb().getByText(`Task 1 of ${N}`)).toBeInTheDocument()
    await user2.upload(sb().getByLabelText('Import progress file'), new File([text], 'progress.json', { type: 'application/json' }))
    expect(await sb().findByText(`Task 3 of ${N}`)).toBeInTheDocument()
    expect(sb().getByText('Hint 1 of 3')).toBeInTheDocument()
    expect(sb().getByText('Progress imported.')).toBeInTheDocument()
    await waitFor(async () => expect((await second.store.load())?.tasks.t03?.hintsShown).toBe(1))
  })

  it('import of an invalid file shows the reason and changes nothing', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await sb().findByText('Hint 1 of 3')
    await waitFor(async () => expect((await store.load())?.tasks.t01?.hintsShown).toBe(1))
    await user.upload(sb().getByLabelText('Import progress file'), new File(['not json'], 'progress.json', { type: 'application/json' }))
    expect(await sb().findByRole('alert')).toHaveTextContent("That file isn't a progress file.")
    expect(sb().getByText('Hint 1 of 3')).toBeInTheDocument()
    expect((await store.load())?.tasks.t01?.hintsShown).toBe(1)
  })

  it('reload restores the saved work', async () => {
    const { store } = spyStore()
    const { user, unmount } = await mount(store)
    await selectTask(user, 2)
    await typeFirstName(user, 'Zed')
    await user.keyboard('{ArrowDown}') // leave the record: it is saved
    await waitFor(async () => expect((await store.load())?.tasks.t02?.workspace.data.tblMembers[0].FirstName).toBe('Zed'), { timeout: 3000 })
    unmount()
    const { user: user2 } = await mount(store)
    expect(sb().getByText(`Task 2 of ${N}`)).toBeInTheDocument()
    expect(await firstNameShown(user2)).toBe('Zed')
  })
})

// ---- review fixes (Task 9 fix wave) ------------------------------------------------------------

/** Lets queued promise callbacks run (no timers involved). */
async function flushMicrotasks() {
  for (let i = 0; i < 50; i++) await Promise.resolve()
}

/** The current task's workspace with the first member renamed (a committed edit, as the app reports it). */
function editedWorkspace(api: TasksApi, firstName: string): Workspace {
  const ws = structuredClone(api.session.tasks[api.current.id].workspace)
  ws.data.tblMembers[0].FirstName = firstName
  return ws
}

const savedFirstName = async (store: Store, taskId: string) => (await store.load())?.tasks[taskId]?.workspace.data.tblMembers[0].FirstName

const fakeLock = (acquired: boolean) => {
  const release = vi.fn()
  const lock: AcquireWriterLock = () => ({ acquired: Promise.resolve(acquired), release })
  return { lock, release }
}

const ANOTHER_TAB_TEXT = "Database Practice is open in another tab. Changes in this tab won't be saved — use the other tab."
const STORAGE_TEXT = "Your work couldn't be loaded from your school account, so changes here won't be saved. Use Export progress to keep your work, and reload the page to try again."

describe('task sidebar: review fixes', () => {
  it('(f) a workspace report whose key is not the live key is dropped (switch before the next render)', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    await mount(store, { probe })
    const api = probe.api!
    const stale = editedWorkspace(api, 'Stale')
    await act(async () => {
      expect(await api.select('t02')).toBe(true)
      // The old app subtree's pending effect reports with its own key before React re-renders.
      api.onWorkspaceChange('t01:0', stale)
    })
    await sb().findByText(`Task 2 of ${N}`)
    const s = probe.api!.session
    expect(s.tasks.t02.workspace.data.tblMembers[0].FirstName).toBe(FIRST)
    expect(s.tasks.t01.workspace.data.tblMembers[0].FirstName).toBe(FIRST)
    expect(probe.api!.mountKey).toBe('t02:0')
    // A report with the live key is taken, into the task named by the key.
    // (Workspace reports update the session without a re-render: read it back from the store.)
    act(() => probe.api!.onWorkspaceChange('t02:0', editedWorkspace(probe.api!, 'Live')))
    await waitFor(async () => expect(await savedFirstName(store, 't02')).toBe('Live'))
    expect(await savedFirstName(store, 't01')).not.toBe('Stale')
  })

  it('(f) after Reset task, a late report from the replaced app (before the next render) does not undo the reset', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    const { user } = await mount(store, { probe })
    act(() => probe.api!.onWorkspaceChange('t01:0', editedWorkspace(probe.api!, 'Zed')))
    await waitFor(async () => expect(await savedFirstName(store, 't01')).toBe('Zed'))
    const zed = (await store.load())!.tasks.t01.workspace
    const api = probe.api!
    // Answer the reset question without a render in between (the app's own dialog needs one).
    api.registerApp({
      commitActive: async () => true,
      drain: async () => {},
      getState: () => {
        throw new Error('not used')
      },
      confirm: async () => 'yes',
    })
    await act(async () => {
      expect(await api.resetTask()).toBe(true)
      api.onWorkspaceChange('t01:0', zed) // late, from the old subtree
    })
    window.dispatchEvent(new Event('pagehide')) // save anything that was taken
    await flushMicrotasks()
    await waitFor(() => expect(probe.api!.mountKey).toBe('t01:1'))
    expect((await store.load())?.tasks.t01).toBeUndefined()
    expect(await firstNameShown(user)).toBe(FIRST)
  })

  it('(c) an edit followed by pagehide before the autosave delay is in the store', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    await mount(store, { probe })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const api = probe.api!
      api.onWorkspaceChange(api.mountKey, editedWorkspace(api, 'Zed'))
      await flushMicrotasks()
      expect(await savedFirstName(store, 't01')).toBeUndefined() // the autosave delay has not passed
      window.dispatchEvent(new Event('pagehide'))
      await flushMicrotasks()
      expect(await savedFirstName(store, 't01')).toBe('Zed')
    } finally {
      vi.useRealTimers()
    }
  })

  it('(I2) leaving while a change is unsaved starts the save and asks the browser to warn; nothing pending, no warning', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    await mount(store, { probe })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const api = probe.api!
      api.onWorkspaceChange(api.mountKey, editedWorkspace(api, 'Zed'))
      const leave = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leave)
      expect(leave.defaultPrevented).toBe(true)
      await flushMicrotasks()
      expect(await savedFirstName(store, 't01')).toBe('Zed')
      const again = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(again)
      expect(again.defaultPrevented).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('(I2) changes save within the autosave delay, and steady changes still save by the max wait', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    await mount(store, { probe })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const api = probe.api!
      expect(AUTOSAVE_MS).toBeLessThanOrEqual(100)
      api.onWorkspaceChange(api.mountKey, editedWorkspace(api, 'One'))
      vi.advanceTimersByTime(AUTOSAVE_MS)
      await flushMicrotasks()
      expect(await savedFirstName(store, 't01')).toBe('One')
      // A change every half delay never lets the delay pass; the max wait saves anyway.
      let n = 0
      for (let t = 0; t < AUTOSAVE_MAX_WAIT_MS; t += AUTOSAVE_MS / 2) {
        api.onWorkspaceChange(api.mountKey, editedWorkspace(api, `Name${++n}`))
        vi.advanceTimersByTime(AUTOSAVE_MS / 2)
      }
      api.onWorkspaceChange(api.mountKey, editedWorkspace(api, 'Last'))
      await flushMicrotasks()
      expect(await savedFirstName(store, 't01')).toMatch(/^(Name\d+|Last)$/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('(I3) a second tab (no writer lock) shows the saved work and the banner, and saves nothing', async () => {
    const { store, ctl } = spyStore()
    await seed(store, 't02', startWorkspace(taskById('t02')!), { hintsShown: 1 })
    const before = ctl.saveTaskCalls
    const { lock } = fakeLock(false)
    const { user } = await mount(store, { writerLock: lock })
    expect(sb().getByText(`Task 2 of ${N}`)).toBeInTheDocument()
    expect(sb().getByText(ANOTHER_TAB_TEXT)).toHaveAttribute('role', 'status')
    expect(sb().queryByText(STORAGE_TEXT)).toBeNull()
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await sb().findByText('Hint 2 of 3')
    await flushMicrotasks()
    expect(ctl.saveTaskCalls).toBe(before)
    expect((await store.load())?.tasks.t02?.hintsShown).toBe(1)
  })

  it('(I3) the tab holding the lock saves normally and releases the lock on unmount', async () => {
    const { store } = spyStore()
    const { lock, release } = fakeLock(true)
    const { user, unmount } = await mount(store, { writerLock: lock })
    expect(sb().queryByText(ANOTHER_TAB_TEXT)).toBeNull()
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await waitFor(async () => expect((await store.load())?.tasks.t01?.hintsShown).toBe(1))
    expect(release).not.toHaveBeenCalled()
    unmount()
    expect(release).toHaveBeenCalled()
  })

  it('(M4) a store whose load fails is not written to: the storage warning shows instead', async () => {
    const { store, ctl } = spyStore()
    const broken: Store = { ...store, load: () => Promise.reject(new Error('corrupt')) }
    const { user } = await mount(broken)
    expect(sb().getByText(STORAGE_TEXT)).toBeInTheDocument()
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await sb().findByText('Hint 1 of 3')
    await flushMicrotasks()
    expect(ctl.saveTaskCalls).toBe(0)
  })

  it('(e) a failed save is announced and marked on the rail while the sidebar is collapsed', async () => {
    const { store, ctl } = spyStore()
    const probe: Probe = { api: null }
    const { user } = await mount(store, { probe })
    await user.click(sb().getByRole('button', { name: 'Hide task sidebar' }))
    await sb().findByRole('button', { name: 'Show task sidebar' })
    expect(sidebar().querySelector('.ts-rail-badge')).toBeNull()
    ctl.failSaves = true
    act(() => probe.api!.onWorkspaceChange(probe.api!.mountKey, editedWorkspace(probe.api!, 'Zed')))
    expect(await sb().findByRole('alert')).toHaveTextContent("We couldn't save your latest changes.")
    expect(sidebar().querySelector('.ts-rail-badge')).toHaveTextContent('!')
  })

  it('(d) focus stays on the task list after switching task by keyboard', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    taskButton(3).focus()
    await user.keyboard('{Enter}')
    await sb().findByText(`Task 3 of ${N}`)
    await waitFor(() => expect(document.activeElement).toBe(taskButton(3)))
    await user.keyboard('{ArrowDown}{Enter}')
    await sb().findByText(`Task 4 of ${N}`)
    await waitFor(() => expect(document.activeElement).toBe(taskButton(4)))
  })

  it('(d) focus goes to Check after Reset task and to More after Reset everything', async () => {
    const { store } = spyStore()
    const probe: Probe = { api: null }
    const { user } = await mount(store, { probe })
    await user.click(sb().getByRole('button', { name: 'Reset task' }))
    await answer(user, 'Yes')
    await waitFor(() => expect(probe.api!.mountKey).toBe('t01:1'))
    await waitFor(() => expect(document.activeElement).toBe(sb().getByRole('button', { name: 'Check' })))
    await user.click(sb().getByRole('button', { name: 'More' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Reset everything' }))
    await answer(user, 'Yes')
    await waitFor(() => expect(probe.api!.mountKey).toBe('t01:2'))
    await waitFor(() => expect(document.activeElement).toBe(sb().getByRole('button', { name: 'More' })))
  })

  it('(a) Import over existing progress asks first: Cancel keeps progress, Yes replaces it and remounts', async () => {
    const other = createMemoryStore()
    await seed(other, 't03', startWorkspace(taskById('t03')!), { hintsShown: 2 })
    const text = buildExport((await other.load())!)
    const { store } = spyStore()
    const { user } = await mount(store)
    await user.click(sb().getByRole('button', { name: /^Hint/ }))
    await sb().findByText('Hint 1 of 3')
    await openTable(user, 'tblMembers')
    const file = () => new File([text], 'progress.json', { type: 'application/json' })
    await user.upload(sb().getByLabelText('Import progress file'), file())
    expect(await dialog()).toHaveTextContent('Replace your current progress with the progress in this file? Your current work will be lost.')
    await answer(user, 'Cancel')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sb().getByText(`Task 1 of ${N}`)).toBeInTheDocument()
    expect(sb().getByText('Hint 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('grid', { name: 'tblMembers' })).toBeInTheDocument()
    await user.upload(sb().getByLabelText('Import progress file'), file())
    await answer(user, 'Yes')
    expect(await sb().findByText(`Task 3 of ${N}`)).toBeInTheDocument()
    expect(sb().getByText('Hint 2 of 3')).toBeInTheDocument()
    expect(sb().getByText('Progress imported.')).toBeInTheDocument()
    expect(screen.queryByRole('grid', { name: 'tblMembers' })).toBeNull() // the app was remounted
    await waitFor(() => expect(document.activeElement).toBe(sb().getByRole('button', { name: 'More' })))
    await waitFor(async () => expect((await store.load())?.tasks.t03?.hintsShown).toBe(2))
    expect((await store.load())?.tasks.t01).toBeUndefined()
  })

  it('(b) Check results go away after switching to another task and back', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    await user.click(sb().getByRole('button', { name: 'Check' }))
    await sb().findByRole('list', { name: 'Check results' })
    await selectTask(user, 2)
    expect(sb().queryByRole('list', { name: 'Check results' })).toBeNull()
    await selectTask(user, 1)
    expect(sb().queryByRole('list', { name: 'Check results' })).toBeNull()
  })

  it('(M5) one results live region is always there and holds Checking…, save-first and the results', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    const area = sidebar().querySelector('.ts-results-area')
    expect(area).toHaveAttribute('role', 'status')
    expect(area).toBeEmptyDOMElement()
    await user.click(sb().getByRole('button', { name: 'Check' }))
    const list = await sb().findByRole('list', { name: 'Check results' })
    expect(sidebar().querySelector('.ts-results-area')).toBe(area)
    expect(area).toContainElement(list)
    expect(within(sidebar()).queryAllByRole('status').filter((el) => el.querySelector('[role="status"]'))).toHaveLength(0) // not nested
  })

  it('(M7) a Check whose commit throws leaves no unhandled rejection and no "Checking…"', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = spyStore()
    const probe: Probe = { api: null }
    await mount(store, { probe })
    const real = probe.api!
    real.registerApp({
      commitActive: () => Promise.reject(new Error('boom')),
      drain: async () => {},
      getState: () => {
        throw new Error('not used')
      },
      confirm: async () => 'yes',
    })
    let result: unknown = 'unset'
    await act(async () => {
      result = await real.check()
    })
    expect(result).toBeNull()
    expect(sidebar().querySelector('.ts-results-area')).toBeEmptyDOMElement()
    expect(errors).toHaveBeenCalled()
  })

  it('(M7) the More button says whether its menu is open', async () => {
    const { store } = spyStore()
    const { user } = await mount(store)
    const more = sb().getByRole('button', { name: 'More' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    await user.click(more)
    await screen.findByRole('menuitem', { name: 'Export progress' })
    expect(sb().getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(sb().getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false'))
  })
})
