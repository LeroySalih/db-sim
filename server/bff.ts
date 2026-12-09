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
import { capacityOf, schoolAdminCapFor, teacherCapFor, type Capacity } from '../src/auth/caps.ts'
import type { BffConfig } from './config.ts'
import { headerKid, TokenError, verifyContextToken, verifyIdToken, type ContextClaims, type Jwk } from './jwt.ts'
import { BadInput, TooLarge, type Scope, type WorkStore } from './store.ts'

export const COOKIE = 'dbsim_session'
/** Renew the context token when it has less than this left (the browser asks 90 s before expiry). */
export const RENEW_AHEAD_MS = 120_000
/** A sign-in started but not finished within this long is refused. */
export const PENDING_MS = 10 * 60_000
/** Sessions unused for this long are forgotten. */
export const IDLE_MS = 24 * 60 * 60_000
const DEFAULT_RETURN = '/app'
export const MAX_SESSIONS = 50_000

/**
 * UMS refusals that have their own message for the person (dino-ums docs/integration/05-errors.md).
 * Passed to the browser as they are; the browser words them (src/auth/messages.ts).
 */
export const UMS_REFUSALS = [
  'unknown_client', 'signup_required', 'account_not_active', 'app_holds_no_personal_data', 'no_school',
  'school_data_expired', 'school_agreement_required', 'app_not_enabled', 'app_access_pending', 'app_access_revoked',
] as const
export type UmsRefusal = (typeof UMS_REFUSALS)[number]

/** Plain codes for the browser, which words them (src/auth/messages.ts). */
export type MessageCode = 'denied' | 'failed' | 'state' | 'no_group' | 'ended' | 'unreachable' | UmsRefusal

/** A UMS 403's `error` as a message code: its own code when it has a message, otherwise "denied". */
export function refusalCode(error: unknown): MessageCode {
  if (error === 'not_in_group') return 'ended'
  return (UMS_REFUSALS as readonly unknown[]).includes(error) ? (error as UmsRefusal) : 'denied'
}

/** A sign-in notice from UMS (e.g. "Your teacher reset your password"). Held in memory only, never logged. */
export interface Notice {
  id: string
  text: string
}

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
  /** Unseen sign-in notices from POST /v1/context, until the person closes them. Memory only. */
  notices?: Notice[]
  /**
   * The person's pupil classes that the school's choice covers for db-sim (`licensed` true or null),
   * and whether they are a pupil whose classes are all left out. Read with the classes; ids only.
   */
  covered?: { pupilClassIds: string[]; teacherClassIds: string[]; noneCovered: boolean }
  flash?: MessageCode
}

export type SessionView =
  | { status: 'signedOut'; message?: MessageCode }
  | { status: 'unreachable'; message: 'unreachable' }
  | { status: 'choosingGroup'; groups: GroupChoice[] }
  | {
      status: 'signedIn'
      sub: string
      grp: string
      caps: ContextClaims['caps']
      exp: number
      name: string | null
      groups: GroupChoice[]
      /** The school's data agreement state from the context token. */
      data: ContextClaims['data']
      notices: Notice[]
    }

export interface BffDeps {
  config: BffConfig
  fetch: typeof fetch
  now: () => number
  /** Signed-in pupils' work (server/store.ts). Without it the /bff/work routes answer 503. */
  store?: WorkStore | null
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
    if (status === 401) throw new Ended()
    // Suspended, removed from the group, app switched off, agreement ended...: each has its message.
    if (status === 403 || status === 409) throw new Refused(refusalCode(json.error))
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
    if (s.ctx?.claims.sub !== claims.sub) {
      s.name = undefined
      s.covered = undefined
    }
    s.ctx = { token, claims }
    const fresh = noticesOf(json.notices)
    if (fresh.length) {
      const have = new Set((s.notices ?? []).map((n) => n.id))
      s.notices = [...(s.notices ?? []), ...fresh.filter((n) => !have.has(n.id))].slice(0, 20)
    }
  }

  /** `notices` from POST /v1/context: id and text only (kind and dates are not needed). */
  function noticesOf(x: unknown): Notice[] {
    if (!Array.isArray(x)) return []
    return x.flatMap((n): Notice[] => {
      if (typeof n !== 'object' || n === null) return []
      const o = n as Record<string, unknown>
      return typeof o.id === 'string' && o.id && o.id.length <= 64 && typeof o.text === 'string' && o.text.trim()
        ? [{ id: o.id, text: o.text.trim().slice(0, 500) }]
        : []
    })
  }

  /** Renews the context token when it is close to expiry. */
  async function freshContext(s: Session): Promise<void> {
    if (!s.ctx) return
    if (s.ctx.claims.exp * 1000 - deps.now() > RENEW_AHEAD_MS) return
    await enterGroup(s, s.ctx.claims.grp)
  }

  async function loadGroups(s: Session): Promise<GroupChoice[]> {
    const { status, json } = await ums('/v1/me/groups', await keycloakAccess(s))
    if (status === 401) throw new Ended()
    if (status === 403) throw new Refused(refusalCode(json.error))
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
      return { status: 'signedIn', sub: c.sub, grp: c.grp, caps: c.caps, exp: c.exp, name: s.name ?? null, groups: s.choices ?? [], data: c.data, notices: s.notices ?? [] }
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
      // "Sign in with pupil card": Keycloak shows the school code + pupil ID + PIN form.
      ...(url.searchParams.get('card') === '1' ? { pupil_login: 'pin', prompt: 'login' } : {}),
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
      if (groups.length === 0) throw new Refused('no_school')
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
      return await endWith(s, e)
    }
    await loadName(s)
    return json(200, viewOf(s))
  }

  /**
   * Renewal failed: the session ends. A UMS refusal (403) keeps its own message, and ends the
   * Keycloak session too, so "Sign in" asks again instead of going straight back to the refusal.
   */
  async function endWith(s: Session, e: unknown): Promise<Response> {
    const message: MessageCode = e instanceof Refused ? e.code : 'ended'
    if (e instanceof Refused) await endKeycloak(s)
    sessions.delete(s.id)
    return json(200, { status: 'signedOut', message } satisfies SessionView, cookieFor(null))
  }

  /** The person closed the sign-in notices: forget them here and tell UMS they were seen. */
  async function noticesSeen(req: Request): Promise<Response> {
    if (!sameOrigin(req)) return json(403, { error: 'origin' })
    const s = find(req)
    if (!s?.kc || !s.ctx) return json(401, { error: 'signed_out' })
    let body: unknown = null
    try {
      body = await req.json()
    } catch {
      /* checked below */
    }
    const raw = typeof body === 'object' && body !== null ? (body as { ids?: unknown }).ids : undefined
    const held = new Set((s.notices ?? []).map((n) => n.id))
    const ids = Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string' && held.has(x)))] : []
    if (!ids.length) return json(400, { error: 'bad_request' })
    s.notices = (s.notices ?? []).filter((n) => !ids.includes(n.id))
    try {
      const { status } = await ums('/v1/me/notices/seen', await keycloakAccess(s), { ids })
      return json(200, { marked: status === 200 })
    } catch {
      // Shown once here either way; UMS will list them again at the next sign-in.
      return json(200, { marked: false })
    }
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
      if (e instanceof Down) return json(503, { error: 'unreachable' })
      await endWith(s, e)
      return json(401, { error: 'signed_out' }, cookieFor(null))
    }
    const ctx = s.ctx!
    const teaches = capacityOf(ctx.claims.caps, 'teacher') !== null
    const learns = capacityOf(ctx.claims.caps, 'pupil') !== null
    if (!teaches && !learns) return json(403, { error: 'no_classes' })
    let all: Record<string, unknown>[]
    try {
      all = await readClasses(s)
    } catch (e) {
      return json(e instanceof Down ? 503 : 502, { error: e instanceof Down ? 'unreachable' : 'unavailable' })
    }
    const str = (x: unknown) => (typeof x === 'string' && x ? x : null)
    const pick = (role: 'teacher' | 'pupil') =>
      all.flatMap((o) => {
        if (o.role !== role || !covered(o)) return []
        const year = typeof o.year_group === 'number' ? String(o.year_group) : str(o.year_group)
        return [{ id: o.id as string, name: str(o.name) ?? str(o.code) ?? 'Class', code: str(o.code), subject: str(o.subject), yearGroup: year }]
      })
    return json(200, { classes: teaches ? pick('teacher') : [], pupilClasses: learns ? pick('pupil') : [], notCovered: s.covered!.noneCovered })
  }

  /** The school's choice for db-sim: licensed false = not covered (left out); true or null = covered. */
  const covered = (o: Record<string, unknown>) => o.licensed !== false

  /**
   * GET /v1/me/classes for this person, and which of their classes the school covers for db-sim
   * (kept in the session as ids only, read again with every call). Down when UMS can't be reached.
   */
  async function readClasses(s: Session): Promise<Record<string, unknown>[]> {
    const res = await ums('/v1/me/classes', s.ctx!.token)
    if (res.status !== 200 || !Array.isArray(res.json.classes)) throw new Refused('failed')
    const all = (res.json.classes as unknown[]).filter(
      (c): c is Record<string, unknown> => typeof c === 'object' && c !== null && typeof (c as Record<string, unknown>).id === 'string' && !!(c as Record<string, unknown>).id,
    )
    const ofRole = (r: string) => all.filter((o) => o.role === r)
    const pupilAll = ofRole('pupil')
    const learns = capacityOf(s.ctx!.claims.caps, 'pupil') !== null
    s.covered = {
      pupilClassIds: pupilAll.filter(covered).map((o) => o.id as string),
      teacherClassIds: ofRole('teacher').filter(covered).map((o) => o.id as string),
      noneCovered: learns && pupilAll.length > 0 && !pupilAll.some(covered),
    }
    return all
  }

  // ---- signed-in work (server/store.ts) ----------------------------------------------------------

  /** The ids the person's work is filed under: person, group, school and covered pupil classes. */
  function scopeOf(s: Session): Scope {
    const c = s.ctx!.claims
    const pupil = capacityOf(c.caps, 'pupil')
    const withSchool = c.caps.find((x): x is Extract<Capacity, { school: string }> => 'school' in x)
    return { personId: c.sub, groupId: c.grp, schoolId: pupil?.school ?? withSchool?.school ?? null, classIds: s.covered?.pupilClassIds ?? [] }
  }

  /** A signed-in session with a fresh context token, or the response to send instead. */
  async function signedIn(req: Request, write: boolean): Promise<Session | Response> {
    if (!deps.store) return json(503, { error: 'unavailable' })
    if (write && !sameOrigin(req)) return json(403, { error: 'origin' })
    const s = find(req)
    if (!s?.ctx) return json(401, { error: 'signed_out' })
    try {
      await freshContext(s)
      if (s.covered === undefined && capacityOf(s.ctx.claims.caps, 'pupil')) await readClasses(s)
    } catch (e) {
      if (e instanceof Down) return json(503, { error: 'unreachable' })
      if (e instanceof Refused && e.code === 'failed') return json(502, { error: 'unavailable' })
      await endWith(s, e)
      return json(401, { error: 'signed_out' }, cookieFor(null))
    }
    if (write) {
      // The school's agreement has ended: one check here refuses every write (reads and exports still work).
      if (s.ctx.claims.data === 'read_only') return json(403, { error: 'school_read_only' })
      // A pupil whose classes the school has all left out of db-sim.
      if (s.covered?.noneCovered) return json(403, { error: 'class_not_covered' })
    }
    return s
  }

  async function work(req: Request, path: string): Promise<Response> {
    const store = deps.store
    const write = req.method !== 'GET'
    const s = await signedIn(req, write)
    if (s instanceof Response) return s
    const scope = scopeOf(s)
    try {
      if (req.method === 'GET' && path === '/bff/work') return json(200, { work: store!.load(scope.personId) })
      if (req.method === 'DELETE' && path === '/bff/work') {
        store!.clearAll(scope)
        return json(200, { ok: true })
      }
      if (req.method === 'PUT' && path === '/bff/work/meta') {
        store!.saveMeta(scope, await req.text())
        return json(200, { ok: true })
      }
      const m = /^\/bff\/work\/tasks\/([^/]+)$/.exec(path)
      if (m) {
        const id = decodeURIComponent(m[1])
        if (req.method === 'PUT') store!.saveTask(scope, id, await req.text())
        else if (req.method === 'DELETE') store!.clearTask(scope, id)
        else return json(405, { error: 'method' })
        return json(200, { ok: true })
      }
      return json(404, { error: 'not_found' })
    } catch (e) {
      if (e instanceof TooLarge) return json(413, { error: 'too_large' })
      if (e instanceof BadInput || e instanceof SyntaxError || e instanceof URIError) return json(400, { error: 'bad_request' })
      throw e
    }
  }

  /**
   * Exports of db-sim's own work, keyed on UMS ids (no names): a pupil's own (no parameters), a
   * teacher's class (`?class=<id>`), or a school admin's whole school (`?school=<id>`). One capacity
   * decides each, and every export is audited (ids and counts only). They work when read-only too.
   */
  async function exportWork(req: Request): Promise<Response> {
    const s = await signedIn(req, false)
    if (s instanceof Response) return s
    const store = deps.store!
    const c = s.ctx!.claims
    const q = new URL(req.url).searchParams
    const classId = q.get('class')
    const schoolId = q.get('school')
    let capacity: string
    let people
    let target: string
    if (classId) {
      const cap = c.caps.find((x) => x.r === 'teacher' && (x.classes === '*' ? x.school === (schoolId ?? x.school) : x.classes.includes(classId)))
      const school = schoolId ?? (cap && 'school' in cap ? cap.school : null)
      const teacher = school ? teacherCapFor(c.caps, { id: classId, school }) : null
      if (!teacher) return json(403, { error: 'forbidden' })
      if (s.covered === undefined) {
        try {
          await readClasses(s)
        } catch {
          return json(503, { error: 'unreachable' })
        }
      }
      if (!s.covered!.teacherClassIds.includes(classId)) return json(403, { error: 'class_not_covered' })
      capacity = `teacher:class:${classId}`
      target = `class:${classId}`
      people = store.workOfClass(c.grp, teacher.school, classId)
    } else if (schoolId) {
      if (!schoolAdminCapFor(c.caps, schoolId)) return json(403, { error: 'forbidden' })
      capacity = `school_admin:school:${schoolId}`
      target = `school:${schoolId}`
      people = store.workOfSchool(c.grp, schoolId)
    } else {
      const own = store.load(c.sub)
      capacity = `self:person:${c.sub}`
      target = `person:${c.sub}`
      people = own ? [{ personId: c.sub, classIds: s.covered?.pupilClassIds ?? [], ...own }] : []
    }
    store.audit(c.sub, capacity, 'export', target, people.length)
    const body = JSON.stringify({ app: 'database-practice', kind: 'export', scope: target, groupId: c.grp, exportedAt: new Date(deps.now()).toISOString(), people }, null, 2)
    return new Response(body, {
      status: 200,
      headers: { ...noStore, 'content-type': 'application/json', 'content-disposition': `attachment; filename="database-practice-${target.replace(/[^A-Za-z0-9-]/g, '-')}.json"` },
    })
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
      if (req.method === 'POST' && path === '/bff/notices/seen') return await noticesSeen(req)
      if (path === '/bff/work' || path.startsWith('/bff/work/')) return await work(req, path)
      if (req.method === 'GET' && path === '/bff/export') return await exportWork(req)
      return json(404, { error: 'not_found' })
    } catch {
      return json(500, { error: 'internal' })
    }
  }

  return { handle, sessions }
}
