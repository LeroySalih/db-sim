// Plain path routing for the whole site, with no router library: the landing page, About, Lessons
// and the simulator itself each have their own address. Links change the address with the History
// API and announce it with a `popstate` event, which is also what the browser's Back and Forward
// buttons (and the sign-in callback, src/auth/client.ts) send.
import { useSyncExternalStore } from 'react'

export type Route = 'home' | 'about' | 'lessons' | 'app' | 'callback'

/** The simulator's address. `?task=<id>` opens that task (see the lessons page). */
export const APP_PATH = '/app'
export const PATHS = { home: '/', about: '/about', lessons: '/lessons', app: APP_PATH } as const

/** The page for an address path. Unknown paths show the landing page. */
export function routeFor(pathname: string): Route {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  switch (p) {
    case '/app':
      return 'app'
    case '/about':
      return 'about'
    case '/lessons':
      return 'lessons'
    case '/auth/callback':
      return 'callback'
    default:
      return 'home'
  }
}

/** Goes to a path on this site without reloading the page. */
export function navigate(path: string) {
  if (path === window.location.pathname + window.location.search) return
  window.history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange)
  return () => window.removeEventListener('popstate', onChange)
}
const getPath = () => window.location.pathname

/** The current address path, updated on every navigation. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, getPath)
}
