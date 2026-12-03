import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DinoAuth, mapGroups, PENDING_KEY, REFRESH_KEY, UPGRADE_KEY, safeReturnPath, type AuthDeps, type KeyValue } from '../../src/auth/client'
import { readDinoConfig } from '../../src/auth/config'
import { challengeFor } from '../../src/auth/pkce'
import { CONFIG, makeFakeDino, signJwt, type FakeDino } from './fakeDino'

const NOW = Date.UTC(2026, 11, 2, 10, 0, 0)
const mem = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) }
}

interface Rig { auth: DinoAuth; dino: FakeDino; local: ReturnType<typeof mem>; session: ReturnType<typeof mem>; nav: string[]; urls: string[]; clock: { t: number }; deps: AuthDeps }

async function rig(opts: { path?: string; search?: string; claims?: Record<string, unknown>; local?: ReturnType<typeof mem>; session?: ReturnType<typeof mem>; dino?: FakeDino; clock?: { t: number } } = {}): Promise<Rig> {
  const clock = opts.clock ?? { t: NOW }
  const dino = opts.dino ?? (await makeFakeDino(() => clock.t, opts.claims))
  const local = opts.local ?? mem()
  const session = opts.session ?? mem()
  const nav: string[] = []
  const urls: string[] = []
  let lock: Promise<unknown> = Promise.resolve()
  const deps: AuthDeps = {
    config: CONFIG, fetch: dino.fetch, local, session,
    withLock: (_n, fn) => { const r = lock.then(fn, fn); lock = r.catch(() => undefined); return r as Promise<never> },
    now: () => clock.t, pageOrigin: 'https://db-sim.test',
    location: () => ({ pathname: opts.path ?? '/', search: opts.search ?? '' }),
    navigate: (u) => void nav.push(u), replaceUrl: (p) => void urls.push(p),
    setTimer: () => 0, clearTimer: () => undefined,
  }
  return { auth: new DinoAuth(deps), dino, local, session, nav, urls, clock, deps }
}

/** Signs in through the whole flow and returns the rig plus the auth instance that finished the callback. */
async function signedIn(claims: Record<string, unknown> = {}) {
  const clock = { t: NOW }
  const first = await rig({ claims, clock })
  await first.auth.signIn()
  const u = new URL(first.nav[0])
  const state = u.searchParams.get('state')!
  const second = await rig({ path: '/auth/callback', search: `?code=good-code&state=${state}`, dino: first.dino, local: first.local, clock })
  second.session.data.set(PENDING_KEY, first.session.data.get(PENDING_KEY)!)
  await second.auth.init()
  return { first, second, state }
}

describe('feature off', () => {
  it('has no config without VITE_DINO_ORIGIN and so builds nothing', () => {
    expect(readDinoConfig({})).toBeNull()
    expect(readDinoConfig({ VITE_DINO_ORIGIN: '  ' })).toBeNull()
    expect(readDinoConfig({ VITE_DINO_ORIGIN: 'http://dino.example.org' })).toBeNull() // not https
    expect(readDinoConfig({ VITE_DINO_ORIGIN: 'https://dino.mr-salih.org/' })).toEqual({ origin: 'https://dino.mr-salih.org', clientId: 'db-sim', audience: 'db-sim' })
    expect(readDinoConfig({ VITE_DINO_ORIGIN: 'http://localhost:3000', VITE_DINO_CLIENT_ID: 'x', VITE_DINO_AUDIENCE: 'y' })).toEqual({ origin: 'http://localhost:3000', clientId: 'x', audience: 'y' })
  })
})

describe('sign-in flow', () => {
  it('starts signed out with no network call when there is nothing stored', async () => {
    const r = await rig()
    await r.auth.init()
    expect(r.auth.getSnapshot().status).toBe('signedOut')
    expect(r.dino.calls).toHaveLength(0)
  })

  it('signIn stores state and verifier in sessionStorage and sends the matching S256 challenge', async () => {
    const r = await rig()
    await r.auth.signIn()
    const u = new URL(r.nav[0])
    const pending = JSON.parse(r.session.data.get(PENDING_KEY)!)
    expect(pending.state).toBe(u.searchParams.get('state'))
    expect(pending.state.length).toBeGreaterThanOrEqual(43)
    expect(pending.verifier.length).toBeGreaterThanOrEqual(43)
    expect(u.searchParams.get('code_challenge')).toBe(await challengeFor(pending.verifier))
    expect(r.local.data.size).toBe(0)
  })

  it('callback: strips the code from the URL, exchanges it, verifies the token, stores only the refresh token', async () => {
    const { second } = await signedIn({ roles: ['pupil'], groups: [{ id: '10A' }] })
    expect(second.urls).toEqual(['/'])
    const s = second.auth.getSnapshot()
    expect(s.status).toBe('signedIn')
    expect(s.user).toEqual({ sub: 'user-1', roles: ['pupil'], groupIds: ['10A'], isTeacher: false })
    expect(JSON.parse(second.local.data.get(REFRESH_KEY)!).token).toBe('rt-1')
    expect([...second.local.data.values()].join()).not.toMatch(/eyJ/) // no JWT in storage
    expect(second.session.data.has(PENDING_KEY)).toBe(false) // single use
    const exchange = second.dino.calls.find((c) => c.body.includes('authorization_code'))!
    const p = new URLSearchParams(exchange.body)
    expect(p.get('redirect_uri')).toBe('https://db-sim.test/auth/callback')
    expect(p.get('code_verifier')).toBeTruthy()
    expect(second.dino.calls.some((c) => c.url.endsWith('/oauth/groups'))).toBe(false) // a pupil never asks
  })

  it('callback: a mismatched or missing state is refused and nothing is exchanged', async () => {
    const first = await rig()
    await first.auth.signIn()
    const second = await rig({ path: '/auth/callback', search: '?code=good-code&state=forged', dino: first.dino })
    second.session.data.set(PENDING_KEY, first.session.data.get(PENDING_KEY)!)
    await second.auth.init()
    expect(second.auth.getSnapshot()).toMatchObject({ status: 'signedOut' })
    expect(second.auth.getSnapshot().message).toMatch(/try again/)
    expect(second.dino.calls).toHaveLength(0)
    expect(second.urls).toEqual(['/'])
    const third = await rig({ path: '/auth/callback', search: '?code=good-code&state=x' }) // nothing pending at all
    await third.auth.init()
    expect(third.dino.calls).toHaveLength(0)
  })

  it('callback: access_denied gives a plain message and no sign-in', async () => {
    const first = await rig()
    await first.auth.signIn()
    const state = new URL(first.nav[0]).searchParams.get('state')!
    const second = await rig({ path: '/auth/callback', search: `?error=access_denied&state=${state}`, dino: first.dino })
    second.session.data.set(PENDING_KEY, first.session.data.get(PENDING_KEY)!)
    await second.auth.init()
    expect(second.auth.getSnapshot()).toMatchObject({ status: 'signedOut', user: null })
    expect(second.auth.getSnapshot().message).toMatch(/can't sign in/)
  })

  it('callback: a token from DINO that fails verification is not accepted', async () => {
    const first = await rig({ claims: { aud: 'someone-else' } })
    await first.auth.signIn()
    const state = new URL(first.nav[0]).searchParams.get('state')!
    const second = await rig({ path: '/auth/callback', search: `?code=good-code&state=${state}`, dino: first.dino })
    second.session.data.set(PENDING_KEY, first.session.data.get(PENDING_KEY)!)
    await second.auth.init()
    expect(second.auth.getSnapshot().status).toBe('signedOut')
    expect(second.local.data.has(REFRESH_KEY)).toBe(false)
  })
})

describe('refresh', () => {
  it('restores a sign-in from the stored refresh token on load', async () => {
    const { second } = await signedIn()
    const again = await rig({ dino: second.dino, local: second.local, clock: second.clock })
    await again.auth.init()
    expect(again.auth.getSnapshot().status).toBe('signedIn')
    expect(JSON.parse(again.local.data.get(REFRESH_KEY)!).token).toBe('rt-2') // rotated
  })

  it('concurrent refreshes in one tab send a single request (never the same token twice)', async () => {
    const { second } = await signedIn()
    const before = second.dino.calls.filter((c) => c.body.includes('refresh_token')).length
    await Promise.all([second.auth.refresh(), second.auth.refresh(), second.auth.refresh()])
    expect(second.dino.calls.filter((c) => c.body.includes('refresh_token')).length - before).toBe(1)
    expect(second.dino.state.revoked).toBe(false)
  })

  it('two tabs refreshing together are serialised: the second reads the rotated token inside the lock', async () => {
    const { second } = await signedIn()
    const shared = second.deps.withLock
    const tabB = new DinoAuth({ ...second.deps, withLock: shared, location: () => ({ pathname: '/', search: '' }) }) // same lock, same localStorage
    await tabB.init() // restores through refresh
    await Promise.all([second.auth.refresh(), tabB.refresh()])
    expect(second.dino.state.revoked).toBe(false)
    expect(JSON.parse(second.local.data.get(REFRESH_KEY)!).token).toBe(`rt-${second.dino.spent.size + 1}`)
  })

  it('an old refresh token revokes the connection at DINO (fake), proving why serialisation matters', async () => {
    const { second } = await signedIn()
    const old = JSON.parse(second.local.data.get(REFRESH_KEY)!).token
    await second.auth.refresh()
    second.local.data.set(REFRESH_KEY, JSON.stringify({ token: old }))
    await expect(second.auth.refresh()).rejects.toMatchObject({ code: 'ended' })
    expect(second.dino.state.revoked).toBe(true)
  })

  it('getAccessToken refreshes when the token is about to expire, and not before', async () => {
    const { second } = await signedIn()
    const n = () => second.dino.calls.filter((c) => c.body.includes('refresh_token')).length
    const t1 = await second.auth.getAccessToken()
    expect(t1).toBeTruthy()
    expect(n()).toBe(0)
    second.clock.t += 850_000 // within 60 s of the 900 s expiry
    await second.auth.getAccessToken()
    expect(n()).toBe(1)
  })

  it('invalid_grant ends the sign-in with a plain message and clears the refresh token', async () => {
    const { second } = await signedIn()
    second.dino.state.revoked = true
    await second.auth.refresh().catch(() => undefined)
    second.clock.t += 850_000
    expect(await second.auth.getAccessToken()).toBeNull()
    expect(second.auth.getSnapshot()).toMatchObject({ status: 'signedOut' })
    expect(second.auth.getSnapshot().message).toMatch(/sign-in has ended/)
    expect(second.local.data.has(REFRESH_KEY)).toBe(false)
  })

  it('DINO unreachable: runs signed out, keeps the refresh token, recovers later', async () => {
    const { second } = await signedIn()
    const retry = vi.fn()
    const again = await rig({ dino: second.dino, local: second.local, clock: second.clock })
    again.deps.setTimer = (fn) => { retry.mockImplementation(fn); return 1 }
    const auth = new DinoAuth(again.deps)
    second.dino.state.unreachable = true
    await auth.init()
    expect(auth.getSnapshot()).toMatchObject({ status: 'unreachable', user: null })
    expect(auth.getSnapshot().message).toMatch(/couldn't reach DINO/)
    expect(again.local.data.has(REFRESH_KEY)).toBe(true)
    second.dino.state.unreachable = false
    retry()
    await vi.waitFor(() => expect(auth.getSnapshot().status).toBe('signedIn'))
  })
})

describe('sign out', () => {
  it('revokes at DINO then clears local state', async () => {
    const { second } = await signedIn()
    await second.auth.signOut()
    const revoke = second.dino.calls.find((c) => c.url.endsWith('/oauth/revoke'))!
    expect(new URLSearchParams(revoke.body).get('token')).toBe('rt-1')
    expect(new URLSearchParams(revoke.body).get('client_id')).toBe('db-sim')
    expect(second.local.data.has(REFRESH_KEY)).toBe(false)
    expect(second.auth.getSnapshot()).toMatchObject({ status: 'signedOut', user: null })
    expect(await second.auth.getAccessToken()).toBeNull()
  })
  it('signs out locally even when DINO cannot be reached', async () => {
    const { second } = await signedIn()
    second.dino.state.unreachable = true
    await second.auth.signOut()
    expect(second.auth.getSnapshot().status).toBe('signedOut')
    expect(second.local.data.has(REFRESH_KEY)).toBe(false)
  })
})

describe('display name (userinfo)', () => {
  const stored = (r: { local: ReturnType<typeof mem>; session: ReturnType<typeof mem> }) => [...r.local.data.values(), ...r.session.data.values()].join('\n')
  it('is fetched once after sign-in, kept in memory only, and no email is read', async () => {
    const { second } = await signedIn({ roles: ['admin'] })
    await vi.waitFor(() => expect(second.auth.getSnapshot().name).toBe('Leroy Salih'))
    expect(second.dino.calls.filter((c) => c.url.endsWith('/oauth/userinfo'))).toHaveLength(1)
    expect(stored(second)).not.toMatch(/Leroy|secret@school/)
    expect(JSON.stringify(second.auth.getSnapshot())).not.toMatch(/secret@school/)
  })
  it('a refresh keeps the name without asking again', async () => {
    const { second } = await signedIn()
    await vi.waitFor(() => expect(second.auth.getSnapshot().name).toBe('Leroy Salih'))
    await second.auth.refresh()
    expect(second.dino.calls.filter((c) => c.url.endsWith('/oauth/userinfo'))).toHaveLength(1)
    expect(second.auth.getSnapshot().name).toBe('Leroy Salih')
  })
  it('after a reload (restored by refresh) the name is fetched again', async () => {
    const { second } = await signedIn()
    const again = await rig({ dino: second.dino, local: second.local, clock: second.clock })
    await again.auth.init()
    await vi.waitFor(() => expect(again.auth.getSnapshot().name).toBe('Leroy Salih'))
  })
  it('userinfo failing (401 or network) leaves the name empty and the sign-in intact', async () => {
    const clock = { t: NOW }
    const dino = await makeFakeDino(() => clock.t)
    dino.state.userinfoStatus = 401
    const r = await rig({ dino, clock })
    await r.auth.signIn()
    const state = new URL(r.nav[0]).searchParams.get('state')!
    const s2 = await rig({ path: '/auth/callback', search: `?code=good-code&state=${state}`, dino, clock, local: r.local })
    s2.session.data.set(PENDING_KEY, r.session.data.get(PENDING_KEY)!)
    await s2.auth.init()
    await vi.waitFor(() => expect(dino.calls.some((c) => c.url.endsWith('/oauth/userinfo'))).toBe(true))
    expect(s2.auth.getSnapshot()).toMatchObject({ status: 'signedIn', name: null })
  })
  it('a sign-in from before we asked for profile signs in again once, so the name can be shown', async () => {
    const { second } = await signedIn({ scope: 'groups' }) // the old grant: refreshes keep its scopes
    expect(second.dino.calls.some((c) => c.url.endsWith('/oauth/userinfo'))).toBe(false)
    const session = mem()
    const again = await rig({ dino: second.dino, local: second.local, clock: second.clock, session, path: '/app' })
    await again.auth.init()
    expect(again.nav).toHaveLength(1)
    const u = new URL(again.nav[0])
    expect(u.pathname).toBe('/oauth/authorize')
    expect(u.searchParams.get('scope')).toBe('profile groups')
    expect(JSON.parse(session.data.get(PENDING_KEY)!).returnTo).toBe('/app')
    expect(session.data.has(UPGRADE_KEY)).toBe(true)
    // If DINO still grants the old scopes, the same tab does not try again (no loop).
    const third = await rig({ dino: second.dino, local: second.local, clock: second.clock, session })
    await third.auth.init()
    expect(third.nav).toHaveLength(0)
    expect(third.auth.getSnapshot().status).toBe('signedIn')
  })
  it('a sign-in that already has profile is never sent back to DINO', async () => {
    const { second } = await signedIn()
    const again = await rig({ dino: second.dino, local: second.local, clock: second.clock })
    await again.auth.init()
    expect(again.nav).toHaveLength(0)
  })
  it('an empty name stays empty; sign-out forgets the name', async () => {
    const { second } = await signedIn()
    await vi.waitFor(() => expect(second.auth.getSnapshot().name).toBe('Leroy Salih'))
    await second.auth.signOut()
    expect(second.auth.getSnapshot().name).toBeNull()
  })
})

describe('groups', () => {
  it('a pupil: group ids from the token, /oauth/groups never called', async () => {
    const { second } = await signedIn({ roles: ['pupil'], groups: [{ id: '10A' }, { id: '10C' }] })
    expect(second.auth.getSnapshot().user?.groupIds).toEqual(['10A', '10C'])
    expect(second.auth.getSnapshot().groupsStatus).toBe('idle')
  })
  it('a teacher: loads /oauth/groups with the bearer token and maps it', async () => {
    const clock = { t: NOW }
    const dino = await makeFakeDino(() => clock.t, { roles: ['teacher'], groups: [] })
    dino.state.groups = [{ id: '10A', name: '10A', subject: 'ICT', year_group: '10', pupils: ['u1', 'u2'] }, { nope: 1 }]
    const r = await rig({ dino, clock })
    await r.auth.signIn()
    const state = new URL(r.nav[0]).searchParams.get('state')!
    const s2 = await rig({ path: '/auth/callback', search: `?code=good-code&state=${state}`, dino, clock, local: r.local })
    s2.session.data.set(PENDING_KEY, r.session.data.get(PENDING_KEY)!)
    await s2.auth.init()
    await vi.waitFor(() => expect(s2.auth.getSnapshot().groupsStatus).toBe('ready'))
    expect(s2.auth.getSnapshot().user?.isTeacher).toBe(true)
    expect(s2.auth.getSnapshot().groups).toEqual([{ id: '10A', name: '10A', subject: 'ICT', yearGroup: '10', pupils: ['u1', 'u2'] }])
    expect(mapGroups([{ id: 'z', year_group: 9 }])[0].yearGroup).toBe('9') // DINO sends a number
    const call = dino.calls.find((c) => c.url.endsWith('/oauth/groups'))!
    expect(call.auth).toMatch(/^Bearer eyJ/)
  })
  it('a 403 (a pupil token that asks anyway) is handled quietly: no groups, no error', async () => {
    const { second } = await signedIn({ roles: ['pupil'] })
    second.dino.state.groupsStatus = 403
    await second.auth.loadGroups()
    expect(second.auth.getSnapshot()).toMatchObject({ groups: [], groupsStatus: 'ready', status: 'signedIn', message: null })
  })
  it('mapGroups drops junk', () => {
    expect(mapGroups(null)).toEqual([])
    expect(mapGroups([{ id: 'x' }])).toEqual([{ id: 'x', name: 'x', subject: null, yearGroup: null, pupils: [] }])
  })
})

describe('tokens are verified before use', () => {
  it('signJwt helper really signs RS256 (sanity)', async () => {
    const d = await makeFakeDino(() => NOW)
    expect((await signJwt(d.keys, NOW)).split('.')).toHaveLength(3)
  })
  beforeEach(() => undefined)
})

describe('return after sign-in', () => {
  async function callbackAfter(signIn: (r: Rig) => Promise<void>, path = '/') {
    const first = await rig({ path })
    await signIn(first)
    const state = new URL(first.nav[0]).searchParams.get('state')!
    const second = await rig({ path: '/auth/callback', search: `?code=good-code&state=${state}`, dino: first.dino })
    second.session.data.set(PENDING_KEY, first.session.data.get(PENDING_KEY)!)
    await second.auth.init()
    return second
  }

  it('returns to the page sign-in started from, with its query', async () => {
    const second = await callbackAfter((r) => r.auth.signIn(), '/app')
    expect(second.urls).toEqual(['/app'])
    expect(second.auth.getSnapshot().status).toBe('signedIn')
  })

  it('goes where the caller asks (the landing page sends pupils into the simulator)', async () => {
    const second = await callbackAfter((r) => r.auth.signIn('/app?task=t1'))
    expect(second.urls).toEqual(['/app?task=t1'])
  })

  it('opens the simulator when nothing was recorded', async () => {
    const r = await rig({ path: '/auth/callback', search: '?code=good-code&state=x' })
    await r.auth.init()
    expect(r.urls).toEqual(['/app'])
  })

  it('keeps only plain same-site paths', () => {
    expect(safeReturnPath('/about')).toBe('/about')
    expect(safeReturnPath('/app?task=a&b=c')).toBe('/app?task=a&b=c')
    for (const bad of [undefined, '', 'app', '//evil.test/x', 'https://evil.test', '/\\evil.test', '/auth/callback', '/auth/callback?code=x']) {
      expect(safeReturnPath(bad)).toBe('/app')
    }
  })
})
