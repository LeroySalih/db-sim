// @vitest-environment jsdom
// A deep link (`/app?task=<id>`, from the lessons page) opens that task instead of the saved one,
// and the choice is saved so a reload keeps it. An unknown id is ignored.
import { render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMemoryStore, type Store } from '../../../src/storage'
import { taskSet } from '../../../src/tasks'
import { TaskApp } from '../../../src/ui/tasks/TaskApp'
import { TaskProvider } from '../../../src/ui/tasks/TaskProvider'

const N = taskSet.tasks.length

async function mount(store: Store, startTaskId?: string) {
  render(
    <TaskProvider taskSet={taskSet} store={store} startTaskId={startTaskId}>
      <TaskApp />
    </TaskProvider>,
  )
  return within(await screen.findByRole('complementary', { name: 'Task sidebar' }))
}

describe('startTaskId', () => {
  it('opens the linked task and saves it as the current task', async () => {
    const store = createMemoryStore()
    await store.saveMeta({ currentTaskId: taskSet.tasks[2].id, events: [], taskSetId: taskSet.id, taskSetVersion: taskSet.version })
    const sb = await mount(store, taskSet.tasks[6].id)
    await sb.findByText(`Task 7 of ${N}`)
    await waitFor(async () => expect((await store.load())?.currentTaskId).toBe(taskSet.tasks[6].id), { timeout: 5000 })
  })

  it('ignores an unknown task id and opens the saved task', async () => {
    const store = createMemoryStore()
    await store.saveMeta({ currentTaskId: taskSet.tasks[2].id, events: [], taskSetId: taskSet.id, taskSetVersion: taskSet.version })
    const sb = await mount(store, 'no-such-task')
    await sb.findByText(`Task 3 of ${N}`)
  })
})
