// The number of tasks the app should list: the 19 built-in tasks plus every published lesson of a
// published unit in content/units (read from the files, as the build does), so the e2e specs notice a
// lesson that silently drops out of the task list.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const BUILT_IN_TASKS = 19

function publishedLessonCount(): number {
  const units = resolve(import.meta.dirname, '../content/units')
  if (!existsSync(units)) return 0
  let n = 0
  for (const unit of readdirSync(units)) {
    const unitFile = join(units, unit, 'unit.json')
    const lessons = join(units, unit, 'lessons')
    if (!existsSync(unitFile) || !existsSync(lessons)) continue
    if ((JSON.parse(readFileSync(unitFile, 'utf8')) as { status?: string }).status !== 'published') continue
    for (const f of readdirSync(lessons)) {
      if (f.endsWith('.json') && (JSON.parse(readFileSync(join(lessons, f), 'utf8')) as { status?: string }).status === 'published') n++
    }
  }
  return n
}

/** Every task in the list: "Task n of TOTAL_TASKS", "k of TOTAL_TASKS done". */
export const TOTAL_TASKS = BUILT_IN_TASKS + publishedLessonCount()
