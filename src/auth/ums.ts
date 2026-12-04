// UmsAuth: sign-in through the school identity service (AUTH_PROVIDER=ums). The browser holds no
// tokens at all: the sign-in server (server/bff.ts, at /bff/ on this site) does the Keycloak login,
// keeps the refresh token and verifies the UMS context token, and tells this page only what that
// token says (person id, group, capacities, expiry) plus a display name. A cookie scoped to /bff
// (HttpOnly) ties the two together.
import { capacityLabels, hasCapacity, parseCaps, pupilClassIds } from './caps'
import { DEFAULT_RETURN_PATH, OFF, safeReturnPath, type AuthBackend, type AuthSnapshot, type GroupChoice } from './client'
import { umsMessage } from './messages'
import type { DinoGroup } from './types'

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

export class UmsAuth implements AuthBackend {
  readonly provider = 'ums' as const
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
        // `sub` is the UMS person_id; dino user ids became person_ids, so saved work carries over.
        user: { sub: o.sub, roles: capacityLabels(caps), groupIds: pupilClassIds(caps), isTeacher },
        caps,
        currentGroup: o.grp,
        groupChoices: choicesOf(o.groups),
        name: str(o.name) ? o.name : null,
        ...(previous?.sub === o.sub ? {} : { groups: [], groupsStatus: 'idle' as const, pupilClassNames: [] }),
      })
      const ms = Math.max(5_000, (o.exp - RENEW_AHEAD_S) * 1000 - this.d.now())
      this.timer = this.setTimer(() => void this.refresh(), ms)
      if ((isTeacher || hasCapacity(caps, 'pupil')) && this.snap.groupsStatus === 'idle') void this.loadGroups()
      return
    }
    this.set({ ...OFF, status: 'signedOut', message: umsMessage(str(o.message) ? o.message : null) })
  }

  private unreachable() {
    this.set({ ...OFF, status: 'unreachable', message: umsMessage('unreachable') })
    this.stopTimer()
    this.timer = this.setTimer(() => void this.refresh(), UMS_RETRY_MS)
  }

  async signIn(returnTo?: string): Promise<void> {
    const here = this.d.location()
    const back = safeReturnPath(returnTo ?? here.pathname + here.search)
    this.d.navigate(`/bff/login?${new URLSearchParams({ returnTo: back === '/auth/callback' ? DEFAULT_RETURN_PATH : back })}`)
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
      this.set({ message: umsMessage('failed') })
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
      const body = (await res.json()) as { classes?: unknown; pupilClasses?: unknown }
      const list = (x: unknown): DinoGroup[] =>
        Array.isArray(x)
          ? x.flatMap((c): DinoGroup[] => {
              if (typeof c !== 'object' || c === null) return []
              const o = c as Record<string, unknown>
              if (!str(o.id) || !str(o.name)) return []
              return [{ id: o.id, name: o.name, subject: str(o.subject) ? o.subject : null, yearGroup: str(o.yearGroup) ? o.yearGroup : null, pupils: [] }]
            })
          : []
      const groups = list(body.classes)
      const pupilClassNames = list(body.pupilClasses).map((g) => g.name)
      this.set({ groups, groupsStatus: 'ready', pupilClassNames })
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
