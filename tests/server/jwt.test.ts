import { beforeAll, describe, expect, it } from 'vitest'
import { verifyContextToken, verifyIdToken } from '../../server/jwt'
import { b64u, makeKeys, type Keys } from '../auth/fakeDino'
import { contextToken, ISSUER, sign, UMS } from './fakeIdp'

const NOW = Date.UTC(2026, 11, 3, 9, 0, 0)
let ums: Keys
let other: Keys
beforeAll(async () => {
  ums = await makeKeys('ums1')
  other = await makeKeys('ums1') // same kid, different key
})
const check = (t: string, jwks = [ums.jwk], now = NOW) => verifyContextToken(t, jwks, { issuer: UMS, audience: 'db-sim', now })

describe('UMS context token verification', () => {
  it('accepts a good token: sub (person_id), grp and caps, each capacity kept apart', async () => {
    const caps = [{ r: 'teacher', school: 's1', classes: ['c1', 'c2'] }, { r: 'school_admin', school: 's1' }, { r: 'guardian', pupils: ['p9'] }, { r: 'group_admin' }]
    const v = await check(await contextToken(ums, NOW, { claims: { caps } }))
    expect(v).toEqual({ sub: 'person-1', grp: 'grp-1', caps, exp: Math.floor(NOW / 1000) + 900, sid: 'kc-sid-1', data: 'active' })
  })
  it('reads the data claim; missing or unknown counts as active', async () => {
    for (const d of ['active', 'pilot', 'none', 'read_only']) expect((await check(await contextToken(ums, NOW, { claims: { data: d } }))).data).toBe(d)
    expect((await check(await contextToken(ums, NOW, { claims: { data: 'something_new' } }))).data).toBe('active')
  })
  it('pins RS256 and typ at+jwt', async () => {
    await expect(check(await contextToken(ums, NOW, { header: { alg: 'none' } }))).rejects.toThrow(/algorithm/)
    await expect(check(await contextToken(ums, NOW, { header: { alg: 'HS256' } }))).rejects.toThrow(/algorithm/)
    await expect(check(await contextToken(ums, NOW, { header: { typ: 'JWT' } }))).rejects.toThrow(/type/)
  })
  it('refuses a wrong signature, an unknown key, and garbage', async () => {
    await expect(check(await contextToken(ums, NOW, { key: other.privateKey }))).rejects.toThrow(/signature/)
    await expect(check(await contextToken(ums, NOW, { header: { kid: 'gone' } }))).rejects.toThrow(/unknown key/)
    await expect(check(await contextToken(ums, NOW), [])).rejects.toThrow(/unknown key/)
    await expect(check('a.b')).rejects.toThrow(/shape/)
    await expect(check(`${b64u('{')}.${b64u('{}')}.x`)).rejects.toThrow(/unreadable/)
    // An alg:none token with the signature stripped.
    const t = await contextToken(ums, NOW, { header: { alg: 'none' } })
    await expect(check(t.split('.').slice(0, 2).join('.') + '.')).rejects.toThrow()
  })
  it('checks iss and aud', async () => {
    await expect(check(await contextToken(ums, NOW, { claims: { iss: 'https://evil.test' } }))).rejects.toThrow(/issuer/)
    await expect(check(await contextToken(ums, NOW, { claims: { aud: 'dino' } }))).rejects.toThrow(/audience/)
    await expect(check(await contextToken(ums, NOW, { claims: { aud: ['dino', 'db-sim'] } }))).resolves.toBeTruthy()
  })
  it('checks exp and nbf with 30 seconds of skew; both are required', async () => {
    const t = await contextToken(ums, NOW)
    await expect(check(t, [ums.jwk], NOW + 900_000 + 29_000)).resolves.toBeTruthy()
    await expect(check(t, [ums.jwk], NOW + 900_000 + 31_000)).rejects.toThrow(/expired/)
    await expect(check(t, [ums.jwk], NOW - 29_000)).resolves.toBeTruthy()
    await expect(check(t, [ums.jwk], NOW - 31_000)).rejects.toThrow(/not valid yet/)
    await expect(check(await contextToken(ums, NOW, { omit: ['exp'] }))).rejects.toThrow(/expired/)
    await expect(check(await contextToken(ums, NOW, { omit: ['nbf'] }))).rejects.toThrow(/not valid yet/)
  })
  it('needs sub, grp and caps', async () => {
    await expect(check(await contextToken(ums, NOW, { omit: ['sub'] }))).rejects.toThrow(/subject/)
    await expect(check(await contextToken(ums, NOW, { omit: ['grp'] }))).rejects.toThrow(/group/)
    await expect(check(await contextToken(ums, NOW, { omit: ['caps'] }))).rejects.toThrow(/capacities/)
  })
  it('drops malformed or unknown capacities rather than guessing', async () => {
    const caps = [{ r: 'teacher', school: 's1' }, { r: 'platform_admin' }, 'teacher', { r: 'pupil', school: 's1', classes: '*' }]
    expect((await check(await contextToken(ums, NOW, { claims: { caps } }))).caps).toEqual([{ r: 'pupil', school: 's1', classes: '*' }])
  })
})

describe('Keycloak ID token verification', () => {
  const idToken = (claims: Record<string, unknown> = {}) => {
    const iat = Math.floor(NOW / 1000)
    return sign(ums, { typ: 'JWT' }, { iss: ISSUER, aud: 'db-sim', sub: 'kc-1', iat, exp: iat + 300, nonce: 'n1', sid: 's1', ...claims })
  }
  const checkId = (t: string) => verifyIdToken(t, [ums.jwk], { issuer: ISSUER, clientId: 'db-sim', nonce: 'n1', now: NOW })
  it('accepts ours and refuses another nonce, audience or issuer', async () => {
    await expect(checkId(await idToken())).resolves.toEqual({ sub: 'kc-1', sid: 's1' })
    await expect(checkId(await idToken({ nonce: 'n2' }))).rejects.toThrow(/nonce/)
    await expect(checkId(await idToken({ aud: 'dino' }))).rejects.toThrow(/audience/)
    await expect(checkId(await idToken({ iss: 'https://auth.test/realms/other' }))).rejects.toThrow(/issuer/)
  })
})
