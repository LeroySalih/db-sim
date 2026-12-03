// After a deep link (`/app?task=<id>`, from the lessons page), keeps the address on the task that is
// open, so a reload, a copied link or signing in (which returns to this address) opens that task and
// not the one first linked. A plain `/app` is left alone. Replaces the history entry: moving between
// tasks does not add Back steps.
import { useEffect } from 'react'
import { requestedTaskId, withTaskParam } from '../../site/lessons'
import { useTasks } from './TaskProvider'

export function TaskAddress() {
  const { current } = useTasks()
  useEffect(() => {
    const { pathname, search, hash } = window.location
    if (requestedTaskId(search) === undefined) return
    const next = withTaskParam(search, current.id)
    if (next !== search) window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`)
  }, [current.id])
  return null
}
