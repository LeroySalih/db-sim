// The React side of sign-in: <SignInProvider> runs UmsAuth (school accounts, AUTH_PROVIDER=ums,
// src/auth/ums.ts) for the page, or nothing when sign-in is off; useSignIn() and
// useGroups() are what the rest of the app (and later features: class lists, assigning lessons to
// groups, per-class results) read. Roles are for the interface only, never for security.
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { runBeforeSignOut } from './beforeSignOut'
import type { Capacity } from './caps'
import { OFF, type AuthBackend, type AuthSnapshot, type Notice, type AuthStatus, type AuthUser, type GroupChoice, type GroupsStatus } from './client'
import { createConfiguredAuth } from './configured'
import type { DataState } from './data'
import type { ClassInfo } from './types'

export interface SignInSession {
  /** False when sign-in is off in this build: nothing to show, no network. */
  enabled: boolean
  status: AuthStatus
  /** The signed-in user (UMS person_id as `sub`, roles, covered pupil class ids), or null. */
  user: AuthUser | null
  roles: string[]
  /** The class ids in the token (a pupil's own classes). */
  groupIds: string[]
  isTeacher: boolean
  /** Display name from UMS, memory only; null until known or when UMS gave none. */
  name: string | null
  /** Plain-English notice: a refused sign-in, an ended session, the sign-in service unreachable. */
  message: string | null
  groups: ClassInfo[]
  groupsStatus: GroupsStatus
  /** Starts sign-in; afterwards the page returns to `returnTo` (a site path) or to this page. */
  signIn: (returnTo?: string) => void
  /** The same, with the school code + pupil ID + PIN form. */
  signInWithCard: (returnTo?: string) => void
  signOut: () => void
  /** Capacities in the current group. Check one at a time with src/auth/caps.ts; never merge them. */
  caps: Capacity[]
  /** The account's groups (more than one: a picker is shown). */
  groupChoices: GroupChoice[]
  currentGroup: string | null
  /** Names of the person's own classes as a pupil. */
  pupilClassNames: string[]
  /** Switch to (or pick) a group. */
  chooseGroup: (groupId: string) => void
  /** The school's data agreement state. */
  data: DataState
  notices: Notice[]
  noticesSeen: (ids: string[]) => void
  /** A pupil whose classes are all left out of db-sim by the school. */
  notCovered: boolean
}

export interface GroupsApi {
  /** A teacher's covered classes; empty for a pupil. */
  groups: ClassInfo[]
  /** A pupil's own class ids (from the token). */
  groupIds: string[]
  status: GroupsStatus
  isTeacher: boolean
}

const Ctx = createContext<AuthBackend | null>(null)
const noop = () => {}
const idleSub = () => noop
const idleSnap = () => OFF

const toSession = (s: AuthSnapshot, auth: AuthBackend | null): SignInSession => ({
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
  signInWithCard: (returnTo?: string) => void auth?.signIn(typeof returnTo === 'string' ? returnTo : undefined, { pupilCard: true }),
  signOut: () => void runBeforeSignOut().then(() => auth?.signOut()),
  caps: s.caps ?? [],
  groupChoices: s.groupChoices ?? [],
  currentGroup: s.currentGroup ?? null,
  pupilClassNames: s.pupilClassNames ?? [],
  chooseGroup: (groupId: string) => void auth?.chooseGroup(groupId),
  data: s.data ?? 'active',
  notices: s.notices ?? [],
  noticesSeen: (ids: string[]) => void auth?.noticesSeen(ids),
  notCovered: s.notCovered ?? false,
})

export function SignInProvider({ auth: given, children }: { auth?: AuthBackend | null; children: ReactNode }) {
  const [auth] = useState<AuthBackend | null>(() => (given !== undefined ? given : createConfiguredAuth(import.meta.env as Record<string, unknown>)))
  useEffect(() => {
    if (!auth) return
    void auth.init()
    return () => auth.dispose()
  }, [auth])
  return <Ctx.Provider value={auth}>{children}</Ctx.Provider>
}

export function useSignIn(): SignInSession {
  const auth = useContext(Ctx)
  const snap = useSyncExternalStore(auth ? auth.subscribe : idleSub, auth ? auth.getSnapshot : idleSnap)
  return useMemo(() => toSession(snap, auth), [snap, auth])
}

export function useGroups(): GroupsApi {
  const s = useSignIn()
  return { groups: s.groups, groupIds: s.groupIds, status: s.groupsStatus, isTeacher: s.isTeacher }
}
