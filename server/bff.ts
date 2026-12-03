// The sign-in server ("backend for frontend") for AUTH_PROVIDER=ums. It does the parts that must
// not happen in the browser:
//   1. OIDC authorization code + PKCE against Keycloak, as a confidential client (DB_SIM_OIDC_SECRET).
//      The Keycloak refresh token stays here, in memory, and never reaches the browser.
//   2. GET  <UMS>/v1/me/groups with the Keycloak access token: one group is used, several are offered.
//   3. POST <UMS>/v1/context {group_id} -> a 15-minute context token (RS256, aud db-sim), verified
//      against <UMS>/.well-known/jwks.json (iss, aud, exp, nbf), and renewed before it expires.
//   4. The browser gets only what the verified token says (sub, grp, caps, exp) and a display name
//      read from UMS. Sign-out ends the Keycloak session first, then this one.
// Everything is a Web Request -> Response function with fetch and the clock injected, so the tests
// drive it against a fake Keycloak and a fake UMS. Never logs or returns a token, code or secret.
import { capacityOf } from '../src/auth/caps.ts'
import type { BffConfig } from './config.ts'
import { headerKid, TokenError, verifyContextToken, verifyIdToken, type ContextClaims, type Jwk } from './jwt.ts'

export const COOKIE = 'dbsim_session'
/** Renew the context token when it has less than this left (the browser asks 90 s before expiry). */
export const RENEW_AHEAD_MS = 120_000
/** A sign-in started but not finished within this long is refused. */
export const PENDING_MS = 10 * 60_000
/** Sessions unused for this long are forgotten. */
export const IDLE_MS = 24 * 60 * 60_000
const DEFAULT_RETURN = '/app'
export const MAX_SESSIONS = 50_000

/** Plain codes for the browser, which words them (src/auth/messages.ts). */
export type MessageCode = 'denied' | 'failed' | 'state' | 'no_account' | 'no_group' | 'ended' | 'unreachable'

export interface GroupChoice {
  id: string
  name: string
  schools: string[]
}

interface Session {
  id: string
  seen: number
  pending?: { state: string; verifier: string; nonce: string; returnTo: string; at: number }
  kc?: { refresh: string; access: string | null; accessExp: number; idToken: string }
  choices?: GroupChoice[]
  ctx?: { token: string; claims: ContextClaims }
  /** Display name for ctx.sub: undefined = not fetched yet, null = UMS gave none. Memory only. */
  name?: string | null
  flash?: MessageCode
}

export type SessionView =
  | { status: 'signedOut'; message?: MessageCode }
  | { status: 'unreachable'; message: 'unreachable' }
  | { status: 'choosingGroup'; groups: GroupChoice[] }
  | { status: 'signedIn'; sub: string; grp: string; caps: ContextClaims['caps']; exp: number; name: string | null; groups: GroupChoice[] }

export interface BffDeps {
  config: BffConfig
  fetch: typeof fetch
  now: () => number
}

/** Keycloak or UMS could not be reached (network error or 5xx): keep the session, try later. */
class Down extends Error {}
/** The Keycloak session or the UMS membership has ended: the app session ends too. */
class Ended extends Error {}
/** Sign-in cannot finish, with a code for the person. */
class Refused extends Error {
  readonly code: MessageCode
  constructor(code: MessageCode) {
    super(code)
    this.code = code
  }
}

const b64u = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
const randomToken = () => b64u(crypto.getRandomValues(new Uint8Array(32)))
const sha256 = async (s: string) => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))

/** Same-site path only (no scheme, no //host, no backslash, nothing under /bff/). */
export function safeReturnPath(p: string | null | undefined): string {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || p.length > 512) return DEFAULT_RETURN
  if (p === '/bff' || p.startsWith('/bff/') || p.startsWith('/auth/callback')) return DEFAULT_RETURN
  return p
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

interface Discovery {
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
  end_session_endpoint?: string
}

export function createBff(deps: BffDeps) {
  const { config } = deps
  const sessions = new Map<string, Session>()
  const secure = config.publicOrigin.startsWith('https:')
  const callbackUrl = `${config.publicOrigin}/bff/callback`
  let discovery: Discovery | null = null
  const jwksCache = new Map<string, { keys: Jwk[]; at: number }>()

  // ---- outside calls ---------------------------------------------------------------------------
  async function call(url: string, init?: RequestInit): Promise<{ status: number; json: Record<string, unknown> }> {
    let res: Response
    try {
      res = await deps.fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    } catch {
      throw new Down()
    }
    if (res.status >= 500) throw new Down()
    let json: unknown = null
    try {
      json = res.status === 204 ? {} : await res.json()
    } catch {
      /* not JSON */
    }
    return { status: res.status, json: (typeof json === 'object' && json !== null && !Array.isArray(json) ? json : {}) as Record<string, unknown> }
  }

  async function oidc(): Promise<Discovery> {
    if (discovery) return discovery
    const { status, json } = await call(`${config.issuer}/.well-known/openid-configuration`)
    if (status !== 200 || json.issuer !== config.issuer) throw new Down()
    for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const) if (typeof json[k] !== 'string') throw new Down()
    discovery = json as unknown as Discovery
    return discovery
  }

  /** The key set at `url`, fetched again (at most every 10 s) when a token names a key we do not have. */
  async function keysFor(url: string, token: string): Promise<Jwk[]> {
    let kid: string | undefined
    try {
      kid = headerKid(token)
    } catch {
      throw new TokenError('unreadable')
    }
    const cached = jwksCache.get(url)
    if (cached && (cached.keys.some((k) => k.kid === kid) || deps.now() - cached.at < 10_000)) return cached.keys
    const { status, json } = await call(url)
    if (status !== 200 || !Array.isArray(json.keys)) throw new Down()
    const keys = json.keys as Jwk[]
    jwksCache.set(url, { keys, at: deps.now() })
    return keys
  }

  const form = (fields: Record<string, string>): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(fields).toString(),
  })

  function ums(path: string, token: string, body?: unknown) {
    return call(`${config.umsOrigin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  /** A Keycloak access token for UMS calls: the one we have, or a new one from the refresh token. */
  async function keycloakAccess(s: Session): Promise<string> {
    const kc = s.kc
    if (!kc) throw new Ended()
    if (kc.access && kc.accessExp - deps.now() > 30_000) return kc.access
    const d = await oidc()
    const { status, json } = await call(d.token_endpoint, form({ grant_type: 'refresh_token', refresh_token: kc.refresh, client_id: config.clientId, client_secret: config.clientSecret }))
    if (status !== 200 || typeof json.access_token !== 'string') throw new Ended()
    kc.access = json.access_token
    kc.accessExp = deps.now() + (typeof json.expires_in === 'number' ? json.expires_in : 60) * 1000
    if (typeof json.refresh_token === 'string') kc.refresh = json.refresh_token // Keycloak may rotate it
    if (typeof json.id_token === 'string') kc.idToken = json.id_token
    return kc.access
  }

  /** POST /v1/context for a group the person is in, then verify the context token. */
  async function enterGroup(s: Session, groupId: string): Promise<void> {
    const access = await keycloakAccess(s)
    const { status, json } = await ums('/v1/context', access, { group_id: groupId })
    if (status === 401 || status === 403) throw new Ended() // signed out, suspended or removed from the group
    if (status !== 200 || typeof json.context_token !== 'string') throw new Down()
    const token = json.context_token
    let claims: ContextClaims
    try {
      claims = await verifyContextToken(token, await keysFor(`${config.umsOrigin}/.well-known/jwks.json`, token), { issuer: config.umsOrigin, audience: config.audience, now: deps.now() })
    } catch (e) {
      if (e instanceof Down) throw e
      throw new Refused('failed')
    }
    if (claims.grp !== groupId) throw new Refused('failed')
    if (s.ctx?.claims.sub !== claims.sub) s.name = undefined
    s.ctx = { token, claims }
  }

  /** Renews the context token when it is close to expiry. */
  async function freshContext(s: Session): Promise<void> {
    if (!s.ctx) return
    if (s.ctx.claims.exp * 1000 - deps.now() > RENEW_AHEAD_MS) return
    await enterGroup(s, s.ctx.claims.grp)
  }

  async function loadGroups(s: Session): Promise<GroupChoice[]> {
    const { status, json } = await ums('/v1/me/groups', await keycloakAccess(s))
    if (status === 403) throw new Refused(json.error === 'no_account' || json.error === 'account_not_active' ? 'no_account' : 'denied')
    if (status !== 200 || !Array.isArray(json.groups)) throw new Down()
    return json.groups.flatMap((g): GroupChoice[] => {
      if (typeof g !== 'object' || g === null) return []
      const o = g as Record<string, unknown>
      if (typeof o.group_id !== 'string' || !o.group_id) return []
      const schools = Array.isArray(o.schools) ? o.schools.flatMap((x) => (typeof x === 'object' && x !== null && typeof (x as { name?: unknown }).name === 'string' ? [(x as { name: string }).name] : [])) : []
      return [{ id: o.group_id, name: typeof o.name === 'string' && o.name ? o.name : 'Group', schools }]
    })
  }

  /** The display name, from UMS (`/v1/me/person`, the person's own record). Only when shown. */
  async function loadName(s: Session): Promise<void> {
    if (!s.ctx || s.name !== undefined) return
    try {
      const { status, json } = await ums('/v1/me/person', s.ctx.token)
      if (status !== 200) {
        s.name = null
        return
      }
      const parts = [json.given_name, json.family_name].filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
      s.name = parts.length ? parts.join(' ').slice(0, 100) : null
    } catch {
      /* Down: try again next time */
    }
  }

  /** Ends the Keycloak session (end_session_endpoint, back-channel with our refresh token). True when Keycloak said so. */
  async function endKeycloak(s: Session): Promise<boolean> {
    if (!s.kc) return true
    try {
      const d = await oidc()
      if (!d.end_session_endpoint) return false
      const { status } = await call(d.end_session_endpoint, form({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: s.kc.refresh }))
      return status === 204 || status === 200
    } catch {
      return false
    }
  }

  // ---- sessions --------------------------------------------------------------------------------
  function prune() {
    const cut = deps.now() - IDLE_MS
    for (const [id, s] of sessions) if (s.seen < cut) sessions.delete(id)
  }
  function find(req: Request): Session | null {
    const raw = req.headers.get('cookie') ?? ''
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`).exec(raw)
    const s = m ? sessions.get(m[1]) : undefined
    if (!s) return null
    if (deps.now() - s.seen > IDLE_MS) {
      sessions.delete(s.id)
      return null
    }
    s.seen = deps.now()
    return s
  }
  function open(fields: Partial<Session> = {}): Session {
    prune()
    // A hard cap, so unfinished sign-ins cannot fill the memory: the least recently made go first.
    for (const id of sessions.keys()) {
      if (sessions.size < MAX_SESSIONS) break
      sessions.delete(id)
    }
    const s: Session = { ...fields, id: randomToken(), seen: deps.now() }
    sessions.set(s.id, s)
    return s
  }
  const cookieFor = (s: Session | null) =>
    s
      ? `${COOKIE}=${s.id}; Path=/bff; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
      : `${COOKIE}=; Path=/bff; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}; Max-Age=0`

  // ---- responses -------------------------------------------------------------------------------
  const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
  const json = (status: number, body: unknown, cookie?: string) =>
    new Response(JSON.stringify(body), { status, headers: { ...noStore, 'content-type': 'application/json', ...(cookie ? { 'set-cookie': cookie } : {}) } })
  const redirect = (location: string, cookie?: string) => new Response(null, { status: 302, headers: { ...noStore, location, ...(cookie ? { 'set-cookie': cookie } : {}) } })

  function viewOf(s: Session | null): SessionView {
    if (!s) return { status: 'signedOut' }
    const flash = s.flash
    s.flash = undefined
    if (s.ctx) {
      const c = s.ctx.claims
      return { status: 'signedIn', sub: c.sub, grp: c.grp, caps: c.caps, exp: c.exp, name: s.name ?? null, groups: s.choices ?? [] }
    }
    if (s.kc && s.choices && s.choices.length > 1) return { status: 'choosingGroup', groups: s.choices }
    return flash ? { status: 'signedOut', message: flash } : { status: 'signedOut' }
  }

  /** POSTs must come from our own pages (SameSite=Lax already keeps the cookie off cross-site POSTs). */
  const sameOrigin = (req: Request) => req.headers.get('origin') === config.publicOrigin

  // ---- routes ----------------------------------------------------------------------------------
  async function login(req: Request): Promise<Response> {
    const old = find(req)
    if (old) sessions.delete(old.id) // a new sign-in never reuses a session id
    const url = new URL(req.url)
    const verifier = randomToken()
    const s = open({ pending: { state: randomToken(), verifier, nonce: randomToken(), returnTo: safeReturnPath(url.searchParams.get('returnTo')), at: deps.now() } })
    let d: Discovery
    try {
      d = await oidc()
    } catch {
      s.pending = undefined
      s.flash = 'unreachable'
      return redirect(safeReturnPath(url.searchParams.get('returnTo')), cookieFor(s))
    }
    const to = new URL(d.authorization_endpoint)
    to.search = new URLSearchParams({
      client_id: config.clientId,
      response_type: 'code',
      scope: 'openid',
      redirect_uri: callbackUrl,
      state: s.pending!.state,
      nonce: s.pending!.nonce,
      code_challenge: await sha256(verifier),
      code_challenge_method: 'S256',
    }).toString()
    return redirect(to.toString(), cookieFor(s))
  }

  async function callback(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams
    const s = find(req)
    const pending = s?.pending
    if (s) s.pending = undefined // single use
    const back = pending?.returnTo ?? DEFAULT_RETURN
    const failWith = (code: MessageCode, from: Session | null) => {
      if (from) sessions.delete(from.id)
      return redirect(back, cookieFor(open({ flash: code })))
    }
    if (!s || !pending || deps.now() - pending.at > PENDING_MS) return failWith('state', s)
    const state = q.get('state')
    if (!state || !sameText(state, pending.state)) return failWith('state', s)
    const error = q.get('error')
    if (error) return failWith(error === 'access_denied' ? 'denied' : 'failed', s)
    const code = q.get('code')
    if (!code) return failWith('failed', s)

    let signedIn: Session | null = null
    try {
      const d = await oidc()
      const { status, json: tok } = await call(d.token_endpoint, form({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl, client_id: config.clientId, client_secret: config.clientSecret, code_verifier: pending.verifier }))
      if (status !== 200 || typeof tok.access_token !== 'string' || typeof tok.refresh_token !== 'string' || typeof tok.id_token !== 'string') throw new Refused('failed')
      try {
        await verifyIdToken(tok.id_token, await keysFor(d.jwks_uri, tok.id_token), { issuer: config.issuer, clientId: config.clientId, nonce: pending.nonce, now: deps.now() })
      } catch (e) {
        if (e instanceof Down) throw e
        throw new Refused('failed')
      }
      // Signed in: a new session id (the pre-login one is dropped), holding the refresh token.
      sessions.delete(s.id)
      signedIn = open({
        kc: { refresh: tok.refresh_token, access: tok.access_token, accessExp: deps.now() + (typeof tok.expires_in === 'number' ? tok.expires_in : 60) * 1000, idToken: tok.id_token },
      })
      const groups = await loadGroups(signedIn)
      if (groups.length === 0) throw new Refused('no_group')
      signedIn.choices = groups
      if (groups.length === 1) await enterGroup(signedIn, groups[0].id)
      return redirect(back, cookieFor(signedIn))
    } catch (e) {
      const code: MessageCode = e instanceof Refused ? e.code : e instanceof Down ? 'unreachable' : 'failed'
      // Signed in to Keycloak but not usable here: end that session too, so "Sign in" asks again.
      if (signedIn) await endKeycloak(signedIn)
      if (signedIn) sessions.delete(signedIn.id)
      return failWith(code, s)
    }
  }

  async function session(req: Request): Promise<Response> {
    const s = find(req)
    if (!s) return json(200, viewOf(null))
    try {
      await freshContext(s)
    } catch (e) {
      if (e instanceof Down) return json(503, { status: 'unreachable', message: 'unreachable' } satisfies SessionView)
      sessions.delete(s.id)
      return json(200, { status: 'signedOut', message: 'ended' } satisfies SessionView, cookieFor(null))
    }
    await loadName(s)
    return json(200, viewOf(s))
  }

  async function chooseGroup(req: Request): Promise<Response> {
    if (!sameOrigin(req)) return json(403, { error: 'origin' })
    const s = find(req)
    if (!s?.kc || !s.choices) return json(401, { status: 'signedOut' })
    let body: unknown = null
    try {
      body = await req.json()
    } catch {
      /* checked below */
    }
    const id = typeof body === 'object' && body !== null ? (body as { group_id?: unknown }).group_id : undefined
    if (typeof id !== 'string' || !s.choices.some((g) => g.id === id)) return json(400, { error: 'unknown_group' })
    try {
      await enterGroup(s, id)
    } catch (e) {
      if (e instanceof Down) return json(503, { status: 'unreachable', message: 'unreachable' } satisfies SessionView)
      if (e instanceof Refused) return json(502, { error: e.code })
      sessions.delete(s.id)
      return json(200, { status: 'signedOut', message: 'ended' } satisfies SessionView, cookieFor(null))
    }
    await loadName(s)
    return json(200, viewOf(s))
  }

  /**
   * The person's classes in this group, from UMS (class names only; no people): the classes they
   * teach (teacher capacity) and the classes they are in (pupil capacity), kept apart.
   */
  async function classes(req: Request): Promise<Response> {
    const s = find(req)
    if (!s?.ctx) return json(401, { error: 'signed_out' })
    try {
      await freshContext(s)
    } catch (e) {
      return json(e instanceof Down ? 503 : 401, { error: e instanceof Down ? 'unreachable' : 'signed_out' })
    }
    const ctx = s.ctx!
    const teaches = capacityOf(ctx.claims.caps, 'teacher') !== null
    const learns = capacityOf(ctx.claims.caps, 'pupil') !== null
    if (!teaches && !learns) return json(403, { error: 'no_classes' })
    let res: { status: number; json: Record<string, unknown> }
    try {
      res = await ums('/v1/me/classes', ctx.token)
    } catch {
      return json(503, { error: 'unreachable' })
    }
    if (res.status !== 200 || !Array.isArray(res.json.classes)) return json(502, { error: 'unavailable' })
    const str = (x: unknown) => (typeof x === 'string' && x ? x : null)
    const pick = (role: 'teacher' | 'pupil') =>
      (res.json.classes as unknown[]).flatMap((c) => {
        if (typeof c !== 'object' || c === null) return []
        const o = c as Record<string, unknown>
        if (o.role !== role || !str(o.id)) return []
        const year = typeof o.year_group === 'number' ? String(o.year_group) : str(o.year_group)
        return [{ id: o.id as string, name: str(o.name) ?? str(o.code) ?? 'Class', code: str(o.code), subject: str(o.subject), yearGroup: year }]
      })
    return json(200, { classes: teaches ? pick('teacher') : [], pupilClasses: learns ? pick('pupil') : [] })
  }

  /** Ends the Keycloak session, then this one. */
  async function logout(req: Request): Promise<Response> {
    if (!sameOrigin(req)) return json(403, { error: 'origin' })
    const s = find(req)
    let redirectTo: string | null = null
    if (s?.kc) {
      const ended = await endKeycloak(s)
      if (!ended && discovery?.end_session_endpoint) {
        // Keycloak did not confirm: let the browser end it there (RP-initiated logout) on its way out.
        const u = new URL(discovery.end_session_endpoint)
        u.search = new URLSearchParams({ client_id: config.clientId, id_token_hint: s.kc.idToken, post_logout_redirect_uri: `${config.publicOrigin}/` }).toString()
        redirectTo = u.toString()
      }
    }
    if (s) sessions.delete(s.id)
    return json(200, redirectTo ? { status: 'signedOut', redirect: redirectTo } : { status: 'signedOut' }, cookieFor(null))
  }

  async function handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname
    try {
      if (req.method === 'GET' && path === '/bff/healthz') return new Response('ok\n', { headers: { 'content-type': 'text/plain' } })
      if (req.method === 'GET' && path === '/bff/login') return await login(req)
      if (req.method === 'GET' && path === '/bff/callback') return await callback(req)
      if (req.method === 'GET' && path === '/bff/session') return await session(req)
      if (req.method === 'POST' && path === '/bff/group') return await chooseGroup(req)
      if (req.method === 'GET' && path === '/bff/classes') return await classes(req)
      if (req.method === 'POST' && path === '/bff/logout') return await logout(req)
      return json(404, { error: 'not_found' })
    } catch {
      return json(500, { error: 'internal' })
    }
  }

  return { handle, sessions }
}
