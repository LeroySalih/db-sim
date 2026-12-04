// DinoAuth: the whole sign-in flow with every outside thing injected (fetch, storage, locks, clock,
// navigation), so tests can drive it against a fake DINO. No secrets exist here (public client).
// Never log a token, a code, the state or the verifier.
import { buildAuthorizeUrl, CALLBACK_PATH, parseCallback, redirectUriFor, SCOPE } from './authorize'
import { verifyAccessToken } from './jwt'
import { GENERIC_FAILURE, SESSION_ENDED, TOKEN_REJECTED, UNREACHABLE } from './messages'
import { challengeFor, randomToken } from './pkce'
import { AuthError, type DinoConfig, type DinoGroup, type VerifiedToken } from './types'
import type { Capacity } from './caps'

export const REFRESH_KEY = 'database-practice.dino.refresh'
export const PENDING_KEY = 'database-practice.dino.pending'
/** Set (per tab) once we have sent the user back to DINO to pick up scopes an older sign-in lacked. */
export const UPGRADE_KEY = 'database-practice.dino.scope-upgrade'

/** Where a finished sign-in lands when nothing (or nothing safe) was recorded: the simulator. */
export const DEFAULT_RETURN_PATH = '/app'

interface Pending {
  state: string
  verifier: string
  returnTo?: string
}

/**
 * A path on this site to return to after sign-in, or the simulator. Only plain same-site paths are
 * kept (no `//host`, no scheme, no backslashes), and never the callback itself.
 */
export function safeReturnPath(p: string | undefined): string {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\')) return DEFAULT_RETURN_PATH
  if (p === CALLBACK_PATH || p.startsWith(`${CALLBACK_PATH}?`)) return DEFAULT_RETURN_PATH
  return p
}
export const REFRESH_LOCK = 'database-practice-dino-refresh'
/** The access token is renewed this long (seconds) before it expires. */
export const REFRESH_AHEAD_S = 60
/** After DINO could not be reached, try again after this long. */
export const RETRY_MS = 30_000

export interface KeyValue {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

export interface AuthDeps {
  config: DinoConfig
  fetch: typeof fetch
  local: KeyValue
  session: KeyValue
  /** Runs `fn` while holding a cross-tab lock of this name. */
  withLock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  now: () => number
  /** The page's origin, `location.origin`. */
  pageOrigin: string
  /** The page's path and query now. */
  location: () => { pathname: string; search: string }
  navigate: (url: string) => void
  /** Replaces the address bar without reloading (history.replaceState). */
  replaceUrl: (path: string) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

export type AuthStatus = 'off' | 'loading' | 'signedOut' | 'signedIn' | 'unreachable' | 'choosingGroup'
export type GroupsStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface AuthUser {
  sub: string
  roles: string[]
  /** The class ids from the token (a pupil's own classes). */
  groupIds: string[]
  isTeacher: boolean
}

export interface AuthSnapshot {
  status: AuthStatus
  user: AuthUser | null
  /** A plain-English notice to show (sign-in failed, session ended, DINO unreachable). */
  message: string | null
  /** A teacher's or admin's classes (empty for pupils). */
  groups: DinoGroup[]
  groupsStatus: GroupsStatus
  /** The person's display name from DINO's userinfo. In memory only: never stored, exported or put in an event. */
  name: string | null
  /** UMS only: the person's capacities in the current group, one entry each, never merged. */
  caps: Capacity[]
  /** UMS only: the groups this account can use (several: the person picks one). */
  groupChoices: GroupChoice[]
  /** UMS only: the group the context token is for. */
  currentGroup: string | null
  /** UMS only: names of the classes the person is in as a pupil (from UMS; ids are never shown). */
  pupilClassNames: string[]
}

/** A UMS group the signed-in account has a person in. */
export interface GroupChoice {
  id: string
  name: string
  schools: string[]
}

export const OFF: AuthSnapshot = { status: 'off', user: null, message: null, groups: [], groupsStatus: 'idle', name: null, caps: [], groupChoices: [], currentGroup: null, pupilClassNames: [] }

export type AuthProvider = 'dino' | 'ums'

/** What the React side needs from a sign-in implementation (DinoAuth, or UmsAuth in src/auth/ums.ts). */
export interface AuthBackend {
  readonly provider: AuthProvider
  init(): Promise<void>
  dispose(): void
  subscribe(l: () => void): () => void
  getSnapshot(): AuthSnapshot
  signIn(returnTo?: string): Promise<void>
  signOut(): Promise<void>
  /** UMS only: use this group (a new context token; no new Keycloak sign-in). */
  chooseGroup?(groupId: string): Promise<void>
}

export const isTeacherRoles = (roles: string[]) => roles.includes('teacher') || roles.includes('admin')

/** The browser's lock, or (where Web Locks are missing) one tab at a time within this tab only. */
export function browserLocks(): AuthDeps['withLock'] {
  let chain: Promise<unknown> = Promise.resolve()
  return (name, fn) => {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(name, fn) as Promise<never>
    const run = chain.then(fn, fn)
    chain = run.catch(() => undefined)
    return run as Promise<never>
  }
}

export class DinoAuth implements AuthBackend {
  readonly provider = 'dino' as const
  private snap: AuthSnapshot = { ...OFF, status: 'loading' }
  private listeners = new Set<() => void>()
  private access: { token: string; v: VerifiedToken } | null = null
  private jwks: JsonWebKey[] | null = null
  private inflight: Promise<VerifiedToken> | null = null
  private started: Promise<void> | null = null
  private timer: unknown = null

  private d: AuthDeps
  constructor(deps: AuthDeps) {
    this.d = deps
  }

  // ---- state ---------------------------------------------------------------------------------
  getSnapshot = (): AuthSnapshot => this.snap
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
  private set(patch: Partial<AuthSnapshot>) {
    this.snap = { ...this.snap, ...patch }
    for (const l of this.listeners) l()
  }
  private userOf(v: VerifiedToken): AuthUser {
    return { sub: v.sub, roles: v.roles, groupIds: v.groupIds, isTeacher: isTeacherRoles(v.roles) }
  }

  // ---- start ---------------------------------------------------------------------------------
  /** Once per page: handles /auth/callback, or restores a sign-in from the refresh token. */
  init(): Promise<void> {
    this.started ??= this.start()
    return this.started
  }

  private async start() {
    const { pathname, search } = this.d.location()
    if (pathname === CALLBACK_PATH) {
      // The code leaves the address bar at once, before anything else can fail or log it. The page
      // goes back to where sign-in started (the simulator when started from the landing page).
      const pending = this.takePending()
      this.d.replaceUrl(safeReturnPath(pending?.returnTo))
      await this.finishCallback(search, pending)
      return
    }
    if (this.readRefresh()) {
      let v: VerifiedToken
      try {
        v = await this.refresh()
      } catch (e) {
        this.fail(e)
        return
      }
      // A refresh keeps the scopes of the first sign-in. One made before we asked for `profile` never
      // gets the name, so sign in again once (DINO's own apps skip the consent page, so this is a bounce).
      if (this.missingScopes(v) && !this.upgradeTried()) {
        this.markUpgradeTried()
        await this.signIn()
      }
      return
    }
    this.set({ status: 'signedOut' })
  }

  private async finishCallback(search: string, pending: Pending | null) {
    try {
      const { code } = parseCallback(search, pending?.state ?? null)
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUriFor(this.d.pageOrigin),
        client_id: this.d.config.clientId,
        code_verifier: pending!.verifier,
      })
      const res = await this.postToken(body)
      await this.accept(res)
    } catch (e) {
      this.fail(e)
    }
  }

  private missingScopes(v: VerifiedToken): boolean {
    const granted = v.scope.split(' ')
    return SCOPE.split(' ').some((x) => !granted.includes(x))
  }
  private upgradeTried(): boolean {
    try {
      return this.d.session.getItem(UPGRADE_KEY) !== null
    } catch {
      return true // cannot remember the try, so never risk a loop
    }
  }
  private markUpgradeTried() {
    try {
      this.d.session.setItem(UPGRADE_KEY, '1')
    } catch {
      /* upgradeTried() already says true when storage fails */
    }
  }

  // ---- sign in / out -------------------------------------------------------------------------
  /** `returnTo`: the same-site path to open after DINO sends the user back; defaults to this page. */
  async signIn(returnTo?: string): Promise<void> {
    const state = randomToken()
    const verifier = randomToken()
    const challenge = await challengeFor(verifier)
    const here = this.d.location()
    const back = safeReturnPath(returnTo ?? here.pathname + here.search)
    this.d.session.setItem(PENDING_KEY, JSON.stringify({ state, verifier, returnTo: back }))
    this.d.navigate(buildAuthorizeUrl(this.d.config, redirectUriFor(this.d.pageOrigin), state, challenge))
  }

  async signOut(): Promise<void> {
    const rt = this.readRefresh()
    this.clearSession()
    this.set({ status: 'signedOut', user: null, message: null, groups: [], groupsStatus: 'idle', name: null })
    if (rt) {
      try {
        await this.d.fetch(new URL('/oauth/revoke', this.d.config.origin).toString(), {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: rt, client_id: this.d.config.clientId, token_type_hint: 'refresh_token' }),
        })
      } catch {
        /* signed out here either way */
      }
    }
  }

  dispose() {
    this.stopTimer()
  }

  // ---- tokens --------------------------------------------------------------------------------
  private readRefresh(): string | null {
    try {
      const raw = this.d.local.getItem(REFRESH_KEY)
      if (!raw) return null
      const v: unknown = JSON.parse(raw)
      return typeof v === 'object' && v !== null && typeof (v as { token?: unknown }).token === 'string' ? (v as { token: string }).token : null
    } catch {
      return null
    }
  }
  private writeRefresh(token: string) {
    try {
      this.d.local.setItem(REFRESH_KEY, JSON.stringify({ token }))
    } catch {
      /* this tab still works; a reload signs out */
    }
  }
  private takePending(): Pending | null {
    try {
      const raw = this.d.session.getItem(PENDING_KEY)
      this.d.session.removeItem(PENDING_KEY) // single use
      if (!raw) return null
      const v = JSON.parse(raw) as { state?: unknown; verifier?: unknown; returnTo?: unknown }
      if (typeof v.state !== 'string' || typeof v.verifier !== 'string') return null
      return { state: v.state, verifier: v.verifier, returnTo: typeof v.returnTo === 'string' ? v.returnTo : undefined }
    } catch {
      return null
    }
  }
  private clearSession() {
    this.access = null
    this.stopTimer()
    try {
      this.d.local.removeItem(REFRESH_KEY)
    } catch {
      /* nothing to clear */
    }
  }

  private async postToken(body: URLSearchParams): Promise<{ access_token: string; refresh_token: string }> {
    let res: Response
    try {
      res = await this.d.fetch(new URL('/oauth/token', this.d.config.origin).toString(), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body,
      })
    } catch {
      throw new AuthError('unreachable', UNREACHABLE)
    }
    if (res.status >= 500) throw new AuthError('unreachable', UNREACHABLE)
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      /* not JSON */
    }
    const o = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>
    if (!res.ok) {
      throw new AuthError(body.get('grant_type') === 'refresh_token' ? 'ended' : 'invalid_request', body.get('grant_type') === 'refresh_token' ? SESSION_ENDED : GENERIC_FAILURE)
    }
    if (typeof o.access_token !== 'string' || typeof o.refresh_token !== 'string') throw new AuthError('token', TOKEN_REJECTED)
    return { access_token: o.access_token, refresh_token: o.refresh_token }
  }

  private async loadJwks(force: boolean): Promise<JsonWebKey[]> {
    if (this.jwks && !force) return this.jwks
    let res: Response
    try {
      res = await this.d.fetch(new URL('/oauth/jwks', this.d.config.origin).toString())
    } catch {
      throw new AuthError('unreachable', UNREACHABLE)
    }
    if (!res.ok) throw new AuthError('unreachable', UNREACHABLE)
    const j = (await res.json()) as { keys?: JsonWebKey[] }
    this.jwks = Array.isArray(j.keys) ? j.keys : []
    return this.jwks
  }

  private async verify(token: string): Promise<VerifiedToken> {
    const attempt = async (force: boolean) => verifyAccessToken(token, { config: this.d.config, jwks: await this.loadJwks(force), now: this.d.now() })
    try {
      return await attempt(false)
    } catch (e) {
      // A new signing key: fetch the key set again once.
      if (e instanceof AuthError && e.code === 'token') return attempt(true)
      throw e
    }
  }

  /** Stores the rotated refresh token first (never lose a rotation), then verifies and signs in. */
  private async accept(res: { access_token: string; refresh_token: string }): Promise<VerifiedToken> {
    this.writeRefresh(res.refresh_token)
    const v = await this.verify(res.access_token)
    const previous = this.snap.user
    this.access = { token: res.access_token, v }
    const user = this.userOf(v)
    this.set({ status: 'signedIn', user, message: null, ...(previous?.sub === user.sub ? {} : { name: null }) })
    this.scheduleRefresh(v)
    if (!this.snap.name && v.scope.split(' ').includes('profile')) void this.loadName(user.sub)
    if (user.isTeacher && v.scope.split(' ').includes('groups') && (previous?.sub !== user.sub || this.snap.groupsStatus === 'idle')) void this.loadGroups()
    return v
  }

  /**
   * One refresh at a time: one in flight per tab, and a Web Lock across tabs. Inside the lock the
   * refresh token is read again, because another tab may have rotated it while this one waited.
   */
  refresh(): Promise<VerifiedToken> {
    this.inflight ??= this.d
      .withLock(REFRESH_LOCK, async () => {
        const rt = this.readRefresh()
        if (!rt) throw new AuthError('ended', SESSION_ENDED)
        const res = await this.postToken(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: this.d.config.clientId }))
        return this.accept(res)
      })
      .finally(() => {
        this.inflight = null
      })
    return this.inflight
  }

  private fail(e: unknown) {
    const err = e instanceof AuthError ? e : new AuthError('invalid_request', GENERIC_FAILURE)
    if (err.code === 'unreachable') {
      // Keep the refresh token and the work; run signed out and try again later.
      this.access = null
      this.set({ status: 'unreachable', user: null, message: err.message, groups: [], groupsStatus: 'idle', name: null })
      if (this.readRefresh()) this.retryLater()
      return
    }
    this.clearSession()
    this.set({ status: 'signedOut', user: null, message: err.message, groups: [], groupsStatus: 'idle', name: null })
  }

  private setTimer(fn: () => void, ms: number): unknown {
    return (this.d.setTimer ?? ((f, m) => setTimeout(f, m)))(fn, ms)
  }
  private stopTimer() {
    if (this.timer !== null) (this.d.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.timer)
    this.timer = null
  }
  private scheduleRefresh(v: VerifiedToken) {
    this.stopTimer()
    const ms = Math.max(5_000, (v.exp - REFRESH_AHEAD_S) * 1000 - this.d.now())
    this.timer = this.setTimer(() => void this.refresh().catch((e) => this.fail(e)), ms)
  }
  private retryLater() {
    this.stopTimer()
    this.timer = this.setTimer(() => void this.refresh().catch((e) => this.fail(e)), RETRY_MS)
  }

  /** A valid access token, refreshed first when it is about to expire; null when signed out. */
  async getAccessToken(): Promise<string | null> {
    if (this.snap.status !== 'signedIn') return null
    if (!this.access || this.access.v.exp * 1000 - this.d.now() < REFRESH_AHEAD_S * 1000) {
      try {
        await this.refresh()
      } catch (e) {
        this.fail(e)
        return null
      }
    }
    return this.access?.token ?? null
  }

  // ---- groups --------------------------------------------------------------------------------
  /** Teachers and admins: their classes from DINO. A 403 (not a teacher after all) is quiet. */
  async loadGroups(): Promise<void> {
    this.set({ groupsStatus: 'loading' })
    try {
      let res = await this.authed('/oauth/groups')
      if (res && res.status === 401) {
        // The token was rejected: refresh once and try again.
        try {
          await this.refresh()
        } catch (e) {
          this.fail(e)
          return
        }
        res = await this.authed('/oauth/groups')
      }
      if (!res) return this.set({ groups: [], groupsStatus: 'idle', name: null })
      if (res.status === 403) return this.set({ groups: [], groupsStatus: 'ready' })
      if (!res.ok) return this.set({ groups: [], groupsStatus: 'unavailable' })
      this.set({ groups: mapGroups(await res.json()), groupsStatus: 'ready' })
    } catch {
      this.set({ groups: [], groupsStatus: 'unavailable' })
    }
  }

  /** The display name, from userinfo (needs the `profile` scope). Any failure leaves it empty. */
  private async loadName(sub: string): Promise<void> {
    try {
      const res = await this.authed('/oauth/userinfo')
      if (!res || !res.ok) return
      const body: unknown = await res.json()
      const n = typeof body === 'object' && body !== null ? (body as { name?: unknown }).name : undefined
      // Only the name is read; an email (teachers and admins) is never looked at. Plain text only.
      if (typeof n === 'string' && n.trim() && this.snap.user?.sub === sub) this.set({ name: n.trim().slice(0, 100) })
    } catch {
      /* "Signed in" without a name */
    }
  }

  private async authed(path: string): Promise<Response | null> {
    const token = await this.getAccessToken()
    if (!token) return null
    return this.d.fetch(new URL(path, this.d.config.origin).toString(), { headers: { authorization: `Bearer ${token}` } })
  }
}

const str = (x: unknown): x is string => typeof x === 'string'

/** `GET /oauth/groups` body to our shape; anything that is not a group is dropped. */
export function mapGroups(body: unknown): DinoGroup[] {
  if (!Array.isArray(body)) return []
  return body.flatMap((g): DinoGroup[] => {
    if (typeof g !== 'object' || g === null || !str((g as { id?: unknown }).id)) return []
    const o = g as Record<string, unknown>
    return [
      {
        id: o.id as string,
        name: str(o.name) ? o.name : (o.id as string),
        subject: str(o.subject) ? o.subject : null,
        yearGroup: str(o.year_group) ? o.year_group : typeof o.year_group === 'number' ? String(o.year_group) : null,
        pupils: Array.isArray(o.pupils) ? o.pupils.filter(str) : [],
      },
    ]
  })
}

export function createBrowserAuth(config: DinoConfig): DinoAuth {
  return new DinoAuth({
    config,
    fetch: (...a) => fetch(...a),
    local: localStorage,
    session: sessionStorage,
    withLock: browserLocks(),
    now: () => Date.now(),
    pageOrigin: window.location.origin,
    location: () => ({ pathname: window.location.pathname, search: window.location.search }),
    navigate: (u) => window.location.assign(u),
    replaceUrl: (p) => {
      window.history.replaceState(null, '', p)
      // Lets the page's router (src/site/route.ts) show the page for the new address.
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
  })
}
