// Which database the app opens with. Development builds accept `?start=` in the address so the
// end-to-end tests can begin from a known state; production builds always open the starter library.
import type { DatabaseModel, Dataset } from '../model/types'
import { starterLibrary, starterLibraryNoRelationships } from '../starter/library'

export type StartDatabase = { model: DatabaseModel; data: Dataset }

const DEV_STARTS: Record<string, StartDatabase> = {
  library: starterLibrary,
  'library-norelationships': starterLibraryNoRelationships,
}

/** The start database for a page address query string (e.g. `?start=library-norelationships`). */
export function chooseStart(search: string, dev: boolean): StartDatabase {
  if (!dev) return starterLibrary
  const name = new URLSearchParams(search).get('start')
  return name !== null && Object.hasOwn(DEV_STARTS, name) ? DEV_STARTS[name] : starterLibrary
}

/**
 * Whether the page opens the guided tasks (Plan 3) rather than the plain workspace. Production builds
 * always do. Development builds open the plain workspace for `?start=`, and also when the browser
 * is driven by automation (`navigator.webdriver`, the Plan 2 end-to-end tests load `/`) unless the
 * address asks for the tasks with `?tasks`.
 */
export function opensTasks(search: string, dev: boolean, automated: boolean): boolean {
  if (!dev) return true
  const params = new URLSearchParams(search)
  if (params.has('start')) return false
  return !automated || params.has('tasks')
}
