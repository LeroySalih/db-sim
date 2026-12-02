// The list of tasks: number, title, a tick when passed; the current one is highlighted.
// Up/Down/Home/End move between the task buttons; Enter or Space opens a task.
import { useRef, type KeyboardEvent } from 'react'
import type { TaskSession } from '../../tasks/session'
import type { TaskDef } from '../../tasks/types'

export function TaskList({
  tasks,
  session,
  onSelect,
}: {
  tasks: TaskDef[]
  session: TaskSession
  onSelect: (id: string) => void
}) {
  const ref = useRef<HTMLOListElement>(null)
  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
  const onKeyDown = (e: KeyboardEvent) => {
    const list = buttons()
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    list[Math.max(0, Math.min(list.length - 1, to))]?.focus()
  }
  return (
    <ol className="ts-list" aria-label="Tasks" role="list" ref={ref} onKeyDown={onKeyDown}>
      {tasks.map((t) => {
        const isCurrent = t.id === session.currentTaskId
        const done = session.tasks[t.id]?.passed ?? false
        return (
          <li key={t.id}>
            <button
              type="button"
              className="ts-list-item"
              data-task-id={t.id}
              aria-current={isCurrent ? 'true' : undefined}
              aria-label={`Task ${t.number}: ${t.title}${done ? ', done' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <span className="ts-list-num">{t.number}</span>
              <span className="ts-list-title">{t.title}</span>
              <span className="ts-list-tick" aria-hidden="true">
                {done ? '✓' : ''}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
