// UmsAuth: sign-in through the school identity service (AUTH_PROVIDER=ums). The browser holds no
// tokens at all: the sign-in server (server/bff.ts, at /bff/ on this site) does the Keycloak login,
// keeps the refresh token and verifies the UMS context token, and tells this page only what that
// token says (person id, group, capacities, expiry) plus a display name. A cookie scoped to /bff
// (HttpOnly) ties the two together.
import { capacityLabels, hasCapacity, parseCaps } from './caps'
import { DEFAULT_RETURN_PATH, OFF, safeReturnPath, type AuthBackend, type AuthSnapshot, type GroupChoice, type Notice } from './client'
import { dataStateOf } from './data'
import { signInMessage } from './messages'
import type { ClassInfo } from './types'

/** Ask the server this long (seconds) before the context token expires; it renews it. */
export const RENEW_AHEAD_S = 90
export const UMS_RETRY_MS = 30_000

export interface UmsDeps {
  fetch: typeof fetch
  now: () => number
  location: () => { pathname: string; search: string }
  navigate: (url: string) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

const str = (x: unknown): x is string => typeof x === 'string' && x.length > 0

function choicesOf(x: unknown): GroupChoice[] {
  if (!Array.isArray(x)) return []
  return x.flatMap((g): GroupChoice[] => {
    if (typeof g !== 'object' || g === null) return []
    const o = g as Record<string, unknown>
    if (!str(o.id)) return []
    return [{ id: o.id, name: str(o.name) ? o.name : o.id, schools: Array.isArray(o.schools) ? o.schools.filter(str) : [] }]
  })
}

function noticesOf(x: unknown): Notice[] {
  if (!Array.isArray(x)) return []
  return x.flatMap((n): Notice[] => {
    if (typeof n !== 'object' || n === null) return []
    const o = n as Record<string, unknown>
    return str(o.id) && str(o.text) ? [{ id: o.id, text: o.text }] : []
  })
}

export class UmsAuth implements AuthBackend {
  private snap: AuthSnapshot = { ...OFF, status: 'loading' }
  private listeners = new Set<() => void>()
  private started: Promise<void> | null = null
  private timer: unknown = null
  private d: UmsDeps

  constructor(deps: UmsDeps) {
    this.d = deps
  }

  getSnapshot = (): AuthSnapshot => this.snap
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
  private set(patch: Partial<AuthSnapshot>) {
    this.snap = { ...this.snap, ...patch }
    for (const l of this.listeners) l()
  }

  init(): Promise<void> {
    this.started ??= this.refresh()
    return this.started
  }
  dispose() {
    this.stopTimer()
  }

  /** Reads /bff/session (the server renews the context token there when it is close to expiry). */
  async refresh(): Promise<void> {
    let res: Response
    try {
      res = await this.d.fetch('/bff/session', { credentials: 'same-origin', headers: { accept: 'application/json' } })
    } catch {
      return this.unreachable()
    }
    if (res.status >= 500) return this.unreachable()
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      /* treated as signed out */
    }
    this.apply(body)
  }

  /** Puts a session view from the server into the snapshot. */
  private apply(body: unknown) {
    const o = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
    this.stopTimer()
    if (o.status === 'unreachable') return this.unreachable()
    if (o.status === 'choosingGroup') {
      this.set({ ...OFF, status: 'choosingGroup', groupChoices: choicesOf(o.groups) })
      return
    }
    if (o.status === 'signedIn' && str(o.sub) && str(o.grp) && typeof o.exp === 'number') {
      const caps = parseCaps(o.caps)
      const previous = this.snap.user
      const isTeacher = hasCapacity(caps, 'teacher')
      this.set({
        status: 'signedIn',
        message: null,
        // `sub` is the UMS person_id: all of the person's work is keyed on it.
        // Pupil class ids come from the covered classes (loadGroups), never straight from the token.
        user: { sub: o.sub, roles: capacityLabels(caps), groupIds: previous?.sub === o.sub ? previous.groupIds : [], isTeacher },
        caps,
        currentGroup: o.grp,
        groupChoices: choicesOf(o.groups),
        name: str(o.name) ? o.name : null,
        data: dataStateOf(o.data),
        notices: noticesOf(o.notices),
        ...(previous?.sub === o.sub ? {} : { groups: [], groupsStatus: 'idle' as const, pupilClassNames: [], notCovered: false }),
      })
      const ms = Math.max(5_000, (o.exp - RENEW_AHEAD_S) * 1000 - this.d.now())
      this.timer = this.setTimer(() => void this.refresh(), ms)
      // The classes are read again at each renewal: the school may have changed what db-sim covers.
      if (isTeacher || hasCapacity(caps, 'pupil')) void this.loadGroups()
      return
    }
    this.set({ ...OFF, status: 'signedOut', message: signInMessage(str(o.message) ? o.message : null) })
  }

  private unreachable() {
    this.set({ ...OFF, status: 'unreachable', message: signInMessage('unreachable') })
    this.stopTimer()
    this.timer = this.setTimer(() => void this.refresh(), UMS_RETRY_MS)
  }

  async signIn(returnTo?: string, o: { pupilCard?: boolean } = {}): Promise<void> {
    const here = this.d.location()
    const back = safeReturnPath(returnTo ?? here.pathname + here.search)
    const q = new URLSearchParams({ returnTo: back === '/auth/callback' ? DEFAULT_RETURN_PATH : back })
    if (o.pupilCard) q.set('card', '1')
    this.d.navigate(`/bff/login?${q}`)
  }

  /** The person closed the notices: they go now, and the server tells UMS they were seen. */
  async noticesSeen(ids: string[]): Promise<void> {
    if (!ids.length) return
    this.set({ notices: this.snap.notices.filter((n) => !ids.includes(n.id)) })
    try {
      await this.d.fetch('/bff/notices/seen', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ ids }),
      })
    } catch {
      /* shown once here either way */
    }
  }

  /** The server ends the Keycloak session, then the app session. */
  async signOut(): Promise<void> {
    this.stopTimer()
    let redirect: string | null = null
    try {
      const res = await this.d.fetch('/bff/logout', { method: 'POST', credentials: 'same-origin', headers: { accept: 'application/json' } })
      const body = (await res.json().catch(() => ({}))) as { redirect?: unknown }
      if (typeof body.redirect === 'string' && /^https:\/\//.test(body.redirect)) redirect = body.redirect
    } catch {
      /* signed out on this page either way */
    }
    this.set({ ...OFF, status: 'signedOut' })
    if (redirect) this.d.navigate(redirect)
  }

  async chooseGroup(groupId: string): Promise<void> {
    let res: Response
    try {
      res = await this.d.fetch('/bff/group', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ group_id: groupId }),
      })
    } catch {
      return this.unreachable()
    }
    if (res.status >= 500 && res.status !== 502) return this.unreachable()
    if (!res.ok) {
      this.set({ message: signInMessage('failed') })
      return
    }
    this.apply(await res.json().catch(() => null))
  }

  /** The person's classes in this group, from UMS through the server: taught (teacher) and own (pupil). */
  async loadGroups(): Promise<void> {
    this.set({ groupsStatus: 'loading' })
    try {
      const res = await this.d.fetch('/bff/classes', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      if (res.status === 403) return this.set({ groups: [], groupsStatus: 'ready' })
      if (!res.ok) return this.set({ groups: [], groupsStatus: 'unavailable' })
      const body = (await res.json()) as { classes?: unknown; pupilClasses?: unknown; pupilClassIds?: unknown; notCovered?: unknown }
      const list = (x: unknown): ClassInfo[] =>
        Array.isArray(x)
          ? x.flatMap((c): ClassInfo[] => {
              if (typeof c !== 'object' || c === null) return []
              const o = c as Record<string, unknown>
              if (!str(o.id) || !str(o.name)) return []
              return [{ id: o.id, name: o.name, subject: str(o.subject) ? o.subject : null, yearGroup: str(o.yearGroup) ? o.yearGroup : null }]
            })
          : []
      const groups = list(body.classes)
      const pupilClasses = list(body.pupilClasses)
      // Attempts carry only the pupil classes the school covers for db-sim.
      const user = this.snap.user ? { ...this.snap.user, groupIds: pupilClasses.map((g) => g.id) } : null
      this.set({ groups, groupsStatus: 'ready', pupilClassNames: pupilClasses.map((g) => g.name), notCovered: body.notCovered === true, user })
    } catch {
      this.set({ groups: [], groupsStatus: 'unavailable' })
    }
  }

  private setTimer(fn: () => void, ms: number): unknown {
    return (this.d.setTimer ?? ((f, m) => setTimeout(f, m)))(fn, ms)
  }
  private stopTimer() {
    if (this.timer !== null) (this.d.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.timer)
    this.timer = null
  }
}

export function createBrowserUmsAuth(): UmsAuth {
  return new UmsAuth({
    fetch: (...a) => fetch(...a),
    now: () => Date.now(),
    location: () => ({ pathname: window.location.pathname, search: window.location.search }),
    navigate: (u) => window.location.assign(u),
  })
}
