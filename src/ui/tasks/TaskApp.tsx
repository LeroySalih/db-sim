// The Plan 2 app for the current task: remounted (key) whenever the task changes, is reset or
// progress is imported, so the whole workspace, its tabs, drafts and dialogs are replaced.
import App from '../../App'
import { TaskSidebar } from './TaskSidebar'
import { useTasks } from './TaskProvider'

export function TaskApp() {
  const t = useTasks()
  return (
    <App
      key={t.mountKey}
      initialWorkspace={t.session.tasks[t.current.id].workspace}
      restore={t.restore}
      sidebar={<TaskSidebar mountKey={t.mountKey} />}
      workspaceSaved={t.storageAvailable && t.storageKind !== 'guest' && t.storageKind !== 'readOnly' && !t.saveFailed}
    />
  )
}
