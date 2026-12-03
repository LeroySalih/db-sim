// The React side of DINO sign-in: <DinoProvider> runs DinoAuth for the page; useDinoSession() and
// useGroups() are what the rest of the app (and later features: class lists, assigning lessons to
// groups, per-class results) read. Roles are for the interface only, never for security.
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createBrowserAuth, OFF, type AuthSnapshot, type AuthStatus, type AuthUser, type DinoAuth, type GroupsStatus } from './client'
import { readDinoConfig } from './config'
import type { DinoGroup } from './types'

export interface DinoSession {
  /** False when the build has no DINO settings: nothing to show, no network. */
  enabled: boolean
  status: AuthStatus
  /** The signed-in user (DINO `sub`, roles, class ids), or null. */
  user: AuthUser | null
  roles: string[]
  /** The class ids in the token (a pupil's own classes). */
  groupIds: string[]
  isTeacher: boolean
  /** Display name from DINO, memory only; null until known or when DINO gave none. */
  name: string | null
  /** Plain-English notice: a failed sign-in, an ended session, DINO unreachable. */
  message: string | null
  groups: DinoGroup[]
  groupsStatus: GroupsStatus
  /** Starts DINO sign-in; afterwards the page returns to `returnTo` (a site path) or to this page. */
  signIn: (returnTo?: string) => void
  signOut: () => void
}

export interface GroupsApi {
  /** A teacher's or admin's classes with their pupils' ids; empty for a pupil. */
  groups: DinoGroup[]
  /** A pupil's own class ids (from the token). */
  groupIds: string[]
  status: GroupsStatus
  isTeacher: boolean
}

const Ctx = createContext<DinoAuth | null>(null)
const noop = () => {}
const idleSub = () => noop
const idleSnap = () => OFF

const toSession = (s: AuthSnapshot, auth: DinoAuth | null): DinoSession => ({
  enabled: auth !== null,
  status: s.status,
  user: s.user,
  roles: s.user?.roles ?? [],
  groupIds: s.user?.groupIds ?? [],
  isTeacher: s.user?.isTeacher ?? false,
  name: s.name,
  message: s.message,
  groups: s.groups,
  groupsStatus: s.groupsStatus,
  signIn: (returnTo?: string) => void auth?.signIn(typeof returnTo === 'string' ? returnTo : undefined),
  signOut: () => void auth?.signOut(),
})

export function DinoProvider({ auth: given, children }: { auth?: DinoAuth | null; children: ReactNode }) {
  const [auth] = useState<DinoAuth | null>(() => {
    if (given !== undefined) return given
    const config = readDinoConfig(import.meta.env as Record<string, unknown>)
    return config ? createBrowserAuth(config) : null
  })
  useEffect(() => {
    if (!auth) return
    void auth.init()
    return () => auth.dispose()
  }, [auth])
  return <Ctx.Provider value={auth}>{children}</Ctx.Provider>
}

export function useDinoSession(): DinoSession {
  const auth = useContext(Ctx)
  const snap = useSyncExternalStore(auth ? auth.subscribe : idleSub, auth ? auth.getSnapshot : idleSnap)
  return useMemo(() => toSession(snap, auth), [snap, auth])
}

export function useGroups(): GroupsApi {
  const s = useDinoSession()
  return { groups: s.groups, groupIds: s.groupIds, status: s.groupsStatus, isTeacher: s.isTeacher }
}
