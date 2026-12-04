import { beforeEach, describe, expect, it } from 'vitest'
import { createBff, RENEW_AHEAD_MS, safeReturnPath } from '../../server/bff'
import { readConfig } from '../../server/config'
import { CONFIG, ISSUER, makeFakeIdp, SITE, UMS, type FakeIdp } from './fakeIdp'

let now = Date.UTC(2026, 11, 3, 9, 0, 0)
let idp: FakeIdp
let bff: ReturnType<typeof createBff>
let cookie = ''

beforeEach(async () => {
  now = Date.UTC(2026, 11, 3, 9, 0, 0)
  idp = await makeFakeIdp(() => now)
  bff = createBff({ config: CONFIG, fetch: idp.fetch, now: () => now })
  cookie = ''
})

/** A browser: keeps the session cookie, sends our Origin on POSTs. */
async function req(path: string, init: RequestInit & { origin?: string | null } = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (cookie) headers.set('cookie', cookie)
  const method = init.method ?? 'GET'
  if (method === 'POST' && init.origin !== null) headers.set('origin', init.origin ?? SITE)
  const res = await bff.handle(new Request(`${SITE}${path}`, { ...init, method, headers }))
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';')
    cookie = /Max-Age=0/.test(c) ? '' : pair
  }
  return res
}
const view = async (path = '/bff/session') => (await (await req(path)).json()) as Record<string, unknown>

/** Login, then Keycloak sends the browser back with a code. Returns the callback response. */
async function signIn(returnTo = '/app', o: { state?: string; code?: string } = {}) {
  const start = await req(`/bff/login?returnTo=${encodeURIComponent(returnTo)}`)
  const at = new URL(start.headers.get('location')!)
  idp.state.nonce = at.searchParams.get('nonce')
  idp.state.codeChallenge = at.searchParams.get('code_challenge')
  return req(`/bff/callback?${new URLSearchParams({ code: o.code ?? 'good-code', state: o.state ?? at.searchParams.get('state')! })}`)
}

const allText = async (r: Response) => JSON.stringify([...r.headers]) + (await r.clone().text())

describe('sign-in server: login', () => {
  it('sends the browser to Keycloak with code + PKCE S256, state, nonce and scope openid', async () => {
    const r = await req('/bff/login?returnTo=/lessons')
    expect(r.status).toBe(302)
    const u = new URL(r.headers.get('location')!)
    expect(`${u.origin}${u.pathname}`).toBe(`${ISSUER}/protocol/openid-connect/auth`)
    const q = u.searchParams
    expect(q.get('client_id')).toBe('db-sim')
    expect(q.get('response_type')).toBe('code')
    expect(q.get('scope')).toBe('openid')
    expect(q.get('redirect_uri')).toBe(`${SITE}/bff/callback`)
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(q.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(q.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(r.headers.get('location')).not.toContain('test-secret')
    expect(r.headers.getSetCookie()[0]).toMatch(/^dbsim_session=[\w-]+; Path=\/bff; HttpOnly; SameSite=Lax; Secure$/)
  })

  it('one group: signed in with the verified context token; the browser sees sub, grp, caps and the name from UMS', async () => {
    const cb = await signIn('/lessons')
    expect(cb.status).toBe(302)
    expect(cb.headers.get('location')).toBe('/lessons')
    const v = await view()
    expect(v).toMatchObject({ status: 'signedIn', sub: 'person-1', grp: 'grp-1', caps: [{ r: 'pupil', school: 'sch-1', classes: ['cls-10A'] }], name: 'Sara Ahmed' })
    expect(v.exp).toBe(Math.floor(now / 1000) + 900)
    // The context request carried the Keycloak access token and the group.
    const ctx = idp.calls.find((c) => c.url === `${UMS}/v1/context`)!
    expect(ctx.auth).toMatch(/^Bearer kc-access-/)
    expect(JSON.parse(ctx.body)).toEqual({ group_id: 'grp-1' })
  })

  it('the session id changes at sign-in (no fixation)', async () => {
    await req('/bff/login')
    const before = cookie
    const at = new URL((await req('/bff/login')).headers.get('location')!)
    const second = cookie
    expect(second).not.toBe(before)
    idp.state.nonce = at.searchParams.get('nonce')
    idp.state.codeChallenge = at.searchParams.get('code_challenge')
    await req(`/bff/callback?code=good-code&state=${at.searchParams.get('state')}`)
    expect(cookie).not.toBe(second)
    expect(cookie).not.toBe('')
  })

  it('never gives the browser a token, the refresh token or the client secret', async () => {
    const cb = await signIn()
    const s = await req('/bff/session')
    for (const t of [await allText(cb), await allText(s)]) {
      expect(t).not.toMatch(/kc-refresh|kc-access|test-secret|eyJ/)
    }
  })

  it('several groups: the person picks one, then gets that group\'s person and capacities', async () => {
    idp.state.persons.push({ personId: 'person-2', groupId: 'grp-2', groupName: 'Al Noor', caps: [{ r: 'teacher', school: 'sch-2', classes: ['cls-7A'] }], given: 'Sara', family: 'Ahmed' })
    await signIn()
    expect(idp.calls.some((c) => c.url === `${UMS}/v1/context`)).toBe(false)
    const v = await view()
    expect(v).toEqual({ status: 'choosingGroup', groups: [{ id: 'grp-1', name: 'Westfield School', schools: ['Westfield School'] }, { id: 'grp-2', name: 'Al Noor', schools: ['Al Noor'] }] })
    const bad = await req('/bff/group', { method: 'POST', body: JSON.stringify({ group_id: 'grp-elsewhere' }) })
    expect(bad.status).toBe(400)
    const r = await req('/bff/group', { method: 'POST', body: JSON.stringify({ group_id: 'grp-2' }) })
    expect(await r.json()).toMatchObject({ status: 'signedIn', sub: 'person-2', grp: 'grp-2', caps: [{ r: 'teacher', school: 'sch-2', classes: ['cls-7A'] }] })
    // And back: switching is a new context token, not a new Keycloak sign-in.
    const kcTokenCalls = idp.calls.filter((c) => c.url.endsWith('/token')).length
    const back = await req('/bff/group', { method: 'POST', body: JSON.stringify({ group_id: 'grp-1' }) })
    expect(await back.json()).toMatchObject({ sub: 'person-1', grp: 'grp-1' })
    expect(idp.calls.filter((c) => c.url.endsWith('/token')).length).toBe(kcTokenCalls)
  })

  it('refuses a wrong state, a reused callback and a stale sign-in', async () => {
    const r = await signIn('/app', { state: 'not-the-state' })
    expect(r.headers.get('location')).toBe('/app')
    expect(await view()).toEqual({ status: 'signedOut', message: 'state' })
    expect(idp.calls.some((c) => c.url.endsWith('/token'))).toBe(false)

    const at = new URL((await req('/bff/login')).headers.get('location')!)
    now += 11 * 60_000
    await req(`/bff/callback?code=good-code&state=${at.searchParams.get('state')}`)
    expect(await view()).toEqual({ status: 'signedOut', message: 'state' })
  })

  it('reports a cancelled sign-in and a failed code exchange', async () => {
    const at = new URL((await req('/bff/login')).headers.get('location')!)
    await req(`/bff/callback?error=access_denied&state=${at.searchParams.get('state')}`)
    expect(await view()).toEqual({ status: 'signedOut', message: 'denied' })
    await signIn('/app', { code: 'bad-code' })
    expect(await view()).toEqual({ status: 'signedOut', message: 'failed' })
  })

  it('refuses an ID token with the wrong nonce or audience', async () => {
    idp.state.idTokenClaims = { nonce: 'someone-elses' }
    await signIn()
    expect(await view()).toEqual({ status: 'signedOut', message: 'failed' })
    idp.state.idTokenClaims = { aud: 'dino' }
    await signIn()
    expect(await view()).toEqual({ status: 'signedOut', message: 'failed' })
  })

  it('refuses a context token that fails verification (here: audience dino), and ends the Keycloak session', async () => {
    idp.state.contextClaims = { aud: 'dino' }
    await signIn()
    expect(await view()).toEqual({ status: 'signedOut', message: 'failed' })
    expect(idp.state.keycloakSessionEnded).toBe(true)
  })

  it('UMS has no account, or no group, for this login', async () => {
    idp.state.meGroupsStatus = 403
    idp.state.meGroupsError = 'no_account'
    await signIn()
    expect(await view()).toEqual({ status: 'signedOut', message: 'no_account' })
    idp.state.meGroupsStatus = 200
    idp.state.keycloakSessionEnded = false
    idp.state.persons = []
    await signIn()
    expect(await view()).toEqual({ status: 'signedOut', message: 'no_group' })
  })

  it('Keycloak unreachable at login: back to the page, signed out, "unreachable"', async () => {
    idp.state.keycloakDown = true
    const r = await req('/bff/login?returnTo=/app')
    expect(r.headers.get('location')).toBe('/app')
    expect(await view()).toEqual({ status: 'signedOut', message: 'unreachable' })
  })
})

describe('sign-in server: renewing the context token', () => {
  it('renews before expiry with the (rotated) Keycloak refresh token and POST /v1/context', async () => {
    await signIn()
    const first = (await view()).exp as number
    now += 900_000 - RENEW_AHEAD_MS + 1_000 // inside the renewal window, not yet expired
    const v = await view()
    expect(v.status).toBe('signedIn')
    expect(v.exp as number).toBeGreaterThan(first)
    const refresh = idp.calls.filter((c) => c.url.endsWith('/token') && new URLSearchParams(c.body).get('grant_type') === 'refresh_token')
    expect(refresh).toHaveLength(1)
    expect(new URLSearchParams(refresh[0].body).get('client_secret')).toBe('test-secret')
    // Again later: the rotated refresh token is the one sent.
    now += 900_000 - RENEW_AHEAD_MS + 1_000
    expect((await view()).status).toBe('signedIn')
    const sent = idp.calls.filter((c) => c.url.endsWith('/token') && new URLSearchParams(c.body).get('grant_type') === 'refresh_token').map((c) => new URLSearchParams(c.body).get('refresh_token'))
    expect(sent).toEqual(['kc-refresh-1', 'kc-refresh-2'])
  })

  it('does not renew while the token has time left', async () => {
    await signIn()
    const n = idp.calls.length
    now += 60_000
    await view()
    expect(idp.calls.slice(n).some((c) => c.url.endsWith('/token') || c.url.endsWith('/v1/context'))).toBe(false)
  })

  it('Keycloak session over: the app session ends too', async () => {
    await signIn()
    idp.state.keycloakSessionEnded = true
    now += 900_000
    expect(await view()).toEqual({ status: 'signedOut', message: 'ended' })
    expect(cookie).toBe('')
  })

  it('removed from the group (UMS 403 on renewal): signed out', async () => {
    await signIn()
    idp.state.contextStatus = 403
    now += 900_000
    expect(await view()).toEqual({ status: 'signedOut', message: 'ended' })
  })

  it('UMS down at renewal: 503 "unreachable" and the session is kept for later', async () => {
    await signIn()
    idp.state.umsDown = true
    now += 900_000
    const r = await req('/bff/session')
    expect(r.status).toBe(503)
    expect(await r.json()).toEqual({ status: 'unreachable', message: 'unreachable' })
    idp.state.umsDown = false
    expect((await view()).status).toBe('signedIn')
  })
})

describe('sign-in server: classes and capacities', () => {
  it('teachers get the classes they teach; pupils the classes they are in; each from its own capacity', async () => {
    await signIn() // a pupil
    expect(await (await req('/bff/classes')).json()).toEqual({ classes: [], pupilClasses: [{ id: 'cls-9B', name: '9B', code: '9B', subject: null, yearGroup: '9' }] })
    idp.state.persons = [{ personId: 'person-9', groupId: 'grp-1', groupName: 'Westfield', caps: [{ r: 'teacher', school: 'sch-1', classes: ['cls-10A'] }], given: 'Noor', family: 'K' }]
    await signIn()
    const r = await req('/bff/classes')
    expect(await r.json()).toEqual({ classes: [{ id: 'cls-10A', name: '10A ICT', code: '10A', subject: 'ICT', yearGroup: '10' }], pupilClasses: [] })
  })

  it('a school_admin capacity is neither a teacher nor a pupil capacity', async () => {
    idp.state.persons = [{ personId: 'p', groupId: 'grp-1', groupName: 'W', caps: [{ r: 'school_admin', school: 'sch-1' }], given: 'A', family: 'B' }]
    await signIn()
    expect((await req('/bff/classes')).status).toBe(403)
  })
})

describe('sign-in server: sign-out', () => {
  it('ends the Keycloak session (end_session_endpoint) first, then the app session', async () => {
    await signIn()
    const r = await req('/bff/logout', { method: 'POST' })
    expect(await r.json()).toEqual({ status: 'signedOut' })
    const end = idp.calls.find((c) => c.url === `${ISSUER}/protocol/openid-connect/logout`)!
    expect(new URLSearchParams(end.body).get('refresh_token')).toBe('kc-refresh-1')
    expect(idp.state.keycloakSessionEnded).toBe(true)
    expect(cookie).toBe('')
    expect(bff.sessions.size).toBe(0)
  })

  it('when Keycloak cannot confirm, the browser is sent to the end-session page on its way out', async () => {
    await signIn()
    idp.state.refreshTokens.clear() // Keycloak refuses the back-channel call
    const body = (await (await req('/bff/logout', { method: 'POST' })).json()) as { redirect: string }
    const u = new URL(body.redirect)
    expect(`${u.origin}${u.pathname}`).toBe(`${ISSUER}/protocol/openid-connect/logout`)
    expect(u.searchParams.get('post_logout_redirect_uri')).toBe(`${SITE}/`)
    expect(u.searchParams.get('id_token_hint')).toBeTruthy()
    expect(bff.sessions.size).toBe(0)
  })

  it('POSTs from another origin are refused', async () => {
    await signIn()
    expect((await req('/bff/logout', { method: 'POST', origin: 'https://evil.test' })).status).toBe(403)
    expect((await req('/bff/logout', { method: 'POST', origin: null })).status).toBe(403)
    expect((await req('/bff/group', { method: 'POST', origin: 'https://evil.test', body: '{"group_id":"grp-1"}' })).status).toBe(403)
    expect((await view()).status).toBe('signedIn')
  })
})

describe('sign-in server: settings and return paths', () => {
  it('is off unless AUTH_PROVIDER=ums, and needs the secret and the site origin', () => {
    expect(readConfig({})).toEqual({ on: false })
    expect(readConfig({ AUTH_PROVIDER: 'dino' })).toEqual({ on: false })
    expect(readConfig({ AUTH_PROVIDER: 'ums', PUBLIC_ORIGIN: SITE })).toEqual({ on: true, error: 'DB_SIM_OIDC_SECRET is not set' })
    expect(readConfig({ AUTH_PROVIDER: 'ums', DB_SIM_OIDC_SECRET: 's' })).toEqual({ on: true, error: 'PUBLIC_ORIGIN is not set' })
    expect(readConfig({ AUTH_PROVIDER: 'ums', DB_SIM_OIDC_SECRET: 's', PUBLIC_ORIGIN: 'http://db-sim.example' })).toEqual({ on: true, error: 'PUBLIC_ORIGIN must be https' })
    expect(readConfig({ AUTH_PROVIDER: 'UMS', DB_SIM_OIDC_SECRET: 's', PUBLIC_ORIGIN: 'https://db-sim.mr-salih.org/' })).toEqual({
      on: true,
      config: { publicOrigin: 'https://db-sim.mr-salih.org', issuer: 'https://auth.mr-salih.org/realms/mrsalih', clientId: 'db-sim', clientSecret: 's', umsOrigin: 'https://ums.mr-salih.org', audience: 'db-sim' },
    })
  })
  it('only same-site paths are returned to', () => {
    expect(safeReturnPath('/lessons?x=1')).toBe('/lessons?x=1')
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil', '/bff/logout', '/auth/callback', null, '']) expect(safeReturnPath(bad)).toBe('/app')
  })
})
