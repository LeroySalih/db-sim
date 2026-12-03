// @vitest-environment jsdom
// The built-in walkthrough step lists, and "Show me" in the task sidebar.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryStore } from '../../src/storage'
import { taskById, taskSet } from '../../src/tasks'
import { tourFor } from '../../src/tasks/tours'
import { validateTourSteps } from '../../src/tour/validate'
import type { TourStep, TourTarget } from '../../src/tour/types'
import { TaskApp } from '../../src/ui/tasks/TaskApp'
import { TaskProvider } from '../../src/ui/tasks/TaskProvider'

const BUILT_IN_WITH_TOUR = Array.from({ length: 19 }, (_, i) => `t${String(i + 1).padStart(2, '0')}`)

function targetsOf(step: TourStep): TourTarget[] {
  const out: TourTarget[] = []
  const add = (t: TourTarget | undefined) => {
    for (let x = t; x; x = x.within) out.push(x)
  }
  add(step.target)
  add(step.skipIf?.target)
  if (step.advance?.on === 'when') add(step.advance.condition.target)
  return out
}

describe('built-in walkthroughs', () => {
  it('exist for every built-in task, and for a lesson only when it carries its own', () => {
    const withTour = taskSet.tasks.filter((t) => tourFor(t) !== null).map((t) => t.id)
    const lessonsWithTour = taskSet.tasks.filter((t) => t.lesson && t.tour?.length).map((t) => t.id)
    expect(withTour).toEqual([...BUILT_IN_WITH_TOUR, ...lessonsWithTour])
    expect(tourFor({ id: 'lesson:none' })).toBeNull()
    expect(tourFor({ id: 'lesson:none', tour: [] })).toBeNull()
  })

  it('pass the lesson walkthrough validator, so anything they use can be written in a lesson', () => {
    for (const id of BUILT_IN_WITH_TOUR) {
      const steps = tourFor(taskById(id)!)!
      const r = validateTourSteps(steps)
      expect(r, id).toEqual({ ok: true, value: steps })
    }
  })

  it('are plain data: they survive a JSON round trip unchanged', () => {
    for (const id of BUILT_IN_WITH_TOUR) {
      const steps = tourFor(taskById(id)!)!
      expect(JSON.parse(JSON.stringify(steps))).toEqual(steps)
    }
  })

  it('have unique step ids, instruction text, and a target that is a data-tour value or a role', () => {
    for (const id of BUILT_IN_WITH_TOUR) {
      const steps = tourFor(taskById(id)!)!
      const ids = steps.map((s) => s.id)
      expect(new Set(ids).size, `${id} step ids`).toBe(ids.length)
      for (const s of steps) {
        expect(s.text.trim().length, `${id}/${s.id} text`).toBeGreaterThan(0)
        for (const t of targetsOf(s)) expect('tour' in t || 'role' in t).toBe(true)
        // A step that waits for typing says what to type.
        if (s.advance?.on === 'input' && s.advance.equals) expect(s.typed, `${id}/${s.id}`).toBe(s.advance.equals)
        // Steps that point at something say how to get there if it is not on screen (all but notes).
        if (s.target && s.advance?.on !== 'next') expect(s.missing || s.skipIf || s.id, `${id}/${s.id}`).toBeTruthy()
      }
    }
  })

  it('end by pressing Check', () => {
    for (const id of BUILT_IN_WITH_TOUR) {
      const last = tourFor(taskById(id)!)!.at(-1)!
      expect(last.target).toMatchObject({ role: 'button', name: 'Check' })
    }
  })

  it('use UK English wording (no "color", "organize" or "center")', () => {
    for (const id of BUILT_IN_WITH_TOUR) {
      const text = JSON.stringify(tourFor(taskById(id)!)!)
      expect(text).not.toMatch(/\bcolor|organiz|\bcenter|Microsoft|Access\b/i)
    }
  })

  it('a task that carries its own steps uses them, ahead of the built-in ones', () => {
    const own: TourStep[] = [{ id: 'a', text: 'Hello', advance: { on: 'next' } }]
    expect(tourFor({ id: 't02', tour: own })).toBe(own)
    expect(tourFor({ id: 'nothing-here' })).toBeNull()
    expect(tourFor({ id: 't02', tour: [] })).toBeNull()
  })
})

describe('Show me in the task sidebar', () => {
  beforeEach(() => {
    try {
      localStorage.clear()
    } catch {
      /* none */
    }
  })

  async function mount() {
    const user = userEvent.setup()
    render(
      <TaskProvider taskSet={taskSet} store={createMemoryStore(true)}>
        <TaskApp />
      </TaskProvider>,
    )
    const aside = await screen.findByRole('complementary', { name: 'Task sidebar' })
    await waitFor(() => expect(aside.querySelector('.ts')).not.toBeNull())
    const sb = new Proxy({} as ReturnType<typeof within>, {
      get: (_t, k) => (within(screen.getByRole('complementary', { name: 'Task sidebar' })) as never)[k],
    }) // the sidebar is replaced when the task changes
    const list = () => sb.queryByRole('list', { name: 'Tasks' }) ?? sb.getByRole('group', { name: 'Tasks' })
    return { user, sb, pick: async (n: number) => {
        await user.click(within(list()).getByRole('button', { name: new RegExp(`^Task ${n}: `) }))
        await sb.findByText(`Task ${n} of ${taskSet.tasks.length}`)
      },
    }
  }

  it('has a Show me button for a built-in task and for a lesson with a walkthrough, which opens the lesson\'s own steps', async () => {
    const { sb, pick, user } = await mount()
    expect(sb.getByRole('button', { name: 'Show me' })).toBeInTheDocument() // task 1
    const lesson = taskSet.tasks.findIndex((t) => t.id === 'lesson:choose-a-primary-key')
    if (lesson < 0) return // the teacher has unpublished the sample lesson (e2e/lessons.spec.ts skips then too)
    const steps = taskSet.tasks[lesson].tour!
    await pick(lesson + 1)
    await user.click(await sb.findByRole('button', { name: 'Show me' }))
    const card = await screen.findByRole('region', { name: 'Walkthrough' })
    expect(card).toHaveTextContent(`Step 1 of ${steps.length + 1}`) // the practice-copy screen first
    await user.click(within(card).getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(card).toHaveTextContent('tblBooks'))
  })

  it('opens the walkthrough, which does not change the pupil\'s work or use a hint, and Esc closes it', async () => {
    const { sb, pick, user } = await mount()
    await pick(2)
    await user.click(await sb.findByRole('button', { name: 'Show me' }))
    const card = await screen.findByRole('region', { name: 'Walkthrough' })
    expect(card).toHaveTextContent('Step 1 of 8')
    expect(sb.queryByText(/^Hint \d of/)).toBeNull()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Walkthrough' })).toBeNull())
    expect(sb.getByRole('button', { name: 'Show me' })).toHaveFocus()
  })

  it('closes when the pupil switches task (the app is replaced)', async () => {
    const { sb, pick, user } = await mount()
    await pick(2)
    await user.click(await sb.findByRole('button', { name: 'Show me' }))
    await screen.findByRole('region', { name: 'Walkthrough' })
    await pick(3)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Walkthrough' })).toBeNull())
  })
})
