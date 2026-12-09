// What the React side and the sign-in implementation (UmsAuth, src/auth/ums.ts) share: the snapshot
// of who is signed in, and the safe return path after sign-in. The browser holds no tokens.
import type { Capacity } from './caps'
import type { DataState } from './data'
import type { ClassInfo } from './types'

/** Where a finished sign-in lands when nothing (or nothing safe) was recorded: the simulator. */
export const DEFAULT_RETURN_PATH = '/app'

/**
 * A path on this site to return to after sign-in, or the simulator. Only plain same-site paths are
 * kept (no `//host`, no scheme, no backslashes), and never the sign-in server's own paths.
 */
export function safeReturnPath(p: string | undefined): string {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\')) return DEFAULT_RETURN_PATH
  if (p === '/bff' || p.startsWith('/bff/') || p === '/auth/callback' || p.startsWith('/auth/callback?')) return DEFAULT_RETURN_PATH
  return p
}

export type AuthStatus = 'off' | 'loading' | 'signedOut' | 'signedIn' | 'unreachable' | 'choosingGroup'
export type GroupsStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface AuthUser {
  /** The UMS person_id: all of this person's work is keyed on it. */
  sub: string
  roles: string[]
  /** The person's own classes as a pupil that the school covers for db-sim (ids only). */
  groupIds: string[]
  isTeacher: boolean
}

/** A sign-in notice from UMS (e.g. "Your teacher reset your password"): shown once, never stored. */
export interface Notice {
  id: string
  text: string
}

export interface AuthSnapshot {
  status: AuthStatus
  user: AuthUser | null
  /** A plain-English notice to show (sign-in refused, session ended, unreachable). */
  message: string | null
  /** A teacher's classes that the school covers for db-sim (empty for pupils). */
  groups: ClassInfo[]
  groupsStatus: GroupsStatus
  /** The person's display name from UMS. In memory only: never stored, exported or put in an event. */
  name: string | null
  /** The person's capacities in the current group, one entry each, never merged. */
  caps: Capacity[]
  /** The groups this account can use (several: the person picks one). */
  groupChoices: GroupChoice[]
  /** The group the context token is for. */
  currentGroup: string | null
  /** Names of the classes the person is in as a pupil (covered ones; ids are never shown). */
  pupilClassNames: string[]
  /** The school's data agreement state (`read_only`: nothing may be changed). */
  data: DataState
  /** Unseen sign-in notices. */
  notices: Notice[]
  /** A pupil whose classes the school has all left out of db-sim. */
  notCovered: boolean
}

/** A UMS group the signed-in account has a person in. */
export interface GroupChoice {
  id: string
  name: string
  schools: string[]
}

export const OFF: AuthSnapshot = {
  status: 'off', user: null, message: null, groups: [], groupsStatus: 'idle', name: null, caps: [], groupChoices: [], currentGroup: null,
  pupilClassNames: [], data: 'active', notices: [], notCovered: false,
}

/** What the React side needs from the sign-in implementation (UmsAuth in src/auth/ums.ts). */
export interface AuthBackend {
  init(): Promise<void>
  dispose(): void
  subscribe(l: () => void): () => void
  getSnapshot(): AuthSnapshot
  signIn(returnTo?: string, o?: { pupilCard?: boolean }): Promise<void>
  signOut(): Promise<void>
  /** Use this group (a new context token; no new Keycloak sign-in). */
  chooseGroup(groupId: string): Promise<void>
  /** The person closed the sign-in notices. */
  noticesSeen(ids: string[]): Promise<void>
}
