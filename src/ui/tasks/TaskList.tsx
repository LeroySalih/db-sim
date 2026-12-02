// The list of tasks: number, title, a tick when passed; the current one is highlighted. With more than
// one unit (Plan 5: the built-in "Guided practice" and the published units) the tasks are grouped
// under unit headings (role=group, named by the unit title); with one unit it is a single plain list.
// Up/Down/Home/End move between the task buttons (across headings); Enter or Space opens a task.
import { useRef, type KeyboardEvent } from 'react'
import type { TaskSession } from '../../tasks/session'
import type { TaskDef, TaskUnit } from '../../tasks/types'

function TaskItem({ t, session, onSelect }: { t: TaskDef; session: TaskSession; onSelect: (id: string) => void }) {
  const isCurrent = t.id === session.currentTaskId
  const done = session.tasks[t.id]?.passed ?? false
  return (
    <li>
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
}

export function TaskList({
  tasks,
  units,
  session,
  onSelect,
}: {
  tasks: TaskDef[]
  /** Unit headings; fewer than two: one plain list. */
  units?: TaskUnit[]
  session: TaskSession
  onSelect: (id: string) => void
}) {
  const ref = useRef<HTMLElement | null>(null)
  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button.ts-list-item') ?? [])
  const onKeyDown = (e: KeyboardEvent) => {
    const list = buttons()
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    list[Math.max(0, Math.min(list.length - 1, to))]?.focus()
  }

  if (!units || units.length < 2) {
    return (
      <ol className="ts-list" aria-label="Tasks" role="list" ref={(el) => void (ref.current = el)} onKeyDown={onKeyDown}>
        {tasks.map((t) => (
          <TaskItem key={t.id} t={t} session={session} onSelect={onSelect} />
        ))}
      </ol>
    )
  }

  const byId = new Map(tasks.map((t) => [t.id, t]))
  return (
    <div className="ts-list ts-list-grouped" role="group" aria-label="Tasks" ref={(el) => void (ref.current = el)} onKeyDown={onKeyDown}>
      {units.map((u) => (
        <div key={u.id} className="ts-unit" role="group" aria-label={u.title}>
          {/* The group's name already says the title: the visible heading is not read twice. */}
          <div className="ts-unit-title" aria-hidden="true">
            {u.title}
          </div>
          <ol className="ts-unit-tasks" role="list">
            {u.taskIds.flatMap((id) => {
              const t = byId.get(id)
              return t ? [<TaskItem key={t.id} t={t} session={session} onSelect={onSelect} />] : []
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}
