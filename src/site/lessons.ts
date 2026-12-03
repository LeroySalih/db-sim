// The lessons page's outline: every task and lesson of the task set, grouped by unit, each with a
// short summary and a link that opens it in the simulator (`/app?task=<id>`, read by src/main.tsx).
import { GUIDED_PRACTICE } from '../content/load'
import type { Unit } from '../content/types'
import type { TaskDef, TaskSet } from '../tasks/types'
import { APP_PATH } from './route'

/** The query parameter that opens one task or lesson in the simulator. */
export const TASK_PARAM = 'task'

export const GUIDED_PRACTICE_SUMMARY =
  'Nineteen short tasks on a school library database: entering data, table design, validation, relationships, queries, forms and reports.'

export interface LessonOutline {
  id: string
  number: number
  title: string
  /** The skill practised (built-in tasks), or "Lesson" for a teacher's lesson. */
  skill: string
  summary: string
  href: string
}

export interface UnitOutline {
  id: string
  title: string
  summary?: string
  lessons: LessonOutline[]
}

/** The address that opens this task in the simulator. */
export const taskHref = (id: string) => `${APP_PATH}?${TASK_PARAM}=${encodeURIComponent(id)}`

/** The same query string with `task` set to this id (other parameters kept). */
export function withTaskParam(search: string, id: string): string {
  const q = new URLSearchParams(search)
  q.set(TASK_PARAM, id)
  return `?${q.toString()}`
}

/** The task id asked for in a page address query string, or undefined. */
export function requestedTaskId(search: string): string | undefined {
  const id = new URLSearchParams(search).get(TASK_PARAM)
  return id === null || id === '' ? undefined : id
}

const MAX_SUMMARY = 220

function shorten(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= MAX_SUMMARY) return t
  const cut = t.slice(0, MAX_SUMMARY)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_SUMMARY - 20)).replace(/[\s,.;:]+$/, '')}…`
}

/** Plain text of lesson HTML (headings dropped: they repeat the title's job). */
function htmlText(html: string): string {
  return html
    .replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function summaryOf(t: TaskDef): string {
  if (t.lesson) return shorten(htmlText(t.lesson.bodyHtml))
  return shorten((t.instructions[0] ?? '').replace(/\*\*/g, ''))
}

function outlineOf(t: TaskDef): LessonOutline {
  return { id: t.id, number: t.number, title: t.title, skill: t.lesson ? 'Lesson' : t.skill, summary: summaryOf(t), href: taskHref(t.id) }
}

/** The units of the task set in order, each with its lessons (one "Guided practice" unit when it has none). */
export function outlineLessons(taskSet: TaskSet, units: Pick<Unit, 'id' | 'summary'>[] = []): UnitOutline[] {
  const byId = new Map(taskSet.tasks.map((t) => [t.id, t]))
  const summaries = new Map(units.map((u) => [u.id, u.summary]))
  const groups = taskSet.units ?? [{ ...GUIDED_PRACTICE, taskIds: taskSet.tasks.map((t) => t.id) }]
  return groups
    .map((g) => {
      const lessons = g.taskIds.flatMap((id) => {
        const t = byId.get(id)
        return t ? [outlineOf(t)] : []
      })
      return { id: g.id, title: g.title, summary: g.id === GUIDED_PRACTICE.id ? GUIDED_PRACTICE_SUMMARY : summaries.get(g.id), lessons }
    })
    .filter((u) => u.lessons.length > 0)
}
